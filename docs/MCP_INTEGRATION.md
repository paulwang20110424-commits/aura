# MCP Integration Guide

Project AURA implements a hardened Model Context Protocol (MCP) JSON-RPC 2.0 client in `crates/aura-mcp`.

## Supported Transports

| Transport | Use Case | Security Controls |
| --- | --- | --- |
| `stdio` | Local Node/Python/Rust MCP servers | `env_clear()` + secret scrubbing, shell metacharacter blocking, timeouts, clean kill on quit |
| `streamable_http` | Remote HTTPS MCP servers | SSRF/DNS/IPv6-mapped blocking, `redirect::Policy::none()`, Keychain auth header, secret redaction |
| `sse` | Remote SSE-compatible MCP endpoints | Same SSRF and Keychain protections as `streamable_http` |

## Authentication

- `none` — local stdio or public read-only endpoints.
- `bearer_token` — stored strictly in native OS Keychain under `mcp:<server_id>`, sent as `Authorization: Bearer <token>`.
- `api_key_header` — stored in OS Keychain, sent via user-configured `auth_header_name` (CRLF rejected).
- `oauth2_token` — stored in OS Keychain, sent as Bearer token.

Tokens are **never** written to `settings.json`, logs, or frontend `localStorage`.

## Example Configuration

See `examples/plugins/mcp-config.example.json` for ready-to-adapt local `stdio` and remote `streamable_http` server definitions.
