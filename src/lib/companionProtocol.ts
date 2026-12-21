/**
 * Pure TypeScript protocol shared between AURA Mobile Companion and Desktop.
 * Intentionally free of React Native imports so both `mobile/` and desktop
 * Vitest suites can import and verify pairing URI parsing, expiry checks, and
 * adaptive bandwidth planning directly.
 */

export type DevicePlatform = 'ios' | 'android' | 'unknown';
export type MobileAppLifecycle = 'active' | 'inactive' | 'background';

export interface PairingPayload {
  version: 1;
  pairingId: string;
  pairingSecret: string;
  host: string;
  port: number;
  certSha256: string;
  expiresAtMs: number;
  wssUrl: string;
}

export interface BandwidthAllocation {
  target_fps: number;
  max_dimension_px: number;
  jpeg_quality: number;
  max_kbps: number;
  reason: string;
}

export interface AdaptiveFramePlan {
  paused: boolean;
  targetFps: number;
  intervalMs: number;
  maxDimensionPx: number;
  jpegQuality: number;
  reason: string;
}

export interface PairedDeviceInfo {
  device_id: string;
  device_name: string;
  platform: DevicePlatform;
  paired_at_ms: number;
  expires_at_ms: number;
  last_seen_ms: number;
  state: string;
  app_lifecycle: MobileAppLifecycle;
  revoked: boolean;
  camera_streaming: boolean;
  latency_ms: number | null;
  bandwidth_kbps: number | null;
  target_fps: number | null;
  frames_received: number;
}

export type CompanionClientMessage =
  | {
      type: 'pair_request';
      pairing_id: string;
      pairing_secret: string;
      device_name: string;
      platform: DevicePlatform;
    }
  | {
      type: 'auth';
      device_id: string;
      session_token: string;
    }
  | {
      type: 'heartbeat';
      client_ts_ms: number;
      app_lifecycle: MobileAppLifecycle;
    }
  | {
      type: 'camera_frame';
      data_base64: string;
      width: number;
      height: number;
      captured_at_ms: number;
    }
  | {
      type: 'camera_still';
      data_base64: string;
      label: string | null;
      captured_at_ms: number;
    }
  | {
      type: 'camera_state';
      streaming: boolean;
      app_lifecycle: MobileAppLifecycle;
      reason: string | null;
    }
  | {
      type: 'voice_audio';
      data_base64: string;
      mime_type: string;
      transcript_hint: string | null;
    }
  | { type: 'voice_interrupt' }
  | {
      type: 'task_approval';
      approval_id: string;
      decision: 'approve_once' | 'deny';
    }
  | { type: 'emergency_stop' }
  | {
      type: 'disconnect';
      revoke: boolean;
    };

export type CompanionServerMessage =
  | {
      type: 'pair_result';
      ok: boolean;
      device: PairedDeviceInfo | null;
      session_token: string | null;
      error: string | null;
    }
  | {
      type: 'auth_result';
      ok: boolean;
      device: PairedDeviceInfo | null;
      allocation: BandwidthAllocation | null;
      error: string | null;
    }
  | {
      type: 'heartbeat_ack';
      client_ts_ms: number;
      server_ts_ms: number;
    }
  | {
      type: 'camera_command';
      action: 'start_stream' | 'stop_stream' | 'capture_still';
      allocation: BandwidthAllocation | null;
    }
  | {
      type: 'bandwidth_hint';
      allocation: BandwidthAllocation;
    }
  | {
      type: 'voice_reply';
      text: string;
      state: string;
    }
  | {
      type: 'task_notification';
      task_id: string | null;
      goal: string | null;
      status: string;
      operation: string | null;
      approval_id: string | null;
      approval_summary: string | null;
      timestamp_ms: number;
    }
  | {
      type: 'revoked';
      reason: string;
    };

export interface PairingParseResult {
  ok: true;
  payload: PairingPayload;
}

export interface PairingParseError {
  ok: false;
  error: string;
}

const HEX_64_RE = /^[0-9a-f]{64}$/i;

export function isPairingExpired(expiresAtMs: number, nowMs: number = Date.now()): boolean {
  return !Number.isFinite(expiresAtMs) || nowMs >= expiresAtMs;
}

/**
 * Parses and strictly validates an `aura-pair://v1?...` QR code URI.
 */
export function parsePairingUri(
  rawUri: string,
  nowMs: number = Date.now(),
): PairingParseResult | PairingParseError {
  const trimmed = rawUri.trim();
  if (!trimmed.startsWith('aura-pair://v1?')) {
    return {
      ok: false,
      error: 'Invalid QR code scheme. Expected an aura-pair://v1 pairing code from AURA Desktop.',
    };
  }

  const queryStr = trimmed.slice('aura-pair://v1?'.length);
  const params = new URLSearchParams(queryStr);

  const pairingId = params.get('id')?.trim() ?? '';
  const pairingSecret = params.get('secret')?.trim() ?? '';
  const host = params.get('host')?.trim() ?? '';
  const portRaw = params.get('port')?.trim() ?? '';
  const fp = params.get('fp')?.trim().toLowerCase() ?? '';
  const expRaw = params.get('exp')?.trim() ?? '';

  if (!pairingId || !pairingSecret || !host) {
    return { ok: false, error: 'Pairing QR code is missing required fields.' };
  }

  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    return { ok: false, error: `Invalid gateway port in pairing QR code: ${portRaw}` };
  }

  if (!HEX_64_RE.test(fp)) {
    return {
      ok: false,
      error: 'Invalid TLS SHA-256 certificate fingerprint (expected 64 hex characters).',
    };
  }

  const expiresAtMs = Number(expRaw);
  if (isPairingExpired(expiresAtMs, nowMs)) {
    return {
      ok: false,
      error: 'This pairing QR code has expired. Generate a fresh QR code on AURA Desktop.',
    };
  }

  return {
    ok: true,
    payload: {
      version: 1,
      pairingId,
      pairingSecret,
      host,
      port,
      certSha256: fp,
      expiresAtMs,
      wssUrl: `wss://${host}:${port}`,
    },
  };
}

/**
 * Computes mobile camera adaptive frame rate / resolution / quality matching
 * `crates/aura-companion/src/bandwidth.rs` and immediately pauses when the
 * mobile OS moves the app out of the foreground.
 */
export function computeAdaptiveFramePlan(
  maxKbps: number,
  lastFrameBytes: number,
  latencyMs: number,
  lifecycle: MobileAppLifecycle,
): AdaptiveFramePlan {
  if (lifecycle !== 'active') {
    return {
      paused: true,
      targetFps: 0,
      intervalMs: 0,
      maxDimensionPx: 480,
      jpegQuality: 0.5,
      reason: 'App is in background/inactive — mobile camera stream paused per OS restrictions.',
    };
  }

  const clampedKbps = Math.min(2500, Math.max(100, maxKbps));
  const safeBytes = Math.max(1024, lastFrameBytes);
  const budgetBytesPerSec = (clampedKbps * 1000) / 8;
  const rawFps = budgetBytesPerSec / safeBytes;

  let targetFps = Math.min(4.0, Math.max(0.25, rawFps));
  let maxDimensionPx = 1024;
  let jpegQuality = 0.78;
  let reason = 'Balanced local Wi-Fi quality';

  if (latencyMs > 350 || rawFps < 0.8) {
    targetFps = Math.min(0.5, Math.max(0.25, targetFps));
    maxDimensionPx = 480;
    jpegQuality = 0.48;
    reason = 'Constrained bandwidth or high latency — throttled FPS & quality.';
  } else if (latencyMs > 180 || rawFps < 1.5) {
    targetFps = Math.min(1.0, targetFps);
    maxDimensionPx = 720;
    jpegQuality = 0.62;
    reason = 'Moderate bandwidth pressure — tuned for steady frames.';
  } else if (clampedKbps >= 900 && latencyMs < 100) {
    maxDimensionPx = 1280;
    jpegQuality = 0.82;
    reason = 'High-headroom local Wi-Fi.';
  }

  const roundedFps = Math.round(targetFps * 100) / 100;
  return {
    paused: false,
    targetFps: roundedFps,
    intervalMs: Math.max(250, Math.round(1000 / roundedFps)),
    maxDimensionPx,
    jpegQuality,
    reason,
  };
}
