use crate::tools::ToolRegistry;
use crate::types::{AgentKind, ExecutionPlan, PlannedStep, StepStatus, TaskComplexity};
use aura_core::AgentPreferences;

const MULTI_STEP_KEYWORDS: &[&str] = &[
    "compare",
    "report",
    "research",
    "find information",
    "summarize",
    "organize",
    "create a folder",
    "create a report",
    "build",
    "audit",
    "refactor",
    "analyze",
    "screenshot",
    "image",
    "photo",
    "open ",
    "browse",
    " and then ",
    " and create ",
    " and compare ",
    " and draft ",
];

/// Decomposes natural-language goals into minimal verified execution plans.
/// Simple prompts deliberately stay in `AgentKind::Direct` without spawning
/// unnecessary specialized agents.
pub struct TaskPlanner;

impl TaskPlanner {
    pub fn classify_complexity(goal: &str) -> TaskComplexity {
        let lower = goal.trim().to_ascii_lowercase();
        let word_count = lower.split_whitespace().count();
        let has_multi_keyword = MULTI_STEP_KEYWORDS.iter().any(|kw| lower.contains(kw));
        let has_compound = lower.contains(',') || lower.contains(" and ");

        if has_multi_keyword || (word_count >= 12 && has_compound) {
            TaskComplexity::MultiStep
        } else {
            TaskComplexity::Simple
        }
    }

    pub fn plan(
        goal: &str,
        prefs: &AgentPreferences,
        _registry: &ToolRegistry,
    ) -> ExecutionPlan {
        let trimmed = goal.trim();
        let lower = trimmed.to_ascii_lowercase();
        let complexity = Self::classify_complexity(trimmed);

        if complexity == TaskComplexity::Simple {
            return ExecutionPlan {
                complexity: TaskComplexity::Simple,
                summary: "Direct single-step execution (no specialized agents spawned).".to_string(),
                specialists_used: Vec::new(),
                steps: vec![PlannedStep {
                    index: 0,
                    title: "Answer directly".to_string(),
                    instruction: trimmed.to_string(),
                    agent: AgentKind::Direct,
                    tool_name: "llm_direct".to_string(),
                    status: StepStatus::Pending,
                    attempts: 0,
                    output: None,
                    error: None,
                    verified: false,
                    verification_note: None,
                    started_at_ms: None,
                    finished_at_ms: None,
                }],
            };
        }

        let pick = |kind: AgentKind| -> AgentKind {
            if prefs.is_specialist_enabled(kind.id()) {
                kind
            } else {
                AgentKind::Direct
            }
        };

        let mut steps: Vec<PlannedStep> = Vec::new();
        fn make_step(
            idx: usize,
            title: &str,
            instruction: String,
            agent: AgentKind,
            tool_name: &str,
        ) -> PlannedStep {
            PlannedStep {
                index: idx,
                title: title.to_string(),
                instruction,
                agent,
                tool_name: tool_name.to_string(),
                status: StepStatus::Pending,
                attempts: 0,
                output: None,
                error: None,
                verified: false,
                verification_note: None,
                started_at_ms: None,
                finished_at_ms: None,
            }
        }
        macro_rules! push_step {
            ($title:expr, $instr:expr, $agent:expr, $tool:expr $(,)?) => {{
                let idx = steps.len();
                steps.push(make_step(idx, $title, $instr, $agent, $tool));
            }};
        }

        let wants_research = lower.contains("research")
            || lower.contains("find information")
            || lower.contains("compare")
            || lower.contains("program");
        let wants_browser =
            lower.contains("http") || lower.contains("website") || lower.contains("browse") || wants_research;
        let wants_vision = lower.contains("image")
            || lower.contains("photo")
            || lower.contains("screenshot")
            || lower.contains("diagram")
            || lower.contains("ocr");
        let wants_coding = lower.contains("code")
            || lower.contains("audit")
            || lower.contains("refactor")
            || lower.contains("bug")
            || lower.contains("patch")
            || lower.contains("src/");
        let wants_desktop =
            lower.contains("open ") || lower.contains("launch ") || lower.contains("click ");
        let wants_files = lower.contains("organize")
            || lower.contains("folder")
            || lower.contains("downloads")
            || lower.contains("pdf")
            || lower.contains("report");

        if wants_vision {
            push_step!(
                "Inspect visual context",
                format!("Analyze visual inputs relevant to: {trimmed}"),
                pick(AgentKind::Vision),
                "vision_analyze",
            );
        }
        if wants_research {
            push_step!(
                "Discover candidate sources",
                format!("Identify authoritative sources and key candidates for: {trimmed}"),
                pick(AgentKind::Research),
                "web_search_extract",
            );
        }
        if wants_browser {
            push_step!(
                "Extract source details",
                format!("Navigate candidate sources and extract comparable facts for: {trimmed}"),
                pick(AgentKind::Browser),
                "browser_navigate",
            );
        }
        if wants_desktop {
            push_step!(
                "Execute desktop action",
                format!("Perform and verify required desktop interaction for: {trimmed}"),
                pick(AgentKind::ComputerUse),
                "desktop_control",
            );
        }
        if wants_coding {
            push_step!(
                "Inspect code & propose changes",
                format!("Analyze code structure, identify issues, and draft fixes for: {trimmed}"),
                pick(AgentKind::Coding),
                "code_reason",
            );
        }
        if lower.contains("compare") {
            push_step!(
                "Synthesize structured comparison",
                format!("Compare extracted findings side-by-side with clear criteria for: {trimmed}"),
                pick(AgentKind::Research),
                "llm_direct",
            );
        }
        if wants_files {
            push_step!(
                "Prepare files / organize output",
                format!("Prepare local folder or file deliverable for: {trimmed}"),
                pick(AgentKind::FileManagement),
                "file_manage",
            );
        }
        if lower.contains("report") || lower.contains("summary") || lower.contains("summarize") {
            push_step!(
                "Compile final report",
                format!("Compile verified findings into a structured Markdown report for: {trimmed}"),
                if wants_files {
                    pick(AgentKind::FileManagement)
                } else {
                    pick(AgentKind::Research)
                },
                "report_compile",
            );
        }

        if steps.is_empty() {
            push_step!(
                "Analyze task objective",
                format!("Break down and resolve objective: {trimmed}"),
                pick(AgentKind::Research),
                "llm_direct",
            );
            push_step!(
                "Synthesize verified answer",
                format!("Deliver structured final response for: {trimmed}"),
                AgentKind::Direct,
                "report_compile",
            );
        }

        let max_steps = (prefs.max_steps_per_plan as usize).max(1);
        steps.truncate(max_steps);

        let mut specialists_used = Vec::new();
        for s in &steps {
            if s.agent.is_specialist() && !specialists_used.contains(&s.agent) {
                specialists_used.push(s.agent);
            }
        }

        let summary = if specialists_used.is_empty() {
            format!("{} step(s) using Direct Assistant (specialists disabled).", steps.len())
        } else {
            format!(
                "{} step(s) coordinating {} specialized agent(s).",
                steps.len(),
                specialists_used.len()
            )
        };

        ExecutionPlan {
            complexity: TaskComplexity::MultiStep,
            summary,
            specialists_used,
            steps,
        }
    }

    /// Updates pending/unstarted steps to follow a new target supplied via
    /// voice interruption while preserving already-verified steps intact.
    pub fn retarget_remaining_steps(plan: &mut ExecutionPlan, new_target: &str) {
        for step in &mut plan.steps {
            if matches!(step.status, StepStatus::Pending | StepStatus::Retrying) {
                step.instruction = format!(
                    "{} [Updated target: {new_target}]",
                    step.title
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn simple_request_uses_direct_mode_with_zero_specialists() {
        let prefs = AgentPreferences::default();
        let reg = ToolRegistry::default_registry();
        let plan = TaskPlanner::plan("What is the boiling point of water?", &prefs, &reg);
        assert_eq!(plan.complexity, TaskComplexity::Simple);
        assert!(plan.specialists_used.is_empty());
        assert_eq!(plan.steps.len(), 1);
        assert_eq!(plan.steps[0].agent, AgentKind::Direct);
    }

    #[test]
    fn aerospace_comparison_decomposes_into_multi_step_specialist_plan() {
        let prefs = AgentPreferences::default();
        let reg = ToolRegistry::default_registry();
        let plan = TaskPlanner::plan(
            "Find information about five aerospace engineering programs, compare them, and create a report.",
            &prefs,
            &reg,
        );
        assert_eq!(plan.complexity, TaskComplexity::MultiStep);
        assert!(plan.steps.len() >= 4);
        assert!(plan.specialists_used.contains(&AgentKind::Research));
        assert!(plan.specialists_used.contains(&AgentKind::Browser));
        assert!(plan.specialists_used.contains(&AgentKind::FileManagement));
    }
}
