#!/usr/bin/env bash
set -euo pipefail

# Build Project AURA for macOS (Intel x86_64, Apple Silicon aarch64, or universal).
# Usage:
#   ./scripts/build-macos.sh [x86_64-apple-darwin|aarch64-apple-darwin|universal-apple-darwin]

TARGET="${1:-x86_64-apple-darwin}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$ROOT_DIR"

echo "==> Checking Apple Command Line Tools..."
if ! xcrun --show-sdk-path >/dev/null 2>&1; then
  echo "ERROR: Valid Xcode Command Line Tools are not installed or configured." >&2
  echo "Run:" >&2
  echo "  sudo rm -rf /Library/Developer/CommandLineTools" >&2
  echo "  xcode-select --install" >&2
  exit 1
fi

echo "==> Verifying Rust target: $TARGET"
if [ "$TARGET" = "universal-apple-darwin" ]; then
  rustup target add x86_64-apple-darwin aarch64-apple-darwin
else
  rustup target add "$TARGET"
fi

if [ ! -f "src-tauri/icons/icon.icns" ]; then
  echo "==> Generating application icons..."
  python3 scripts/generate-icons.py
fi

echo "==> Running frontend typecheck, tests, SDK check, and Rust workspace tests..."
npm run typecheck
npm test
node --check packages/aura-plugin-sdk/index.mjs examples/plugins/calendar-mcp-plugin/index.mjs examples/plugins/devtools-file-plugin/index.mjs
cargo test --workspace

echo "==> Building Tauri 2 macOS bundle (.app + .dmg) for $TARGET..."
npx tauri build --target "$TARGET"

BUNDLE_DIR="src-tauri/target/$TARGET/release/bundle"
echo "==> Done! Built bundles in $BUNDLE_DIR:"
if [ -d "$BUNDLE_DIR/dmg" ]; then
  shasum -a 256 "$BUNDLE_DIR"/dmg/*.dmg
fi
