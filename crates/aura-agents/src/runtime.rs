use crate::tools::ToolRegistry;
use crate::types::{AgentKind, AgentSpecialistInfo, PlannedStep};
use async_trait::async_trait;
use aura_automation::drivers::filesystem::search_files;
use aura_core::{AgentPreferences, AuraSettings, ModelCategory};
use aura_providers::{ChatMessage, InferenceRequest, MessageRole, ModelHub};
use aura_vision::{VisionAnalyzeRequest, VisionEngine, VisionTaskKind};
use std::collections::HashMap;
use std::sync::Arc;
use tokio_util::sync::CancellationToken;

/// Returns catalog metadata for all 6 optional specialized agents.
pub fn specialist_profiles(
    prefs: &AgentPreferences,
    registry: &ToolRegistry,
    active_counts: &HashMap<AgentKind, usize>,
) -> Vec<AgentSpecialistInfo> {
    let defs = [
        (
            AgentKind::Research,
            "Gathers facts, compares options, and synthesizes structured reports.",
            "reasoning",
        ),
        (
            AgentKind::Browser,
            "Navigates public websites and extracts structured page content via Playwright.",
            "general_text",
        ),
        (
            AgentKind::ComputerUse,
            "Executes verified native desktop actions within AURA's safety approval gates.",
            "general_text",
        ),
        (
            AgentKind::Vision,
            "Interprets screenshots, camera frames, diagrams, and documents.",
            "vision",
        ),
        (
            AgentKind::Coding,
            "Reviews code, diagnoses bugs, plans edits, and drafts patches.",
            "reasoning",
        ),
        (
            AgentKind::FileManagement,
            "Searches folders, organizes files, and prepares report outputs locally.",
            "general_text",
        ),
    ];

    defs.into_iter()
        .map(|(kind, desc, cat)| AgentSpecialistInfo {
            id: kind.id().to_string(),
            kind,
            name: kind.label().to_string(),
            description: desc.to_string(),
            model_category: cat.to_string(),
            tools: registry.select_tools_for_agent(kind),
            enabled: prefs.is_specialist_enabled(kind.id()),
            active_tasks: active_counts.get(&kind).copied().unwrap_or(0),
        })
        .collect()
}

#[async_trait]
pub trait StepExecutor: Send + Sync {
    async fn execute_step(
        &self,
        step: &PlannedStep,
        context_summary: &str,
        settings: &AuraSettings,
        cancel: CancellationToken,
    ) -> Result<String, String>;
}

/// Real backing runtime invoking `ModelHub`, `VisionEngine`, and filesystem helpers.
pub struct AgentRuntime {
    model_hub: Arc<ModelHub>,
    vision: Arc<VisionEngine>,
}

impl AgentRuntime {
    pub fn new(model_hub: Arc<ModelHub>, vision: Arc<VisionEngine>) -> Self {
        Self { model_hub, vision }
    }
}

#[async_trait]
impl StepExecutor for AgentRuntime {
    async fn execute_step(
        &self,
        step: &PlannedStep,
        context_summary: &str,
        settings: &AuraSettings,
        cancel: CancellationToken,
    ) -> Result<String, String> {
        if cancel.is_cancelled() {
            return Err("Cancelled by user.".to_string());
        }

        match step.tool_name.as_str() {
            "vision_analyze" => {
                let req = VisionAnalyzeRequest {
                    request_id: format!("agent-vis-{}", step.index),
                    task_kind: VisionTaskKind::SceneUnderstanding,
                    prompt: step.instruction.clone(),
                    provider_id: None,
                    model: None,
                    images: Vec::new(),
                    include_live_frame: true,
                    stream: Some(false),
                };
                let resp = tokio::select! {
                    _ = cancel.cancelled() => return Err("Cancelled by user.".to_string()),
                    res = self.vision.analyze(settings, &req, None) => res.map_err(|e| e.to_string())?,
                };
                Ok(resp.text)
            }
            "file_manage" => {
                // Safe non-destructive search inspection by default; report writing requires explicit approval.
                let found = search_files("~/Documents", "", 15).map_err(|e| e.to_string())?;
                Ok(format!(
                    "Inspected local Documents workspace ({} item(s) visible). Ready to save approved deliverable.",
                    found.len()
                ))
            }
            _ => {
                let category = match step.agent {
                    AgentKind::Research | AgentKind::Coding => ModelCategory::Reasoning,
                    AgentKind::Vision => ModelCategory::Vision,
                    _ => ModelCategory::GeneralText,
                };
                let sys = format!(
                    "You are AURA's {}. Produce concise, factual, verifiable output for the current step.",
                    step.agent.label()
                );
                let user = if context_summary.is_empty() {
                    step.instruction.clone()
                } else {
                    format!(
                        "{}\n\nPrior verified context:\n{context_summary}",
                        step.instruction
                    )
                };
                let req = InferenceRequest {
                    request_id: format!("agent-step-{}", step.index),
                    category,
                    provider_id: None,
                    model: None,
                    messages: vec![
                        ChatMessage {
                            role: MessageRole::System,
                            content: sys,
                            images: Vec::new(),
                        },
                        ChatMessage {
                            role: MessageRole::User,
                            content: user,
                            images: Vec::new(),
                        },
                    ],
                    stream: Some(false),
                    temperature: None,
                    max_tokens: None,
                };
                let resp = tokio::select! {
                    _ = cancel.cancelled() => return Err("Cancelled by user.".to_string()),
                    res = self.model_hub.execute_completion(settings, &req, None) => res.map_err(|e| e.to_string())?,
                };
                Ok(resp.text)
            }
        }
    }
}
