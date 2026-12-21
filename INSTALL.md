# Installation & Build Guide

## 1. End-User Installation (Prebuilt Packages)

Download the installer matching your operating system and architecture from GitHub Releases and verify its checksum against `SHA256SUMS.txt`.

### macOS 12.3+ (Intel `x86_64` & Apple Silicon `arm64`)
1. Open the downloaded `.dmg` (`x86_64` for Intel Macs, `aarch64` for Apple Silicon).
2. Drag **AURA** into **Applications**.
3. Launch **AURA** from Spotlight or Applications (no browser or dev server required).
4. If the build is unsigned/ad-hoc signed, right-click `AURA.app` → **Open** on first launch, or run `xattr -cr /Applications/AURA.app`.
5. Grant **Microphone**, **Camera**, **Screen Recording**, **Local Network**, and **Accessibility** permissions when prompted in **System Settings → Privacy & Security**.

### Windows 10/11 (`x64`)
1. Run the downloaded NSIS `.exe` (`currentUser` install, no admin required) or WiX `.msi` installer.
2. Launch **AURA** from the Start Menu. WebView2 is built into Windows 11 and bootstrapped automatically on Windows 10.
3. Grant Microphone/Camera access when prompted in **Settings → Privacy & security**.
4. To uninstall, open **Settings → Apps → Installed apps → AURA → Uninstall**.

### Linux (`x64`)
- **AppImage:** `chmod +x AURA_*.AppImage && ./AURA_*.AppImage`
- **Debian/Ubuntu (`.deb`):** `sudo apt install ./AURA_*.deb`
- **Fedora/RHEL (`.rpm`):** `sudo dnf install ./AURA-*.rpm`
- Note: On Wayland sessions, global shortcut registration and floating orb positioning depend on desktop compositor portal support. See [docs/LINUX_AUTOMATION.md](./docs/LINUX_AUTOMATION.md).

## 2. Build-from-Source Prerequisites by Platform

### macOS (Intel `x86_64` & Apple Silicon `aarch64`)
- macOS 12.3 or later (tested targeting Intel macOS 14 `x86_64`).
- **Xcode Command Line Tools** (full Xcode is not required):
  ```bash
  xcode-select --install
  # Verify:
  clang --version && git --version && xcrun --show-sdk-path
  ```
  If Command Line Tools are corrupted on an existing machine:
  ```bash
  sudo rm -rf /Library/Developer/CommandLineTools
  xcode-select --install
  ```
- Rust (`rustup`, stable 1.78+), Node.js 20+, Python 3 (for icon regeneration).

### Windows 10/11 (`x86_64-pc-windows-msvc`)
- Visual Studio Build Tools 2022 with **Desktop development with C++** workload.
- WebView2 Runtime (built into Windows 11; automatically bootstrapped on Windows 10).
- Rust (`rustup`), Node.js 20+.

### Linux (`x86_64-unknown-linux-gnu`)
- Debian/Ubuntu system packages:
  ```bash
  sudo apt-get update && sudo apt-get install -y \
    libwebkit2gtk-4.1-dev build-essential curl wget file \
    libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
  ```
- Note: On Wayland sessions, global shortcut registration and floating orb positioning depend on desktop compositor portal support. X11 supports both natively.

## 2. Running in Development

```bash
npm install
npm run tauri:dev
```

## 3. Building Installable Packages

### macOS (`.app` + `.dmg`)
```bash
./scripts/build-macos.sh x86_64-apple-darwin
# Or on Apple Silicon:
./scripts/build-macos.sh aarch64-apple-darwin
# Or universal binary:
./scripts/build-macos.sh universal-apple-darwin
```

### Windows (`.msi` + NSIS `.exe`)
```powershell
.\scripts\build-windows.ps1
```

### Linux (`.AppImage` + `.deb`)
```bash
./scripts/build-linux.sh x86_64-unknown-linux-gnu
```

## 4. Regenerating Icons

```bash
npm run icons:generate
```
Generates PNG sizes (`32`, `128`, `256`, `1024`), monochrome menu bar template icon (`tray-icon.png`), Windows `icon.ico`, and macOS `icon.icns` using only the Python 3 standard library.
