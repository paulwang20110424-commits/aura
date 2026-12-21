# Clean-Machine Release Validation Checklist (v1.0.0)

> **Rule:** Do **not** declare Project AURA production-ready until every applicable check below passes on a **clean machine** with **no browser tab, Node dev server, or Rust toolchain** running.

## Target Matrix

| Platform | Target Triple | Artifact | Tester | Date | Result |
| -------- | ------------- | -------- | ------ | ---- | ------ |
| macOS 14 Intel | `x86_64-apple-darwin` | `.dmg` / `.app` | _pending_ | _pending_ | `[ ]` |
| macOS 14+ Apple Silicon | `aarch64-apple-darwin` | `.dmg` / `.app` | _pending_ | _pending_ | `[ ]` |
| Windows 11 x64 | `x86_64-pc-windows-msvc` | NSIS `.exe` / `.msi` | _pending_ | _pending_ | `[ ]` |
| Linux (Ubuntu 22.04/24.04 x64) | `x86_64-unknown-linux-gnu` | `.AppImage` / `.deb` / `.rpm` | _pending_ | _pending_ | `[ ]` |

---

## 1. Installation & Independent Launch
- [ ] Verify downloaded artifact SHA-256 against `SHA256SUMS.txt`.
- [ ] Install cleanly (`AURA.app` dragged to `/Applications`, Windows NSIS/MSI wizard, Linux `.AppImage` executable / `.deb` / `.rpm` install).
- [ ] Launch directly from OS launcher (Spotlight / Start Menu / Application Grid) with no terminal, browser, or dev server.
- [ ] Confirm no "UI Preview Harness" banner appears in the native shell.
- [ ] Verify app icon renders sharply in Dock/Taskbar, app switcher, and menu bar/system tray.

## 2. Native OS Integration & Lifecycle
- [ ] Minimize, maximize/restore, resize, and close main window (closes to tray when background mode is enabled).
- [ ] macOS Dock click / Windows tray click restores the main window.
- [ ] Global shortcut toggles floating orb and main studio window from another app.
- [ ] Floating orb stays above other apps when pinned and drags smoothly.
- [ ] Launch-at-login toggle persists cleanly across reboot/log out.
- [ ] Quit via **Quit AURA** (menu bar, tray, and in-app dialog) terminates cleanly with no orphaned helper/MCP child processes.

## 3. Model Hub & Secure Credentials
- [ ] Add a real AI provider (or local Ollama endpoint), test connection, and route models across categories.
- [ ] Confirm API key persists across restart via OS Keychain / Credential Manager / Secret Service.
- [ ] Verify `settings.json` has mode `0600` (Unix) and contains **zero** API keys or tokens.
- [ ] Confirm SSRF guard rejects `http://169.254.169.254/` and unapproved private LAN URLs.

## 4. Live Voice & Barge-In Interruption
- [ ] macOS/Windows prompts explicitly for Microphone permission.
- [ ] Real microphone input produces live waveform & transcription.
- [ ] Speak while AURA is speaking: audio stops immediately, generation cancels, and new utterance is processed (true barge-in).
- [ ] Test mute, push-to-talk, device switching, and network drop reconnection.

## 5. Live Vision & Privacy Indicators
- [ ] macOS/Windows prompts explicitly for Camera and Screen Capture permissions.
- [ ] Camera preview starts/stops cleanly and shows the visible TitleBar capture indicator at all times while active.
- [ ] One-click stop in TitleBar immediately releases camera/screen hardware indicator.
- [ ] Image upload / VQA / screen OCR returns accurate visual analysis.

## 6. Computer Control, Safety & Emergency Stop
- [ ] Real desktop action works (e.g. open an app, create a folder in a test directory).
- [ ] Sensitive operation (file deletion / message send / form submit / privileged command) blocks and displays an explicit approval prompt.
- [ ] Global emergency-stop shortcut halts execution immediately.

## 7. Persistent Memory & MCP Plugins
- [ ] Save a memory, restart AURA, and confirm persistence in `memory.sqlite3` (mode `0600` on Unix).
- [ ] Verify `memory.sqlite3-wal` truncates/checkpoints cleanly after quitting AURA.
- [ ] Confirm privacy guard rejects saving a password/API key string.
- [ ] Connect `examples/plugins/calendar-mcp-plugin`, invoke `list_upcoming_events`, and confirm `create_calendar_event` requires explicit approval.

## 8. Performance & Idle Resource Check
- [ ] Record cold startup time to interactive `Home` view (target: `< 2s`).
- [ ] Leave AURA idle in the tray for 5 minutes with voice/camera/companion off:
  - CPU usage `< 2%` average.
  - Memory footprint stable (no continuous growth).
- [ ] Confirm no background timers run after closing a pairing offer QR code.

## 9. Clean Uninstallation
- [ ] Uninstall via OS mechanism (move to Trash / Windows Settings → Apps / `apt remove` / `rpm -e`).
- [ ] Confirm Start Menu/desktop shortcut, autostart entry, and binary are removed cleanly.
