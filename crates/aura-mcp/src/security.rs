use crate::types::McpError;
use aura_core::PluginPermission;
use serde_json::Value;

const MAX_SCHEMA_BYTES: usize = 65_536;
const MAX_SCHEMA_DEPTH: usize = 12;

const SENSITIVE_NAME_TOKENS: &[&str] = &[
    "delete", "remove", "rm", "destroy", "drop", "write", "overwrite", "send", "email", "message",
    "post", "publish", "purchase", "buy", "pay", "checkout", "shell", "exec", "spawn", "sudo",
    "create_calendar", "book", "cancel_event", "transfer",
];

const SAFE_ENV_KEYS: &[&str] = &["PATH", "HOME", "USERPROFILE", "LANG", "LC_ALL", "TMPDIR", "TEMP"];

/// Validates an untrusted MCP/plugin JSON Schema before exposing the tool.
pub fn validate_tool_schema(schema: &Value) -> Result<(), McpError> {
    let serialized = serde_json::to_string(schema)
        .map_err(|e| McpError::InvalidSchema(format!("Unserializable schema: {e}")))?;
    if serialized.len() > MAX_SCHEMA_BYTES {
        return Err(McpError::InvalidSchema(format!(
            "Schema exceeds {MAX_SCHEMA_BYTES} byte safety limit."
        )));
    }
    check_depth(schema, 0)?;

    let obj = schema
        .as_object()
        .ok_or_else(|| McpError::InvalidSchema("Tool inputSchema must be a JSON object.".into()))?;
    if let Some(t) = obj.get("type") {
        if t.as_str() != Some("object") {
            return Err(McpError::InvalidSchema(
                "Root inputSchema 'type' must be 'object'.".into(),
            ));
        }
    }
    if let Some(props) = obj.get("properties") {
        if !props.is_object() {
            return Err(McpError::InvalidSchema(
                "Schema 'properties' must be a JSON object.".into(),
            ));
        }
    }
    if let Some(req) = obj.get("required") {
        let arr = req
            .as_array()
            .ok_or_else(|| McpError::InvalidSchema("Schema 'required' must be an array.".into()))?;
        for item in arr {
            if !item.is_string() {
                return Err(McpError::InvalidSchema(
                    "All entries in schema 'required' must be strings.".into(),
                ));
            }
        }
    }
    Ok(())
}

fn check_depth(val: &Value, depth: usize) -> Result<(), McpError> {
    if depth > MAX_SCHEMA_DEPTH {
        return Err(McpError::InvalidSchema(format!(
            "Schema nesting exceeds maximum depth of {MAX_SCHEMA_DEPTH}."
        )));
    }
    match val {
        Value::Object(map) => {
            for v in map.values() {
                check_depth(v, depth + 1)?;
            }
        }
        Value::Array(arr) => {
            for v in arr {
                check_depth(v, depth + 1)?;
            }
        }
        _ => {}
    }
    Ok(())
}

/// Validates runtime tool call arguments against the tool's declared JSON Schema.
pub fn validate_tool_arguments(schema: &Value, args: &Value) -> Result<(), McpError> {
    validate_tool_schema(schema)?;
    let arg_obj = args
        .as_object()
        .ok_or_else(|| McpError::InvalidArguments("Tool arguments must be a JSON object.".into()))?;

    let schema_obj = schema.as_object().expect("validated object");
    if let Some(req_arr) = schema_obj.get("required").and_then(Value::as_array) {
        for r in req_arr {
            if let Some(field) = r.as_str() {
                if !arg_obj.contains_key(field) {
                    return Err(McpError::InvalidArguments(format!(
                        "Missing required argument '{field}'."
                    )));
                }
            }
        }
    }

    if let Some(props) = schema_obj.get("properties").and_then(Value::as_object) {
        for (key, value) in arg_obj {
            if let Some(prop_schema) = props.get(key).and_then(Value::as_object) {
                if let Some(expected_type) = prop_schema.get("type").and_then(Value::as_str) {
                    let ok = match expected_type {
                        "string" => value.is_string(),
                        "number" => value.is_number(),
                        "integer" => value.is_i64() || value.is_u64(),
                        "boolean" => value.is_boolean(),
                        "array" => value.is_array(),
                        "object" => value.is_object(),
                        "null" => value.is_null(),
                        _ => true,
                    };
                    if !ok {
                        return Err(McpError::InvalidArguments(format!(
                            "Argument '{key}' must be of type '{expected_type}'."
                        )));
                    }
                }
            }
        }
    }

    Ok(())
}

/// Flags tools whose names, descriptions, or permissions imply destructive,
/// external, or privileged side effects.
pub fn classify_tool_sensitivity(
    name: &str,
    description: &str,
    permissions: &[PluginPermission],
) -> (bool, Option<String>) {
    if let Some(perm) = permissions.iter().find(|p| p.is_sensitive()) {
        return (
            true,
            Some(format!("Declares sensitive permission '{perm:?}'.")),
        );
    }
    let combined = format!("{name} {description}").to_ascii_lowercase();
    for tok in SENSITIVE_NAME_TOKENS {
        if combined.contains(tok) {
            return (
                true,
                Some(format!("Tool appears to perform a sensitive operation ('{tok}').")),
            );
        }
    }
    (false, None)
}

/// Builds a scrubbed child environment so local MCP subprocesses never inherit
/// AURA's API keys, cloud secrets, or unrelated host environment variables.
pub fn scrub_child_env(allowlist: &[String]) -> Vec<(String, String)> {
    let mut env = Vec::new();
    for (k, v) in std::env::vars() {
        let allowed = SAFE_ENV_KEYS.iter().any(|s| s.eq_ignore_ascii_case(&k))
            || allowlist.iter().any(|a| a == &k);
        if allowed {
            env.push((k, v));
        }
    }
    env
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_schemas_and_arguments() {
        let schema = json!({
            "type": "object",
            "properties": {
                "title": { "type": "string" },
                "limit": { "type": "integer" }
            },
            "required": ["title"]
        });
        assert!(validate_tool_schema(&schema).is_ok());
        assert!(validate_tool_arguments(&schema, &json!({ "title": "Standup", "limit": 5 })).is_ok());
        assert!(validate_tool_arguments(&schema, &json!({ "limit": 5 })).is_err());
        assert!(validate_tool_arguments(&schema, &json!({ "title": 42 })).is_err());
        assert!(validate_tool_schema(&json!({ "type": "array" })).is_err());
    }

    #[test]
    fn flags_sensitive_tools_and_permissions() {
        let (s1, _) = classify_tool_sensitivity("list_events", "Read upcoming events", &[]);
        assert!(!s1);
        let (s2, _) = classify_tool_sensitivity("send_email", "Sends message", &[]);
        assert!(s2);
        let (s3, _) = classify_tool_sensitivity("sync", "Syncs data", &[PluginPermission::WriteFiles]);
        assert!(s3);
    }

    #[test]
    fn scrubs_secrets_from_subprocess_env() {
        std::env::set_var("AURA_TEST_SECRET_KEY", "should-not-leak");
        let scrubbed = scrub_child_env(&[]);
        assert!(!scrubbed.iter().any(|(k, _)| k == "AURA_TEST_SECRET_KEY"));
        std::env::remove_var("AURA_TEST_SECRET_KEY");
    }
}
