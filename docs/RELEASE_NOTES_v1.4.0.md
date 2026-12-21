# Project AURA v1.4.0 Release Notes

## Highlights

- **Keyboard Shortcuts Cheat Sheet (`?`):**
  - Press `?` anywhere outside an input field (or choose **Show Keyboard Shortcuts** in the `⌘K` / `Ctrl+K` Command Palette) to open a clean native-style overlay listing every global desktop shortcut, emergency stop hotkey, and in-app navigation binding.
- **Safe Settings Backup & Restore (Non-Secret JSON):**
  - Export and import preferences, window settings, shortcuts, and provider profiles as portable versioned JSON (`aura-settings-backup-v1`) directly from **Settings → Safety**.
  - Recursive security sanitizer defensively strips forbidden credential fields on export and rejects imported files containing any secret key names (`api_key`, `auth_token`, `password`, `private_key`, `secret`, etc.) — API keys always remain inside OS Keychain / Credential Manager.
- **Live Vision Studio Polish:**
  - Replaced the stale `Phase 4 Active` badge with `Multimodal`.
  - Added one-click **Copy Result** button (with instant `Copied` feedback) and a **Recent Analyses** history strip (last 6 analyses in session) with quick restore and copy actions.
- **Tasks Recent Runs History:**
  - `Tasks` now records the last 8 finished computer-control runs (`completed`, `failed`, `cancelled`, `emergency_stopped`) with step counts, timestamps, and error summaries for quick review.

## Supported Installers

| Platform | Architecture | Package Formats |
| -------- | ------------ | --------------- |
| macOS 12.3+ | Apple Silicon (`arm64`) | `.dmg` (`AURA_1.4.0_aarch64.dmg`) |
| macOS 12.3+ | Intel (`x86_64`) | `.dmg` (`AURA_1.4.0_x64.dmg`) |
| Windows 10/11 | `x64` | NSIS `.exe` (`AURA_1.4.0_x64-setup.exe`) + WiX `.msi` (`AURA_1.4.0_x64_en-US.msi`) |
| Linux | `x64` | `.AppImage`, `.deb`, `.rpm` |

Verify downloaded installers against `SHA256SUMS.txt` attached to the GitHub Release.
