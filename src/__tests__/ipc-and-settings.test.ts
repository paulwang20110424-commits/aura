import { describe, expect, it, beforeEach } from 'vitest';
import { auraIpc, getRuntimeKind, isTauriRuntime } from '@/lib/ipc';
import { DEFAULT_SETTINGS } from '@/types/aura';

describe('AURA IPC & Settings Harness', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('honestly reports non-Tauri preview mode in jsdom', () => {
    expect(isTauriRuntime()).toBe(false);
    expect(getRuntimeKind()).toBe('preview');
  });

  it('returns valid default settings without secret API key fields', async () => {
    const settings = await auraIpc.getSettings();
    expect(settings.schema_version).toBe(DEFAULT_SETTINGS.schema_version);
    expect(settings.active_provider_id).toBe('ollama-local');
    for (const provider of settings.providers) {
      expect('api_key' in provider).toBe(false);
      expect('apiKey' in provider).toBe(false);
    }
  });

  it('validates duplicate and incomplete shortcuts', async () => {
    await expect(
      auraIpc.updateShortcuts({ toggle_orb: 'Space', toggle_main: 'Alt+A' }),
    ).rejects.toThrow(/modifier/i);

    await expect(
      auraIpc.updateShortcuts({ toggle_orb: 'Alt+Space', toggle_main: 'alt+space' }),
    ).rejects.toThrow(/distinct/i);

    const statuses = await auraIpc.updateShortcuts({
      toggle_orb: 'Alt+Space',
      toggle_main: 'CommandOrControl+Shift+A',
    });
    expect(statuses).toHaveLength(2);
  });
});
