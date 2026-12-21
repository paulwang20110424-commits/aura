<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="96" height="96" alt="AURA" />
  <h1>AURA</h1>
  <h3>Your Always-Available Native Desktop AI Operating Assistant</h3>
  <p>
    Real-time interruptible voice, live camera &amp; screen vision, native computer control,<br />
    autonomous agents, local SQLite memory, and MCP plugins — in one standalone desktop app.<br />
    Data stays on your own machine.
  </p>

  <p>
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_x64-setup.exe">
      <img src="https://img.shields.io/badge/Download-WINDOWS-1f2937?style=for-the-badge&logo=windows11&logoColor=white" alt="Download Windows" />
    </a>
    &nbsp;
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_aarch64.dmg">
      <img src="https://img.shields.io/badge/Download-MACOS%20(ARM64)-1f2937?style=for-the-badge&logo=apple&logoColor=white" alt="Download macOS Apple Silicon" />
    </a>
    &nbsp;
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_x64.dmg">
      <img src="https://img.shields.io/badge/Download-MACOS%20(INTEL)-1f2937?style=for-the-badge&logo=apple&logoColor=white" alt="Download macOS Intel" />
    </a>
    &nbsp;
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_amd64.AppImage">
      <img src="https://img.shields.io/badge/Download-LINUX-1f2937?style=for-the-badge&logo=linux&logoColor=white" alt="Download Linux" />
    </a>
  </p>

  <p>
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest">
      <img src="https://img.shields.io/github/v/release/paulwang20110424-commits/aura?include_prereleases&style=flat-square&color=e05d44" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-4b5563?style=flat-square" alt="Platform" />
    <img src="https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-374151?style=flat-square" alt="License" />
    <a href="https://github.com/paulwang20110424-commits/aura/stargazers">
      <img src="https://img.shields.io/github/stars/paulwang20110424-commits/aura?style=social" alt="GitHub Stars" />
    </a>
  </p>

  <p>
    <a href="./README_ZH.md">中文</a> · <strong>English</strong>
  </p>
</div>

---

## Download &amp; Install

Click any link below for a direct installer download, or browse **[GitHub Releases](https://github.com/paulwang20110424-commits/aura/releases/latest)** (checksums in [SHA256SUMS.txt](https://github.com/paulwang20110424-commits/aura/releases/latest/download/SHA256SUMS.txt)):

| Platform | Architecture | Installer Format | Direct Download |
| -------- | ------------ | ---------------- | --------------- |
| **macOS 12.3+** | Apple Silicon (`arm64`) | `.dmg` | [AURA_1.1.1_aarch64.dmg](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_aarch64.dmg) |
| **macOS 12.3+** | Intel (`x86_64`) | `.dmg` | [AURA_1.1.1_x64.dmg](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_x64.dmg) |
| **Windows 10/11** | `x64` | NSIS `.exe` | [AURA_1.1.1_x64-setup.exe](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_x64-setup.exe) |
| **Windows 10/11** | `x64` | WiX `.msi` | [AURA_1.1.1_x64_en-US.msi](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_x64_en-US.msi) |
| **Linux** | `x64` | `.AppImage` | [AURA_1.1.1_amd64.AppImage](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_amd64.AppImage) |
| **Linux (Debian/Ubuntu)** | `x64` | `.deb` | [AURA_1.1.1_amd64.deb](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.1.1_amd64.deb) |
| **Linux (Fedora/RHEL)** | `x64` | `.rpm` | [AURA-1.1.1-1.x86_64.rpm](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA-1.1.1-1.x86_64.rpm) |

> **Desktop Software, Not a Website:** AURA compiles into an installable standalone desktop binary built with **Tauri 2**, **Rust**, **React 19**, **TypeScript**, **Vite**, **Tailwind CSS**, and **shadcn/ui**. No external browser or dev server required after installation.

## Phase 1 — Native Desktop Foundation

### Included in Phase 1
- **Tauri 2 + Rust Workspace (`aura-core` + `src-tauri`)** with zero Apple Silicon-only dependencies (`x86_64-apple-darwin`, `aarch64-apple-darwin`, `x86_64-pc-windows-msvc`, `x86_64-unknown-linux-gnu`).
- **Dual Native Windows:**
  - `main` — AURA Studio desktop window (overlay title bar on macOS, native window controls on Windows/Linux).
  - `orb` — Transparent, frameless, always-on-top Floating Assistant Orb (`orb.html`), draggable across the screen and pinnable above other windows.
- **Native Desktop Integration:**
  - Generated cross-platform app icons (`icon.icns`, `icon.ico`, PNG set, monochrome macOS template `tray-icon.png`).
  - macOS menu bar & Dock activation policy + Windows/Linux taskbar & system tray integration.
  - Background operation (`close_to_tray`) and clean quit handling (`confirm_on_quit`).
  - Configurable global keyboard shortcuts (`Alt+Space` for Floating Orb, `CommandOrControl+Shift+A` for Studio).
  - Single-instance lock (re-launching focuses the existing window).
  - Configurable launch-at-login (`tauri-plugin-autostart`).
  - Atomic JSON settings persistence (`aura-core::SettingsStore`) with corrupt-file backup & recovery.
- **Apple-Inspired Interface:**
  - All 11 sections: **Home**, **Assistant**, **Live Voice**, **Vision**, **Computer Control**, **Tasks**, **Agents**, **Memory**, **Model Providers**, **MCP & Plugins**, **Settings**.
  - Adaptive System / Light / Dark themes (`color-scheme` + `light-dark()` with fallbacks), 4 accent/orb palettes, reduced-motion support, and native `<dialog closedby="any">` modals.

### Included in Phase 2 — AURA Model Hub
- **Universal Provider Architecture (`crates/aura-providers`):**
  - Modular `ProviderAdapter` trait with adapters for **OpenAI / OpenAI-Compatible**, **Anthropic Messages**, **Google Gemini** (`x-goog-api-key` header only), **Ollama (Local)**, and **Custom HTTP API** (configurable endpoint/health paths, auth header, dot-path JSON extractor).
  - **7-Category Model Routing:** General Text, Reasoning, Vision, Real-Time Audio, Speech-to-Text, Text-to-Speech, and Embeddings with optional fallback provider routing.
  - **Capability Registry:** Generic `openai_compatible` and `custom_http` endpoints default conservatively to `general_text` rather than assuming vision/audio/embedding support.
  - **Native Secure Storage:** `keyring` (`macOS Keychain`, `Windows Credential Manager`, `Linux Secret Service`); zero API keys in `settings.json`, logs, or browser DevTools.
  - **SSRF & Network Hardening:** Scheme restrictions, embedded credential blocking, DNS IP validation (including IPv4-mapped IPv6 and cloud metadata ranges `169.254.169.254` / `metadata.google.internal`), opt-in private LAN HTTP, disabled auto-redirects, CRLF/forbidden header blocking, and automatic secret redaction.
  - **Model Hub UI & Connected Assistant Workbench:** Add/edit/delete/test providers, configure custom headers/timeout/streaming/options, inspect errors and discovered models, manage 7-category routing, and view session token usage.

### Included in Phase 3 — AURA Live Voice Engine
- **Real-Time Full-Duplex Audio Engine (`crates/aura-audio`):**
  - Cross-platform native `cpal` microphone capture & speaker output (CoreAudio / WASAPI / PipeWire / ALSA) with microphone enumeration and multi-format downmixing.
  - **True Immediate Barge-In (`GenerationGate` + `PlaybackBuffer`):** Atomic generation counter + `CancellationToken` invalidation and instant ring-buffer flush — stale audio chunks from cancelled turns are unconditionally dropped while preserving interrupted conversation context.
  - **DSP & Noise Handling:** 85 Hz high-pass fan/hum filter, adaptive noise-floor VAD with zero-crossing check, echo-guarded simultaneous-speech barge-in detection, linear resampler, PCM16/WAV encoder, wake-word matcher, and incremental sentence chunker for streaming TTS.
  - **Dual Pipelines:** Native WebSocket Speech-to-Speech (`realtime_s2s.rs`, `wss://` with exponential backoff auto-reconnect) AND universal `STT → LLM → Streaming TTS` (`stt_llm_tts.rs`).
  - **7 Conversation States:** `IDLE`, `LISTENING`, `PROCESSING`, `SPEAKING`, `INTERRUPTED`, `RECONNECTING`, `ERROR` synced across Live Voice Studio and the Floating Voice Orb.
- **Live Voice Studio & Floating Orb Controls:** Live 32-bar waveform, microphone selector, Start/End, Mute, Interrupt, Push-to-Talk Hold-to-Talk, Wake Word phrase, VAD sensitivity, speaking speed, voice ID, noise handling, auto-reconnect, and audio latency telemetry.

### Included in Phase 4 — AURA Live Vision Engine
- **Multimodal Visual Intelligence (`crates/aura-vision` + multimodal `crates/aura-providers`):**
  - **Native Camera Enumeration & Control:** Parses macOS `system_profiler SPCameraDataType -json` (detecting built-in FaceTime HD Camera & Continuity Cameras), Windows PnP cameras, and Linux V4L2 devices; live `getUserMedia` preview, still capture, device selector, explicit permission requests, and hardware disconnect handling (`track.onended`).
  - **Authorized Screen Vision:** On-demand full display or region `(x, y, w, h)` screenshot capture (`screencapture` on macOS, `.NET CopyFromScreen` on Windows, `grim`/`gnome-screenshot`/`scrot` on Linux) with immediate temp-file cleanup.
  - **Adaptive Processing:** Configurable capture interval, aspect-ratio downscaling, JPEG compression, and 16×16 perceptual luminance change detection so static frames are never flooded to AI providers.
  - **Multimodal Adapters:** OpenAI/Compat (`image_url` data URL), Anthropic (`source.type: "base64"`), Gemini (`inlineData`), and Ollama (`images`), gated by `CapabilityRegistry::ensure_vision_input_supported`.
  - **8 Intelligence Modes + Multi-Image Compare:** Visual Q&A, Scene Understanding, Object Recognition, OCR, Document Analysis, Diagram & Schema, Multi-Image Comparison, and Device Repair Guidance.
  - **Strict Privacy Indicators & Data Locality:** Pulsing `Camera Live` / `Screen Live` stop pill in `TitleBar`, `CAM`/`SCR` indicator on the floating orb, no auto-recording, and explicit `LocalOnly` vs `RemoteProvider` disclosure.

### Included in Phase 5 — Native Computer Use Engine
- **Cross-Platform Native Automation (`crates/aura-automation`):**
  - **OS Adapters (`DesktopDriver` trait):** macOS Accessibility (`System Events`) + `open` + CoreGraphics `CGEvent` (Intel `x86_64` & Apple Silicon), Windows UI Automation + Win32 `SendInput`/`SetCursorPos` + `explorer.exe`, and Linux X11 (`xdotool`/`wmctrl`) / Wayland (`wtype`/`ydotool`) with documented limitations in [docs/LINUX_AUTOMATION.md](./docs/LINUX_AUTOMATION.md).
  - **Guarded Filesystem Operations:** Alias-aware path expansion (`~/Downloads`, project folder), folder creation with existence verification, recursive search (skipping `.git`/`node_modules`/`target`), collision-safe Downloads organizer (`dry_run` preview + apply), and guarded delete refusing filesystem root and home dir.
  - **Playwright Browser Adapter (`scripts/browser-worker.mjs`):** Spawned Node worker supporting navigate, search, click, type, scroll, extract, and form fill with SSRF URL blocking and clean cancellation.
  - **Execution Loop (`OBSERVE → PLAN → ACT → VERIFY → CONTINUE`):** Verifies every significant action (e.g., matching launched app windows, confirming folder creation/deletion, optional verification screenshots via `aura-vision`).
  - **Safety & Emergency Stop:** Explicit approval ALWAYS required for all 6 high-risk categories (deleting files, sending messages, making purchases, submitting forms, privileged commands, modifying system settings) even in Session-Scoped mode; Read-Only blocks all non-Low actions; global emergency stop shortcut (`CommandOrControl+Shift+Escape`) and live TitleBar/Orb kill switch.
  - **Computer Control & Tasks UI:** Command launcher with 9 presets, 6-category approval matrix, OS driver & Playwright status inspector, 5-phase stepper, live progress/app/operation telemetry, verification screenshots, execution logs, Pause/Resume/Cancel, and Emergency Stop.

### Included in Phase 6 — AURA Mobile Companion
- **Secure Companion Gateway (`crates/aura-companion` + `src-tauri`):**
  - Persistent ECDSA P-256 self-signed TLS identity (`rcgen`) with SHA-256 certificate pinning fingerprint (`companion-cert.pem` / `companion-key.pem`, mode `0600` on Unix).
  - Single-use, short-lived QR pairing offers (`aura-pair://v1?...`) with CSPRNG secrets (`getrandom`), SHA-256 hashed session tokens, constant-time comparison (`subtle`), expiration, disconnect, and immediate revocation.
  - Adaptive bandwidth controller (`AdaptiveBandwidthController`) adjusting target FPS, resolution, and JPEG quality from EWMA frame size, RTT, and mobile foreground/background state.
  - Authorized phone camera frames routed directly into `VisionEngine` and listed in `list_camera_devices` as `companion:<device_id>`; task lifecycle/approval notifications broadcast to connected devices.
- **Desktop Companion UI (`Settings → Mobile Companion`, `Vision`, `Assistant`, `TitleBar`):**
  - Inline CSP-safe ISO/IEC 18004 QR code (`QrCodeSvg.tsx`), pinned TLS fingerprint display, live expiry countdown, paired device controls (`Use Phone Camera`, `Disconnect`, `Revoke Pairing`), and bandwidth/permission settings.
  - Natural-language `"Use my phone camera."` intent handling in `AssistantView` and live `Phone Cam · Stop` pill in `TitleBar`.
- **Native Mobile App (`mobile/` — React Native + Expo):**
  - Native `expo-camera` QR scanner & live preview/still/adaptive stream, `expo-av` voice input, `expo-secure-store` Keychain/Keystore session persistence, `expo-notifications` remote task alerts, `AppState` background pause guard (`backgroundGuard.ts`), and disconnect/revoke controls.

### Included in Phase 7 — Autonomous Agent Engine
- **Modular Orchestrator (`crates/aura-agents` + `src-tauri`):**
  - **7 Core Components:** Central `AgentOrchestrator`, `TaskPlanner`, policy-aware `ToolRegistry`, `AgentRuntime` (backed by `ModelHub`, `VisionEngine`, and filesystem helpers), `ExecutionManager` (concurrency `Semaphore` + pause/cancel/skip controls), `ContextManager` (bounded working memory + recovery checkpoints), and `ResultVerifier`.
  - **6 Optional Specialized Agents:** Research, Browser, Computer Use, Vision, Coding, and File Management — individually toggleable with tool scopes and model category assignments.
  - **Minimalist Routing:** Simple requests stay in `Direct` mode (0 specialists spawned); complex multi-step goals (e.g., comparing 5 aerospace engineering programs and creating a report) decompose into verified multi-step plans.
  - **Real-Time Voice Interruption:** Parses and executes `Stop`, `Wait`, `Continue`, `Skip this step`, `Change the target to …`, and `Do something else: …` with checkpoint-based state recovery.
  - **Task Control Center UI (`AgentsView.tsx`):** Live Active/Pending/Completed/Failed tabs, concurrency cap (`1–6`), specialized agent toggles, step verification badges, voice interruption bar, and chronological Activity & History trace.

### Included in Phase 8 — AURA Memory System
- **Local-First Memory Engine (`crates/aura-memory` + `src-tauri`):**
  - **SQLite WAL + FTS5 + Migrations:** Local database (`memory.sqlite3`) with idempotent `schema_migrations`, FTS5 keyword index, retention pruning (skipping pinned items), and 6 memory types (`user_preference`, `personal_instruction`, `project_info`, `task_history`, `conversation_summary`, `frequent_workflow`).
  - **Hybrid Keyword & Local Semantic Retrieval:** Combines FTS5 keyword search with a zero-cloud 256-dim local vector similarity index (stemmed unigrams + char 3-grams) and pinned boost.
  - **Bounded Context Injection:** `run_assistant_prompt` retrieves only top relevant entries above threshold within `max_context_items` and `max_context_chars` — never dumping the entire memory DB into a model request.
  - **Strict Privacy Guard (`MemoryPrivacyGuard`):** Automatically blocks passwords, API keys, private keys, payment-card numbers, and raw camera/media recordings across manual saves, summaries, and JSON imports.
  - **Duplicate Detection & Summarization:** Exact SHA-256 content hash and cosine/Jaccard near-duplicate merging plus privacy-filtered conversation summarization.
  - **Memory Management UI (`MemoryView.tsx`):** View, search, filter by type, add, summarize, edit inline, pin, delete, test relevance retrieval budgets, export/import JSON, keep local-only, and disable memory completely.

### Included in Phase 9 — MCP and Plugin Ecosystem
- **MCP Client & Plugin Runtime (`crates/aura-mcp` + `src-tauri`):**
  - Supports local `stdio` MCP servers (`env_clear()` + secret scrubbing, shell metacharacter blocking, timeouts, clean kill on quit) and remote `streamable_http` / `sse` endpoints (SSRF/DNS/IPv6-mapped blocking, `redirect::Policy::none()`, OS Keychain auth headers).
  - Automatic tool discovery, JSON Schema validation (max 64 KB, depth ≤ 12), runtime argument validation, sensitive tool classification, explicit one-time approval gates, per-tool enable/disable toggles, granular plugin permission grants, and audit execution logs.
- **Open-Source Plugin SDK & Examples:**
  - Zero-dependency Node ESM SDK: [packages/aura-plugin-sdk/](./packages/aura-plugin-sdk/)
  - Runnable examples: [calendar-mcp-plugin](./examples/plugins/calendar-mcp-plugin/), [devtools-file-plugin](./examples/plugins/devtools-file-plugin/), and [mcp-config.example.json](./examples/plugins/mcp-config.example.json).
  - Developer guides: [docs/PLUGIN_DEVELOPMENT.md](./docs/PLUGIN_DEVELOPMENT.md) and [docs/MCP_INTEGRATION.md](./docs/MCP_INTEGRATION.md).
- **MCP & Plugins Studio UI (`McpPluginsView.tsx`):** Manage MCP servers, inspect discovered tools/schemas, test-call tools, install `aura-plugin.json` manifests, grant/revoke permissions, approve/deny sensitive calls, and inspect audit logs.

### Included in Phase 10 — Production Desktop Release (`v1.0.0` Prep)
- **Cross-Platform Packaging & Hardening:** macOS Hardened Runtime (`Entitlements.plist`, DMG layout, `NSLocalNetworkUsageDescription`, `LSApplicationCategoryType`), Windows NSIS + WiX `.msi`, Linux `.AppImage` + `.deb` + `.rpm`, split least-privilege capabilities (`main-privileged.json`), strengthened WebView CSP, and release profile (`lto = "thin"`, `opt-level = "s"`, `strip = "symbols"`).
- **Lifecycle & Performance:** Idempotent `AppState::shutdown_all()` across quit command, tray quit, menu quit, and `RunEvent::Exit`; SQLite WAL checkpointing + `0600` file permissions on `settings.json` and `memory.sqlite3`; `React.lazy` route splitting + Rollup vendor chunking; idle timer cleanup for expired QR offers.
- **CI/CD & Open-Source Release Suite:** Tag-driven `.github/workflows/release.yml` with `SHA256SUMS.txt`, [SECURITY.md](./SECURITY.md), [CHANGELOG.md](./CHANGELOG.md), [docs/SECURITY_AUDIT.md](./docs/SECURITY_AUDIT.md), [docs/DEVELOPER_GUIDE.md](./docs/DEVELOPER_GUIDE.md), [docs/API_REFERENCE.md](./docs/API_REFERENCE.md), [docs/RELEASE_NOTES_v1.0.0.md](./docs/RELEASE_NOTES_v1.0.0.md), and [docs/RELEASE_VALIDATION_CHECKLIST.md](./docs/RELEASE_VALIDATION_CHECKLIST.md).

### Included in Phase 11 — Always-Available Desktop Assistant (`aura-core` v10)
- **Persistent Floating Orb (`OrbApp.tsx` + `src-tauri/src/windows.rs`):** Configurable size (`Compact` 220px, `Standard` 276px, `Large` 332px), anchor presets (`Bottom Right`, `Bottom Left`, `Top Right`, `Top Left`) plus debounced custom drag coordinates (`>= 4px` write threshold), optional always-on-top for both Orb and Studio, and inline Quick Voice, Global Mic Kill Switch, Quick Screenshot Analysis, Quick Task execution, and Persistent Notification toast controls.
- **5 Global Activation Shortcuts (`src-tauri/src/shortcuts.rs`):** `Toggle Floating Orb` (`Alt+Space`), `Toggle AURA Studio` (`CmdOrCtrl+Shift+A`), `Quick Voice` (`Alt+Shift+V`), `Quick Screenshot` (`Alt+Shift+S`), and `Toggle Microphone` (`Alt+Shift+M`) plus global Emergency Stop with collision validation across all bindings.
- **Hardware Microphone Kill Switch & Low-Power Background Audio (`crates/aura-audio`):** `VoiceEngine::set_global_mic_disabled(true)` immediately drops `cpal` input/output streams, cancels active generations, flushes playback buffers, and refuses capture sessions; wake-word standby applies a low-power RMS pre-gate (`< 0.0015`) before DSP resampling. Visible `Mic Live` / `Mic Disabled` / `Mic Ready` pill in `TitleBar`, `MIC` / `OFF` badge on the orb, and tray toggle.
- **Persistent Task Notifications & Controls:** Task completion, failure, approval, and quick-screenshot alerts persist in the `TitleBar` notification center and optionally on the orb until dismissed; tray menu adds Quick Voice, Quick Screenshot, Disable Microphone Globally, and Hide Assistant.

### Project Status (Phases 1–11 Implemented; Clean-Machine Native QA Pending)
All 11 phases are implemented in the repository. **Do not treat binaries as production-ready until native installers are compiled via CI or a fixed toolchain and signed off on clean machines using [docs/RELEASE_VALIDATION_CHECKLIST.md](./docs/RELEASE_VALIDATION_CHECKLIST.md).**

## Quick Start

See [INSTALL.md](./INSTALL.md) for platform prerequisites and installer build instructions.

```bash
npm install
npm run typecheck
npm test
npm run build
npm run tauri:dev
```

## License

Dual-licensed under either **MIT** ([LICENSE-MIT](./LICENSE-MIT)) or **Apache-2.0** ([LICENSE-APACHE](./LICENSE-APACHE)) at your option. Third-party dependency notes are tracked in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
