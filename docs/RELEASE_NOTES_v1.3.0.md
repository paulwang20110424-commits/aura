# Project AURA v1.3.0 Release Notes

## Highlights

- **End-to-End Live Voice Turn Dispatch (`crates/aura-audio`):**
  - Wired lock-free speech utterance capture (`mpsc::channel` + `try_send` inside the `cpal` audio callback) straight into the interruptible `STT → LLM → TTS` pipeline (`run_stt_llm_tts_turn`).
  - Uses safe `spawn_async()` fallback and converted `start_voice_session` to `async fn` so voice activation from UI or global shortcuts can never panic outside Tokio.
  - Updates live conversation state (`Processing` → `Speaking` → `Listening`), latency metrics, transcripts, and bounded history automatically (errors surface cleanly in the UI without stopping the microphone stream).
- **Spotlight Command Palette (`⌘K` / `Ctrl+K`):**
  - Instant keyboard-first launcher (`src/components/shell/CommandPalette.tsx`) accessible from anywhere inside AURA or via the TitleBar search pill.
  - Jump to any of the 11 sections, switch AI providers, toggle the floating orb or global mic kill switch, change themes, trigger Auto-Connect All, run quick screenshot analysis, or launch Safari / Chrome.
- **One-Click macOS Privacy Settings Shortcuts:**
  - Added strict allowlisted `open_system_privacy_settings` Tauri command (`accessibility`, `screen_recording`, `automation`, `microphone`, `camera`).
  - Added 1-click **Open Accessibility Settings**, **Open Screen Recording Settings**, and **Open Automation Settings** buttons directly in `Computer Control` when permissions aren't granted yet.
- **Floating Orb Error Feedback:** Added dismissible auto-clearing error toast on `OrbApp` so Quick Voice, Quick Screenshot, and Quick Task errors are never silently swallowed.
- **Final Rust Compiler Warning Cleanup:** Removed unused `rust-version` from `Cargo.toml` and gated `TrayIconEvent` import to non-macOS targets in `src-tauri/src/tray.rs`.
- **Instant Section Switching:** Switched `MainApp` from `React.lazy` + `<Suspense>` to direct bundled static imports, eliminating the `"Loading module…"` flicker when switching tabs inside the desktop app.

## Supported Installers

| Platform | Architecture | Package Formats |
| -------- | ------------ | --------------- |
| macOS 12.3+ | Apple Silicon (`arm64`) | `.dmg` (`AURA_1.3.0_aarch64.dmg`) |
| macOS 12.3+ | Intel (`x86_64`) | `.dmg` (`AURA_1.3.0_x64.dmg`) |
| Windows 10/11 | `x64` | NSIS `.exe` (`AURA_1.3.0_x64-setup.exe`) + WiX `.msi` (`AURA_1.3.0_x64_en-US.msi`) |
| Linux | `x64` | `.AppImage`, `.deb`, `.rpm` |

Verify downloaded installers against `SHA256SUMS.txt` attached to the GitHub Release.
