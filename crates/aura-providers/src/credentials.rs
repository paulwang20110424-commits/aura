use std::collections::HashMap;
use std::sync::Mutex;
use thiserror::Error;

pub const KEYRING_SERVICE: &str = "dev.aura-assistant.desktop";

#[derive(Debug, Error)]
pub enum CredentialError {
    #[error("Native credential store error: {0}")]
    Backend(String),
}

/// Returns a safe non-sensitive display mask for an API key (e.g. `••••7a9f`).
/// Never reveals the key prefix or full value.
pub fn mask_api_key(key: &str) -> String {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.chars().count() <= 4 {
        return "••••".to_string();
    }
    let tail: String = trimmed
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("••••{tail}")
}

/// Abstraction over OS secure credential storage (macOS Keychain, Windows
/// Credential Manager, Linux Secret Service).
pub trait CredentialStore: Send + Sync {
    fn backend_name(&self) -> &'static str;
    fn set_api_key(&self, provider_id: &str, secret: &str) -> Result<(), CredentialError>;
    fn get_api_key(&self, provider_id: &str) -> Result<Option<String>, CredentialError>;
    fn delete_api_key(&self, provider_id: &str) -> Result<(), CredentialError>;
    fn has_api_key(&self, provider_id: &str) -> bool {
        self.get_api_key(provider_id)
            .ok()
            .flatten()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
    }
    fn api_key_hint(&self, provider_id: &str) -> Option<String> {
        self.get_api_key(provider_id)
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .map(|s| mask_api_key(&s))
    }
}

/// Production secure credential store backed by native OS Keychain / Credential Manager.
#[derive(Debug, Default)]
pub struct KeyringCredentialStore;

impl KeyringCredentialStore {
    fn account_name(provider_id: &str) -> String {
        format!("provider:{provider_id}:api_key")
    }

    fn entry(provider_id: &str) -> Result<keyring::Entry, CredentialError> {
        keyring::Entry::new(KEYRING_SERVICE, &Self::account_name(provider_id))
            .map_err(|err| CredentialError::Backend(err.to_string()))
    }
}

impl CredentialStore for KeyringCredentialStore {
    fn backend_name(&self) -> &'static str {
        if cfg!(target_os = "macos") {
            "macOS Keychain"
        } else if cfg!(target_os = "windows") {
            "Windows Credential Manager"
        } else if cfg!(target_os = "linux") {
            "Linux Secret Service"
        } else {
            "OS Keyring"
        }
    }

    fn set_api_key(&self, provider_id: &str, secret: &str) -> Result<(), CredentialError> {
        let entry = Self::entry(provider_id)?;
        entry
            .set_password(secret.trim())
            .map_err(|err| CredentialError::Backend(err.to_string()))
    }

    fn get_api_key(&self, provider_id: &str) -> Result<Option<String>, CredentialError> {
        let entry = Self::entry(provider_id)?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(CredentialError::Backend(err.to_string())),
        }
    }

    fn delete_api_key(&self, provider_id: &str) -> Result<(), CredentialError> {
        let entry = Self::entry(provider_id)?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(CredentialError::Backend(err.to_string())),
        }
    }
}

/// Ephemeral in-memory credential store for unit tests.
#[derive(Debug, Default)]
pub struct MemoryCredentialStore {
    secrets: Mutex<HashMap<String, String>>,
}

impl CredentialStore for MemoryCredentialStore {
    fn backend_name(&self) -> &'static str {
        "In-Memory Test Store"
    }

    fn set_api_key(&self, provider_id: &str, secret: &str) -> Result<(), CredentialError> {
        self.secrets
            .lock()
            .expect("memory credential mutex")
            .insert(provider_id.to_string(), secret.trim().to_string());
        Ok(())
    }

    fn get_api_key(&self, provider_id: &str) -> Result<Option<String>, CredentialError> {
        Ok(self
            .secrets
            .lock()
            .expect("memory credential mutex")
            .get(provider_id)
            .cloned())
    }

    fn delete_api_key(&self, provider_id: &str) -> Result<(), CredentialError> {
        self.secrets
            .lock()
            .expect("memory credential mutex")
            .remove(provider_id);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_api_keys_safely() {
        assert_eq!(mask_api_key("sk-proj-1234567890abcd"), "••••abcd");
        assert_eq!(mask_api_key("abc"), "••••");
        assert_eq!(mask_api_key(""), "");
    }

    #[test]
    fn memory_store_round_trip() {
        let store = MemoryCredentialStore::default();
        assert!(!store.has_api_key("openai"));
        store.set_api_key("openai", "sk-secret-9988").unwrap();
        assert!(store.has_api_key("openai"));
        assert_eq!(store.api_key_hint("openai").as_deref(), Some("••••9988"));
        store.delete_api_key("openai").unwrap();
        assert!(!store.has_api_key("openai"));
    }
}
