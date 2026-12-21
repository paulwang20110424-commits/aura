import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { auraIpc } from '@/lib/ipc';
import { MainApp } from '@/windows/MainApp';
import { OrbApp } from '@/windows/OrbApp';

describe('Phase 11 — Always-Available Desktop Assistant', () => {
  beforeEach(() => {
    window.localStorage.clear();
    auraIpc.__resetPreviewNotificationsForTests();
  });

  it('enforces the global microphone kill switch across TitleBar, Live Voice, and IPC', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const micSwitch = await screen.findByRole('button', {
      name: /Global microphone disable switch/i,
    });
    expect(micSwitch).toHaveAttribute('aria-pressed', 'false');

    await user.click(micSwitch);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Microphone disabled globally\. Click to re-enable\./i }),
      ).toHaveAttribute('aria-pressed', 'true');
    });

    await expect(auraIpc.startVoiceSession()).rejects.toThrow(/globally disabled/i);

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    const voiceNav = within(sidebar).getByRole('button', { name: /^Live Voice/i });
    await user.click(voiceNav);

    expect(
      await screen.findByText(/Microphone globally disabled\./i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Conversation/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Re-enable Microphone/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Conversation/i })).not.toBeDisabled();
    });
  });

  it('scales orb, runs quick screenshot & quick task actions, and dismisses persistent notifications', async () => {
    const user = userEvent.setup();
    await auraIpc.setOrbLayout('large', 'top_left', null, null);

    const { container } = render(<OrbApp />);

    await waitFor(() => {
      expect(container.querySelector('[data-orb-size="large"]')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Quick screenshot analysis/i }));
    expect(await screen.findByText('Quick Screenshot Analysis')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Dismiss notification/i }));
    await waitFor(() => {
      expect(screen.queryByText('Quick Screenshot Analysis')).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Quick task execution/i }));
    const input = await screen.findByRole('textbox', { name: /Quick task command/i });
    await user.type(input, 'Delete temp build artifacts');
    await user.click(screen.getByRole('button', { name: /Submit quick task/i }));

    // High-risk task triggers persistent approval notification on the orb.
    expect(await screen.findByText('Approval Required')).toBeInTheDocument();
  });

  it('configures orb size, position preset, background voice, and rejects colliding shortcuts across all 5 bindings', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    await user.click(await screen.findByRole('button', { name: /^Settings/i }));
    await user.click(await screen.findByRole('tab', { name: /Window & Startup/i }));

    await user.click(await screen.findByRole('button', { name: /^Compact$/i }));
    await user.click(screen.getByRole('button', { name: /^Top Left$/i }));

    await waitFor(async () => {
      const s = await auraIpc.getSettings();
      expect(s.window.orb_size).toBe('compact');
      expect(s.window.orb_position_preset).toBe('top_left');
    });

    const bgVoiceSwitch = screen.getByRole('switch', { name: /Background voice availability/i });
    await user.click(bgVoiceSwitch);
    await waitFor(async () => {
      const s = await auraIpc.getSettings();
      expect(s.voice.background_voice_enabled).toBe(true);
    });

    await user.click(screen.getByRole('tab', { name: /^Shortcuts$/i }));
    const quickVoiceInput = await screen.findByPlaceholderText('Alt+Shift+V');
    await user.clear(quickVoiceInput);
    await user.type(quickVoiceInput, 'Alt+Space');
    await user.click(screen.getByRole('button', { name: /Apply Shortcuts/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(/distinct/i);

    await user.clear(quickVoiceInput);
    await user.type(quickVoiceInput, 'Alt+Shift+Q');
    await user.click(screen.getByRole('button', { name: /Apply Shortcuts/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(/validated and saved/i);
    const saved = await auraIpc.getSettings();
    expect(saved.shortcuts.quick_voice).toBe('Alt+Shift+Q');
  });

  it('dismisses TitleBar notifications popover on Escape and syncs global_mic_disabled via updateSettings', async () => {
    const user = userEvent.setup();
    await auraIpc.quickScreenshotAnalysis('Check popover');

    render(<MainApp />);

    const bell = await screen.findByRole('button', { name: /Persistent notifications/i });
    await user.click(bell);
    expect(await screen.findByRole('region', { name: /Notifications panel/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Notifications panel/i })).not.toBeInTheDocument();
    });

    const current = await auraIpc.getSettings();
    await act(async () => {
      await auraIpc.updateSettings({
        ...current,
        voice: { ...current.voice, global_mic_disabled: true },
      });
    });
    const voiceSnap = await auraIpc.getVoiceSnapshot();
    expect(voiceSnap.mic_globally_disabled).toBe(true);
    await expect(auraIpc.startVoiceSession()).rejects.toThrow(/globally disabled/i);
  });
});
