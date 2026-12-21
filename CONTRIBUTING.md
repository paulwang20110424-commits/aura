# Contributing to Project AURA

Thank you for helping build an open-source, cross-platform native desktop AI assistant.

## Rules
1. **Cross-platform compatibility first:** Do not introduce Apple Silicon-only dependencies or assume macOS/Windows/Linux share identical native APIs. Gate OS-specific code behind `#[cfg(target_os = "...")]`.
2. **Never fake native functionality:** Do not replace real OS features with silent browser mocks or placeholder claims.
3. **Keep secrets out of JSON & SQLite:** Never add API keys, tokens, or passwords to `AuraSettings` or bypass `MemoryPrivacyGuard`. Store credentials solely in OS vaults via `keyring`.
4. **Least-privilege capabilities:** Scope privileged Tauri permissions (`global-shortcut`, `autostart`, etc.) to `src-tauri/capabilities/main-privileged.json` — never grant them to the floating `orb` window.
5. **Verify before opening a PR:**
   ```bash
   npm run typecheck
   npm test
   npm run build
   node --check packages/aura-plugin-sdk/index.mjs examples/plugins/calendar-mcp-plugin/index.mjs examples/plugins/devtools-file-plugin/index.mjs
   cargo test --workspace
   ```

## Documentation & Security
- Developer Guide: [docs/DEVELOPER_GUIDE.md](./docs/DEVELOPER_GUIDE.md)
- API Reference: [docs/API_REFERENCE.md](./docs/API_REFERENCE.md)
- Security Policy: [SECURITY.md](./SECURITY.md) | Audit Report: [docs/SECURITY_AUDIT.md](./docs/SECURITY_AUDIT.md)
- Clean-Machine QA Checklist: [docs/RELEASE_VALIDATION_CHECKLIST.md](./docs/RELEASE_VALIDATION_CHECKLIST.md)

## License
By contributing, you agree that your contributions will be dual-licensed under **MIT OR Apache-2.0**.
