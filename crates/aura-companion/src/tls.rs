use crate::types::CompanionError;
use rcgen::{CertificateParams, DistinguishedName, DnType, KeyPair, SanType};
use sha2::{Digest, Sha256};
use std::fs;
use std::net::{IpAddr, UdpSocket};
use std::path::Path;
use std::sync::Arc;
use tokio_rustls::rustls::pki_types::{CertificateDer, PrivateKeyDer};
use tokio_rustls::rustls::ServerConfig;
use tokio_rustls::TlsAcceptor;

const CERT_FILE_NAME: &str = "companion-cert.pem";
const KEY_FILE_NAME: &str = "companion-key.pem";

/// Persistent ECDSA P-256 TLS identity for the desktop Companion Gateway.
/// The SHA-256 fingerprint is embedded in QR pairing codes so mobile clients
/// pin the exact desktop certificate across reconnects.
#[derive(Debug, Clone)]
pub struct TlsIdentity {
    pub cert_pem: String,
    pub key_pem: String,
    pub cert_der: Vec<u8>,
    pub cert_sha256_hex: String,
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// Best-effort detection of the host's primary LAN IPv4 address using a
/// non-sending UDP connect socket. Falls back to `127.0.0.1` offline.
pub fn detect_lan_ipv4() -> String {
    let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
        return "127.0.0.1".to_string();
    };
    if socket.connect("8.8.8.8:80").is_err() {
        return "127.0.0.1".to_string();
    }
    match socket.local_addr() {
        Ok(addr) => addr.ip().to_string(),
        Err(_) => "127.0.0.1".to_string(),
    }
}

/// Loads an existing TLS certificate/key pair from `config_dir` or generates
/// a new ECDSA P-256 self-signed identity with LAN SANs and persists it.
pub fn load_or_create_tls_identity(config_dir: &Path) -> Result<TlsIdentity, CompanionError> {
    let cert_path = config_dir.join(CERT_FILE_NAME);
    let key_path = config_dir.join(KEY_FILE_NAME);

    if cert_path.exists() && key_path.exists() {
        let cert_pem = fs::read_to_string(&cert_path)
            .map_err(|e| CompanionError::Tls(format!("Failed to read {CERT_FILE_NAME}: {e}")))?;
        let key_pem = fs::read_to_string(&key_path)
            .map_err(|e| CompanionError::Tls(format!("Failed to read {KEY_FILE_NAME}: {e}")))?;
        if let Some(der) = parse_first_cert_der(&cert_pem)? {
            let cert_sha256_hex = sha256_hex(&der);
            return Ok(TlsIdentity {
                cert_pem,
                key_pem,
                cert_der: der,
                cert_sha256_hex,
            });
        }
    }

    let mut params = CertificateParams::default();
    let mut dn = DistinguishedName::new();
    dn.push(DnType::CommonName, "AURA Desktop Companion Gateway");
    dn.push(DnType::OrganizationName, "Project AURA");
    params.distinguished_name = dn;
    params.subject_alt_names.push(SanType::DnsName(
        "localhost".try_into().map_err(|e| CompanionError::Tls(format!("{e}")))?,
    ));
    params
        .subject_alt_names
        .push(SanType::IpAddress("127.0.0.1".parse::<IpAddr>().unwrap()));

    let lan_ip = detect_lan_ipv4();
    if lan_ip != "127.0.0.1" {
        if let Ok(ip) = lan_ip.parse::<IpAddr>() {
            params.subject_alt_names.push(SanType::IpAddress(ip));
        }
    }

    let key_pair = KeyPair::generate()
        .map_err(|e| CompanionError::Tls(format!("Failed to generate ECDSA key pair: {e}")))?;
    let cert = params
        .self_signed(&key_pair)
        .map_err(|e| CompanionError::Tls(format!("Failed to self-sign TLS cert: {e}")))?;

    let cert_pem = cert.pem();
    let key_pem = key_pair.serialize_pem();
    let cert_der = cert.der().to_vec();
    let cert_sha256_hex = sha256_hex(&cert_der);

    let _ = fs::create_dir_all(config_dir);
    if let Err(err) = fs::write(&cert_path, &cert_pem) {
        tracing::warn!("Could not persist companion TLS certificate: {err}");
    }
    if let Err(err) = fs::write(&key_path, &key_pem) {
        tracing::warn!("Could not persist companion TLS private key: {err}");
    } else {
        restrict_private_key_permissions(&key_path);
    }

    Ok(TlsIdentity {
        cert_pem,
        key_pem,
        cert_der,
        cert_sha256_hex,
    })
}

#[cfg(unix)]
fn restrict_private_key_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = fs::metadata(path) {
        let mut perms = meta.permissions();
        perms.set_mode(0o600);
        let _ = fs::set_permissions(path, perms);
    }
}

#[cfg(not(unix))]
fn restrict_private_key_permissions(_path: &Path) {}

fn parse_first_cert_der(cert_pem: &str) -> Result<Option<Vec<u8>>, CompanionError> {
    let mut reader = std::io::Cursor::new(cert_pem.as_bytes());
    let certs: Vec<CertificateDer<'static>> = rustls_pemfile::certs(&mut reader)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| CompanionError::Tls(format!("Invalid PEM certificate: {e}")))?;
    Ok(certs.into_iter().next().map(|c| c.to_vec()))
}

pub fn build_tls_acceptor(identity: &TlsIdentity) -> Result<TlsAcceptor, CompanionError> {
    let mut cert_reader = std::io::Cursor::new(identity.cert_pem.as_bytes());
    let certs: Vec<CertificateDer<'static>> = rustls_pemfile::certs(&mut cert_reader)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| CompanionError::Tls(format!("Failed to parse cert PEM: {e}")))?;

    let mut key_reader = std::io::Cursor::new(identity.key_pem.as_bytes());
    let key: PrivateKeyDer<'static> = rustls_pemfile::private_key(&mut key_reader)
        .map_err(|e| CompanionError::Tls(format!("Failed to parse key PEM: {e}")))?
        .ok_or_else(|| CompanionError::Tls("No private key found in PEM.".to_string()))?;

    let provider = tokio_rustls::rustls::crypto::CryptoProvider::get_default()
        .cloned()
        .unwrap_or_else(|| Arc::new(tokio_rustls::rustls::crypto::ring::default_provider()));
    let config = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| CompanionError::Tls(format!("Invalid rustls protocol versions: {e}")))?
        .with_no_client_auth()
        .with_single_cert(certs, key)
        .map_err(|e| CompanionError::Tls(format!("Invalid rustls server config: {e}")))?;

    Ok(TlsAcceptor::from(Arc::new(config)))
}
