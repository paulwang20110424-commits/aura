use crate::guard::{GuardVerdict, MemoryPrivacyGuard};

/// Compacts a multi-line conversation or task trace into a bounded memory
/// summary (`<= 600` chars), omitting any line flagged by `MemoryPrivacyGuard`.
pub fn summarize_conversation(title: &str, raw_text: &str) -> (String, usize) {
    let mut safe_lines = Vec::new();
    let mut omitted_sensitive = 0usize;

    for line in raw_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match MemoryPrivacyGuard::inspect(title, trimmed, "summary") {
            GuardVerdict::Allowed => safe_lines.push(trimmed),
            GuardVerdict::Blocked { .. } => omitted_sensitive += 1,
        }
    }

    if safe_lines.is_empty() {
        return (String::new(), omitted_sensitive);
    }

    let joined = safe_lines.join(" · ");
    let clipped: String = joined.chars().take(600).collect();
    let summary = if joined.chars().count() > 600 {
        format!("{clipped}…")
    } else {
        clipped
    };
    (summary, omitted_sensitive)
}
