# Linux Desktop Automation Support & Limitations

Project AURA's `aura-automation` Linux driver (`crates/aura-automation/src/drivers/linux.rs`) detects the active display server (`XDG_SESSION_TYPE`, `WAYLAND_DISPLAY`, `DISPLAY`) and honestly reports what is supported without attempting to bypass compositor security boundaries.

## Capability Matrix

| Capability | X11 Session | Wayland Session (GNOME / KDE / wlroots) |
| --- | --- | --- |
| Application launching (`gtk-launch` / `xdg-open`) | Supported | Supported |
| Open folders/files (`xdg-open`) | Supported | Supported |
| Filesystem operations (create, search, organize, guarded delete) | Supported | Supported |
| Playwright browser automation (`scripts/browser-worker.mjs`) | Supported | Supported |
| Window listing & focus (`wmctrl`) | Supported (if `wmctrl` installed) | Restricted by compositor isolation |
| Mouse click / scroll / keys (`xdotool`) | Supported (if `xdotool` installed) | Restricted (blocked by Wayland design) |
| Keyboard typing (`wtype` / `ydotool`) | Supported via `xdotool` | Best-effort on wlroots (`wtype`) or `ydotool` daemon |
| UI Accessibility tree (AT-SPI2) | Planned (DBus bridge) | Planned (DBus bridge) |
| Screen capture (`xdg-desktop-portal` / `scrot` / `grim`) | Supported via native capture tools | Requires compositor portal consent |

## Recommended Setup

### Ubuntu / Debian (X11)
```bash
sudo apt install xdotool wmctrl xdg-utils
```

### Wayland Notes
- Modern Wayland sessions deliberately prohibit arbitrary background apps from injecting global pointer/keyboard events or inspecting other apps' window titles.
- AURA **never** weakens or bypasses compositor isolation.
- On Wayland, prefer:
  1. **Playwright Browser Automation** for web workflows.
  2. **Native filesystem operations** for organizing/searching/creating files.
  3. **`gtk-launch` / `xdg-open`** for launching apps and folders.
  4. Optional `wtype` (on Sway/Hyprland/wlroots compositors) or `xdg-desktop-portal` RemoteDesktop integration where explicitly consented by the user.

## Safety & Emergency Stop

All six high-risk categories (deleting files, sending messages, making purchases, submitting forms, running privileged commands, and modifying system settings) always require explicit user approval on Linux regardless of display server. Pressing `Ctrl+Shift+Escape` (configurable) or clicking **Emergency Stop** immediately cancels running tasks and kills any active Playwright worker process.
