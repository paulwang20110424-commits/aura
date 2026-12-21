import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { DEFAULT_SETTINGS } from '@/types/aura';
import {
  SETTINGS_BACKUP_SCHEMA,
  exportSafeSettingsJson,
  parseSafeSettingsJson,
} from '@/lib/settingsBackup';

describe('v1.4.0 — Keyboard Shortcuts Cheat Sheet, Safe Settings Backup & Studio Polish', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('opens Keyboard Shortcuts modal via ? (ignoring inputs) and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    // Open via ? hotkey when no input is focused
    await user.keyboard('?');
    const modal = await screen.findByRole('dialog', { name: 'Keyboard Shortcuts' });
    expect(within(modal).getByText('Spotlight Command Palette')).toBeInTheDocument();
    expect(within(modal).getByText('Toggle Floating Orb')).toBeInTheDocument();
    expect(within(modal).getByText('Emergency Stop Computer Use')).toBeInTheDocument();

    // Close via Escape
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Keyboard Shortcuts' })).not.toBeInTheDocument();
    });

    // Open via Command Palette action
    await user.keyboard('{Control>}k{/Control}');
    const palette = await screen.findByRole('dialog', { name: 'Command Palette' });
    const searchInput = within(palette).getByLabelText('Search commands');

    // Typing ? inside an input must NOT open the shortcuts modal
    await user.type(searchInput, '?');
    expect(screen.queryByRole('dialog', { name: 'Keyboard Shortcuts' })).not.toBeInTheDocument();

    await user.click(within(palette).getByText('Show Keyboard Shortcuts'));
    expect(await screen.findByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeInTheDocument();
  }, 20000);

  it('exports non-secret settings JSON and rejects payloads containing forbidden secret keys', () => {
    const custom = {
      ...DEFAULT_SETTINGS,
      theme: 'dark' as const,
      accent: 'sapphire' as const,
    };

    const exported = exportSafeSettingsJson(custom);
    const parsedEnvelope = JSON.parse(exported) as { schema: string; settings: unknown };
    expect(parsedEnvelope.schema).toBe(SETTINGS_BACKUP_SCHEMA);

    const roundTripped = parseSafeSettingsJson(exported);
    expect(roundTripped.theme).toBe('dark');
    expect(roundTripped.accent).toBe('sapphire');

    // Defensive strip on export even if an object accidentally contains secret keys
    const dirtyInput = {
      ...DEFAULT_SETTINGS,
      api_key: 'sk-should-be-stripped',
      nested: { auth_token: 'tok-should-be-stripped' },
    } as unknown as typeof DEFAULT_SETTINGS;
    const cleanedJson = exportSafeSettingsJson(dirtyInput);
    expect(cleanedJson).not.toContain('sk-should-be-stripped');
    expect(cleanedJson).not.toContain('tok-should-be-stripped');
    expect(cleanedJson).not.toContain('"api_key"');
    expect(cleanedJson).not.toContain('"auth_token"');

    // Reject import containing secret keys
    expect(() =>
      parseSafeSettingsJson(
        JSON.stringify({
          schema: SETTINGS_BACKUP_SCHEMA,
          settings: {
            ...DEFAULT_SETTINGS,
            api_key: 'sk-forbidden',
          },
        }),
      ),
    ).toThrow(/forbidden credential field/i);

    // Reject invalid schema or malformed JSON
    expect(() => parseSafeSettingsJson('{not-json')).toThrow(/Invalid JSON/i);
    expect(() =>
      parseSafeSettingsJson(JSON.stringify({ schema: 'wrong-v0', settings: DEFAULT_SETTINGS })),
    ).toThrow(/Unsupported backup schema/i);
  });

  it('renders Backup & Restore card in Settings -> Safety and removes stale Phase 4 badge in Vision', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Settings/ }));
    await user.click(await screen.findByRole('tab', { name: /Safety/i }));

    expect(screen.getByText(/Backup & Restore \(Non-Secret\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export Settings JSON/i })).toBeInTheDocument();
    expect(screen.getByText(/Import Settings JSON/i)).toBeInTheDocument();

    await user.click(within(sidebar).getByRole('button', { name: /^Vision/ }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Live Vision' })).toBeInTheDocument();
    expect(screen.queryByText(/Phase 4 Active/i)).not.toBeInTheDocument();
    expect(screen.getByText('Multimodal')).toBeInTheDocument();
  }, 20000);
});
