# Project AURA v1.2.0 Release Notes

## Highlights

- **Assistant Studio Pro:**
  - **Persistent Multi-Session Chat (`aura.chat.sessions.v1`):** Switch between sidebar tabs or restart AURA without losing your conversation history. Supports up to 12 saved sessions (`New Chat`, `Clear`, `Delete`). Large image base64 payloads are stripped before writing to `localStorage`.
  - **XSS-Safe Markdown & Code Copy:** New zero-dependency React Markdown renderer supporting headings, bold/italic, lists, blockquotes, horizontal rules, inline code, fenced code blocks with one-click **Copy**, and safe `http://`/`https://` links (opening via OS browser).
  - **Live Reasoning / Thinking Stream:** Streams both `delta_text` and `delta_reasoning` chunks into collapsible reasoning panels.
  - **Message Actions & Generation Control:** Added **Stop** button while generating, **Copy**, **Save to Memory**, and **Retry/Regenerate** on assistant responses, plus auto-scroll and starter prompt chips.
  - **Direct Image Attachment & Clipboard Paste:** Attach up to 4 images via picker or `Cmd/Ctrl+V` directly inside Assistant chat (automatically switches to `vision` routing when on `general_text`).
- **Live Voice Waveform Fix (`crates/aura-audio`):** Fixed a bug where normal listening never emitted UI snapshots from the audio callback (only barge-in did). Added throttled ~15 Hz emits so the Live Voice waveform and input meter animate smoothly.
- **Crash-Resilient React ErrorBoundary:** Wrapped both `MainApp` and the floating `OrbApp` in an Apple-styled `ErrorBoundary` with **Try Recovering**, **Reload AURA**, and **Copy Error** controls.
- **Zero-Warning Rust Cleanup:** Removed unused `mut` in `src-tauri/src/tray.rs`, removed unused `tracing` dependency from `crates/aura-memory/Cargo.toml`, and migrated `crates/aura-companion/src/tls.rs` from deprecated `ServerConfig::builder()` to `builder_with_provider()`.

## Supported Installers

| Platform | Architecture | Package Formats |
| -------- | ------------ | --------------- |
| macOS 12.3+ | Apple Silicon (`arm64`) | `.dmg` (`AURA_1.2.0_aarch64.dmg`) |
| macOS 12.3+ | Intel (`x86_64`) | `.dmg` (`AURA_1.2.0_x64.dmg`) |
| Windows 10/11 | `x64` | NSIS `.exe` (`AURA_1.2.0_x64-setup.exe`) + WiX `.msi` (`AURA_1.2.0_x64_en-US.msi`) |
| Linux | `x64` | `.AppImage`, `.deb`, `.rpm` |

Verify downloaded installers against `SHA256SUMS.txt` attached to the GitHub Release.
