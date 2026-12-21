use crate::types::PlannedStep;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerificationOutcome {
    pub passed: bool,
    pub recoverable: bool,
    pub reason: String,
}

/// Validates individual step results and final multi-step deliverables,
/// classifying failures as recoverable (retryable) or fatal.
pub struct ResultVerifier;

impl ResultVerifier {
    pub fn verify_step(step: &PlannedStep, result: &Result<String, String>) -> VerificationOutcome {
        match result {
            Ok(output) => {
                let trimmed = output.trim();
                if trimmed.is_empty() {
                    VerificationOutcome {
                        passed: false,
                        recoverable: true,
                        reason: format!("Step '{}' returned empty output.", step.title),
                    }
                } else {
                    VerificationOutcome {
                        passed: true,
                        recoverable: true,
                        reason: format!(
                            "Verified '{}' ({} chars).",
                            step.title,
                            trimmed.chars().count()
                        ),
                    }
                }
            }
            Err(err) => {
                let lower = err.to_ascii_lowercase();
                let fatal = lower.contains("permission")
                    || lower.contains("blocked by safety")
                    || lower.contains("denied")
                    || lower.contains("unauthorized")
                    || lower.contains("api key");
                VerificationOutcome {
                    passed: false,
                    recoverable: !fatal,
                    reason: err.clone(),
                }
            }
        }
    }

    pub fn verify_final_result(goal: &str, outputs: &[String]) -> VerificationOutcome {
        if outputs.is_empty() {
            return VerificationOutcome {
                passed: false,
                recoverable: true,
                reason: "No verified step outputs were produced.".to_string(),
            };
        }
        let combined_len: usize = outputs.iter().map(|s| s.trim().len()).sum();
        if combined_len == 0 {
            return VerificationOutcome {
                passed: false,
                recoverable: true,
                reason: "Final deliverable content is empty.".to_string(),
            };
        }
        let lower = goal.to_ascii_lowercase();
        if (lower.contains("report") || lower.contains("compare")) && outputs.len() < 2 {
            return VerificationOutcome {
                passed: true,
                recoverable: true,
                reason: "Partial deliverable produced; review step log for skipped steps."
                    .to_string(),
            };
        }
        VerificationOutcome {
            passed: true,
            recoverable: true,
            reason: format!("Final result verified across {} step output(s).", outputs.len()),
        }
    }
}
