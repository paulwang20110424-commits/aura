use crate::embeddings::{cosine_similarity, tokenize_meaningful};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

pub fn normalize_for_hash(text: &str) -> String {
    text.split_whitespace()
        .map(|s| s.to_ascii_lowercase())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Computes SHA-256 content hash over normalized title + content for exact dedup.
pub fn content_hash(title: &str, content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(normalize_for_hash(title).as_bytes());
    hasher.update(b"|");
    hasher.update(normalize_for_hash(content).as_bytes());
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// Returns true when two memories represent substantially identical knowledge
/// (high local embedding cosine similarity or high token Jaccard overlap).
pub fn is_near_duplicate(vec_a: &[f32], vec_b: &[f32], text_a: &str, text_b: &str) -> bool {
    if cosine_similarity(vec_a, vec_b) >= 0.86 {
        return true;
    }
    let set_a: HashSet<String> = tokenize_meaningful(text_a).into_iter().collect();
    let set_b: HashSet<String> = tokenize_meaningful(text_b).into_iter().collect();
    if set_a.is_empty() || set_b.is_empty() {
        return false;
    }
    let intersection = set_a.intersection(&set_b).count() as f32;
    let union = set_a.union(&set_b).count() as f32;
    (intersection / union) >= 0.80
}
