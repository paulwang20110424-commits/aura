# Project AURA v1.0.0 Release Notes

> **Important Release Status:** This document accompanies the `1.0.0` release preparation tag. Native desktop installers are generated via the automated GitHub Actions release pipeline (`.github/workflows/release.yml`) and platform build scripts (`scripts/build-*`). Before declaring any platform build **production ready**, complete every item in [RELEASE_VALIDATION_CHECKLIST.md](RELEASE_VALIDATION_CHECKLIST.md) on a clean target machine.

## Highlights

- **Standalone Native Desktop Assistant:** Built with Tauri 2, Rust, React 19, TypeScript, and Tailwind CSS v4. No external browser or dev server required after installation.
- **Universal Model Hub (7 Categories):** Connect OpenAI-compatible APIs, custom HTTP endpoints, or local models (e.g. Ollama) across text, reasoning, vision, realtime audio, STT, TTS, and embeddings with OS Keychain credential storage.
- **Interruptible Live Voice:** Continuous listening, VAD, streaming STT → LLM → TTS or realtime pipelines, and true generation-ID barge-in cancellation.
- **Live Vision & Screen Awareness:** Desktop camera capture, screen vision, OCR/VQA, adaptive frame sampling, and always-visible capture indicators with one-click stop.
- **Native Computer Control & Autonomous Agents:** `OBSERVE → PLAN → ACT → VERIFY` execution loop, optional Playwright browser worker, specialized agents, voice interruption, explicit safety approvals, and global emergency stop.
- **Mobile Companion (`mobile/`):** Optional React Native (Expo) companion paired via expiring QR codes with pinned ECDSA P-256 `wss://` TLS transport.
- **Local SQLite Memory:** Hybrid FTS5 + local vector retrieval, deduplication, privacy guard filtering, JSON export/import, `0600` file permissions, and WAL checkpointing on exit.
- **Extensible MCP & Plugin Ecosystem:** Stdio & Streamable HTTP MCP client, granular plugin permissions, schema validation, approval gates, zero-dependency `@aura-assistant/plugin-sdk`, and runnable example plugins.

## Supported Installers

| Platform | Architecture | Package Formats |
| -------- | ------------ | --------------- |
| macOS 12.3+ | Intel (`x86_64`) | `.app` + `.dmg` |
| macOS 12.3+ | Apple Silicon (`arm64`) | `.app` + `.dmg` |
| Windows 10/11 | `x64` | NSIS `.exe` + WiX `.msi` |
| Linux | `x64` | `.AppImage`, `.deb`, `.rpm` |

Verify downloaded installers against `SHA256SUMS.txt` attached to the GitHub Release.

## Security & Privacy Guarantees

- API keys and MCP tokens are stored exclusively in OS credential vaults (`keyring`).
- Local AI/companion endpoints obey strict SSRF guards and remain disabled by default.
- WebView CSP enforces `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, and `form-action 'self'`.
- The floating orb window runs without privileged global-shortcut or autostart capabilities.
- Memory storage (`memory.sqlite3`) and configuration (`settings.json`) are owner-readable (`0600` on Unix) and stay local to the device.

## Known Limitations

- **macOS Notarization:** Release builds require an Apple Developer ID certificate and `APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` secrets to be notarized; unsigned builds require Gatekeeper approval on first launch.
- **Linux Wayland:** Global shortcut registration and floating orb positioning depend on compositor portal support; X11 provides full support (see [LINUX_AUTOMATION.md](LINUX_AUTOMATION.md)).
- **Mobile Companion:** `mobile/` dependencies are installed separately (`cd mobile && npm install && npx expo start`). Mobile OS background policies limit indefinite background camera streaming.
- **Plugin Sandboxing:** Local stdio MCP plugins execute with scrubbed environments and `env_clear()`, but still run under the desktop user's OS account.

## Verification Status

- Verified on host: TypeScript typecheck, Vitest test suite, Vite code-split production build, and Node ESM Plugin SDK JSON-RPC smoke tests.
- Pending on clean machines / CI: Native Rust workspace compilation, installer packaging, code signing/notarization, and end-to-end hardware validation (microphone, camera, computer control).
