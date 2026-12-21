# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.0.x` | Yes       |
| `< 1.0` | No        |

## Reporting a Vulnerability

Please **do not** open public GitHub issues for suspected security vulnerabilities.

Instead, report vulnerabilities privately via GitHub Security Advisories (`Security` → `Report a vulnerability` on the repository) or contact the Project AURA security maintainers directly with:

1. Affected version, operating system, and architecture (`x86_64` / `aarch64`).
2. Step-by-step reproduction instructions or minimal proof of concept.
3. Affected subsystem (Model Hub, Mobile Companion TLS gateway, MCP/Plugin runner, Computer Use engine, SQLite Memory, or Tauri IPC/capabilities).
4. Impact assessment and suggested remediation, if available.

We aim to acknowledge reports within **72 hours**, provide a triage assessment within **7 business days**, and coordinate a patched release before public disclosure.

## Security Architecture Highlights

- **OS Credential Vaults:** Provider API keys and MCP auth tokens are stored in macOS Keychain, Windows Credential Manager, or Linux Secret Service via `keyring`. Secrets are never persisted in `settings.json`, `memory.sqlite3`, or browser `localStorage`.
- **Hardened WebView & Capabilities:** Strict CSP (`object-src 'none'`, `frame-ancestors 'none'`, no `'unsafe-eval'`), and split Tauri capabilities (`default.json` vs `main-privileged.json`) so the floating orb cannot mutate autostart or global shortcuts.
- **SSRF & Network Isolation:** Custom AI provider URLs and HTTP MCP servers pass DNS/IP validation (`aura-providers::security`) blocking private/link-local/metadata ranges unless explicitly opted in for trusted LAN inference.
- **Sandboxed Subprocess MCP Execution:** Stdio MCP plugins spawn with `env_clear()`, scrubbed environment allowlists, `kill_on_drop(true)`, JSON Schema & argument validation, permission gates, and explicit user approval for sensitive operations.
- **Encrypted Mobile Companion Pairing:** The optional LAN WebSocket gateway (`wss://`) uses a persistent ECDSA P-256 certificate pinned by SHA-256 fingerprint in expiring QR pairing codes. It is **stopped by default**.
- **Human-in-the-Loop Computer Control:** Deleting files, sending messages, form submission, purchases, privileged commands, and sensitive MCP tool calls require explicit user approval. A global emergency-stop shortcut halts execution immediately.

See [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md) for the full Phase 10 security audit report and known residual risks.
