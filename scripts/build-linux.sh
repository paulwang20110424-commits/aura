#!/usr/bin/env bash
set -euo pipefail

# Build Project AURA for Linux x64 (AppImage + .deb).
# Required system libraries on Debian/Ubuntu:
#   sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file \
#     libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev

TARGET="${1:-x86_64-unknown-linux-gnu}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$ROOT_DIR"

echo "==> Checking Linux WebKitGTK / AppIndicator prerequisites..."
for pkg in webkit2gtk-4.1 ayatana-appindicator3-0.1; do
  if ! pkg-config --exists "$pkg" 2>/dev/null; then
    echo "WARNING: pkg-config could not find '$pkg'. Install system dev headers before building." >&2
  fi
done

rustup target add "$TARGET"

if [ ! -f "src-tauri/icons/icon.png" ]; then
  echo "==> Generating application icons..."
  python3 scripts/generate-icons.py
fi

echo "==> Running frontend typecheck, tests, SDK check, and Rust workspace tests..."
npm run typecheck
npm test
node --check packages/aura-plugin-sdk/index.mjs examples/plugins/calendar-mcp-plugin/index.mjs examples/plugins/devtools-file-plugin/index.mjs
cargo test --workspace

echo "==> Building Tauri 2 Linux bundle (AppImage + deb + rpm)..."
npx tauri build --target "$TARGET"

BUNDLE_DIR="src-tauri/target/$TARGET/release/bundle"
echo "==> Done! Built bundles in $BUNDLE_DIR:"
find "$BUNDLE_DIR" -maxdepth 2 \( -name "*.AppImage" -o -name "*.deb" -o -name "*.rpm" \) -exec sha256sum {} + 2>/dev/null || true
