use crate::types::{now_unix_ms, TaskCheckpoint};
use std::collections::HashMap;

/// Maintains bounded working memory, step outputs, target overrides, and
/// state-recovery checkpoints for each autonomous task.
#[derive(Debug, Default)]
pub struct ContextManager {
    artifacts: HashMap<String, HashMap<String, String>>,
    step_outputs: HashMap<String, Vec<(usize, String)>>,
    targets: HashMap<String, String>,
    checkpoints: HashMap<String, Vec<TaskCheckpoint>>,
}

impl ContextManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record_step_output(&mut self, task_id: &str, step_index: usize, output: String) {
        let clipped: String = output.chars().take(4_000).collect();
        self.step_outputs
            .entry(task_id.to_string())
            .or_default()
            .push((step_index, clipped.clone()));
        self.artifacts
            .entry(task_id.to_string())
            .or_default()
            .insert(format!("step_{step_index}"), clipped);
    }

    pub fn set_target_override(&mut self, task_id: &str, new_target: String) {
        self.targets.insert(task_id.to_string(), new_target);
    }

    pub fn target_override(&self, task_id: &str) -> Option<&str> {
        self.targets.get(task_id).map(String::as_str)
    }

    pub fn build_context_summary(&self, task_id: &str) -> String {
        let mut lines = Vec::new();
        if let Some(target) = self.targets.get(task_id) {
            lines.push(format!("Updated target override: {target}"));
        }
        if let Some(outputs) = self.step_outputs.get(task_id) {
            for (idx, text) in outputs.iter().rev().take(4).rev() {
                let snippet: String = text.chars().take(500).collect();
                lines.push(format!("Step {} result: {snippet}", idx + 1));
            }
        }
        lines.join("\n")
    }

    pub fn create_checkpoint(&mut self, task_id: &str, next_step_index: usize) -> TaskCheckpoint {
        let cp = TaskCheckpoint {
            task_id: task_id.to_string(),
            next_step_index,
            target_override: self.targets.get(task_id).cloned(),
            artifacts: self.artifacts.get(task_id).cloned().unwrap_or_default(),
            saved_at_ms: now_unix_ms(),
        };
        self.checkpoints
            .entry(task_id.to_string())
            .or_default()
            .push(cp.clone());
        cp
    }

    pub fn latest_checkpoint(&self, task_id: &str) -> Option<TaskCheckpoint> {
        self.checkpoints.get(task_id).and_then(|v| v.last().cloned())
    }

    pub fn all_outputs(&self, task_id: &str) -> Vec<String> {
        self.step_outputs
            .get(task_id)
            .map(|v| v.iter().map(|(_, s)| s.clone()).collect())
            .unwrap_or_default()
    }
}
