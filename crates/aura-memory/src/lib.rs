//! `aura-memory` — Persistent local personal memory engine for Project AURA (Phase 8).
//!
//! Architecture:
//! - `types`: 6 memory types, records, retrieval scores, bounded context
//!   selection, save/update inputs, export bundles, and snapshots.
//! - `guard`: Strict `MemoryPrivacyGuard` refusing passwords, API keys, private
//!   keys, payment card numbers, and raw camera recordings/media blobs.
//! - `embeddings`: Deterministic, zero-cloud 256-dim local semantic vectorizer
//!   (stemmed unigrams + char 3-grams) with cosine similarity.
//! - `dedup`: Exact SHA-256 content hashing and near-duplicate detection.
//! - `summarizer`: Privacy-filtered conversation/task summarization.
//! - `store`: `MemoryEngine` over SQLite WAL + FTS5 + idempotent versioned
//!   migrations with hybrid keyword/semantic retrieval and budget caps.

pub mod dedup;
pub mod embeddings;
pub mod guard;
pub mod store;
pub mod summarizer;
pub mod types;

pub use dedup::{content_hash, is_near_duplicate, normalize_for_hash};
pub use embeddings::{cosine_similarity, embed_local, EMBEDDING_DIM};
pub use guard::{GuardVerdict, MemoryPrivacyGuard};
pub use store::MemoryEngine;
pub use summarizer::summarize_conversation;
pub use types::{
    now_unix_ms, MemoryContextSelection, MemoryError, MemoryExportBundle, MemoryImportReport,
    MemoryKind, MemoryRecord, MemorySaveInput, MemorySaveOutcome, MemorySnapshot,
    MemoryUpdateInput, RetrievedMemory,
};
