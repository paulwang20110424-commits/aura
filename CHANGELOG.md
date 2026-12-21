# Changelog

All notable changes to Project AURA are documented in this file. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] — 2026-12-22

### Added
- **Keyboard Shortcuts Cheat Sheet (`?`):** Added `src/components/shell/ShortcutsModal.tsx` listing global desktop bindings, emergency stop hotkey, and in-app navigation shortcuts. Accessible via `?` (outside inputs) or **Show Keyboard Shortcuts** in the `⌘K` / `Ctrl+K` Command Palette.
- **Safe Settings Backup & Restore:** Added `src/lib/settingsBackup.ts` and a **Backup & Restore (Non-Secret)** card in **Settings → Safety**. Defensively strips forbidden secret keys on export and rejects imports containing credential fields.
- **Live Vision Studio Polish:** Added one-click **Copy Result** button and session **Recent Analyses** history (last 6 runs) with quick restore and copy actions.
- **Tasks Recent Runs History:** `TasksView` now records the last 8 finished computer-control runs (`completed`, `failed`, `cancelled`, `emergency_stopped`) with step counts and timestamps.
- Added test suite `src/__tests__/v14-polish.test.tsx`.

### Changed
- Replaced the last stale `Phase 4 Active` badge in `VisionView` with `Multimodal`.

## [1.3.0] — 2026-12-21

### Added
- **End-to-End Live Voice Turn Dispatch:** `crates/aura-audio/src/engine.rs` now buffers VAD-detected speech utterances and dispatches them via lock-free `try_send` to `run_stt_llm_tts_turn` using a safe `spawn_async()` worker. Converted `start_voice_session` to `async fn`.
- **Spotlight Command Palette (`⌘K` / `Ctrl+K`):** Added `src/components/shell/CommandPalette.tsx` and TitleBar trigger for instant navigation, quick actions, theme switching, and provider switching.
- **macOS Privacy Pane Shortcuts:** Added allowlisted `open_system_privacy_settings` Tauri command and 1-click buttons in `ComputerControlView`.
- **Floating Orb Error Toast:** Added auto-clearing dismissible error toast in `OrbApp` for Quick Voice, Quick Screenshot, and Quick Task actions.
- Added test suite `src/__tests__/command-palette.test.tsx`.

### Changed
- Switched `MainApp` views to direct bundled static imports for instant 0ms section transitions with no `"Loading module…"` flash.
- Removed unused `workspace.package.rust-version` warning in `Cargo.toml` and gated `TrayIconEvent` import to non-macOS targets in `src-tauri/src/tray.rs`.

## [1.2.0] — 2026-12-21

### Added
- **Assistant Studio Pro:** Persistent multi-session chat store (`src/lib/chatStore.ts`), zero-dependency XSS-safe `MarkdownMessage` renderer with code copy buttons (`src/components/ui/MarkdownMessage.tsx`), live streaming reasoning panels, **Stop** button, **Copy** / **Save to Memory** / **Retry** message actions, direct image attachment + clipboard paste, auto-scroll, and starter prompt chips.
- **ErrorBoundary:** Added `src/components/shell/ErrorBoundary.tsx` wrapping both `MainApp` and `OrbApp`.
- Added test suite `src/__tests__/assistant-studio.test.tsx`.

### Fixed
- **Live Voice Waveform:** `crates/aura-audio/src/engine.rs` now emits throttled (~15 Hz) snapshots during active listening so the live waveform and input level meter animate in real time (previously emitted only on barge-in).
- **Rust Compiler Warnings:** Cleaned unused `mut` in `src-tauri/src/tray.rs`, unused `tracing` in `crates/aura-memory/Cargo.toml`, and deprecated `ServerConfig::builder()` in `crates/aura-companion/src/tls.rs`.

## [1.1.1] — 2026-12-21

### Fixed
- **Crash Fix (`SIGABRT`):** Fixed `tokio::spawn` panicking outside a Tokio runtime in `start_computer_task`, `start_companion_gateway`, `submit_agent_task`, `interrupt_agent_task`, `voice_interrupt_agent`, and `recover_agent_task` (which instantly aborted release builds under `panic = "abort"`). Converted those commands to `async fn` and added safe `spawn_async()` fallback helpers in `aura-automation`, `aura-companion`, and `aura-agents`.
- **Natural App Launching:** `aura-automation::planner` now strips leading articles (`the`, `a`, `an`) and trailing `app`/`application` suffixes, supports Chinese `打开` commands and common app aliases (e.g. `浏览器` → `Safari`, `微信` → `WeChat`), and omits the redundant `ListWindows` step after `LaunchApp`.
- Added regression tests `start_task_does_not_panic_outside_tokio_runtime` (`aura-automation::engine`) and `plans_natural_english_and_chinese_safari_commands` (`aura-automation::planner`).

### Added
- Added **Open Safari** preset button to `DESKTOP_COMMAND_PRESETS` in Computer Control.

## [1.1.0] — 2026-12-21

### Added
- Optional `website_url` (official provider website / console link) and `auto_connect` (default `true`) fields on `ProviderProfile` (`aura-core`), backward-compatible with existing `settings.json` files.
- Pure-Rust URL helpers `validate_website_url()` and `normalize_provider_base_url()` in `aura-core` (re-exported in `aura_core`), mirrored on the frontend in `providerPresets.ts`.
- Safe `open_external_url` Tauri command restricted strictly to validated `http://`/`https://` URLs with no embedded credentials or shell metacharacters.
- Automatic connection engine: `upsert_provider` now auto-connects immediately on save, `run_auto_connect_all` probes eligible enabled providers concurrently on app startup, and `auto_connect_providers` powers one-click reconnection from the UI.
- Resilient `OpenAiAdapter::test_connection` fallback to a minimal `POST /chat/completions` probe when custom gateways return HTTP `404`/`405` on `GET /models`.
- 11 one-click Quick Setup Presets (`DeepSeek`, `OpenRouter`, `SiliconFlow`, `Moonshot / Kimi`, `Zhipu GLM`, `OpenAI`, `Anthropic`, `Google Gemini`, `Groq`, `Ollama`, `LM Studio`) in `ProviderEditorDialog`.
- Live AI connection status pill in `TitleBar`, live status banner/CTAs in `HomeView` and `AssistantView`, and clickable website links + `Auto-Connect All` button in `ModelProvidersView`.

### Changed
- Removed stale Phase 1 / Phase 2 development badges and copy from `HomeView` and `ModelProvidersView`.
- Bumped workspace version parity to `1.1.0` across all manifests, `Sidebar`, `README.md`, `README_ZH.md`, and `.github/workflows/release.yml`.

## [Unreleased] — Phase 11 (Always-Available Desktop Assistant)

### Added
- `aura-core` schema v10 (`presence.rs`): `OrbSize`, `OrbPositionPreset`, `DesktopNotification`, `NotificationPreferences`, `validate_shortcut_bindings()`, `main_always_on_top`, `global_mic_disabled`, `background_voice_enabled`, and 3 new global shortcuts (`quick_voice`, `quick_screenshot`, `toggle_mic`).
- Hardware microphone kill switch in `VoiceEngine::set_global_mic_disabled()` immediately dropping `cpal` streams and blocking new sessions, plus low-power wake-word standby RMS pre-gate (`< 0.0015`).
- Upgraded `OrbApp.tsx` with size scaling, `MIC`/`OFF` hardware badges, Quick Voice, Global Mic Kill Switch, Quick Screenshot Analysis, inline Quick Task launcher, and persistent notification toasts.
- Upgraded `TitleBar.tsx` with always-visible Mic Live/Disabled pill, persistent Notification Center popover, and Hide Assistant control.
- Debounced (`>= 4px`) orb drag coordinate persistence and `apply_orb_layout()` corner/size/clamp handling in `src-tauri/src/windows.rs`.
- Expanded system tray menu with Quick Voice, Quick Screenshot, Disable Microphone Globally, and Hide Assistant.
- Test suite `src/__tests__/desktop-presence.test.tsx`.

## [1.0.0] — 2026-12-21 (Release Candidate — Pending Native Clean-Machine QA)

> **Status Notice:** Version `1.0.0` prepares all packaging manifests, entitlements, CI/CD release workflows, security hardening, performance optimizations, and open-source documentation. Native `.dmg`, `.msi`, `.exe`, `.AppImage`, `.deb`, and `.rpm` binaries have **not** yet been compiled or validated on clean target machines from the current development host due to broken Xcode Command Line Tools and an incomplete offline Cargo cache.

### Added — Phase 10 (Production Desktop Release)
- macOS Hardened Runtime entitlements (`src-tauri/Entitlements.plist`), DMG window layout, `NSLocalNetworkUsageDescription`, and `LSApplicationCategoryType`.
- Windows `wix` and polished `nsis` installer configuration with `currentUser` install mode and application icon.
- Linux `.rpm` bundle target alongside `.AppImage` and `.deb`, including `libasound2` / `alsa-lib` audio runtime dependencies.
- Least-privilege Tauri capability split (`main-privileged.json` strictly scoped to `main`, removing `global-shortcut:*` and `autostart:*` from `orb`).
- Strengthened WebView Content Security Policy (`object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, restricted `connect-src`).
- Release compiler optimization profile (`lto = "thin"`, `opt-level = "s"`, `codegen-units = 1`, `panic = "abort"`, `strip = "symbols"`).
- Unified idempotent `AppState::shutdown_all()` invoked on quit command, tray quit, macOS menu quit, and `RunEvent::Exit`.
- SQLite runtime/memory pragmas (`busy_timeout = 5000`, `synchronous = NORMAL`, `temp_store = MEMORY`, `cache_size = -8000`), Unix `0600` file permissions on `settings.json` and `memory.sqlite3`, and `PRAGMA wal_checkpoint(TRUNCATE)` on exit.
- Route-level `React.lazy` code splitting for all 10 secondary views plus Rollup manual vendor chunk splitting (`vendor-react`, `vendor-radix`, `vendor-icons`, `vendor-qrcode`).
- Idle timer cleanup for expired Mobile Companion QR pairing countdowns.
- Automated tag-driven GitHub Actions release workflow (`.github/workflows/release.yml`) with SHA-256 checksums (`SHA256SUMS.txt`).
- Complete open-source release docs: `SECURITY.md`, `docs/SECURITY_AUDIT.md`, `docs/DEVELOPER_GUIDE.md`, `docs/API_REFERENCE.md`, `docs/RELEASE_NOTES_v1.0.0.md`, and `docs/RELEASE_VALIDATION_CHECKLIST.md`.
- Release & security verification suite (`src/__tests__/release-security.test.ts`).

### Prior Phases Included in 1.0.0
- **Phase 9 — MCP & Plugin Ecosystem:** `crates/aura-mcp`, stdio & Streamable HTTP transports, `PluginRegistry`, schema/argument validation, permission gates, approval prompts, `@aura-assistant/plugin-sdk`, example Calendar & DevTools plugins.
- **Phase 8 — Persistent Memory System:** `crates/aura-memory` (SQLite WAL + FTS5 + local embeddings, privacy guard, dedup, summarization, export/import).
- **Phase 7 — Autonomous Agent Engine:** `crates/aura-agents` (orchestrator, planner, specialized agents, tool registry, voice interruption, task recovery).
- **Phase 6 — Mobile Companion:** `crates/aura-companion` (`wss://` TLS gateway, ECDSA P-256 QR pinning, adaptive camera streaming) and `mobile/` React Native (Expo) companion app.
- **Phase 5 — Native Computer Use Engine:** `crates/aura-automation` (OS adapters, Playwright worker, OBSERVE→PLAN→ACT→VERIFY loop, approvals, emergency stop).
- **Phase 4 — Live Vision Engine:** `crates/aura-vision` (camera/screen capture, adaptive frame sampling, OCR & VQA, visible privacy indicators).
- **Phase 3 — Live Voice Engine:** `crates/aura-audio` (continuous listening, VAD, streaming STT/LLM/TTS, generation-ID barge-in interruption).
- **Phase 2 — Model Hub:** `crates/aura-providers` (multi-provider adapter hub, 7 model categories, OS Keychain storage, SSRF protection, usage tracking).
- **Phase 1 — Native Desktop Foundation:** Tauri 2 + Rust + React 19 shell, floating orb window, system tray/menu bar, global shortcuts, autostart, atomic settings, Apple-inspired UI across 11 sections.
