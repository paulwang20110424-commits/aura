import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { auraIpc } from '@/lib/ipc';

describe('Phase 7 — Autonomous Agent Engine UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
    auraIpc.__resetPreviewAgentsForTests();
  });

  it('keeps simple requests in Direct mode without spawning specialized agents', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Agents/ }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Autonomous Agents' })).toBeInTheDocument();
    expect(screen.getByText(/Preview Harness Active/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Simple question \(Direct\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/What is the boiling point of water\?/i)).toBeInTheDocument();
      expect(screen.getByText(/Direct \(0 specialists\)/i)).toBeInTheDocument();
    });
  });

  it('decomposes aerospace report goal, enforces parallel limit, and queues 3rd task as Pending', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Agents/ }));

    await user.click(await screen.findByRole('button', { name: 'Aerospace report' }));
    await waitFor(() => {
      expect(
        screen.getByText(/Find information about five aerospace engineering programs/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/Discover candidate sources/i)).toBeInTheDocument();
      expect(screen.getByText(/Compile final report/i)).toBeInTheDocument();
    });

    // Submit 2 more tasks (default max_parallel_tasks = 2 -> 3rd goes to Pending)
    await user.click(screen.getByRole('button', { name: 'Audit & draft fixes' }));
    await user.click(screen.getByRole('button', { name: 'Organize PDFs' }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Active \(2\)/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Pending \(1\)/i })).toBeInTheDocument();
    });

    // Check all 6 optional specialized agents render
    await user.click(screen.getByRole('tab', { name: /Specialized Agents \(6\)/i }));
    expect(screen.getByText('Research Agent')).toBeInTheDocument();
    expect(screen.getByText('Browser Agent')).toBeInTheDocument();
    expect(screen.getByText('Computer Use Agent')).toBeInTheDocument();
    expect(screen.getByText('Vision Agent')).toBeInTheDocument();
    expect(screen.getByText('Coding Agent')).toBeInTheDocument();
    expect(screen.getByText('File Management Agent')).toBeInTheDocument();
  });

  it('supports all 6 real-time voice interruption commands and checkpoint recovery', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Agents/ }));

    await user.click(await screen.findByRole('button', { name: 'Aerospace report' }));
    const voiceBox = await screen.findByLabelText(/Voice interruption command/i);

    // Wait -> Paused
    await user.type(voiceBox, 'Wait{Enter}');
    await waitFor(() => {
      expect(screen.getByText('Paused')).toBeInTheDocument();
    });

    // Continue -> Running
    await user.type(voiceBox, 'Continue{Enter}');
    await waitFor(() => {
      expect(screen.getByText('Running')).toBeInTheDocument();
    });

    // Change the target
    await user.type(voiceBox, 'Change the target to robotics programs{Enter}');
    await waitFor(() => {
      expect(screen.getByText(/Target: "robotics programs"/i)).toBeInTheDocument();
    });

    // Skip this step
    await user.type(voiceBox, 'Skip this step{Enter}');
    await waitFor(() => {
      expect(screen.getByText('skipped')).toBeInTheDocument();
    });

    // Stop -> Cancelled (moves to Failed tab with Recover from Checkpoint)
    await user.type(voiceBox, 'Stop{Enter}');
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Failed \(1\)/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: /Failed \(1\)/i }));
    await user.click(screen.getByRole('button', { name: /Recover from Checkpoint/i }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Active \(1\)/i })).toBeInTheDocument();
    });

    // Do something else -> stops current and starts new task
    await user.type(voiceBox, 'Do something else: summarize my notes{Enter}');
    await user.click(screen.getByRole('tab', { name: /Active \(1\)/i }));
    await waitFor(() => {
      expect(screen.getByText(/summarize my notes/i)).toBeInTheDocument();
    });

    // Activity log reflects planning & interruptions
    await user.click(screen.getByRole('tab', { name: /Activity & History/i }));
    expect(screen.getByText(/Agent Activity & Execution History/i)).toBeInTheDocument();
    expect(screen.getByText(/Target changed to "robotics programs"/i)).toBeInTheDocument();
  });
});
