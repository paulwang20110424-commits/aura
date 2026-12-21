# Project AURA Developer Guide

This guide covers setting up a development environment, navigating the Rust + TypeScript workspace, adding features, running tests, and producing cross-platform installers.

## 1. Repository Layout

```text
aura/
├── crates/
│   ├── aura-core/          # Shared schemas (v9), validation, atomic settings store
│   ├── aura-providers/     # Model Hub, OS Keychain store, SSRF guards, usage tracking
│   ├── aura-audio/         # Live Voice engine, VAD, streaming pipelines, barge-in
│   ├── aura-vision/        # Camera & screen capture, frame sampling, VQA/OCR
│   ├── aura-automation/    # OS computer-use adapters, Playwright runner, approvals
│   ├── aura-companion/     # ECDSA P-256 wss:// gateway, QR pairing, bandwidth control
│   ├── aura-agents/        # Orchestrator, planner, specialized agents, cancellation
│   ├── aura-memory/        # SQLite WAL + FTS5 + local embeddings, privacy guard
│   └── aura-mcp/           # MCP client (stdio + HTTP), PluginRegistry, security
├── src-tauri/              # Tauri 2 shell, tray, menu bar, shortcuts, capabilities
├── src/                    # React 19 + TypeScript + Tailwind v4 + shadcn/ui frontend
├── packages/aura-plugin-sdk/ # Zero-dependency Node ESM MCP stdio plugin SDK
├── examples/plugins/       # Runnable Calendar & DevTools MCP plugins + config example
├── mobile/                 # React Native (Expo) companion app
├── scripts/                # Cross-platform build scripts, icon generator, browser worker
└── docs/                   # Architecture, API, security, plugin, and release docs
```

## 2. Local Development Setup

### Prerequisites
- **Node.js 20+** and `npm` (or `bun`).
- **Rust 1.78+** via `rustup`.
- **Platform SDKs:**
  - macOS: Xcode Command Line Tools (`xcode-select --install`).
  - Windows: Visual Studio Build Tools 2022 (C++ workload) + WebView2.
  - Linux (Debian/Ubuntu): `libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev`.

### Commands
```bash
npm install
npm run tauri:dev        # Launch full native Tauri 2 desktop app with HMR
npm run dev              # Frontend UI preview harness only (no native IPC)
```

For the optional mobile companion:
```bash
cd mobile && npm install && npx expo start
```

## 3. Adding a Tauri IPC Command

1. Define shared request/response types in the relevant `crates/aura-*` crate (and `aura-core` if persisted in `AuraSettings`).
2. Add the `#[tauri::command]` handler in `src-tauri/src/commands.rs`, validating all inputs and redacting secrets before returning errors.
3. Register the command in `tauri::generate_handler![...]` inside `src-tauri/src/lib.rs`.
4. Add matching TypeScript types in `src/types/aura.ts` and IPC + preview-harness methods in `src/lib/ipc.ts`.
5. Keep privileged capabilities scoped to `src-tauri/capabilities/main-privileged.json` rather than granting them to `orb`.
6. Update `docs/API_REFERENCE.md` and add unit/integration tests.

## 4. Testing & Quality Checks

```bash
# Frontend
npm run typecheck
npm test
npm run build

# Plugin SDK & example MCP plugins
node --check packages/aura-plugin-sdk/index.mjs \
  examples/plugins/calendar-mcp-plugin/index.mjs \
  examples/plugins/devtools-file-plugin/index.mjs

# Rust workspace
cargo test --workspace
```

## 5. Performance Profiling Guidelines

- **Startup:** Keep `HomeView` eager and secondary views lazy-loaded via `React.lazy` in `src/windows/MainApp.tsx`. Check split chunks after `npm run build` in `dist/assets/`.
- **Idle CPU/RAM:** Do not run polling `setInterval` loops when views or pairing offers are inactive. Use Tauri push events (`aura://*`) instead of polling backend state.
- **SQLite:** Keep `PRAGMA cache_size = -8000` (8 MB max page cache) and checkpoint WAL files during shutdown via `MemoryEngine::checkpoint()`.
- **Media & Audio:** Stop capture streams immediately on session end, tab close, or `AppState::shutdown_all()`. Verify idle CPU remains `< 1–2%` on target hardware.

## 6. Cross-Platform Packaging

```bash
./scripts/build-macos.sh x86_64-apple-darwin       # Intel Mac (.app + .dmg)
./scripts/build-macos.sh aarch64-apple-darwin      # Apple Silicon (.app + .dmg)
./scripts/build-linux.sh x86_64-unknown-linux-gnu  # Linux (.AppImage + .deb + .rpm)
# On Windows PowerShell:
.\scripts\build-windows.ps1                        # Windows (.msi + NSIS .exe)
```

Tagging a commit `v*` triggers `.github/workflows/release.yml`, which builds all four desktop targets, generates `SHA256SUMS.txt`, and opens a draft GitHub Release.
