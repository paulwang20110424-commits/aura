use crate::types::{AutomationError, FileEntryInfo};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

const SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", ".next", "dist", "__pycache__"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizeResult {
    pub root: String,
    pub dry_run: bool,
    pub moved_count: usize,
    pub category_counts: HashMap<String, usize>,
    pub planned_moves: Vec<(String, String)>,
}

/// Resolves leading `~` and well-known folder aliases (`downloads`, `desktop`,
/// `documents`, `projects`) without ever executing a shell.
pub fn expand_user_path(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    let home = home_dir();

    if trimmed == "~" {
        return home.unwrap_or_else(|| PathBuf::from(trimmed));
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Some(h) = home {
            return h.join(rest);
        }
    }

    let lower = trimmed.to_ascii_lowercase();
    if let Some(h) = &home {
        match lower.as_str() {
            "downloads" | "my downloads" => return h.join("Downloads"),
            "documents" | "my documents" => return h.join("Documents"),
            "desktop" | "my desktop" => return h.join("Desktop"),
            "pictures" | "photos" => return h.join("Pictures"),
            "projects" | "my project folder" | "project folder" => {
                let candidates = [
                    h.join("Projects"),
                    h.join("Developer"),
                    h.join("Code"),
                    h.join(".gemini/antigravity/scratch/aura"),
                ];
                if let Some(found) = candidates.into_iter().find(|p| p.exists()) {
                    return found;
                }
                return h.join("Projects");
            }
            _ => {}
        }
    }

    PathBuf::from(trimmed)
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

pub fn create_folder(raw_path: &str) -> Result<PathBuf, AutomationError> {
    let path = expand_user_path(raw_path);
    if path.as_os_str().is_empty() {
        return Err(AutomationError::Filesystem("Folder path cannot be empty.".to_string()));
    }
    fs::create_dir_all(&path)
        .map_err(|e| AutomationError::Filesystem(format!("Failed to create '{}': {e}", path.display())))?;
    if !path.is_dir() {
        return Err(AutomationError::Filesystem(format!(
            "Verification failed: '{}' is not a directory after creation.",
            path.display()
        )));
    }
    Ok(path)
}

pub fn search_files(
    raw_root: &str,
    query: &str,
    max_results: usize,
) -> Result<Vec<FileEntryInfo>, AutomationError> {
    let root = expand_user_path(raw_root);
    if !root.exists() {
        return Err(AutomationError::Filesystem(format!(
            "Search root '{}' does not exist.",
            root.display()
        )));
    }
    let needle = query.trim().to_ascii_lowercase();
    let limit = max_results.clamp(1, 200);
    let mut results = Vec::new();
    let mut stack = vec![(root, 0usize)];

    while let Some((dir, depth)) = stack.pop() {
        if depth > 6 || results.len() >= limit {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if results.len() >= limit {
                break;
            }
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            if path.is_dir() {
                if SKIP_DIRS.contains(&file_name.as_str()) {
                    continue;
                }
                if !needle.is_empty() && file_name.to_ascii_lowercase().contains(&needle) {
                    results.push(FileEntryInfo {
                        name: file_name.clone(),
                        path: path.to_string_lossy().to_string(),
                        is_dir: true,
                        size_bytes: 0,
                    });
                }
                stack.push((path, depth + 1));
            } else if needle.is_empty() || file_name.to_ascii_lowercase().contains(&needle) {
                let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
                results.push(FileEntryInfo {
                    name: file_name,
                    path: path.to_string_lossy().to_string(),
                    is_dir: false,
                    size_bytes,
                });
            }
        }
    }

    Ok(results)
}

fn file_category(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "heic" | "tiff" => "Images",
        "pdf" | "doc" | "docx" | "txt" | "md" | "rtf" | "odt" | "csv" | "xlsx" | "pptx" => {
            "Documents"
        }
        "mp3" | "wav" | "flac" | "aac" | "m4a" | "ogg" | "aiff" => "Audio",
        "mp4" | "mov" | "mkv" | "avi" | "webm" => "Video",
        "zip" | "tar" | "gz" | "bz2" | "7z" | "rar" | "dmg" | "pkg" | "iso" => "Archives",
        "rs" | "ts" | "tsx" | "js" | "mjs" | "py" | "go" | "java" | "c" | "cpp" | "json"
        | "yaml" | "yml" | "toml" => "Code",
        _ => "Other",
    }
}

fn unique_dest_path(dest_dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dest_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(file_name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(file_name);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();

    for idx in 1..=999 {
        let numbered = dest_dir.join(format!("{stem}-{idx}{ext}"));
        if !numbered.exists() {
            return numbered;
        }
    }
    dest_dir.join(format!("{stem}-copy{ext}"))
}

/// Organizes top-level files in `raw_path` into typed category subfolders
/// (`Images`, `Documents`, `Audio`, `Video`, `Archives`, `Code`, `Other`).
/// Never deletes files and adds numeric suffixes to avoid overwriting collisions.
pub fn organize_folder(raw_path: &str, dry_run: bool) -> Result<OrganizeResult, AutomationError> {
    let root = expand_user_path(raw_path);
    if !root.is_dir() {
        return Err(AutomationError::Filesystem(format!(
            "Target directory '{}' does not exist.",
            root.display()
        )));
    }

    let entries = fs::read_dir(&root)
        .map_err(|e| AutomationError::Filesystem(format!("Cannot read '{}': {e}", root.display())))?;

    let mut category_counts: HashMap<String, usize> = HashMap::new();
    let mut planned_moves = Vec::new();
    let mut moved_count = 0usize;

    for entry in entries.flatten() {
        let src = entry.path();
        if !src.is_file() {
            continue;
        }
        let Some(name) = src.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let category = file_category(&src);
        let dest_dir = root.join(category);
        let dest = unique_dest_path(&dest_dir, name);
        *category_counts.entry(category.to_string()).or_insert(0) += 1;
        planned_moves.push((src.to_string_lossy().to_string(), dest.to_string_lossy().to_string()));

        if !dry_run {
            fs::create_dir_all(&dest_dir).map_err(|e| {
                AutomationError::Filesystem(format!("Failed to create '{}': {e}", dest_dir.display()))
            })?;
            fs::rename(&src, &dest).map_err(|e| {
                AutomationError::Filesystem(format!(
                    "Failed to move '{}' -> '{}': {e}",
                    src.display(),
                    dest.display()
                ))
            })?;
            moved_count += 1;
        }
    }

    Ok(OrganizeResult {
        root: root.to_string_lossy().to_string(),
        dry_run,
        moved_count,
        category_counts,
        planned_moves,
    })
}

/// Deletes a file or directory after rejecting filesystem roots and user home root.
pub fn delete_path_guarded(raw_path: &str) -> Result<(), AutomationError> {
    let path = expand_user_path(raw_path);
    if !path.exists() {
        return Err(AutomationError::Filesystem(format!(
            "Path '{}' does not exist.",
            path.display()
        )));
    }
    let canonical = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
    if canonical.parent().is_none() {
        return Err(AutomationError::SafetyBlocked(
            "Refusing to delete filesystem root.".to_string(),
        ));
    }
    if let Some(home) = home_dir().and_then(|h| fs::canonicalize(h).ok()) {
        if canonical == home {
            return Err(AutomationError::SafetyBlocked(
                "Refusing to delete user home directory.".to_string(),
            ));
        }
    }

    if canonical.is_dir() {
        fs::remove_dir_all(&canonical).map_err(|e| {
            AutomationError::Filesystem(format!("Failed to delete directory '{}': {e}", canonical.display()))
        })
    } else {
        fs::remove_file(&canonical).map_err(|e| {
            AutomationError::Filesystem(format!("Failed to delete file '{}': {e}", canonical.display()))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("aura_fs_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).expect("mkdir");
        dir
    }

    #[test]
    fn creates_searches_and_organizes_with_collision_safety() {
        let root = temp_dir("org");
        let sub = create_folder(&root.join("sub").to_string_lossy()).expect("create_folder");
        assert!(sub.is_dir());

        fs::write(root.join("notes.pdf"), b"pdf").expect("write pdf");
        fs::write(root.join("photo.png"), b"png").expect("write png");
        fs::create_dir_all(root.join("Documents")).expect("mkdir docs");
        fs::write(root.join("Documents/notes.pdf"), b"existing").expect("write existing");

        let found = search_files(&root.to_string_lossy(), "notes", 20).expect("search");
        assert_eq!(found.len(), 2);

        let preview = organize_folder(&root.to_string_lossy(), true).expect("dry run");
        assert_eq!(preview.moved_count, 0);
        assert_eq!(preview.planned_moves.len(), 2);

        let applied = organize_folder(&root.to_string_lossy(), false).expect("organize");
        assert_eq!(applied.moved_count, 2);
        assert!(root.join("Documents/notes.pdf").exists());
        assert!(root.join("Documents/notes-1.pdf").exists());
        assert!(root.join("Images/photo.png").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_to_delete_root() {
        assert!(delete_path_guarded("/").is_err());
    }
}
