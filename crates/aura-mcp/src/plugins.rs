use crate::security::validate_tool_schema;
use crate::types::{McpError, PluginManifest};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

/// Discovers, validates, and tracks external `aura-plugin.json` manifests
/// without requiring any changes to AURA core.
#[derive(Debug, Default)]
pub struct PluginRegistry {
    manifests: HashMap<String, PluginManifest>,
}

impl PluginRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn validate_manifest(manifest: &PluginManifest) -> Result<(), McpError> {
        if manifest.id.trim().is_empty() {
            return Err(McpError::InvalidManifest("Plugin 'id' cannot be empty.".into()));
        }
        if !manifest
            .id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(McpError::InvalidManifest(
                "Plugin 'id' may only contain ASCII letters, digits, '-' and '_'.".into(),
            ));
        }
        if manifest.name.trim().is_empty() {
            return Err(McpError::InvalidManifest("Plugin 'name' cannot be empty.".into()));
        }
        if manifest.version.trim().is_empty() {
            return Err(McpError::InvalidManifest("Plugin 'version' cannot be empty.".into()));
        }
        if manifest.entry_command.trim().is_empty() {
            return Err(McpError::InvalidManifest(
                "Plugin 'entry_command' cannot be empty.".into(),
            ));
        }
        for tool in &manifest.tools {
            if tool.name.trim().is_empty() {
                return Err(McpError::InvalidManifest("Plugin tool name cannot be empty.".into()));
            }
            validate_tool_schema(&tool.input_schema)?;
        }
        Ok(())
    }

    pub fn install_manifest(&mut self, manifest: PluginManifest) -> Result<PluginManifest, McpError> {
        Self::validate_manifest(&manifest)?;
        self.manifests.insert(manifest.id.clone(), manifest.clone());
        Ok(manifest)
    }

    pub fn discover_from_dir(&mut self, dir: &Path) -> usize {
        let Ok(entries) = fs::read_dir(dir) else {
            return 0;
        };
        let mut loaded = 0usize;
        for entry in entries.flatten() {
            let manifest_path = entry.path().join("aura-plugin.json");
            if !manifest_path.is_file() {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&manifest_path) else {
                continue;
            };
            let Ok(parsed) = serde_json::from_str::<PluginManifest>(&raw) else {
                continue;
            };
            if self.install_manifest(parsed).is_ok() {
                loaded += 1;
            }
        }
        loaded
    }

    pub fn get(&self, id: &str) -> Option<&PluginManifest> {
        self.manifests.get(id)
    }

    pub fn list(&self) -> Vec<PluginManifest> {
        let mut out: Vec<PluginManifest> = self.manifests.values().cloned().collect();
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out
    }
}
