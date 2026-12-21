use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ShortcutError {
    #[error("Shortcut cannot be empty.")]
    Empty,
    #[error("Shortcut must include at least one modifier (e.g. Alt, Shift, CommandOrControl).")]
    MissingModifier,
    #[error("Shortcut must end with a single non-modifier trigger key.")]
    MissingKey,
    #[error("Unknown or unsupported modifier token: {0}")]
    InvalidModifier(String),
    #[error("Global shortcuts for Toggle Orb and Toggle Studio must be distinct.")]
    DuplicateBinding,
}

fn canonical_modifier(token: &str) -> Option<&'static str> {
    match token.trim().to_ascii_lowercase().as_str() {
        "cmdorctrl" | "commandorcontrol" | "ctrl_or_cmd" => Some("CommandOrControl"),
        "cmd" | "command" | "super" | "meta" => Some("Super"),
        "ctrl" | "control" => Some("Control"),
        "alt" | "option" => Some("Alt"),
        "shift" => Some("Shift"),
        _ => None,
    }
}

fn canonical_key(token: &str) -> Option<String> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    let named = match lower.as_str() {
        "space" => Some("Space"),
        "enter" | "return" => Some("Enter"),
        "esc" | "escape" => Some("Escape"),
        "tab" => Some("Tab"),
        "backspace" => Some("Backspace"),
        "up" | "arrowup" => Some("ArrowUp"),
        "down" | "arrowdown" => Some("ArrowDown"),
        "left" | "arrowleft" => Some("ArrowLeft"),
        "right" | "arrowright" => Some("ArrowRight"),
        "slash" => Some("Slash"),
        "comma" => Some("Comma"),
        "period" => Some("Period"),
        _ => None,
    };
    if let Some(n) = named {
        return Some(n.to_string());
    }
    if trimmed.len() == 1 && trimmed.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Some(trimmed.to_ascii_uppercase());
    }
    if let Some(rest) = lower.strip_prefix('f') {
        if let Ok(num) = rest.parse::<u8>() {
            if (1..=24).contains(&num) {
                return Some(format!("F{num}"));
            }
        }
    }
    None
}

/// Validates and normalizes a Tauri global shortcut accelerator string.
pub fn validate_shortcut(expr: &str) -> Result<String, ShortcutError> {
    let trimmed = expr.trim();
    if trimmed.is_empty() {
        return Err(ShortcutError::Empty);
    }

    let parts: Vec<&str> = trimmed.split('+').map(str::trim).filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return Err(ShortcutError::Empty);
    }
    if parts.len() == 1 {
        return if canonical_modifier(parts[0]).is_some() {
            Err(ShortcutError::MissingKey)
        } else {
            Err(ShortcutError::MissingModifier)
        };
    }

    let mut modifiers: Vec<&'static str> = Vec::new();
    for m in &parts[..parts.len() - 1] {
        let Some(canon) = canonical_modifier(m) else {
            return Err(ShortcutError::InvalidModifier((*m).to_string()));
        };
        if !modifiers.contains(&canon) {
            modifiers.push(canon);
        }
    }

    let raw_key = parts[parts.len() - 1];
    if canonical_modifier(raw_key).is_some() {
        return Err(ShortcutError::MissingKey);
    }
    let key = canonical_key(raw_key).ok_or(ShortcutError::MissingKey)?;

    let mut normalized = modifiers.into_iter().map(str::to_string).collect::<Vec<_>>();
    normalized.push(key);
    Ok(normalized.join("+"))
}

/// Validates both global shortcuts and prevents identical bindings.
pub fn validate_shortcut_pair(
    toggle_orb: &str,
    toggle_main: &str,
) -> Result<(String, String), ShortcutError> {
    let orb = validate_shortcut(toggle_orb)?;
    let main = validate_shortcut(toggle_main)?;
    if orb.eq_ignore_ascii_case(&main) {
        return Err(ShortcutError::DuplicateBinding);
    }
    Ok((orb, main))
}

/// Validates an arbitrary slice of `(id, raw_expr)` shortcut bindings and rejects
/// case-insensitive duplicates across the entire set.
pub fn validate_shortcut_bindings(
    bindings: &[(&str, &str)],
) -> Result<Vec<(String, String)>, ShortcutError> {
    let mut seen: Vec<String> = Vec::with_capacity(bindings.len());
    let mut normalized = Vec::with_capacity(bindings.len());
    for (id, raw) in bindings {
        let norm = validate_shortcut(raw)?;
        if seen.iter().any(|prev| prev.eq_ignore_ascii_case(&norm)) {
            return Err(ShortcutError::DuplicateBinding);
        }
        seen.push(norm.clone());
        normalized.push(((*id).to_string(), norm));
    }
    Ok(normalized)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NormalizedShortcutPair {
    pub toggle_orb: String,
    pub toggle_main: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_valid_shortcuts() {
        assert_eq!(validate_shortcut("option+space").unwrap(), "Alt+Space");
        assert_eq!(
            validate_shortcut("CommandOrControl+shift+a").unwrap(),
            "CommandOrControl+Shift+A"
        );
        assert_eq!(validate_shortcut("ctrl+alt+f12").unwrap(), "Control+Alt+F12");
    }

    #[test]
    fn rejects_invalid_or_incomplete_shortcuts() {
        assert_eq!(validate_shortcut(""), Err(ShortcutError::Empty));
        assert_eq!(validate_shortcut("Space"), Err(ShortcutError::MissingModifier));
        assert_eq!(validate_shortcut("Alt+Shift"), Err(ShortcutError::MissingKey));
        assert_eq!(
            validate_shortcut("Hyper+A"),
            Err(ShortcutError::InvalidModifier("Hyper".to_string()))
        );
    }

    #[test]
    fn rejects_duplicate_pairs() {
        assert_eq!(
            validate_shortcut_pair("Alt+Space", "option+space"),
            Err(ShortcutError::DuplicateBinding)
        );
    }

    #[test]
    fn validates_multi_shortcut_sets_and_rejects_collisions() {
        let ok = validate_shortcut_bindings(&[
            ("toggle_orb", "Alt+Space"),
            ("toggle_main", "CommandOrControl+Shift+A"),
            ("quick_voice", "option+shift+v"),
            ("quick_screenshot", "Alt+Shift+S"),
            ("toggle_mic", "Alt+Shift+M"),
        ])
        .unwrap();
        assert_eq!(ok.len(), 5);
        assert_eq!(ok[2].1, "Alt+Shift+V");

        assert_eq!(
            validate_shortcut_bindings(&[
                ("toggle_orb", "Alt+Space"),
                ("quick_voice", "Alt+Shift+V"),
                ("toggle_mic", "option+shift+v"),
            ]),
            Err(ShortcutError::DuplicateBinding)
        );
    }
}
