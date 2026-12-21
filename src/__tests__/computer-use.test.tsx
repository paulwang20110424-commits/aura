import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { auraIpc } from '@/lib/ipc';
import { DESKTOP_COMMAND_PRESETS, HIGH_RISK_RULES } from '@/types/aura';

describe('Phase 5 — Native Computer Use Engine UI', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await auraIpc.resetEmergencyStop();
    await auraIpc.cancelComputerTask();
  });

  it('renders Computer Control with 9 desktop presets and all 6 mandatory high-risk rules', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    await user.click(screen.getByRole('button', { name: /Computer Control/i }));
    await waitFor(() => {
      expect(screen.getByText('Desktop Command')).toBeInTheDocument();
    });

    for (const preset of DESKTOP_COMMAND_PRESETS) {
      expect(screen.getByRole('button', { name: preset.label })).toBeInTheDocument();
    }
    for (const rule of HIGH_RISK_RULES) {
      expect(screen.getByText(rule.label)).toBeInTheDocument();
    }
    expect(screen.getByText(/Preview Harness Active/i)).toBeInTheDocument();
    expect(screen.getByText(/Playwright Browser Adapter/i)).toBeInTheDocument();
  });

  it('enforces explicit approval gate for high-risk actions and supports deny', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    await user.click(screen.getByRole('button', { name: /Computer Control/i }));
    const input = await screen.findByLabelText(/Desktop command instruction/i);
    await user.type(input, 'Delete /Users/demo/Downloads/old.zip');
    await user.click(screen.getByRole('button', { name: /Run Task/i }));

    await waitFor(() => {
      expect(screen.getByText('Explicit Approval Required')).toBeInTheDocument();
    });
    expect(screen.getByText('OBSERVE')).toBeInTheDocument();
    expect(screen.getByText('PLAN')).toBeInTheDocument();
    expect(screen.getByText('ACT')).toBeInTheDocument();
    expect(screen.getByText('VERIFY')).toBeInTheDocument();
    expect(screen.getByText('CONTINUE')).toBeInTheDocument();

    // TitleBar emergency stop pill is shown while task is awaiting approval
    expect(
      screen.getByRole('button', { name: /Emergency Stop active computer use/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Deny$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Stopped after user denied approval/i)).toBeInTheDocument();
    });
  });

  it('supports pause, resume, emergency stop, and reset without faking OS execution', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    await user.click(screen.getByRole('button', { name: /Computer Control/i }));
    await user.click(await screen.findByRole('button', { name: 'Open Chrome' }));

    await waitFor(() => {
      expect(screen.getByText(/No native action executed in browser preview/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Pause$/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Resume$/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Resume$/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Pause$/i })).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: /Emergency Stop active computer use/i }),
    );
    await waitFor(() => {
      expect(screen.getByText(/EMERGENCY STOP engaged/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Reset Stop/i }));
    await waitFor(() => {
      expect(screen.getByText('Idle')).toBeInTheDocument();
    });
  });
});
