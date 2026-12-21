use serde::{Deserialize, Serialize};

pub const DEFAULT_MAX_PARALLEL_TASKS: u8 = 2;
pub const MIN_PARALLEL_TASKS: u8 = 1;
pub const MAX_PARALLEL_TASKS: u8 = 6;
pub const DEFAULT_MAX_RETRIES_PER_STEP: u8 = 2;
pub const MAX_RETRIES_PER_STEP: u8 = 5;
pub const DEFAULT_MAX_STEPS_PER_PLAN: u16 = 12;
pub const MAX_STEPS_PER_PLAN: u16 = 30;

pub const KNOWN_SPECIALIST_IDS: &[&str] = &[
    "research",
    "browser",
    "computer_use",
    "vision",
    "coding",
    "file_management",
];

fn default_max_parallel_tasks() -> u8 {
    DEFAULT_MAX_PARALLEL_TASKS
}

fn default_max_retries_per_step() -> u8 {
    DEFAULT_MAX_RETRIES_PER_STEP
}

fn default_max_steps_per_plan() -> u16 {
    DEFAULT_MAX_STEPS_PER_PLAN
}

fn default_true() -> bool {
    true
}

fn default_enabled_specialists() -> Vec<String> {
    KNOWN_SPECIALIST_IDS
        .iter()
        .map(|s| (*s).to_string())
        .collect()
}

/// Persistent preferences for AURA's Autonomous Agent Engine (Phase 7).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentPreferences {
    /// Maximum number of autonomous tasks allowed to execute concurrently (1–6).
    #[serde(default = "default_max_parallel_tasks")]
    pub max_parallel_tasks: u8,
    /// Maximum retry attempts per failed recoverable step (0–5).
    #[serde(default = "default_max_retries_per_step")]
    pub max_retries_per_step: u8,
    /// Hard cap on steps generated per task execution plan (1–30).
    #[serde(default = "default_max_steps_per_plan")]
    pub max_steps_per_plan: u16,
    /// When true, complex multi-step tasks may invoke enabled specialized agents.
    /// Simple requests always execute directly without spawning specialists.
    #[serde(default = "default_true")]
    pub auto_spawn_specialists: bool,
    /// Allow real-time voice commands (stop, wait, skip, retarget, continue) to
    /// interrupt active autonomous tasks.
    #[serde(default = "default_true")]
    pub allow_voice_interruption: bool,
    /// Opt-in list of enabled optional specialized agent IDs.
    #[serde(default = "default_enabled_specialists")]
    pub enabled_specialists: Vec<String>,
}

impl Default for AgentPreferences {
    fn default() -> Self {
        Self {
            max_parallel_tasks: DEFAULT_MAX_PARALLEL_TASKS,
            max_retries_per_step: DEFAULT_MAX_RETRIES_PER_STEP,
            max_steps_per_plan: DEFAULT_MAX_STEPS_PER_PLAN,
            auto_spawn_specialists: true,
            allow_voice_interruption: true,
            enabled_specialists: default_enabled_specialists(),
        }
    }
}

impl AgentPreferences {
    pub fn is_specialist_enabled(&self, id: &str) -> bool {
        self.auto_spawn_specialists && self.enabled_specialists.iter().any(|s| s == id)
    }

    pub fn validate(&self) -> Result<(), String> {
        if !(MIN_PARALLEL_TASKS..=MAX_PARALLEL_TASKS).contains(&self.max_parallel_tasks) {
            return Err(format!(
                "agents.max_parallel_tasks must be between {MIN_PARALLEL_TASKS} and {MAX_PARALLEL_TASKS}"
            ));
        }
        if self.max_retries_per_step > MAX_RETRIES_PER_STEP {
            return Err(format!(
                "agents.max_retries_per_step must be between 0 and {MAX_RETRIES_PER_STEP}"
            ));
        }
        if !(1..=MAX_STEPS_PER_PLAN).contains(&self.max_steps_per_plan) {
            return Err(format!(
                "agents.max_steps_per_plan must be between 1 and {MAX_STEPS_PER_PLAN}"
            ));
        }
        for spec in &self.enabled_specialists {
            if !KNOWN_SPECIALIST_IDS.contains(&spec.as_str()) {
                return Err(format!("Unknown specialized agent ID: '{spec}'"));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_agent_preferences_are_valid() {
        let prefs = AgentPreferences::default();
        assert!(prefs.validate().is_ok());
        assert_eq!(prefs.max_parallel_tasks, 2);
        assert_eq!(prefs.enabled_specialists.len(), 6);
        assert!(prefs.is_specialist_enabled("research"));
    }

    #[test]
    fn rejects_invalid_agent_bounds_and_unknown_specialists() {
        let mut prefs = AgentPreferences::default();
        prefs.max_parallel_tasks = 0;
        assert!(prefs.validate().is_err());

        prefs = AgentPreferences::default();
        prefs.max_parallel_tasks = 9;
        assert!(prefs.validate().is_err());

        prefs = AgentPreferences::default();
        prefs.max_retries_per_step = 8;
        assert!(prefs.validate().is_err());

        prefs = AgentPreferences::default();
        prefs.max_steps_per_plan = 0;
        assert!(prefs.validate().is_err());

        prefs = AgentPreferences::default();
        prefs.enabled_specialists.push("nonexistent".to_string());
        assert!(prefs.validate().is_err());
    }
}
