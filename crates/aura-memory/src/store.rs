use crate::dedup::{content_hash, is_near_duplicate};
use crate::embeddings::{cosine_similarity, embed_local, tokenize_meaningful};
use crate::guard::{GuardVerdict, MemoryPrivacyGuard};
use crate::summarizer::summarize_conversation;
use crate::types::{
    now_unix_ms, MemoryContextSelection, MemoryError, MemoryExportBundle, MemoryImportReport,
    MemoryKind, MemoryRecord, MemorySaveInput, MemorySaveOutcome, MemorySnapshot,
    MemoryUpdateInput, RetrievedMemory,
};
use aura_core::MemoryPreferences;
use rusqlite::{params, Connection};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Mutex;

const MEMORY_SCHEMA_VERSION: u32 = 2;

/// Thread-safe local SQLite (WAL + FTS5) persistent personal memory engine.
pub struct MemoryEngine {
    db_path: String,
    conn: Mutex<Connection>,
}

impl MemoryEngine {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, MemoryError> {
        let p = path.as_ref();
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(p).map_err(|e| MemoryError::Database(e.to_string()))?;
        restrict_file_mode_0600(p);
        let engine = Self {
            db_path: p.display().to_string(),
            conn: Mutex::new(conn),
        };
        engine.run_migrations(true)?;
        Ok(engine)
    }

    pub fn open_in_memory() -> Result<Self, MemoryError> {
        let conn = Connection::open_in_memory().map_err(|e| MemoryError::Database(e.to_string()))?;
        let engine = Self {
            db_path: ":memory:".to_string(),
            conn: Mutex::new(conn),
        };
        engine.run_migrations(false)?;
        Ok(engine)
    }

    fn run_migrations(&self, enable_wal: bool) -> Result<(), MemoryError> {
        let conn = self.conn.lock().expect("memory db mutex");
        let _ = conn.execute_batch(
            "PRAGMA busy_timeout = 5000;
             PRAGMA temp_store = MEMORY;
             PRAGMA cache_size = -8000;",
        );
        if enable_wal {
            let _ = conn.execute_batch(
                "PRAGMA journal_mode = WAL;
                 PRAGMA synchronous = NORMAL;
                 PRAGMA foreign_keys = ON;",
            );
        }
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at_ms INTEGER NOT NULL
            );",
        )
        .map_err(|e| MemoryError::Database(e.to_string()))?;

        let current: u32 = conn
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);

        if current < 1 {
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS memories (
                    id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    tags_json TEXT NOT NULL,
                    source TEXT NOT NULL,
                    pinned INTEGER NOT NULL DEFAULT 0,
                    content_hash TEXT NOT NULL,
                    embedding_json TEXT NOT NULL,
                    access_count INTEGER NOT NULL DEFAULT 0,
                    created_at_ms INTEGER NOT NULL,
                    updated_at_ms INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_memories_kind ON memories(kind);
                CREATE INDEX IF NOT EXISTS idx_memories_hash ON memories(content_hash);
                CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories(updated_at_ms);
                CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
                    id UNINDEXED,
                    title,
                    content,
                    summary,
                    tags_text
                );
                INSERT OR IGNORE INTO schema_migrations (version, applied_at_ms) VALUES (1, 0);",
            )
            .map_err(|e| MemoryError::Database(e.to_string()))?;
        }

        if current < 2 {
            // Ensure FTS5 stays synchronized on v1 -> v2 upgrade.
            conn.execute_batch(
                "DELETE FROM memories_fts;
                 INSERT INTO memories_fts (id, title, content, summary, tags_text)
                 SELECT id, title, content, summary, tags_json FROM memories;
                 INSERT OR IGNORE INTO schema_migrations (version, applied_at_ms) VALUES (2, 0);",
            )
            .map_err(|e| MemoryError::Database(e.to_string()))?;
        }

        Ok(())
    }

    pub fn save_memory(
        &self,
        input: MemorySaveInput,
        prefs: &MemoryPreferences,
    ) -> Result<MemorySaveOutcome, MemoryError> {
        if !prefs.enabled {
            return Err(MemoryError::Disabled);
        }
        let title = input.title.trim().to_string();
        let content = input.content.trim().to_string();
        if title.is_empty() || content.is_empty() {
            return Err(MemoryError::InvalidInput(
                "Memory title and content cannot be empty.".to_string(),
            ));
        }

        if let GuardVerdict::Blocked { category, reason } =
            MemoryPrivacyGuard::inspect(&title, &content, &input.source)
        {
            return Err(MemoryError::PrivacyBlocked { category, reason });
        }

        let summary = input
            .summary
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| summarize_conversation(&title, &content).0);
        let hash = content_hash(&title, &content);
        let vec = embed_local(&format!("{title} {content} {}", input.tags.join(" ")));
        let now = now_unix_ms();

        let conn = self.conn.lock().expect("memory db mutex");

        // Exact hash duplicate check
        if let Some(existing) = find_by_hash(&conn, &hash)? {
            conn.execute(
                "UPDATE memories SET updated_at_ms = ?1, pinned = MAX(pinned, ?2) WHERE id = ?3",
                params![now as i64, if input.pinned { 1 } else { 0 }, existing.id],
            )
            .map_err(|e| MemoryError::Database(e.to_string()))?;
            let mut merged = existing;
            merged.updated_at_ms = now;
            merged.pinned = merged.pinned || input.pinned;
            return Ok(MemorySaveOutcome {
                record: merged,
                merged_duplicate: true,
                duplicate_reason: Some("Exact duplicate detected — merged with existing memory.".to_string()),
            });
        }

        // Near-duplicate check against existing embeddings
        let existing_rows = load_all_with_vectors(&conn)?;
        for (existing, ex_vec) in existing_rows {
            if is_near_duplicate(
                &vec,
                &ex_vec,
                &format!("{title} {content}"),
                &format!("{} {}", existing.title, existing.content),
            ) {
                conn.execute(
                    "UPDATE memories SET updated_at_ms = ?1, pinned = MAX(pinned, ?2) WHERE id = ?3",
                    params![now as i64, if input.pinned { 1 } else { 0 }, existing.id],
                )
                .map_err(|e| MemoryError::Database(e.to_string()))?;
                let mut merged = existing;
                merged.updated_at_ms = now;
                merged.pinned = merged.pinned || input.pinned;
                return Ok(MemorySaveOutcome {
                    record: merged,
                    merged_duplicate: true,
                    duplicate_reason: Some("Near-duplicate memory detected — merged instead of duplicating.".to_string()),
                });
            }
        }

        let id = format!("mem-{now}-{}", hash.chars().take(8).collect::<String>());
        let tags_json =
            serde_json::to_string(&input.tags).map_err(|e| MemoryError::Serialization(e.to_string()))?;
        let embedding_json =
            serde_json::to_string(&vec).map_err(|e| MemoryError::Serialization(e.to_string()))?;

        conn.execute(
            "INSERT INTO memories (id, kind, title, content, summary, tags_json, source, pinned, content_hash, embedding_json, access_count, created_at_ms, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11, ?11)",
            params![
                id,
                input.kind.as_str(),
                title,
                content,
                summary,
                tags_json,
                input.source,
                if input.pinned { 1 } else { 0 },
                hash,
                embedding_json,
                now as i64,
            ],
        )
        .map_err(|e| MemoryError::Database(e.to_string()))?;
        conn.execute(
            "INSERT INTO memories_fts (id, title, content, summary, tags_text) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, title, content, summary, input.tags.join(" ")],
        )
        .map_err(|e| MemoryError::Database(e.to_string()))?;

        Ok(MemorySaveOutcome {
            record: MemoryRecord {
                id,
                kind: input.kind,
                title,
                content,
                summary,
                tags: input.tags,
                source: input.source,
                pinned: input.pinned,
                content_hash: hash,
                access_count: 0,
                created_at_ms: now,
                updated_at_ms: now,
            },
            merged_duplicate: false,
            duplicate_reason: None,
        })
    }

    pub fn update_memory(
        &self,
        input: MemoryUpdateInput,
        prefs: &MemoryPreferences,
    ) -> Result<MemoryRecord, MemoryError> {
        if !prefs.enabled {
            return Err(MemoryError::Disabled);
        }
        let title = input.title.trim().to_string();
        let content = input.content.trim().to_string();
        if title.is_empty() || content.is_empty() {
            return Err(MemoryError::InvalidInput(
                "Memory title and content cannot be empty.".to_string(),
            ));
        }
        if let GuardVerdict::Blocked { category, reason } =
            MemoryPrivacyGuard::inspect(&title, &content, "manual_edit")
        {
            return Err(MemoryError::PrivacyBlocked { category, reason });
        }

        let summary = input
            .summary
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| summarize_conversation(&title, &content).0);
        let hash = content_hash(&title, &content);
        let vec = embed_local(&format!("{title} {content} {}", input.tags.join(" ")));
        let tags_json =
            serde_json::to_string(&input.tags).map_err(|e| MemoryError::Serialization(e.to_string()))?;
        let embedding_json =
            serde_json::to_string(&vec).map_err(|e| MemoryError::Serialization(e.to_string()))?;
        let now = now_unix_ms();

        let conn = self.conn.lock().expect("memory db mutex");
        let affected = conn
            .execute(
                "UPDATE memories SET kind=?1, title=?2, content=?3, summary=?4, tags_json=?5, pinned=?6, content_hash=?7, embedding_json=?8, updated_at_ms=?9 WHERE id=?10",
                params![
                    input.kind.as_str(),
                    title,
                    content,
                    summary,
                    tags_json,
                    if input.pinned { 1 } else { 0 },
                    hash,
                    embedding_json,
                    now as i64,
                    input.id,
                ],
            )
            .map_err(|e| MemoryError::Database(e.to_string()))?;
        if affected == 0 {
            return Err(MemoryError::NotFound(input.id));
        }
        conn.execute("DELETE FROM memories_fts WHERE id=?1", params![input.id])
            .map_err(|e| MemoryError::Database(e.to_string()))?;
        conn.execute(
            "INSERT INTO memories_fts (id, title, content, summary, tags_text) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![input.id, title, content, summary, input.tags.join(" ")],
        )
        .map_err(|e| MemoryError::Database(e.to_string()))?;

        load_by_id(&conn, &input.id)?.ok_or(MemoryError::NotFound(input.id))
    }

    pub fn delete_memory(&self, id: &str) -> Result<bool, MemoryError> {
        let conn = self.conn.lock().expect("memory db mutex");
        let _ = conn.execute("DELETE FROM memories_fts WHERE id=?1", params![id]);
        let affected = conn
            .execute("DELETE FROM memories WHERE id=?1", params![id])
            .map_err(|e| MemoryError::Database(e.to_string()))?;
        Ok(affected > 0)
    }

    pub fn search(
        &self,
        query: &str,
        kind_filter: Option<MemoryKind>,
        limit: usize,
        _prefs: &MemoryPreferences,
    ) -> Result<Vec<RetrievedMemory>, MemoryError> {
        let conn = self.conn.lock().expect("memory db mutex");
        let rows = load_all_with_vectors(&conn)?;
        let q_trim = query.trim();
        let q_vec = embed_local(q_trim);
        let q_tokens: HashSet<String> = tokenize_meaningful(q_trim).into_iter().collect();

        let fts_hits = if !q_trim.is_empty() {
            query_fts_ids(&conn, q_trim)
        } else {
            HashSet::new()
        };

        let mut scored = Vec::new();
        for (rec, vec) in rows {
            if let Some(k) = kind_filter {
                if rec.kind != k {
                    continue;
                }
            }
            if q_trim.is_empty() {
                scored.push(RetrievedMemory {
                    score: if rec.pinned { 1.0 } else { 0.5 },
                    keyword_score: 0.0,
                    semantic_score: 0.0,
                    match_reason: if rec.pinned { "Pinned" } else { "Recent" }.to_string(),
                    record: rec,
                });
                continue;
            }

            let doc_tokens: HashSet<String> =
                tokenize_meaningful(&format!("{} {} {}", rec.title, rec.content, rec.tags.join(" ")))
                    .into_iter()
                    .collect();
            let overlap = if q_tokens.is_empty() {
                0.0
            } else {
                q_tokens.intersection(&doc_tokens).count() as f32 / q_tokens.len() as f32
            };
            let fts_boost = if fts_hits.contains(&rec.id) { 0.35 } else { 0.0 };
            let keyword_score = (overlap * 0.65 + fts_boost).min(1.0);
            let semantic_score = cosine_similarity(&q_vec, &vec);
            let pin_boost = if rec.pinned { 0.12 } else { 0.0 };
            let combined = (keyword_score * 0.55 + semantic_score * 0.45 + pin_boost).min(1.0);

            if combined > 0.08 {
                let reason = if keyword_score >= semantic_score && keyword_score > 0.2 {
                    "Keyword + FTS5 match"
                } else {
                    "Semantic match"
                };
                scored.push(RetrievedMemory {
                    record: rec,
                    score: (combined * 100.0).round() / 100.0,
                    keyword_score: (keyword_score * 100.0).round() / 100.0,
                    semantic_score: (semantic_score * 100.0).round() / 100.0,
                    match_reason: reason.to_string(),
                });
            }
        }

        scored.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
        scored.truncate(limit.clamp(1, 100));
        Ok(scored)
    }

    /// Relevance-based bounded context selection. Never loads the entire memory
    /// database into a model prompt; returns empty immediately if disabled.
    pub fn select_context(
        &self,
        query: &str,
        prefs: &MemoryPreferences,
    ) -> MemoryContextSelection {
        let total_memories = self.count_total();
        if !prefs.enabled || !prefs.auto_retrieve || query.trim().is_empty() {
            return MemoryContextSelection {
                query: query.to_string(),
                items: Vec::new(),
                total_memories,
                used_chars: 0,
                budget_chars: prefs.max_context_chars,
                memory_enabled: prefs.enabled,
                formatted_prompt_block: String::new(),
            };
        }

        let candidates = self
            .search(query, None, prefs.max_context_items as usize * 2, prefs)
            .unwrap_or_default();

        let mut selected = Vec::new();
        let mut used_chars = 0usize;
        let mut lines = Vec::new();

        for item in candidates {
            if item.score < prefs.min_relevance_score {
                continue;
            }
            if selected.len() >= prefs.max_context_items as usize {
                break;
            }
            let line = format!(
                "- [{}] {}: {}",
                item.record.kind.as_str(),
                item.record.title,
                if item.record.summary.is_empty() {
                    &item.record.content
                } else {
                    &item.record.summary
                }
            );
            if used_chars + line.len() > prefs.max_context_chars {
                continue;
            }
            used_chars += line.len();
            lines.push(line);
            selected.push(item);
        }

        let formatted_prompt_block = if lines.is_empty() {
            String::new()
        } else {
            format!("Relevant personal memories:\n{}", lines.join("\n"))
        };

        MemoryContextSelection {
            query: query.to_string(),
            items: selected,
            total_memories,
            used_chars,
            budget_chars: prefs.max_context_chars,
            memory_enabled: true,
            formatted_prompt_block,
        }
    }

    pub fn summarize_and_save(
        &self,
        kind: MemoryKind,
        title: String,
        raw_text: String,
        tags: Vec<String>,
        prefs: &MemoryPreferences,
    ) -> Result<MemorySaveOutcome, MemoryError> {
        let (summary, _omitted) = summarize_conversation(&title, &raw_text);
        if summary.trim().is_empty() {
            return Err(MemoryError::PrivacyBlocked {
                category: "sensitive_only".to_string(),
                reason: "All lines in the source text were blocked by the privacy guard or empty."
                    .to_string(),
            });
        }
        self.save_memory(
            MemorySaveInput {
                kind,
                title,
                content: summary.clone(),
                summary: Some(summary),
                tags,
                source: "summarizer".to_string(),
                pinned: false,
            },
            prefs,
        )
    }

    pub fn export_bundle(&self) -> Result<MemoryExportBundle, MemoryError> {
        let conn = self.conn.lock().expect("memory db mutex");
        let rows = load_all_with_vectors(&conn)?;
        Ok(MemoryExportBundle {
            schema_version: MEMORY_SCHEMA_VERSION,
            exported_at_ms: now_unix_ms(),
            memories: rows.into_iter().map(|(r, _)| r).collect(),
        })
    }

    pub fn import_bundle(
        &self,
        bundle: MemoryExportBundle,
        prefs: &MemoryPreferences,
    ) -> Result<MemoryImportReport, MemoryError> {
        if !prefs.enabled {
            return Err(MemoryError::Disabled);
        }
        let mut imported_count = 0usize;
        let mut merged_duplicates = 0usize;
        let mut blocked_sensitive = 0usize;
        let mut errors = Vec::new();

        for rec in bundle.memories {
            match self.save_memory(
                MemorySaveInput {
                    kind: rec.kind,
                    title: rec.title,
                    content: rec.content,
                    summary: Some(rec.summary),
                    tags: rec.tags,
                    source: "import".to_string(),
                    pinned: rec.pinned,
                },
                prefs,
            ) {
                Ok(out) if out.merged_duplicate => merged_duplicates += 1,
                Ok(_) => imported_count += 1,
                Err(MemoryError::PrivacyBlocked { .. }) => blocked_sensitive += 1,
                Err(err) => errors.push(err.to_string()),
            }
        }

        Ok(MemoryImportReport {
            imported_count,
            merged_duplicates,
            blocked_sensitive,
            errors,
        })
    }

    pub fn prune_expired(&self, retention_days: u32) -> Result<usize, MemoryError> {
        let cutoff = now_unix_ms().saturating_sub((retention_days as u64).saturating_mul(86_400_000));
        let conn = self.conn.lock().expect("memory db mutex");
        let deleted = conn
            .execute(
                "DELETE FROM memories WHERE pinned = 0 AND updated_at_ms < ?1",
                params![cutoff as i64],
            )
            .map_err(|e| MemoryError::Database(e.to_string()))?;
        Ok(deleted)
    }

    pub fn snapshot(&self, prefs: &MemoryPreferences) -> MemorySnapshot {
        let conn = self.conn.lock().expect("memory db mutex");
        let rows = load_all_with_vectors(&conn).unwrap_or_default();
        let mut counts_by_kind: HashMap<String, usize> = HashMap::new();
        let mut memories = Vec::with_capacity(rows.len());
        for (rec, _) in rows {
            *counts_by_kind
                .entry(rec.kind.as_str().to_string())
                .or_insert(0) += 1;
            memories.push(rec);
        }
        memories.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(b.updated_at_ms.cmp(&a.updated_at_ms)));

        MemorySnapshot {
            db_path: self.db_path.clone(),
            schema_version: MEMORY_SCHEMA_VERSION,
            total_count: memories.len(),
            counts_by_kind,
            memories,
            local_only: prefs.local_only,
            enabled: prefs.enabled,
        }
    }

    /// Flushes and truncates the SQLite WAL file cleanly during shutdown.
    pub fn checkpoint(&self) {
        if self.db_path == ":memory:" {
            return;
        }
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        }
    }

    fn count_total(&self) -> usize {
        let conn = self.conn.lock().expect("memory db mutex");
        conn.query_row("SELECT COUNT(*) FROM memories", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize
    }
}

fn restrict_file_mode_0600(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o600);
            let _ = std::fs::set_permissions(path, perms);
        }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

fn query_fts_ids(conn: &Connection, query: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    let safe_tokens: Vec<String> = tokenize_meaningful(query)
        .into_iter()
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();
    if safe_tokens.is_empty() {
        return set;
    }
    let fts_query = safe_tokens.join(" OR ");
    if let Ok(mut stmt) = conn.prepare("SELECT id FROM memories_fts WHERE memories_fts MATCH ?1 LIMIT 50") {
        if let Ok(rows) = stmt.query_map(params![fts_query], |row| row.get::<_, String>(0)) {
            for id in rows.flatten() {
                set.insert(id);
            }
        }
    }
    set
}

fn row_to_record(row: &rusqlite::Row<'_>) -> rusqlite::Result<(MemoryRecord, Vec<f32>)> {
    let kind_str: String = row.get(1)?;
    let tags_json: String = row.get(5)?;
    let emb_json: String = row.get(9)?;
    let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
    let emb: Vec<f32> = serde_json::from_str(&emb_json).unwrap_or_default();
    Ok((
        MemoryRecord {
            id: row.get(0)?,
            kind: MemoryKind::from_db(&kind_str),
            title: row.get(2)?,
            content: row.get(3)?,
            summary: row.get(4)?,
            tags,
            source: row.get(6)?,
            pinned: row.get::<_, i64>(7)? != 0,
            content_hash: row.get(8)?,
            access_count: row.get::<_, i64>(10)? as u64,
            created_at_ms: row.get::<_, i64>(11)? as u64,
            updated_at_ms: row.get::<_, i64>(12)? as u64,
        },
        emb,
    ))
}

fn load_all_with_vectors(conn: &Connection) -> Result<Vec<(MemoryRecord, Vec<f32>)>, MemoryError> {
    let mut stmt = conn
        .prepare("SELECT id, kind, title, content, summary, tags_json, source, pinned, content_hash, embedding_json, access_count, created_at_ms, updated_at_ms FROM memories")
        .map_err(|e| MemoryError::Database(e.to_string()))?;
    let rows = stmt
        .query_map([], row_to_record)
        .map_err(|e| MemoryError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| MemoryError::Database(e.to_string()))?;
    Ok(rows)
}

fn load_by_id(conn: &Connection, id: &str) -> Result<Option<MemoryRecord>, MemoryError> {
    let mut stmt = conn
        .prepare("SELECT id, kind, title, content, summary, tags_json, source, pinned, content_hash, embedding_json, access_count, created_at_ms, updated_at_ms FROM memories WHERE id = ?1")
        .map_err(|e| MemoryError::Database(e.to_string()))?;
    let mut rows = stmt
        .query_map(params![id], row_to_record)
        .map_err(|e| MemoryError::Database(e.to_string()))?;
    Ok(rows.next().transpose().map_err(|e| MemoryError::Database(e.to_string()))?.map(|(r, _)| r))
}

fn find_by_hash(conn: &Connection, hash: &str) -> Result<Option<MemoryRecord>, MemoryError> {
    let mut stmt = conn
        .prepare("SELECT id, kind, title, content, summary, tags_json, source, pinned, content_hash, embedding_json, access_count, created_at_ms, updated_at_ms FROM memories WHERE content_hash = ?1 LIMIT 1")
        .map_err(|e| MemoryError::Database(e.to_string()))?;
    let mut rows = stmt
        .query_map(params![hash], row_to_record)
        .map_err(|e| MemoryError::Database(e.to_string()))?;
    Ok(rows.next().transpose().map_err(|e| MemoryError::Database(e.to_string()))?.map(|(r, _)| r))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_deduplicates_retrieves_and_enforces_privacy_and_budgets() {
        let engine = MemoryEngine::open_in_memory().expect("open");
        let mut prefs = MemoryPreferences::default();

        // Blocks sensitive secrets & camera blobs
        assert!(matches!(
            engine.save_memory(
                MemorySaveInput {
                    kind: MemoryKind::UserPreference,
                    title: "API Key".into(),
                    content: "sk-1234567890abcdefghij".into(),
                    summary: None,
                    tags: vec![],
                    source: "manual".into(),
                    pinned: false,
                },
                &prefs
            ),
            Err(MemoryError::PrivacyBlocked { .. })
        ));

        // Saves and deduplicates near-identical entry
        let first = engine
            .save_memory(
                MemorySaveInput {
                    kind: MemoryKind::ProjectInfo,
                    title: "Project AURA Architecture".into(),
                    content: "AURA uses Tauri 2, Rust crates, and React 19 TypeScript frontend.".into(),
                    summary: None,
                    tags: vec!["aura".into(), "rust".into()],
                    source: "manual".into(),
                    pinned: true,
                },
                &prefs,
            )
            .expect("save first");
        assert!(!first.merged_duplicate);

        let dup = engine
            .save_memory(
                MemorySaveInput {
                    kind: MemoryKind::ProjectInfo,
                    title: "Project AURA Architecture".into(),
                    content: "AURA uses Tauri 2, Rust crates, and React 19 TypeScript frontend.".into(),
                    summary: None,
                    tags: vec!["aura".into()],
                    source: "manual".into(),
                    pinned: false,
                },
                &prefs,
            )
            .expect("dedup");
        assert!(dup.merged_duplicate);
        assert_eq!(engine.snapshot(&prefs).total_count, 1);

        // Save unrelated memory and verify bounded relevance retrieval
        let _ = engine
            .save_memory(
                MemorySaveInput {
                    kind: MemoryKind::UserPreference,
                    title: "Sourdough recipe".into(),
                    content: "Bake bread at 450F with steam for 20 minutes.".into(),
                    summary: None,
                    tags: vec!["baking".into()],
                    source: "manual".into(),
                    pinned: false,
                },
                &prefs,
            )
            .expect("save second");

        let ctx = engine.select_context("Tauri Rust frontend architecture", &prefs);
        assert_eq!(ctx.total_memories, 2);
        assert_eq!(ctx.items.len(), 1);
        assert!(ctx.items[0].record.title.contains("AURA"));

        // Disable memory -> retrieval returns empty and saves fail
        prefs.enabled = false;
        assert!(engine.select_context("AURA", &prefs).items.is_empty());
        assert!(matches!(
            engine.save_memory(
                MemorySaveInput {
                    kind: MemoryKind::TaskHistory,
                    title: "Blocked".into(),
                    content: "Should fail when disabled".into(),
                    summary: None,
                    tags: vec![],
                    source: "manual".into(),
                    pinned: false,
                },
                &prefs
            ),
            Err(MemoryError::Disabled)
        ));
    }

    #[test]
    fn export_and_import_round_trip_filters_sensitive_entries() {
        let e1 = MemoryEngine::open_in_memory().unwrap();
        let prefs = MemoryPreferences::default();
        e1.save_memory(
            MemorySaveInput {
                kind: MemoryKind::FrequentWorkflow,
                title: "Morning review".into(),
                content: "Check tasks, review git status, and run tests.".into(),
                summary: None,
                tags: vec!["workflow".into()],
                source: "manual".into(),
                pinned: false,
            },
            &prefs,
        )
        .unwrap();

        let mut bundle = e1.export_bundle().unwrap();
        bundle.memories.push(MemoryRecord {
            id: "bad-1".into(),
            kind: MemoryKind::PersonalInstruction,
            title: "Bad".into(),
            content: "My password is secretpassword".into(),
            summary: "".into(),
            tags: vec![],
            source: "import".into(),
            pinned: false,
            content_hash: "0".into(),
            access_count: 0,
            created_at_ms: 0,
            updated_at_ms: 0,
        });

        let e2 = MemoryEngine::open_in_memory().unwrap();
        let report = e2.import_bundle(bundle, &prefs).unwrap();
        assert_eq!(report.imported_count, 1);
        assert_eq!(report.blocked_sensitive, 1);
    }

    #[test]
    fn file_backed_checkpoint_succeeds_cleanly() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("aura-mem-ckpt-{nonce}"));
        let db_path = dir.join("memory.sqlite3");
        let engine = MemoryEngine::open(&db_path).expect("open file db");
        let prefs = MemoryPreferences::default();
        engine
            .save_memory(
                MemorySaveInput {
                    kind: MemoryKind::UserPreference,
                    title: "Checkpoint test".into(),
                    content: "Prefer local SQLite WAL checkpoint on shutdown.".into(),
                    summary: None,
                    tags: vec!["sqlite".into()],
                    source: "manual".into(),
                    pinned: false,
                },
                &prefs,
            )
            .expect("save memory");
        engine.checkpoint();
        assert_eq!(engine.snapshot(&prefs).total_count, 1);
        drop(engine);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
