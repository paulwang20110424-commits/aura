import { describe, expect, it, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { auraIpc } from '@/lib/ipc';
import { DEFAULT_VISION_PREFERENCES } from '@/types/aura';

describe('AURA Phase 4 Live Vision Engine', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await auraIpc.stopAllVisionCapture();
  });

  it('renders Vision Studio, data locality disclosure, quick prompts, and all 3 tabs', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Vision/ }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Live Vision' })).toBeInTheDocument();
    expect(screen.getByText(/Local processing only/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Camera/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Capture Screen/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'What am I looking at?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Help me repair this device.' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Describe the contents of my desk.' })).toBeInTheDocument();

    // Check Image Intelligence tab
    await user.click(screen.getByRole('tab', { name: /Image Intelligence/i }));
    expect(
      screen.getByRole('heading', { name: /Image Upload & Multi-Image Comparison/i }),
    ).toBeInTheDocument();

    // Check Adaptive & Privacy tab
    await user.click(screen.getByRole('tab', { name: /Adaptive & Privacy/i }));
    expect(screen.getByText(/Adaptive Sampling & Compression/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Enable change detection/i)).toBeInTheDocument();
  });

  it('shows live privacy indicator in TitleBar when camera is active and stops immediately on click', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    await screen.findByRole('heading', { level: 1, name: 'Home' });

    await act(async () => {
      await auraIpc.setCameraActive(true, 'cam-1', 'FaceTime HD Camera');
    });

    const stopPill = await screen.findByRole('button', { name: /Stop active visual capture/i });
    expect(stopPill).toHaveTextContent(/Camera Live/i);

    await user.click(stopPill);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Stop active visual capture/i })).not.toBeInTheDocument();
    });
  });

  it('validates adaptive settings and keeps screen/vision analysis honest in preview harness', async () => {
    await expect(
      auraIpc.updateVisionPreferences({
        ...DEFAULT_VISION_PREFERENCES,
        capture_interval_ms: 100,
      }),
    ).rejects.toThrow(/500 ms/i);

    await expect(
      auraIpc.updateVisionPreferences({
        ...DEFAULT_VISION_PREFERENCES,
        jpeg_quality: 10,
      }),
    ).rejects.toThrow(/35 and 95/i);

    await expect(auraIpc.captureScreenFrame(null)).rejects.toThrow(/Tauri 2 Rust backend/i);
    await expect(
      auraIpc.analyzeVision({
        request_id: 'v1',
        task_kind: 'ocr',
        prompt: 'Read this document.',
        include_live_frame: true,
      }),
    ).rejects.toThrow(/No fake image descriptions/i);

    const dropped = await auraIpc.reportCameraDisconnected('USB camera unplugged');
    expect(dropped.camera_active).toBe(false);
    expect(dropped.camera_disconnected).toBe(true);
  });
});
