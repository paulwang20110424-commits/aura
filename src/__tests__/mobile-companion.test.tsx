import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { auraIpc } from '@/lib/ipc';
import { DEFAULT_COMPANION_PREFERENCES } from '@/types/aura';
import {
  computeAdaptiveFramePlan,
  parsePairingUri,
} from '@/lib/companionProtocol';

const VALID_FP = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('Phase 6 — AURA Mobile Companion', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await auraIpc.stopPhoneCamera();
  });

  it('validates pairing URIs, rejects expired/invalid codes, and pauses on background lifecycle', () => {
    const now = 1_700_000_000_000;
    const validUri = `aura-pair://v1?id=pair-123&secret=supersecret&host=192.168.1.50&port=48443&fp=${VALID_FP}&exp=${now + 120_000}`;

    const ok = parsePairingUri(validUri, now);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.payload.wssUrl).toBe('wss://192.168.1.50:48443');
      expect(ok.payload.certSha256).toBe(VALID_FP);
    }

    const expired = parsePairingUri(validUri, now + 180_000);
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error).toMatch(/expired/i);

    const badScheme = parsePairingUri('https://example.com', now);
    expect(badScheme.ok).toBe(false);

    const badFp = parsePairingUri(
      `aura-pair://v1?id=pair-1&secret=s&host=127.0.0.1&port=48443&fp=short&exp=${now + 60_000}`,
      now,
    );
    expect(badFp.ok).toBe(false);

    const bgPlan = computeAdaptiveFramePlan(500, 32_000, 40, 'background');
    expect(bgPlan.paused).toBe(true);
    expect(bgPlan.targetFps).toBe(0);

    const throttled = computeAdaptiveFramePlan(200, 95_000, 480, 'active');
    expect(throttled.paused).toBe(false);
    expect(throttled.targetFps).toBeLessThanOrEqual(0.5);
    expect(throttled.maxDimensionPx).toBe(480);
  });

  it('generates a scannable QR code in Settings -> Mobile Companion and validates bounds', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Settings/ }));

    const tab = await screen.findByRole('tab', { name: /Mobile Companion/i });
    await user.click(tab);

    expect(await screen.findByText(/Companion Gateway/i)).toBeInTheDocument();
    expect(screen.getByTestId('tls-fingerprint')).toBeInTheDocument();
    expect(screen.getByText(/Preview Harness Notice/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Generate Pairing QR/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('img', { name: /AURA pairing QR code/i }),
      ).toBeInTheDocument();
    });
    expect(
      (screen.getByLabelText(/Pairing URI/i) as HTMLInputElement).value,
    ).toContain('aura-pair://v1?');
    expect(screen.getByText(/Expires in/i)).toBeInTheDocument();

    // Out-of-range bandwidth validation
    await expect(
      auraIpc.updateCompanionPreferences({
        ...DEFAULT_COMPANION_PREFERENCES,
        max_bandwidth_kbps: 20,
      }),
    ).rejects.toThrow(/100 and 2500/i);
  });

  it('surfaces Phone Camera Companion in Vision and handles "Use my phone camera" honestly in Assistant', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Vision/ }));
    expect(await screen.findByText(/Phone Camera Companion/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pair Phone \(QR\)/i })).toBeInTheDocument();

    await user.click(within(sidebar).getByRole('button', { name: /^Assistant/ }));
    const input = await screen.findByLabelText(/Prompt message/i);
    await user.type(input, 'Use my phone camera.{Enter}');

    await waitFor(() => {
      expect(
        screen.getByText(/No paired mobile device is currently connected/i),
      ).toBeInTheDocument();
    });
  });
});
