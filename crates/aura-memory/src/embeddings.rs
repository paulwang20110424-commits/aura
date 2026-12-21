pub const EMBEDDING_DIM: usize = 256;

const STOPWORDS: &[&str] = &[
    "the", "and", "for", "that", "this", "with", "from", "are", "was", "were", "have", "has",
    "had", "not", "but", "you", "your", "our", "their", "about", "into", "over", "then", "than",
    "when", "what", "which", "who", "how", "can", "will", "should", "would", "could", "all",
];

fn hash_str(s: &str) -> u64 {
    // FNV-1a 64-bit deterministic hash across platforms.
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

pub fn stem_token(raw: &str) -> String {
    let mut t = raw.to_ascii_lowercase();
    for suffix in ["ation", "ition", "ment", "ness", "ing", "ers", "ies", "ied", "ed", "es", "s"] {
        if t.len() > suffix.len() + 3 && t.ends_with(suffix) {
            t.truncate(t.len() - suffix.len());
            break;
        }
    }
    t
}

pub fn tokenize_meaningful(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|tok| tok.len() >= 2)
        .map(|tok| tok.to_ascii_lowercase())
        .filter(|tok| !STOPWORDS.contains(&tok.as_str()))
        .map(|tok| stem_token(&tok))
        .collect()
}

/// Generates a deterministic, zero-cloud, L2-normalized 256-dim local semantic
/// embedding combining stemmed word unigrams and overlapping character 3-grams.
pub fn embed_local(text: &str) -> Vec<f32> {
    let mut vec = vec![0.0f32; EMBEDDING_DIM];
    let tokens = tokenize_meaningful(text);

    for tok in &tokens {
        let h = hash_str(tok);
        let idx = (h as usize) % EMBEDDING_DIM;
        let sign = if (h >> 63) == 0 { 1.0 } else { -1.0 };
        vec[idx] += sign * 2.0;

        let chars: Vec<char> = tok.chars().collect();
        if chars.len() >= 3 {
            for win in chars.windows(3) {
                let tri: String = win.iter().collect();
                let th = hash_str(&format!("tri:{tri}"));
                let tidx = (th as usize) % EMBEDDING_DIM;
                let tsign = if (th >> 63) == 0 { 1.0 } else { -1.0 };
                vec[tidx] += tsign * 0.65;
            }
        }
    }

    let norm: f32 = vec.iter().map(|v| v * v).sum::<f32>().sqrt();
    if norm > 0.0 {
        for v in &mut vec {
            *v /= norm;
        }
    }
    vec
}

pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let dot: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
    dot.clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn related_texts_have_higher_similarity_than_unrelated_texts() {
        let aero_a = embed_local("aerospace engineering degree programs and propulsion labs");
        let aero_b = embed_local("aeronautical engineering program comparison");
        let cooking = embed_local("chocolate cake baking oven temperature");
        assert!(cosine_similarity(&aero_a, &aero_b) > cosine_similarity(&aero_a, &cooking));
    }
}
