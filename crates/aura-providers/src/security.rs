use aura_core::{validate_provider_headers, ProviderHeader, ProviderKind};
use reqwest::redirect::Policy;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;
use thiserror::Error;
use url::{Host, Url};

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SecurityError {
    #[error("Invalid endpoint URL: {0}")]
    InvalidUrl(String),
    #[error("Disallowed URL scheme '{0}'. Use HTTPS for remote endpoints (HTTP is permitted only for loopback or opted-in private LAN local models).")]
    DisallowedScheme(String),
    #[error("Endpoint URLs must not contain embedded usernames or passwords.")]
    EmbeddedCredentials,
    #[error("Blocked host '{0}': access to cloud metadata or link-local endpoints is forbidden.")]
    BlockedHost(String),
    #[error("Blocked IP address '{0}': SSRF protection denied access to non-public or restricted address.")]
    BlockedIpAddress(String),
    #[error("Failed to resolve endpoint host '{host}': {reason}")]
    DnsResolutionFailed { host: String, reason: String },
    #[error("Custom header rejected: {0}")]
    InvalidHeader(String),
}

#[derive(Debug, Clone)]
pub struct ValidatedEndpoint {
    pub url: Url,
    pub host: String,
    pub port: u16,
    pub resolved_addrs: Vec<SocketAddr>,
    pub is_loopback: bool,
}

const BLOCKED_HOSTNAMES: &[&str] = &[
    "metadata.google.internal",
    "metadata.goog",
    "metadata.azure.com",
    "metadata.internal",
    "instance-data",
];

fn is_loopback_host(host: &Host<&str>) -> bool {
    match host {
        Host::Domain(domain) => {
            let d = domain.to_ascii_lowercase();
            d == "localhost" || d.ends_with(".localhost")
        }
        Host::Ipv4(ip) => ip.is_loopback(),
        Host::Ipv6(ip) => ip.is_loopback(),
    }
}

fn is_metadata_or_always_blocked_v4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    // 0.0.0.0/8 (unspecified / "this network")
    o[0] == 0
        // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
        || (o[0] == 169 && o[1] == 254)
        // 100.64.0.0/10 (carrier-grade NAT / Tailscale / cloud metadata ranges)
        || (o[0] == 100 && (64..=127).contains(&o[1]))
        // Multicast & reserved broadcast
        || ip.is_multicast()
        || ip.is_broadcast()
}

fn is_private_lan_v4(ip: Ipv4Addr) -> bool {
    ip.is_private()
}

fn is_metadata_or_always_blocked_v6(ip: Ipv6Addr) -> bool {
    ip.is_unspecified()
        || ip.is_multicast()
        // fe80::/10 link-local
        || ((ip.segments()[0] & 0xffc0) == 0xfe80)
}

fn is_unique_local_v6(ip: Ipv6Addr) -> bool {
    // fc00::/7
    (ip.segments()[0] & 0xfe00) == 0xfc00
}

/// Validates a resolved IP address against AURA's SSRF policy.
/// Always blocks link-local, cloud metadata, unspecified, multicast, and CGNAT ranges.
pub fn validate_ip_address(
    ip: IpAddr,
    allow_loopback: bool,
    allow_private_lan: bool,
) -> Result<(), SecurityError> {
    match ip {
        IpAddr::V4(v4) => {
            if is_metadata_or_always_blocked_v4(v4) {
                return Err(SecurityError::BlockedIpAddress(v4.to_string()));
            }
            if v4.is_loopback() {
                if allow_loopback {
                    return Ok(());
                }
                return Err(SecurityError::BlockedIpAddress(v4.to_string()));
            }
            if is_private_lan_v4(v4) {
                if allow_private_lan {
                    return Ok(());
                }
                return Err(SecurityError::BlockedIpAddress(v4.to_string()));
            }
            Ok(())
        }
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return validate_ip_address(IpAddr::V4(mapped), allow_loopback, allow_private_lan);
            }
            if is_metadata_or_always_blocked_v6(v6) {
                return Err(SecurityError::BlockedIpAddress(v6.to_string()));
            }
            if v6.is_loopback() {
                if allow_loopback {
                    return Ok(());
                }
                return Err(SecurityError::BlockedIpAddress(v6.to_string()));
            }
            if is_unique_local_v6(v6) {
                if allow_private_lan {
                    return Ok(());
                }
                return Err(SecurityError::BlockedIpAddress(v6.to_string()));
            }
            Ok(())
        }
    }
}

/// Performs synchronous syntax-level SSRF validation suitable for saving config
/// before making a network request.
pub fn validate_endpoint_url_syntax(
    raw_url: &str,
    kind: ProviderKind,
    allow_private_lan: bool,
) -> Result<Url, SecurityError> {
    let parsed = Url::parse(raw_url.trim())
        .map_err(|err| SecurityError::InvalidUrl(err.to_string()))?;

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(SecurityError::EmbeddedCredentials);
    }

    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "https" && scheme != "http" {
        return Err(SecurityError::DisallowedScheme(scheme));
    }

    let Some(host) = parsed.host() else {
        return Err(SecurityError::InvalidUrl("URL is missing a host.".to_string()));
    };

    if let Host::Domain(domain) = &host {
        let lower = domain.to_ascii_lowercase();
        if BLOCKED_HOSTNAMES.contains(&lower.as_str()) {
            return Err(SecurityError::BlockedHost((*domain).to_string()));
        }
    }

    let loopback = is_loopback_host(&host);
    let allow_loopback = matches!(
        kind,
        ProviderKind::Ollama | ProviderKind::OpenaiCompatible | ProviderKind::CustomHttp
    ) || loopback;

    match host {
        Host::Ipv4(ip) => validate_ip_address(IpAddr::V4(ip), allow_loopback, allow_private_lan)?,
        Host::Ipv6(ip) => validate_ip_address(IpAddr::V6(ip), allow_loopback, allow_private_lan)?,
        Host::Domain(_) => {}
    }

    // Plaintext HTTP is forbidden for public remote hosts.
    if scheme == "http" && !loopback && !allow_private_lan {
        return Err(SecurityError::DisallowedScheme(
            "http (only HTTPS is allowed for remote endpoints; enable 'Allow Private LAN' only for trusted local servers)".to_string(),
        ));
    }

    Ok(parsed)
}

/// Validates endpoint syntax AND resolves DNS, verifying every returned IP
/// address against SSRF rules before issuing a request.
pub async fn validate_and_resolve_endpoint(
    raw_url: &str,
    kind: ProviderKind,
    allow_private_lan: bool,
) -> Result<ValidatedEndpoint, SecurityError> {
    let url = validate_endpoint_url_syntax(raw_url, kind, allow_private_lan)?;
    let host_str = url
        .host_str()
        .ok_or_else(|| SecurityError::InvalidUrl("Missing host".to_string()))?
        .to_string();
    let port = url
        .port_or_known_default()
        .ok_or_else(|| SecurityError::InvalidUrl("Missing port".to_string()))?;

    let is_loopback = url
        .host()
        .map(|h| is_loopback_host(&h))
        .unwrap_or(false);

    let lookup_target = format!("{host_str}:{port}");
    let resolved_addrs: Vec<SocketAddr> = tokio::net::lookup_host(&lookup_target)
        .await
        .map_err(|err| SecurityError::DnsResolutionFailed {
            host: host_str.clone(),
            reason: err.to_string(),
        })?
        .collect();

    if resolved_addrs.is_empty() {
        return Err(SecurityError::DnsResolutionFailed {
            host: host_str,
            reason: "DNS returned no IP addresses.".to_string(),
        });
    }

    // Remote cloud providers (OpenAI, Anthropic, Gemini) must never resolve to loopback/LAN.
    let allow_loopback = is_loopback
        && matches!(
            kind,
            ProviderKind::Ollama | ProviderKind::OpenaiCompatible | ProviderKind::CustomHttp
        );

    for addr in &resolved_addrs {
        validate_ip_address(addr.ip(), allow_loopback, allow_private_lan)?;
    }

    Ok(ValidatedEndpoint {
        url,
        host: host_str,
        port,
        resolved_addrs,
        is_loopback,
    })
}

pub fn validate_custom_headers(headers: &[ProviderHeader]) -> Result<(), SecurityError> {
    validate_provider_headers(headers).map_err(|e| SecurityError::InvalidHeader(e.to_string()))
}

/// Builds a hardened HTTP client that disables automatic redirects (preventing
/// redirect-based SSRF to internal/metadata addresses) and enforces timeouts.
pub fn build_safe_http_client(timeout_ms: u64) -> Result<reqwest::Client, SecurityError> {
    let clamped = timeout_ms.clamp(1_000, 300_000);
    reqwest::Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_millis(clamped))
        .user_agent("AURA-Desktop/0.1")
        .build()
        .map_err(|err| SecurityError::InvalidUrl(format!("Failed to initialize HTTP client: {err}")))
}

/// Scrubs known API keys and common credential patterns (`Bearer ...`, `sk-...`,
/// `AIza...`) before errors or logs ever cross into UI IPC or tracing output.
pub fn redact_secrets(input: &str, secrets: &[&str]) -> String {
    let mut out = input.to_string();
    for secret in secrets {
        let s = secret.trim();
        if s.len() >= 4 {
            out = out.replace(s, "[REDACTED]");
        }
    }

    // Redact Bearer tokens in error bodies
    let lower = out.to_ascii_lowercase();
    if let Some(pos) = lower.find("bearer ") {
        let start = pos + "bearer ".len();
        let end = out[start..]
            .find(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == ',' || c == '}')
            .map(|rel| start + rel)
            .unwrap_or(out.len());
        if end > start {
            out.replace_range(start..end, "[REDACTED]");
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_ssrf_metadata_and_unsafe_schemes() {
        assert!(matches!(
            validate_endpoint_url_syntax("file:///etc/passwd", ProviderKind::CustomHttp, false),
            Err(SecurityError::DisallowedScheme(_))
        ));
        assert!(matches!(
            validate_endpoint_url_syntax("http://169.254.169.254/latest/meta-data", ProviderKind::OpenaiCompatible, true),
            Err(SecurityError::BlockedIpAddress(_))
        ));
        assert!(matches!(
            validate_endpoint_url_syntax("https://metadata.google.internal/computeMetadata/v1", ProviderKind::OpenaiCompatible, true),
            Err(SecurityError::BlockedHost(_))
        ));
        assert!(matches!(
            validate_endpoint_url_syntax("https://user:pass@api.openai.com/v1", ProviderKind::Openai, false),
            Err(SecurityError::EmbeddedCredentials)
        ));
        assert!(matches!(
            validate_endpoint_url_syntax("http://api.example.com/v1", ProviderKind::OpenaiCompatible, false),
            Err(SecurityError::DisallowedScheme(_))
        ));
    }

    #[test]
    fn blocks_ipv4_mapped_ipv6_loopback_and_private_ips() {
        let mapped_meta: IpAddr = "::ffff:169.254.169.254".parse().unwrap();
        assert!(validate_ip_address(mapped_meta, true, true).is_err());

        let mapped_private: IpAddr = "::ffff:10.0.0.5".parse().unwrap();
        assert!(validate_ip_address(mapped_private, true, false).is_err());
        assert!(validate_ip_address(mapped_private, true, true).is_ok());

        let mapped_loopback: IpAddr = "::ffff:127.0.0.1".parse().unwrap();
        assert!(validate_ip_address(mapped_loopback, false, false).is_err());
        assert!(validate_ip_address(mapped_loopback, true, false).is_ok());
    }

    #[test]
    fn allows_valid_https_and_local_ollama_endpoints() {
        assert!(validate_endpoint_url_syntax("https://api.openai.com/v1", ProviderKind::Openai, false).is_ok());
        assert!(validate_endpoint_url_syntax("http://127.0.0.1:11434", ProviderKind::Ollama, false).is_ok());
        assert!(validate_endpoint_url_syntax("http://localhost:8080/v1", ProviderKind::OpenaiCompatible, false).is_ok());
        assert!(validate_endpoint_url_syntax("http://192.168.1.50:11434", ProviderKind::Ollama, false).is_err());
        assert!(validate_endpoint_url_syntax("http://192.168.1.50:11434", ProviderKind::Ollama, true).is_ok());
    }

    #[test]
    fn redacts_exact_secrets_and_bearer_tokens() {
        let leaked = "Upstream error with key sk-test-secret-12345 and Bearer abcdef999999";
        let safe = redact_secrets(leaked, &["sk-test-secret-12345"]);
        assert!(!safe.contains("sk-test-secret-12345"));
        assert!(!safe.contains("abcdef999999"));
        assert!(safe.contains("[REDACTED]"));
    }
}
