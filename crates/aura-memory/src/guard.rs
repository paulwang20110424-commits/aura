/// Privacy verdict returned before any memory is persisted or imported.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GuardVerdict {
    Allowed,
    Blocked { category: String, reason: String },
}

/// Hard privacy boundary ensuring AURA never automatically stores passwords,
/// API keys, private keys, payment card numbers, or raw camera recordings.
pub struct MemoryPrivacyGuard;

const API_KEY_PREFIXES: &[&str] = &[
    "sk-", "sk_live_", "sk_test_", "aiza", "ghp_", "gho_", "ghu_", "xoxb-", "xoxp-", "akia",
    "glpat-",
];

const MEDIA_SOURCE_HINTS: &[&str] = &[
    "camera_frame",
    "camera_recording",
    "video_stream",
    "screen_recording",
    "webcam_blob",
];

const SECRET_PHRASES: &[&str] = &[
    "password:",
    "password=",
    "password is",
    "my password is",
    "passcode:",
    "passcode is",
    "api_key=",
    "api key:",
    "api key is",
    "secret_key=",
    "secret key:",
    "private key",
    "-----begin ",
    "bearer ",
];

impl MemoryPrivacyGuard {
    pub fn inspect(title: &str, content: &str, source: &str) -> GuardVerdict {
        let src_lower = source.trim().to_ascii_lowercase();
        if MEDIA_SOURCE_HINTS.iter().any(|h| src_lower.contains(h)) {
            return GuardVerdict::Blocked {
                category: "camera_recording".to_string(),
                reason: "Raw camera frames and video recordings are never saved to long-term memory."
                    .to_string(),
            };
        }

        let combined = format!("{title}\n{content}");
        let lower = combined.to_ascii_lowercase();

        // 1. Embedded media / camera blobs
        if lower.contains("data:image/")
            || lower.contains("data:video/")
            || lower.contains("data:audio/")
            || has_large_base64_blob(&combined)
        {
            return GuardVerdict::Blocked {
                category: "camera_recording".to_string(),
                reason: "Embedded media or raw base64 camera/audio data is blocked from memory storage."
                    .to_string(),
            };
        }

        // 2. Private keys / certificates
        if lower.contains("-----begin ") && lower.contains("private key") {
            return GuardVerdict::Blocked {
                category: "api_key".to_string(),
                reason: "Private keys are never permitted in personal memory.".to_string(),
            };
        }

        // 3. API keys & bearer tokens
        for token in combined.split(|c: char| {
            c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';' | '=' | ':' | '(' | ')' | '{' | '}')
        }) {
            let t_low = token.to_ascii_lowercase();
            if token.len() >= 16 && API_KEY_PREFIXES.iter().any(|p| t_low.starts_with(p)) {
                return GuardVerdict::Blocked {
                    category: "api_key".to_string(),
                    reason: "Detected an API key or access token. Store credentials in OS Keychain via Model Providers instead."
                        .to_string(),
                };
            }
        }

        // 4. Passwords / explicit secret phrases
        for phrase in SECRET_PHRASES {
            if lower.contains(phrase) {
                return GuardVerdict::Blocked {
                    category: "password".to_string(),
                    reason: format!(
                        "Detected sensitive credential pattern ('{phrase}'). Passwords and secrets are never saved to memory."
                    ),
                };
            }
        }

        // 5. Payment card numbers (13–19 contiguous/grouped digits)
        if has_card_like_number(&combined) {
            return GuardVerdict::Blocked {
                category: "payment_secret".to_string(),
                reason: "Detected a payment-card-like digit sequence. Financial credentials are blocked from memory."
                    .to_string(),
            };
        }

        GuardVerdict::Allowed
    }
}

fn has_large_base64_blob(text: &str) -> bool {
    text.split_whitespace().any(|tok| {
        tok.len() >= 256
            && tok
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=')
    })
}

fn has_card_like_number(text: &str) -> bool {
    let mut digits = 0usize;
    for ch in text.chars() {
        if ch.is_ascii_digit() {
            digits += 1;
            if (13..=19).contains(&digits) {
                return true;
            }
        } else if ch == ' ' || ch == '-' {
            continue;
        } else {
            digits = 0;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_passwords_api_keys_and_camera_recordings() {
        assert!(matches!(
            MemoryPrivacyGuard::inspect("Login", "My password is hunter2secret", "manual"),
            GuardVerdict::Blocked { category, .. } if category == "password"
        ));
        assert!(matches!(
            MemoryPrivacyGuard::inspect("Key", "Use sk-1234567890abcdefghij", "manual"),
            GuardVerdict::Blocked { category, .. } if category == "api_key"
        ));
        assert!(matches!(
            MemoryPrivacyGuard::inspect("Frame", "data:image/jpeg;base64,/9j/4AAQ", "manual"),
            GuardVerdict::Blocked { category, .. } if category == "camera_recording"
        ));
        assert!(matches!(
            MemoryPrivacyGuard::inspect("Snapshot", "Desk overview", "camera_recording"),
            GuardVerdict::Blocked { category, .. } if category == "camera_recording"
        ));
    }

    #[test]
    fn allows_safe_preferences_and_project_context() {
        assert_eq!(
            MemoryPrivacyGuard::inspect(
                "Response style",
                "Prefer concise bullet points and Rust code examples.",
                "manual"
            ),
            GuardVerdict::Allowed
        );
    }
}
