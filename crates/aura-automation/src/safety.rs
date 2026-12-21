use crate::types::{ActionRiskLevel, DesktopAction, HighRiskCategory};
use aura_core::SafetyPolicyTier;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalDecision {
    ApproveOnce,
    Deny,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RiskClassification {
    pub risk_level: ActionRiskLevel,
    pub category: Option<HighRiskCategory>,
    pub requires_approval: bool,
    pub blocked_by_policy: bool,
    pub reason: String,
}

const PURCHASE_KEYWORDS: &[&str] = &[
    "checkout",
    "purchase",
    "place order",
    "buy now",
    "pay now",
    "confirm payment",
    "complete order",
    "/checkout",
    "/pay",
    "/billing/confirm",
];

const PRIVILEGED_BINARIES: &[&str] = &[
    "sudo", "su", "doas", "pkexec", "runas", "diskutil", "chmod", "chown", "scutil", "defaults",
    "networksetup", "systemctl", "reg", "bcdedit",
];

fn looks_like_purchase(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    PURCHASE_KEYWORDS.iter().any(|kw| lower.contains(kw))
}

fn is_protected_system_path(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower == "/"
        || lower == "/system"
        || lower.starts_with("/system/")
        || lower.starts_with("/library/")
        || lower.starts_with("/usr/")
        || lower.starts_with("/bin/")
        || lower.starts_with("/sbin/")
        || lower.starts_with("/etc/")
        || lower.starts_with("/private/etc/")
        || lower.starts_with("c:\\windows")
        || lower.starts_with("c:\\program files")
}

/// Deterministic safety gate enforcing AURA's non-negotiable approval rules.
///
/// The six high-risk categories (deleting files, sending messages, making
/// purchases, submitting forms, running privileged commands, and modifying
/// important system settings) ALWAYS require explicit user approval under both
/// `AskEveryTime` and `SessionScoped`, and are denied outright under `ReadOnly`.
pub struct SafetyGate;

impl SafetyGate {
    pub fn classify(action: &DesktopAction, policy: SafetyPolicyTier) -> RiskClassification {
        let (risk_level, category, base_reason) = match action {
            DesktopAction::DeletePath { path } => {
                let extra = if is_protected_system_path(path) {
                    " (targets a protected OS path)"
                } else {
                    ""
                };
                (
                    ActionRiskLevel::High,
                    Some(HighRiskCategory::DeleteFiles),
                    format!("Deleting \"{path}\" is destructive and cannot be undone automatically{extra}."),
                )
            }
            DesktopAction::SendMessage { app_name, recipient, .. } => (
                ActionRiskLevel::High,
                Some(HighRiskCategory::SendMessage),
                format!("Sending a message to \"{recipient}\" via {app_name} communicates externally."),
            ),
            DesktopAction::MakePurchase { description, .. } => (
                ActionRiskLevel::High,
                Some(HighRiskCategory::MakePurchase),
                format!("Financial transaction requested: {description}."),
            ),
            DesktopAction::BrowserFillForm { submit_selector: Some(_), .. } => (
                ActionRiskLevel::High,
                Some(HighRiskCategory::SubmitForm),
                "Submitting a web form sends data to an external site and cannot be rolled back.".to_string(),
            ),
            DesktopAction::RunPrivilegedCommand { command, .. } => (
                ActionRiskLevel::High,
                Some(HighRiskCategory::PrivilegedCommand),
                format!("Running privileged command \"{command}\" can alter system state or security."),
            ),
            DesktopAction::ModifySystemSetting { setting, value } => (
                ActionRiskLevel::High,
                Some(HighRiskCategory::ModifySystemSettings),
                format!("Modifying system setting \"{setting}\" to \"{value}\" alters OS configuration."),
            ),
            DesktopAction::BrowserClick { selector, label } => {
                let combined = format!("{} {}", selector, label.as_deref().unwrap_or(""));
                if looks_like_purchase(&combined) {
                    (
                        ActionRiskLevel::High,
                        Some(HighRiskCategory::MakePurchase),
                        "Clicked element appears to initiate or confirm a purchase/checkout.".to_string(),
                    )
                } else {
                    (
                        ActionRiskLevel::Medium,
                        None,
                        "Interacting with a web page element.".to_string(),
                    )
                }
            }
            DesktopAction::BrowserNavigate { url } | DesktopAction::BrowserOpen { url } => {
                if looks_like_purchase(url) {
                    (
                        ActionRiskLevel::High,
                        Some(HighRiskCategory::MakePurchase),
                        "Navigation targets a checkout/payment URL.".to_string(),
                    )
                } else {
                    (
                        ActionRiskLevel::Low,
                        None,
                        "Opening or navigating to a validated web URL.".to_string(),
                    )
                }
            }
            DesktopAction::CreateFolder { path } | DesktopAction::OrganizeFolder { path, dry_run: false } => {
                if is_protected_system_path(path) {
                    (
                        ActionRiskLevel::High,
                        Some(HighRiskCategory::ModifySystemSettings),
                        format!("Modifying protected system location \"{path}\"."),
                    )
                } else {
                    (
                        ActionRiskLevel::Medium,
                        None,
                        "Modifies local user directory layout.".to_string(),
                    )
                }
            }
            DesktopAction::TypeText { text } => {
                let first_tok = text.split_whitespace().next().unwrap_or("").to_ascii_lowercase();
                if PRIVILEGED_BINARIES.contains(&first_tok.as_str()) {
                    (
                        ActionRiskLevel::High,
                        Some(HighRiskCategory::PrivilegedCommand),
                        format!("Text starts with privileged command token \"{first_tok}\"."),
                    )
                } else {
                    (
                        ActionRiskLevel::Medium,
                        None,
                        "Sends keyboard input to the focused application.".to_string(),
                    )
                }
            }
            DesktopAction::ClickPoint { .. }
            | DesktopAction::PressKey { .. }
            | DesktopAction::BrowserType { .. }
            | DesktopAction::BrowserFillForm { submit_selector: None, .. } => (
                ActionRiskLevel::Medium,
                None,
                "Performs direct UI input in an application or browser.".to_string(),
            ),
            DesktopAction::LaunchApp { .. }
            | DesktopAction::FocusApp { .. }
            | DesktopAction::ListWindows
            | DesktopAction::InspectUiTree { .. }
            | DesktopAction::TakeScreenshot
            | DesktopAction::Scroll { .. }
            | DesktopAction::OpenPath { .. }
            | DesktopAction::SearchFiles { .. }
            | DesktopAction::OrganizeFolder { dry_run: true, .. }
            | DesktopAction::BrowserSearch { .. }
            | DesktopAction::BrowserScroll { .. }
            | DesktopAction::BrowserExtract { .. } => (
                ActionRiskLevel::Low,
                None,
                "Non-destructive desktop observation, launch, or navigation action.".to_string(),
            ),
        };

        let is_high_risk = category.is_some() || risk_level == ActionRiskLevel::High;

        let (requires_approval, blocked_by_policy, reason) = match policy {
            SafetyPolicyTier::ReadOnly => match risk_level {
                ActionRiskLevel::Low => (false, false, base_reason),
                ActionRiskLevel::Medium | ActionRiskLevel::High => (
                    false,
                    true,
                    format!("Blocked because safety policy is Read-Only. {base_reason}"),
                ),
            },
            SafetyPolicyTier::AskEveryTime => match risk_level {
                ActionRiskLevel::Low => (false, false, base_reason),
                ActionRiskLevel::Medium | ActionRiskLevel::High => (true, false, base_reason),
            },
            SafetyPolicyTier::SessionScoped => {
                if is_high_risk {
                    // Non-negotiable: high-risk categories ALWAYS ask the user.
                    (true, false, base_reason)
                } else {
                    (false, false, base_reason)
                }
            }
        };

        RiskClassification {
            risk_level,
            category,
            requires_approval,
            blocked_by_policy,
            reason,
        }
    }

    pub fn is_protected_path(path: &Path) -> bool {
        is_protected_system_path(&path.to_string_lossy())
    }
}

/// Global lock-free emergency stop latch paired with a replaceable cancellation token.
pub struct EmergencyStop {
    triggered: AtomicBool,
    token: Mutex<CancellationToken>,
}

impl Default for EmergencyStop {
    fn default() -> Self {
        Self::new()
    }
}

impl EmergencyStop {
    pub fn new() -> Self {
        Self {
            triggered: AtomicBool::new(false),
            token: Mutex::new(CancellationToken::new()),
        }
    }

    pub fn trigger(&self) {
        self.triggered.store(true, Ordering::SeqCst);
        let guard = self.token.lock().expect("emergency stop mutex");
        guard.cancel();
    }

    pub fn reset(&self) {
        let mut guard = self.token.lock().expect("emergency stop mutex");
        self.triggered.store(false, Ordering::SeqCst);
        *guard = CancellationToken::new();
    }

    pub fn is_triggered(&self) -> bool {
        self.triggered.load(Ordering::SeqCst)
    }

    pub fn token(&self) -> CancellationToken {
        self.token.lock().expect("emergency stop mutex").clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_six_high_risk_categories_always_require_approval_even_in_session_scoped() {
        let actions = vec![
            (
                DesktopAction::DeletePath {
                    path: "/Users/demo/Downloads/old.zip".into(),
                },
                HighRiskCategory::DeleteFiles,
            ),
            (
                DesktopAction::SendMessage {
                    app_name: "Messages".into(),
                    recipient: "Alex".into(),
                    body: "Hi".into(),
                },
                HighRiskCategory::SendMessage,
            ),
            (
                DesktopAction::MakePurchase {
                    description: "Headphones".into(),
                    url: Some("https://shop.example/checkout".into()),
                    amount_hint: Some("$99".into()),
                },
                HighRiskCategory::MakePurchase,
            ),
            (
                DesktopAction::BrowserFillForm {
                    url: None,
                    fields: vec![("email".into(), "a@b.com".into())],
                    submit_selector: Some("button[type=submit]".into()),
                },
                HighRiskCategory::SubmitForm,
            ),
            (
                DesktopAction::RunPrivilegedCommand {
                    command: "sudo".into(),
                    args: vec!["true".into()],
                },
                HighRiskCategory::PrivilegedCommand,
            ),
            (
                DesktopAction::ModifySystemSetting {
                    setting: "firewall".into(),
                    value: "off".into(),
                },
                HighRiskCategory::ModifySystemSettings,
            ),
        ];

        for (action, expected_cat) in actions {
            let ask = SafetyGate::classify(&action, SafetyPolicyTier::AskEveryTime);
            assert!(ask.requires_approval);
            assert_eq!(ask.category, Some(expected_cat));

            let scoped = SafetyGate::classify(&action, SafetyPolicyTier::SessionScoped);
            assert!(scoped.requires_approval, "SessionScoped must still require approval for {expected_cat:?}");
            assert_eq!(scoped.category, Some(expected_cat));

            let ro = SafetyGate::classify(&action, SafetyPolicyTier::ReadOnly);
            assert!(ro.blocked_by_policy);
        }
    }

    #[test]
    fn checkout_click_heuristic_escalates_to_make_purchase() {
        let action = DesktopAction::BrowserClick {
            selector: "#pay-now-btn".into(),
            label: Some("Place Order".into()),
        };
        let c = SafetyGate::classify(&action, SafetyPolicyTier::SessionScoped);
        assert_eq!(c.category, Some(HighRiskCategory::MakePurchase));
        assert!(c.requires_approval);
    }

    #[test]
    fn emergency_stop_cancels_token_and_resets_cleanly() {
        let stop = EmergencyStop::new();
        let t1 = stop.token();
        assert!(!stop.is_triggered());
        assert!(!t1.is_cancelled());

        stop.trigger();
        assert!(stop.is_triggered());
        assert!(t1.is_cancelled());

        stop.reset();
        assert!(!stop.is_triggered());
        let t2 = stop.token();
        assert!(!t2.is_cancelled());
    }
}
