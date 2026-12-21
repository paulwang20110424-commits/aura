import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/types/aura';

const ROOT = resolve(process.cwd());

function readText(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

function readJson<T = Record<string, unknown>>(relPath: string): T {
  return JSON.parse(readText(relPath)) as T;
}

describe('Phase 10 — Release, Packaging & Security Audit', () => {
  it('hardens tauri.conf.json CSP and cross-platform bundle targets', () => {
    const conf = readJson<{
      version: string;
      app: { security: { csp: string } };
      bundle: {
        licenseFile: string;
        macOS: { entitlements: string; hardenedRuntime: boolean };
        windows: { nsis: { installMode: string }; wix: { language: string } };
        linux: { appimage: object; deb: object; rpm: object };
      };
    }>('src-tauri/tauri.conf.json');

    expect(conf.version).toBe('1.4.0');
    expect(conf.version).toMatch(/^\d+\.\d+\.\d+$/); // Numeric X.Y.Z required by WiX MSI

    const csp = conf.app.security.csp;
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/\s\*(;|$)/);

    expect(conf.bundle.licenseFile).toBe('../LICENSE-MIT');
    expect(conf.bundle.macOS.entitlements).toBe('Entitlements.plist');
    expect(conf.bundle.macOS.hardenedRuntime).toBe(true);
    expect(conf.bundle.windows.nsis.installMode).toBe('currentUser');
    expect(conf.bundle.windows.wix.language).toBe('en-US');
    expect(conf.bundle.linux.appimage).toBeDefined();
    expect(conf.bundle.linux.deb).toBeDefined();
    expect(conf.bundle.linux.rpm).toBeDefined();
  });

  it('declares required macOS Hardened Runtime entitlements and Info.plist usage strings', () => {
    const entitlements = readText('src-tauri/Entitlements.plist');
    for (const key of [
      'com.apple.security.cs.allow-jit',
      'com.apple.security.cs.allow-unsigned-executable-memory',
      'com.apple.security.network.client',
      'com.apple.security.network.server',
      'com.apple.security.device.audio-input',
      'com.apple.security.device.camera',
      'com.apple.security.automation.apple-events',
    ]) {
      expect(entitlements).toContain(key);
    }

    const plist = readText('src-tauri/Info.plist');
    for (const key of [
      'NSMicrophoneUsageDescription',
      'NSCameraUsageDescription',
      'NSScreenCaptureUsageDescription',
      'NSAppleEventsUsageDescription',
      'NSLocalNetworkUsageDescription',
      'LSApplicationCategoryType',
    ]) {
      expect(plist).toContain(key);
    }
  });

  it('enforces least-privilege capability split between main and orb windows', () => {
    const shared = readJson<{ windows: string[]; permissions: string[] }>(
      'src-tauri/capabilities/default.json',
    );
    const privileged = readJson<{ windows: string[]; permissions: string[] }>(
      'src-tauri/capabilities/main-privileged.json',
    );

    expect(shared.windows).toContain('orb');
    for (const perm of shared.permissions) {
      expect(perm.startsWith('global-shortcut:')).toBe(false);
      expect(perm.startsWith('autostart:')).toBe(false);
    }

    expect(privileged.windows).toEqual(['main']);
    expect(privileged.permissions).toContain('global-shortcut:allow-register');
    expect(privileged.permissions).toContain('autostart:allow-enable');
  });

  it('maintains 1.4.0 version parity across all workspace manifests', () => {
    expect(readJson<{ version: string }>('package.json').version).toBe('1.4.0');
    expect(readJson<{ version: string }>('src-tauri/tauri.conf.json').version).toBe('1.4.0');
    expect(readJson<{ version: string }>('packages/aura-plugin-sdk/package.json').version).toBe(
      '1.4.0',
    );
    expect(readJson<{ version: string }>('mobile/package.json').version).toBe('1.4.0');
    expect(readJson<{ expo: { version: string } }>('mobile/app.json').expo.version).toBe('1.4.0');

    const cargoToml = readText('Cargo.toml');
    expect(cargoToml).toMatch(/\[workspace\.package\][\s\S]*version\s*=\s*"1\.4\.0"/);
    expect(cargoToml).toContain('[profile.release]');
  });

  it('ensures DEFAULT_SETTINGS serialization contains no secret key fields', () => {
    const serialized = JSON.stringify(DEFAULT_SETTINGS);
    for (const forbidden of ['api_key', 'auth_token', 'password', 'private_key', 'secret']) {
      expect(serialized).not.toContain(`"${forbidden}"`);
    }
  });

  it('includes all required open-source release documentation files', () => {
    const requiredDocs = [
      'README.md',
      'ARCHITECTURE.md',
      'INSTALL.md',
      'CONTRIBUTING.md',
      'SECURITY.md',
      'CHANGELOG.md',
      'LICENSE-MIT',
      'LICENSE-APACHE',
      'THIRD_PARTY_NOTICES.md',
      'docs/SECURITY_AUDIT.md',
      'docs/DEVELOPER_GUIDE.md',
      'docs/API_REFERENCE.md',
      'docs/PLUGIN_DEVELOPMENT.md',
      'docs/RELEASE_NOTES_v1.0.0.md',
      'docs/RELEASE_NOTES_v1.1.0.md',
      'docs/RELEASE_NOTES_v1.1.1.md',
      'docs/RELEASE_NOTES_v1.2.0.md',
      'docs/RELEASE_NOTES_v1.3.0.md',
      'docs/RELEASE_NOTES_v1.4.0.md',
      'docs/RELEASE_VALIDATION_CHECKLIST.md',
    ];
    for (const doc of requiredDocs) {
      const abs = resolve(ROOT, doc);
      expect(existsSync(abs), `Missing release doc: ${doc}`).toBe(true);
      expect(statSync(abs).size, `Empty release doc: ${doc}`).toBeGreaterThan(0);
    }
  });
});
