# Build Project AURA for Windows x64 (NSIS + MSI installers)
# Run from PowerShell inside the repository root:
#   .\scripts\build-windows.ps1

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host "==> Checking Rust MSVC target..."
rustup target add x86_64-pc-windows-msvc

if (-not (Test-Path "src-tauri\icons\icon.ico")) {
    Write-Host "==> Generating application icons..."
    python scripts\generate-icons.py
}

Write-Host "==> Running frontend typecheck, tests, SDK check, and Rust workspace tests..."
npm run typecheck
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

node --check packages\aura-plugin-sdk\index.mjs examples\plugins\calendar-mcp-plugin\index.mjs examples\plugins\devtools-file-plugin\index.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

cargo test --workspace
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> Building Tauri 2 Windows bundle (MSI + NSIS)..."
npx tauri build --target x86_64-pc-windows-msvc
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$BundleDir = "src-tauri\target\x86_64-pc-windows-msvc\release\bundle"
Write-Host "==> Done! Check $BundleDir"
Get-ChildItem -Path "$BundleDir\msi\*.msi","$BundleDir\nsis\*.exe" -ErrorAction SilentlyContinue | ForEach-Object {
    $hash = (Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower()
    Write-Host "$hash  $($_.FullName)"
}
