use crate::types::DesktopAction;

/// Deterministic planner translating common desktop commands and compound
/// `"Open <app> and <task>"` instructions into verified action sequences.
pub fn plan_desktop_command(goal: &str) -> Vec<DesktopAction> {
    let trimmed = goal.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }

    // Compound command: "Open <app> and <follow-up task>"
    if let Some(rest) = strip_prefix_ci(trimmed, "open ") {
        if let Some((app_part, task_part)) = split_once_ci(rest, " and ") {
            let app_clean = app_part.trim();
            let task_clean = task_part.trim();
            if !app_clean.is_empty() && !task_clean.is_empty() {
                let mut actions = vec![DesktopAction::LaunchApp {
                    app_name: app_clean.to_string(),
                }];
                actions.extend(plan_single_command(task_clean));
                return actions;
            }
        }
    }

    plan_single_command(trimmed)
}

fn plan_single_command(trimmed: &str) -> Vec<DesktopAction> {
    let lower = trimmed.to_ascii_lowercase();

    // Screenshots
    if lower.contains("screenshot") || lower.contains("screen capture") {
        return vec![DesktopAction::TakeScreenshot];
    }

    // Folder creation
    if let Some(rest) = strip_prefix_ci(trimmed, "create a new folder ")
        .or_else(|| strip_prefix_ci(trimmed, "create folder "))
        .or_else(|| strip_prefix_ci(trimmed, "new folder "))
        .or_else(|| strip_prefix_ci(trimmed, "mkdir "))
    {
        let folder = clean_quotes(rest);
        let path = if folder.contains('/') || folder.contains('\\') || folder.starts_with('~') {
            folder
        } else {
            format!("~/Desktop/{folder}")
        };
        return vec![DesktopAction::CreateFolder { path }];
    }
    if lower == "create a new folder" || lower == "create folder" {
        return vec![DesktopAction::CreateFolder {
            path: "~/Desktop/AURA Folder".to_string(),
        }];
    }

    // Organize downloads / folder
    if lower.contains("organize") && lower.contains("download") {
        return vec![
            DesktopAction::OrganizeFolder {
                path: "~/Downloads".to_string(),
                dry_run: true,
            },
            DesktopAction::OrganizeFolder {
                path: "~/Downloads".to_string(),
                dry_run: false,
            },
        ];
    }

    // File search
    if let Some(rest) = strip_prefix_ci(trimmed, "find a specific document ")
        .or_else(|| strip_prefix_ci(trimmed, "search for a file "))
        .or_else(|| strip_prefix_ci(trimmed, "search for file "))
        .or_else(|| strip_prefix_ci(trimmed, "find document "))
        .or_else(|| strip_prefix_ci(trimmed, "find file "))
        .or_else(|| strip_prefix_ci(trimmed, "find "))
    {
        let query = clean_quotes(rest);
        return vec![DesktopAction::SearchFiles {
            root: "~/Documents".to_string(),
            query,
            max_results: 25,
        }];
    }
    if lower.contains("find a specific document") || lower.contains("search for a file") {
        return vec![DesktopAction::SearchFiles {
            root: "~/Documents".to_string(),
            query: String::new(),
            max_results: 25,
        }];
    }

    // Explicit high-risk intents
    if let Some(rest) = strip_prefix_ci(trimmed, "delete ") {
        return vec![DesktopAction::DeletePath {
            path: clean_quotes(rest),
        }];
    }
    if let Some(rest) = strip_prefix_ci(trimmed, "send message ") {
        return vec![DesktopAction::SendMessage {
            app_name: "Messages".to_string(),
            recipient: "Unspecified recipient".to_string(),
            body: rest.trim().to_string(),
        }];
    }
    if lower.contains("sudo ") || strip_prefix_ci(trimmed, "run privileged ").is_some() {
        return vec![DesktopAction::RunPrivilegedCommand {
            command: trimmed.to_string(),
            args: Vec::new(),
        }];
    }

    // Browser search / URL navigation
    if let Some(rest) = strip_prefix_ci(trimmed, "search the web for ")
        .or_else(|| strip_prefix_ci(trimmed, "search web for "))
        .or_else(|| strip_prefix_ci(trimmed, "google "))
        .or_else(|| strip_prefix_ci(trimmed, "search "))
    {
        return vec![DesktopAction::BrowserSearch {
            query: clean_quotes(rest),
            engine: Some("duckduckgo".to_string()),
        }];
    }
    if lower.starts_with("https://") || lower.starts_with("http://") {
        return vec![DesktopAction::BrowserOpen {
            url: trimmed.to_string(),
        }];
    }

    // Open well-known folders or apps
    if let Some(rest) = strip_prefix_ci(trimmed, "open ") {
        let target = clean_quotes(rest);
        let t_low = target.to_ascii_lowercase();
        if t_low.contains("project folder")
            || t_low == "downloads"
            || t_low == "my downloads"
            || t_low == "documents"
            || t_low == "my documents"
            || t_low == "desktop"
            || target.starts_with('~')
            || target.starts_with('/')
        {
            return vec![DesktopAction::OpenPath { path: target }];
        }
        if t_low.starts_with("https://") || t_low.starts_with("http://") {
            return vec![DesktopAction::BrowserOpen { url: target }];
        }
        return vec![
            DesktopAction::LaunchApp { app_name: target },
            DesktopAction::ListWindows,
        ];
    }

    // Detect open windows / fallback observation
    if lower.contains("list windows") || lower.contains("open windows") {
        return vec![DesktopAction::ListWindows];
    }

    vec![
        DesktopAction::ListWindows,
        DesktopAction::TakeScreenshot,
    ]
}

fn strip_prefix_ci<'a>(input: &'a str, prefix: &str) -> Option<&'a str> {
    if input.len() >= prefix.len()
        && input.is_char_boundary(prefix.len())
        && input[..prefix.len()].eq_ignore_ascii_case(prefix)
    {
        Some(&input[prefix.len()..])
    } else {
        None
    }
}

fn split_once_ci<'a>(input: &'a str, needle: &str) -> Option<(&'a str, &'a str)> {
    let lower = input.to_ascii_lowercase();
    let idx = lower.find(&needle.to_ascii_lowercase())?;
    Some((&input[..idx], &input[idx + needle.len()..]))
}

fn clean_quotes(s: &str) -> String {
    s.trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim_end_matches('.')
        .trim()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_all_canonical_desktop_commands() {
        assert!(matches!(
            plan_desktop_command("Open Chrome").first(),
            Some(DesktopAction::LaunchApp { app_name }) if app_name == "Chrome"
        ));
        assert!(matches!(
            plan_desktop_command("Open Logic Pro").first(),
            Some(DesktopAction::LaunchApp { app_name }) if app_name == "Logic Pro"
        ));
        assert!(matches!(
            plan_desktop_command("Open my project folder").first(),
            Some(DesktopAction::OpenPath { .. })
        ));
        assert!(matches!(
            plan_desktop_command("Organize my downloads").first(),
            Some(DesktopAction::OrganizeFolder { dry_run: true, .. })
        ));
        assert!(matches!(
            plan_desktop_command("Create a new folder Reports").first(),
            Some(DesktopAction::CreateFolder { path }) if path.ends_with("Reports")
        ));
        assert!(matches!(
            plan_desktop_command("Take a screenshot").first(),
            Some(DesktopAction::TakeScreenshot)
        ));
        assert!(matches!(
            plan_desktop_command("Find a specific document invoice.pdf").first(),
            Some(DesktopAction::SearchFiles { query, .. }) if query == "invoice.pdf"
        ));
    }

    #[test]
    fn plans_compound_open_and_task() {
        let plan = plan_desktop_command("Open Chrome and search the web for Tauri 2 docs");
        assert_eq!(plan.len(), 2);
        assert!(matches!(plan[0], DesktopAction::LaunchApp { .. }));
        assert!(matches!(plan[1], DesktopAction::BrowserSearch { .. }));
    }
}
