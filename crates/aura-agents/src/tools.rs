use crate::types::{AgentKind, ToolSpec};
use aura_core::SafetyPolicyTier;

/// Central tool registry controlling which tools each specialized agent may
/// invoke and respecting AURA's global `SafetyPolicyTier`.
#[derive(Debug, Clone)]
pub struct ToolRegistry {
    tools: Vec<ToolSpec>,
}

impl Default for ToolRegistry {
    fn default() -> Self {
        Self::default_registry()
    }
}

impl ToolRegistry {
    pub fn default_registry() -> Self {
        Self {
            tools: vec![
                ToolSpec {
                    name: "llm_direct".to_string(),
                    description: "Answer simple queries directly through ModelHub without spawning specialists.".to_string(),
                    allowed_agents: vec![
                        AgentKind::Direct,
                        AgentKind::Research,
                        AgentKind::Coding,
                    ],
                    requires_write_permission: false,
                    category: "reasoning".to_string(),
                },
                ToolSpec {
                    name: "web_search_extract".to_string(),
                    description: "Discover and extract structured facts from public web sources.".to_string(),
                    allowed_agents: vec![AgentKind::Research, AgentKind::Browser],
                    requires_write_permission: false,
                    category: "research".to_string(),
                },
                ToolSpec {
                    name: "browser_navigate".to_string(),
                    description: "Open, scroll, click, and extract web pages via the Playwright browser worker.".to_string(),
                    allowed_agents: vec![AgentKind::Browser, AgentKind::Research],
                    requires_write_permission: false,
                    category: "browser".to_string(),
                },
                ToolSpec {
                    name: "desktop_control".to_string(),
                    description: "Launch apps, inspect windows, and run verified desktop actions.".to_string(),
                    allowed_agents: vec![AgentKind::ComputerUse],
                    requires_write_permission: true,
                    category: "computer_use".to_string(),
                },
                ToolSpec {
                    name: "vision_analyze".to_string(),
                    description: "Inspect screenshots, camera frames, documents, or diagrams via VisionEngine.".to_string(),
                    allowed_agents: vec![AgentKind::Vision],
                    requires_write_permission: false,
                    category: "vision".to_string(),
                },
                ToolSpec {
                    name: "code_reason".to_string(),
                    description: "Plan code edits, review diffs, diagnose bugs, and draft patches.".to_string(),
                    allowed_agents: vec![AgentKind::Coding],
                    requires_write_permission: false,
                    category: "coding".to_string(),
                },
                ToolSpec {
                    name: "file_manage".to_string(),
                    description: "Search, create folders, organize files, and save approved reports locally.".to_string(),
                    allowed_agents: vec![AgentKind::FileManagement],
                    requires_write_permission: true,
                    category: "filesystem".to_string(),
                },
                ToolSpec {
                    name: "report_compile".to_string(),
                    description: "Synthesize step outputs into a structured Markdown comparison or summary report.".to_string(),
                    allowed_agents: vec![
                        AgentKind::Direct,
                        AgentKind::Research,
                        AgentKind::FileManagement,
                        AgentKind::Coding,
                    ],
                    requires_write_permission: false,
                    category: "synthesis".to_string(),
                },
            ],
        }
    }

    pub fn list(&self) -> &[ToolSpec] {
        &self.tools
    }

    pub fn get(&self, name: &str) -> Option<&ToolSpec> {
        self.tools.iter().find(|t| t.name == name)
    }

    pub fn select_tools_for_agent(&self, kind: AgentKind) -> Vec<String> {
        self.tools
            .iter()
            .filter(|t| t.allowed_agents.contains(&kind))
            .map(|t| t.name.clone())
            .collect()
    }

    pub fn is_allowed_under_policy(&self, tool_name: &str, policy: SafetyPolicyTier) -> bool {
        let Some(tool) = self.get(tool_name) else {
            return false;
        };
        if policy == SafetyPolicyTier::ReadOnly && tool.requires_write_permission {
            return false;
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_only_policy_blocks_write_tools() {
        let reg = ToolRegistry::default_registry();
        assert!(reg.is_allowed_under_policy("web_search_extract", SafetyPolicyTier::ReadOnly));
        assert!(!reg.is_allowed_under_policy("file_manage", SafetyPolicyTier::ReadOnly));
        assert!(!reg.is_allowed_under_policy("desktop_control", SafetyPolicyTier::ReadOnly));
        assert!(reg.is_allowed_under_policy("file_manage", SafetyPolicyTier::AskEveryTime));
    }
}
