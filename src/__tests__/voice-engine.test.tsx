import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { OrbApp } from '@/windows/OrbApp';
import { auraIpc } from '@/lib/ipc';

describe('AURA Phase 3 Live Voice Engine UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders voice stage, waveform, latency metrics, and all required controls', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Live Voice/ }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Live Voice' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Live audio waveform/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Conversation/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mute$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Interrupt$/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Microphone device/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Listening mode/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/VAD sensitivity/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Voice pipeline/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Voice identifier/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Speaking speed/i)).toBeInTheDocument();
    expect(screen.getByText('Barge-In Stop')).toBeInTheDocument();

    // Switching to Push-to-Talk exposes Hold to Talk control
    await user.selectOptions(screen.getByLabelText(/Listening mode/i), 'push_to_talk');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Hold to Talk/i })).toBeInTheDocument();
    });

    // Switching to Wake Word exposes wake phrase input
    await user.selectOptions(screen.getByLabelText(/Listening mode/i), 'wake_word');
    await waitFor(() => {
      expect(screen.getByLabelText(/Wake word phrase/i)).toBeInTheDocument();
    });
  }, 15000);

  it('refuses prerecorded audio simulation in preview harness and validates voice prefs', async () => {
    await expect(auraIpc.startVoiceSession()).rejects.toThrow(/Prerecorded audio simulation/i);

    await expect(
      auraIpc.updateVoicePreferences({
        pipeline_mode: 'auto',
        listening_mode: 'hands_free',
        input_device_id: null,
        vad_sensitivity: 1.5,
        barge_in_enabled: true,
        barge_in_min_speech_ms: 160,
        silence_end_ms: 650,
        noise_suppression_enabled: true,
        echo_guard_multiplier: 1.65,
        wake_word_enabled: false,
        wake_word_phrase: 'aura',
        voice_id: 'alloy',
        speaking_speed: 1.0,
        auto_reconnect: true,
        max_reconnect_attempts: 5,
        global_mic_disabled: false,
        background_voice_enabled: false,
      }),
    ).rejects.toThrow(/VAD sensitivity/i);

    const muted = await auraIpc.setVoiceMuted(true);
    expect(muted.muted).toBe(true);
    const interrupted = await auraIpc.interruptVoice();
    expect(interrupted.active_generation_id).toBeGreaterThan(0);
  });

  it('renders mute and interrupt barge-in controls on the floating voice orb', async () => {
    render(<OrbApp />);
    expect(await screen.findByRole('button', { name: /mute microphone/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Interrupt speaking/i })).toBeInTheDocument();
  });
});
