# Project AURA v1.1.1 Release Notes (Hotfix)

## Fixes

- **Fixed Instant Crash (`SIGABRT`) in Computer Control, Mobile Companion & Autonomous Agents:**
  - Root cause: synchronous Tauri 2 commands (`start_computer_task`, `start_companion_gateway`, `submit_agent_task`, etc.) ran on a thread without an entered Tokio runtime, so calling `tokio::spawn(...)` panicked and aborted the release binary (`panic = "abort"`).
  - Fix: Converted those Tauri commands to `async fn` so they run directly on Tauri's Tokio runtime, AND added a defensive `spawn_async()` fallback inside `aura-automation`, `aura-companion`, and `aura-agents` so calling those engines outside a Tokio runtime can never panic.
- **Improved `"Open the Safari"` & Chinese App Launch Commands:**
  - Cleaned leading articles/suffixes (`the`, `a`, `an`, `app`, `application`) and added Chinese aliases (`浏览器` → `Safari`, `谷歌浏览器` → `Google Chrome`, `终端` → `Terminal`, `访达` → `Finder`, `备忘录` → `Notes`, `微信` → `WeChat`).
  - Removed the redundant standalone `ListWindows` step after launching an app so opening Safari/Chrome works immediately even before macOS `System Events` Automation permission is granted.
  - Added an **Open Safari** quick preset button in Computer Control.

## Supported Installers

| Platform | Architecture | Package Formats |
| -------- | ------------ | --------------- |
| macOS 12.3+ | Apple Silicon (`arm64`) | `.dmg` (`AURA_1.1.1_aarch64.dmg`) |
| macOS 12.3+ | Intel (`x86_64`) | `.dmg` (`AURA_1.1.1_x64.dmg`) |
| Windows 10/11 | `x64` | NSIS `.exe` (`AURA_1.1.1_x64-setup.exe`) + WiX `.msi` (`AURA_1.1.1_x64_en-US.msi`) |
| Linux | `x64` | `.AppImage`, `.deb`, `.rpm` |

Verify downloaded installers against `SHA256SUMS.txt` attached to the GitHub Release.
