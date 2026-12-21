import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { ComputerControlView } from '@/features/computer-control/ComputerControlView';
import { DEFAULT_SETTINGS } from '@/types/aura';

describe('v1.3.0 — Spotlight Command Palette & macOS Privacy Shortcuts', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('opens Command Palette via Ctrl+K, filters commands, navigates, and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    // Open via keyboard shortcut
    await user.keyboard('{Control>}k{/Control}');
    const palette = await screen.findByRole('dialog', { name: 'Command Palette' });
    const searchInput = within(palette).getByLabelText('Search commands');

    await user.type(searchInput, 'Model Providers');
    await user.keyboard('{Enter}');

    // Palette closes and navigates to Model Hub
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Command Palette' })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('heading', { level: 2, name: 'Model Hub' })).toBeInTheDocument();

    // Open via TitleBar trigger button and close on Escape
    await user.click(screen.getByRole('button', { name: 'Open command palette' }));
    const reopened = await screen.findByRole('dialog', { name: 'Command Palette' });
    expect(within(reopened).getByText('Open Safari (Computer Control)')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Command Palette' })).not.toBeInTheDocument();
    });
  }, 20000);

  it('renders 1-click macOS privacy settings buttons in Computer Control on macOS only', () => {
    const baseProps = {
      settings: DEFAULT_SETTINGS,
      taskSnapshot: {
        task_id: null,
        goal: null,
        status: 'idle' as const,
        current_phase: 'observe' as const,
        current_app: null,
        current_operation: null,
        progress_percent: 0,
        steps_completed: 0,
        steps_total: 0,
        emergency_stop_active: false,
        pending_approval: null,
        steps: [],
        logs: [],
        latest_screenshot: null,
        last_error: null,
        updated_at_ms: 0,
      },
      environment: null,
      isTauri: true,
      onStartTask: vi.fn().mockResolvedValue(undefined),
      onRefreshEnvironment: vi.fn(),
      onUpdateSettings: vi.fn(),
      onUpdateAutomationPrefs: vi.fn().mockResolvedValue(undefined),
      onEmergencyStop: vi.fn(),
      onResetEmergencyStop: vi.fn(),
      onNavigate: vi.fn(),
    };

    const { rerender } = render(<ComputerControlView {...baseProps} isMac={true} />);

    expect(
      screen.getByRole('button', { name: 'Open Accessibility Settings' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open Screen Recording Settings' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open Automation Settings' }),
    ).toBeInTheDocument();

    rerender(<ComputerControlView {...baseProps} isMac={false} />);
    expect(
      screen.queryByRole('button', { name: 'Open Accessibility Settings' }),
    ).not.toBeInTheDocument();
  });
});
