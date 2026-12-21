# Project AURA v1.1.0 Release Notes

## What's New

- **Official Website URL (`website_url`) for Every AI Provider:** Store each provider's official website or API console link alongside your **API Key** and **API Request URL (`base_url`)**. Click the website link directly on any provider card or inside the editor to open it safely in your OS default browser (`open` on macOS, `cmd /C start` on Windows, `xdg-open` on Linux) — strictly validated to `http://` and `https://` URLs with no embedded credentials or shell metacharacters.
- **Automatic Connection Engine (Save + Startup + Batch):**
  - **Auto-Connect on Save:** Saving or adding a provider with an API key (or local Ollama/loopback endpoint) automatically probes the endpoint, discovers available models, fills in placeholder model IDs (`local-model` / `custom-model`), and activates the provider & core routing if no other provider is connected yet.
  - **Auto-Connect on Startup:** On desktop launch, AURA probes all enabled auto-connect providers concurrently in the background without blocking startup or throwing auth noise for unconfigured cloud presets.
  - **Auto-Connect All:** One-click button in Model Hub, Home, and Assistant views to reconnect all ready providers.
  - **Resilient Gateway Probing:** If an OpenAI-compatible gateway omits `GET /models` (`404`/`405`), AURA automatically falls back to a minimal `POST /chat/completions` health check.
- **Smart API Request URL Normalization:** Pasted OpenAI-compatible endpoints ending in `/chat/completions`, `/completions`, or `/models` are normalized automatically on both frontend and Rust backend.
- **One-Click Quick Setup Presets:** Added presets for **DeepSeek**, **OpenRouter**, **SiliconFlow (硅基流动)**, **Moonshot (Kimi)**, **Zhipu GLM (智谱)**, **OpenAI**, **Anthropic (Claude)**, **Google Gemini**, **Groq**, **Ollama (Local)**, and **LM Studio (Local)**. Click a preset, paste your API key, and click **Add Provider** to auto-connect immediately.
- **Desktop UX Polish:**
  - Live AI connection status pill in the **TitleBar** (clickable to jump to Model Hub).
  - Updated **Home** view (`v1.1.0` badge, live connected provider status, one-click Connect/Auto-Connect CTA, clickable Active Provider card) — removed stale Phase 1/2 development labels.
  - Inline connection banner in **Assistant** view when the selected route isn't connected yet.

## Supported Installers

| Platform | Architecture | Package Formats |
| -------- | ------------ | --------------- |
| macOS 12.3+ | Apple Silicon (`arm64`) | `.dmg` (`AURA_1.1.0_aarch64.dmg`) |
| macOS 12.3+ | Intel (`x86_64`) | `.dmg` (`AURA_1.1.0_x64.dmg`) |
| Windows 10/11 | `x64` | NSIS `.exe` (`AURA_1.1.0_x64-setup.exe`) + WiX `.msi` (`AURA_1.1.0_x64_en-US.msi`) |
| Linux | `x64` | `.AppImage`, `.deb`, `.rpm` |

Verify downloaded installers against `SHA256SUMS.txt` attached to the GitHub Release.
