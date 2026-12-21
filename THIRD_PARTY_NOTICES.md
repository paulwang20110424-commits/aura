# Third-Party Notices

AURA is dual-licensed under MIT OR Apache-2.0. Major direct dependencies and their licenses:

## Rust (`Cargo.toml`)
- `tauri`, `tauri-build`, `tauri-plugin-global-shortcut`, `tauri-plugin-autostart`, `tauri-plugin-single-instance` — MIT OR Apache-2.0
- `serde`, `serde_json` — MIT OR Apache-2.0
- `thiserror` — MIT OR Apache-2.0
- `tracing`, `tracing-subscriber` — MIT
- `reqwest` (rustls-tls) — MIT OR Apache-2.0
- `keyring` — MIT OR Apache-2.0
- `tokio`, `futures-util`, `async-trait`, `url` — MIT / Apache-2.0
- `cpal` — Apache-2.0
- `tokio-tungstenite`, `tokio-util`, `base64` — MIT / Apache-2.0
- `image` (jpeg, png) — MIT OR Apache-2.0
- `rcgen`, `tokio-rustls`, `rustls`, `rustls-pemfile`, `sha2`, `subtle`, `getrandom` — MIT OR Apache-2.0
- `rusqlite` (`bundled` SQLite 3) — MIT (SQLite itself is Public Domain)
- Optional runtime dependency for browser automation: `playwright` / `playwright-core` — Apache-2.0 (loaded dynamically by `scripts/browser-worker.mjs` only if installed by the user)

## JavaScript / TypeScript (`package.json`)
- `react`, `react-dom` — MIT
- `vite`, `@vitejs/plugin-react` — MIT
- `tailwindcss`, `@tailwindcss/vite` — MIT
- `lucide-react` — ISC
- `@radix-ui/react-*` — MIT
- `class-variance-authority` — Apache-2.0
- `clsx`, `tailwind-merge` — MIT
- `@tauri-apps/api`, `@tauri-apps/cli`, `@tauri-apps/plugin-*` — MIT OR Apache-2.0
- `vitest`, `@testing-library/*`, `jsdom` — MIT
- `qrcode`, `@types/qrcode` — MIT
- Mobile Companion (`mobile/`): `expo`, `expo-camera`, `expo-av`, `expo-secure-store`, `expo-notifications`, `expo-application`, `react-native` — MIT

Run `cargo metadata` or `npm ls` for the full transitive dependency tree after installing toolchains.
