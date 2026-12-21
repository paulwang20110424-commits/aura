# Architecture Overview

## Layered Structure

```text
aura/
├── crates/aura-core/     # Pure Rust domain logic (GUI-free, unit-tested)
│   ├── providers.rs      # ProviderProfile, 7 ModelCategory types, capabilities, routing
│   ├── presence.rs       # OrbSize, OrbPositionPreset, DesktopNotification & prefs (Phase 11)
│   ├── settings.rs       # Versioned v10 settings schema & atomic 0600 JSON persistence
│   ├── shortcuts.rs      # Global shortcut validator & normalizer
│   ├── platform.rs       # Compile-time + runtime OS/arch/session capability flags
│   └── state.rs          # AssistantMode & RuntimeSnapshot types
├── crates/aura-providers/# Universal Model Hub runtime
│   ├── security.rs       # SSRF/DNS/IPv6-mapped validation, redirect=none, secret redaction
│   ├── credentials.rs    # OS Keychain / Credential Manager / Secret Service via keyring
│   ├── capabilities.rs   # Conservative capability registry & probe merging
│   ├── types.rs          # Unified request/response/stream types & UsageLedger
│   ├── router.rs         # ModelHub 7-category router, fallback, & test coordinator
│   └── adapters/         # OpenAI/Compat, Anthropic, Gemini, Ollama, Custom HTTP
├── crates/aura-audio/    # Real-time full-duplex Live Voice Engine
│   ├── state.rs          # 7 VoiceState values, GenerationGate & CancellationToken
│   ├── dsp.rs            # HPF noise filter, adaptive VAD, barge-in, resampler, WAV
│   ├── playback.rs       # Instant-flush generation-tagged ring buffer
│   ├── devices.rs        # Cross-platform cpal mic/speaker I/O
│   ├── pipelines/        # Realtime S2S WebSocket + STT->LLM->Streaming TTS
│   └── engine.rs         # VoiceEngine session & context orchestrator
├── crates/aura-vision/   # Multimodal Live Vision Engine
│   ├── types.rs          # Camera, ScreenRegion, DataLocality, VisionTaskKind
│   ├── processing.rs     # Downscaling, JPEG compression, crop, 16x16 change detection
│   ├── devices.rs        # Native camera enumeration & authorized screenshot capture
│   └── engine.rs         # VisionEngine privacy flags & multimodal ModelHub dispatch
├── crates/aura-automation/# Native Computer Use Engine (Phase 5)
│   ├── types.rs          # ExecutionPhase, TaskStatus, HighRiskCategory, DesktopAction
│   ├── safety.rs         # Mandatory 6-category SafetyGate & global EmergencyStop
│   ├── drivers/          # DesktopDriver trait + macOS, Windows, Linux, filesystem
│   ├── browser.rs        # Playwright worker adapter with SSRF URL validation
│   ├── planner.rs        # Desktop command & compound "Open X and Y" planner
│   └── engine.rs         # OBSERVE->PLAN->ACT->VERIFY->CONTINUE loop orchestrator
├── scripts/browser-worker.mjs # Isolated Playwright Node worker
├── docs/LINUX_AUTOMATION.md   # X11 vs Wayland capability matrix & limits
├── crates/aura-companion/# Secure TLS Mobile Companion Gateway (Phase 6)
│   ├── types.rs          # PairingOffer, PairedDeviceInfo, BandwidthAllocation
│   ├── tls.rs            # ECDSA P-256 identity (rcgen) & SHA-256 pinning
│   ├── pairing.rs        # Single-use CSPRNG tickets & SHA-256 token store
│   ├── bandwidth.rs      # Adaptive FPS/quality/res & background pause
│   ├── protocol.rs       # Bidirectional WebSocket JSON message contracts
│   └── gateway.rs        # wss:// listener routing frames & task notifications
├── mobile/               # React Native + Expo native companion app
│   ├── src/protocol/     # Pure TS pairing URI parser & adaptive planner
│   ├── src/services/     # SecureStore session, AppState guard, CompanionClient
│   └── src/screens/      # Pairing, Camera, Voice, Tasks, Status screens
├── crates/aura-agents/   # Autonomous Agent Engine (Phase 7)
│   ├── types.rs          # AgentKind, ExecutionPlan, InterruptionCommand, parser
│   ├── tools.rs          # Policy-aware ToolRegistry
│   ├── context.rs        # Bounded working memory & recovery checkpoints
│   ├── planner.rs        # Simple-Direct vs multi-step specialist planner
│   ├── verifier.rs       # Step & deliverable verification + retry classifier
│   ├── runtime.rs        # ModelHub/Vision/FS specialist StepExecutor
│   ├── execution_manager.rs # Bounded concurrency Semaphore & cancel/pause/skip
│   └── orchestrator.rs   # Central lifecycle & voice interruption orchestrator
├── crates/aura-memory/   # Persistent SQLite Memory Engine (Phase 8)
│   ├── types.rs          # 6 MemoryKind categories, context selection, bundles
│   ├── guard.rs          # Privacy guard blocking secrets, API keys & media blobs
│   ├── embeddings.rs     # Zero-cloud 256-dim local semantic vectorizer
│   ├── dedup.rs          # Exact SHA-256 + near-duplicate detection
│   ├── summarizer.rs     # Privacy-filtered conversation/task summarizer
│   └── store.rs          # SQLite WAL + FTS5 + migrations + export/import
├── crates/aura-mcp/      # MCP Client & Plugin Ecosystem (Phase 9)
│   ├── types.rs          # Server status, ToolInfo, PluginManifest, AuditLog
│   ├── security.rs       # JSON Schema/arg validation, env scrubbing, sensitivity
│   ├── transport.rs      # Isolated stdio & SSRF-hardened Streamable HTTP clients
│   ├── plugins.rs        # PluginRegistry for external aura-plugin.json manifests
│   └── manager.rs        # McpEcosystemManager permissions, approvals & shutdown
├── packages/aura-plugin-sdk/ # Zero-dep Node ESM JSON-RPC 2.0 MCP plugin SDK
├── examples/plugins/     # Runnable calendar & devtools MCP example plugins
├── src-tauri/            # Tauri 2 native desktop shell
│   ├── src/lib.rs        # Plugin setup, lifecycle, RunEvent::Reopen & ExitRequested
│   ├── src/windows.rs    # Main & Floating Orb window orchestration
│   ├── src/tray.rs       # System tray / macOS menu bar template icon & menu
│   ├── src/shortcuts.rs  # Live global shortcut registration & rollback
│   ├── src/autostart.rs  # OS login-item synchronization
│   ├── src/platform.rs   # Dock activation policy, overlay titlebar, macOS menu bar
│   └── src/commands.rs   # Typed IPC command handlers
└── src/                  # Bundled React 19 + TypeScript + Tailwind v4 + shadcn/ui
    ├── windows/          # MainApp.tsx (Studio) & OrbApp.tsx (Floating Orb)
    ├── features/         # 11 modular feature views
    ├── components/ui/    # Accessible primitives incl. native <dialog closedby="any">
    ├── components/shell/ # Sidebar, TitleBar, AuraOrbMark, QuitDialog
    └── lib/ipc.ts        # Strict Tauri IPC adapter + explicit preview harness detection
```

## Security & Privacy Design
- **No plaintext secrets:** `AuraSettings` intentionally excludes API keys; secrets are stored strictly in OS native keychains (`keyring`). `settings.json` and `memory.sqlite3` enforce `0600` mode on Unix.
- **Least-privilege capabilities:** `src-tauri/capabilities/default.json` grants only basic window/event permissions to `["main", "orb"]`, while `main-privileged.json` restricts `global-shortcut` and `autostart` strictly to `["main"]`.
- **Hardened Content Security Policy:** Configured in `src-tauri/tauri.conf.json` with `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, and strict `connect-src`.
- **Graceful Shutdown & WAL Checkpointing:** `AppState::shutdown_all()` idempotently stops voice, vision, computer-use tasks, companion gateway, agents, and MCP subprocesses, then checkpoints `memory.sqlite3`.
- **No fake native behavior:** When rendered outside Tauri (e.g., unit tests or Vite preview), `src/lib/ipc.ts` explicitly reports `runtimeKind = 'preview'` and renders a visible notice banner.

See [docs/SECURITY_AUDIT.md](./docs/SECURITY_AUDIT.md), [docs/DEVELOPER_GUIDE.md](./docs/DEVELOPER_GUIDE.md), and [docs/API_REFERENCE.md](./docs/API_REFERENCE.md).
