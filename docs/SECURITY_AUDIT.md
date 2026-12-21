# AURA Phase 10 Security Audit

**Audit Scope:** Project AURA `1.0.0` desktop workspace (`src-tauri/`, `crates/aura-*`, `src/`, `packages/aura-plugin-sdk/`, `examples/plugins/`, `mobile/`).  
**Status:** Source-level audit complete. Dynamic penetration testing against compiled native binaries (`.app`/`.dmg`, `.msi`/`.exe`, `.AppImage`/`.deb`/`.rpm`) remains pending native toolchain availability on the development host.

---

## 1. Credential Storage

- **Mechanism:** `aura_providers::KeyringCredentialStore` persists AI provider API keys and MCP auth tokens (namespaced `mcp:<server_id>`) inside the OS credential vault (macOS Keychain, Windows Credential Manager, Linux Secret Service).
- **Zero Plaintext Config:** `AuraSettings` (`settings.json`) stores only non-secret configuration profiles. `MemoryPrivacyGuard` (`crates/aura-memory/src/guard.rs`) blocks passwords, bearer tokens, API keys, and private keys from entering `memory.sqlite3` or import bundles.
- **Frontend Hygiene:** The UI preview harness keeps MCP tokens solely in an ephemeral in-memory `Map`, never `localStorage`.
- **File Permissions (Hardened in Phase 10):** `SettingsStore::save` (`crates/aura-core/src/settings.rs`) and `MemoryEngine::open` (`crates/aura-memory/src/store.rs`) restrict file permissions to `0600` on Unix systems. The Companion TLS private key (`companion-key.pem`) is likewise restricted via `restrict_private_key_permissions` (`crates/aura-companion/src/tls.rs`).
- **Residual Risk:** On headless Linux without a running Secret Service daemon (`gnome-keyring` / `kwallet`), `keyring` writes fail safely rather than silently downgrading to plaintext disk files.

## 2. Local API Exposure

- **No Default Listening Port:** AURA Desktop does **not** bind an HTTP/WebSocket control server at startup.
- **Mobile Companion Gateway (`crates/aura-companion/src/gateway.rs`):** Off by default (`wss://` only when explicitly started by the user). Enforces TLS with a persistent ECDSA P-256 certificate whose SHA-256 fingerprint is embedded in expiring QR pairing offers, constant-time session token verification (`subtle`), and immediate revocation.
- **Clean Shutdown (Hardened in Phase 10):** `AppState::shutdown_all()` explicitly stops the Companion Gateway on every quit path (`quit_application`, tray quit, menu quit, `RunEvent::Exit`).
- **Residual Risk:** Self-signed LAN TLS relies on QR fingerprint pinning. Users on hostile public Wi-Fi should keep the Companion Gateway stopped.

## 3. Plugin & MCP Security

- **Command Validation:** `McpServerConfig::validate()` (`crates/aura-core/src/mcp.rs`) blocks shell metacharacters (`; | & \` $ \n \r`) and enforces timeout bounds (`1_000..=120_000` ms).
- **Process Isolation:** `StdioMcpClient` (`crates/aura-mcp/src/transport.rs`) spawns plugins directly without a shell using `env_clear()`, `scrub_child_env()`, and `kill_on_drop(true)`.
- **Schema & Argument Validation:** `crates/aura-mcp/src/security.rs` caps tool JSON schemas at 64 KB and depth 12, validates incoming arguments, and classifies mutating/sensitive tools.
- **Approval Gates & Audit Trail:** Sensitive MCP tools and plugin actions outside granted `PluginPermission` sets require explicit user approval. Execution history is logged in a bounded 200-entry ring buffer.
- **Residual Risk:** Stdio plugins run under the desktop user's OS account rather than an OS container/seccomp sandbox. Only install plugins from trusted sources.

## 4. IPC & Capability Validation

- **Least-Privilege Split (Hardened in Phase 10):**
  - `src-tauri/capabilities/default.json` grants only basic window/event permissions to `["main", "orb"]`.
  - `src-tauri/capabilities/main-privileged.json` restricts `global-shortcut:*` and `autostart:*` permissions strictly to `["main"]`.
- **Hardened CSP (Hardened in Phase 10):** `src-tauri/tauri.conf.json` enforces `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, and strict `connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost`.
- **Input Validation:** Every Rust `#[tauri::command]` validates payloads via `aura-core` domain validators (`profile.validate()`, `validate_shortcut_pair()`, `validate_endpoint_url_syntax()`, `McpServerConfig::validate()`).
- **Residual Risk:** `style-src 'unsafe-inline'` remains enabled to support dynamic CSS variables and Radix/Tailwind runtime styles.

## 5. Network Connections & SSRF Protection

- **Endpoint Guards:** `aura_providers::security::{validate_and_resolve_endpoint, build_safe_http_client, redact_secrets}` validates provider and HTTP MCP URLs before requests leave the process, rejecting loopback, link-local (`169.254.0.0/16`), cloud metadata endpoints, and RFC 1918 private LAN ranges unless the user explicitly enables local/LAN access.
- **TLS Stack:** Uses `reqwest` with `rustls-tls` and `tokio-rustls` — no dependency on deprecated system OpenSSL APIs.
- **Secret Redaction:** Error strings and logs pass through `redact_secrets()` before surfacing to the UI or tracing output.
- **Residual Risk:** DNS rebinding between validation and connect is mitigated via `validate_and_resolve_endpoint`, but proxies configured via OS environment variables should be reviewed on corporate networks.

## 6. Permission Management

- **macOS (`Info.plist` + `Entitlements.plist`):** Declares explicit usage strings for Microphone, Camera, Screen Capture, Apple Events, and Local Network, plus Hardened Runtime entitlements (`com.apple.security.cs.allow-jit`, `allow-unsigned-executable-memory`, `network.client`, `network.server`, `device.audio-input`, `device.camera`, `automation.apple-events`).
- **Privacy Indicators:** `TitleBar.tsx` displays live indicators and immediate one-click stop controls whenever Camera, Screen Capture, or Phone Camera is active.
- **Human-in-the-Loop Automation:** `crates/aura-automation` requires explicit user approval before destructive file operations, messaging, purchases, form submissions, privileged commands, or system setting changes.
- **Emergency Stop:** Global shortcut (`CmdOrCtrl+Shift+Escape` / configurable) cancels running computer-control tasks and stops active execution immediately.

## 7. File Access Restrictions

- **No Unrestricted FS Plugin:** AURA does **not** enable `@tauri-apps/plugin-fs` with broad glob access for the frontend WebView. All file writes happen in audited Rust crates scoped to `app_config_dir()` (`settings.json`, `memory.sqlite3`, `companion-cert.pem`, `companion-key.pem`, `plugins/`).
- **Atomic Config Writes:** `SettingsStore::save()` writes to `settings.json.tmp` with `0600` permissions before atomic rename, preserving recoverability (`settings.corrupt.json` backup) on malformed JSON.
- **Memory Export/Import:** Exports contain only user memories (never secrets); imports re-run `MemoryPrivacyGuard` to block sensitive strings.

---

## Summary of Phase 10 Hardening Changes

| Area | Change | File |
| ---- | ------ | ---- |
| macOS Hardened Runtime | Added `Entitlements.plist`, `hardenedRuntime: true`, `NSLocalNetworkUsageDescription`, `LSApplicationCategoryType` | `src-tauri/Entitlements.plist`, `src-tauri/Info.plist`, `src-tauri/tauri.conf.json` |
| WebView Security | Strengthened CSP with `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `connect-src` | `src-tauri/tauri.conf.json` |
| Capability Isolation | Split `global-shortcut:*` and `autostart:*` out of `orb` into `main-privileged.json` | `src-tauri/capabilities/default.json`, `src-tauri/capabilities/main-privileged.json` |
| Unix File Permissions | Enforced `0600` on `settings.json` and `memory.sqlite3` | `crates/aura-core/src/settings.rs`, `crates/aura-memory/src/store.rs` |
| Shutdown Lifecycle | Unified idempotent `AppState::shutdown_all()` across all quit paths + SQLite WAL checkpoint | `src-tauri/src/state.rs`, `commands.rs`, `tray.rs`, `platform.rs`, `lib.rs` |
| Hardware Mic Kill Switch | `VoiceEngine::set_global_mic_disabled()` immediately drops `cpal` streams, zeroes levels/waveform, and blocks capture in engine, shortcuts, tray, TitleBar, and Orb (Phase 11) | `crates/aura-audio/src/engine.rs`, `src-tauri/src/shortcuts.rs`, `src/windows/OrbApp.tsx`, `src/components/shell/TitleBar.tsx` |
