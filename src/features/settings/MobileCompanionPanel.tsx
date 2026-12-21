import { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Link2Off,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import type {
  AuraSettings,
  CompanionPreferences,
  CompanionSnapshot,
  DeviceConnectionState,
} from '@/types/aura';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { QrCodeSvg } from '@/components/ui/QrCodeSvg';
import { Switch } from '@/components/ui/switch';

interface MobileCompanionPanelProps {
  settings: AuraSettings;
  companionSnapshot: CompanionSnapshot;
  isTauri: boolean;
  onStartGateway: () => Promise<void>;
  onStopGateway: () => Promise<void>;
  onCreatePairingOffer: () => Promise<void>;
  onDisconnectDevice: (deviceId: string) => Promise<void>;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onSelectPhoneCamera: (deviceId?: string | null) => Promise<void>;
  onStopPhoneCamera: () => Promise<void>;
  onUpdateCompanionPrefs: (prefs: CompanionPreferences) => Promise<void>;
}

const STATE_BADGE: Record<
  DeviceConnectionState,
  { label: string; variant: 'neutral' | 'accent' | 'success' | 'warning' }
> = {
  paired_offline: { label: 'Offline', variant: 'neutral' },
  connected: { label: 'Connected', variant: 'success' },
  streaming_camera: { label: 'Streaming Camera', variant: 'accent' },
  paused_background: { label: 'Paused (Background)', variant: 'warning' },
  revoked: { label: 'Revoked', variant: 'warning' },
};

export function MobileCompanionPanel({
  settings,
  companionSnapshot,
  isTauri,
  onStartGateway,
  onStopGateway,
  onCreatePairingOffer,
  onDisconnectDevice,
  onRevokeDevice,
  onSelectPhoneCamera,
  onStopPhoneCamera,
  onUpdateCompanionPrefs,
}: MobileCompanionPanelProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [bwInput, setBwInput] = useState(String(settings.companion.max_bandwidth_kbps));
  const [ttlInput, setTtlInput] = useState(String(settings.companion.pairing_ttl_secs));

  useEffect(() => {
    setBwInput(String(settings.companion.max_bandwidth_kbps));
    setTtlInput(String(settings.companion.pairing_ttl_secs));
  }, [settings.companion.max_bandwidth_kbps, settings.companion.pairing_ttl_secs]);

  const offer = companionSnapshot.active_pairing;
  const remainingSecs = offer
    ? Math.max(0, Math.ceil((offer.expires_at_ms - nowMs) / 1000))
    : 0;

  useEffect(() => {
    if (!offer) return;
    if (Date.now() >= offer.expires_at_ms) {
      setNowMs(Date.now());
      return;
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= offer.expires_at_ms) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [offer]);

  const runAction = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUri = async () => {
    if (!offer) return;
    try {
      await navigator.clipboard?.writeText(offer.pairing_uri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const savePrefsPatch = (patch: Partial<CompanionPreferences>) => {
    void runAction(() =>
      onUpdateCompanionPrefs({
        ...settings.companion,
        ...patch,
      }),
    );
  };

  const fingerprintPreview = companionSnapshot.cert_sha256
    ? `${companionSnapshot.cert_sha256.slice(0, 16)}…${companionSnapshot.cert_sha256.slice(-8)}`
    : 'Not generated yet';

  return (
    <div className="space-y-4">
      {!isTauri && (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-800 dark:text-amber-200"
        >
          <strong>Preview Harness Notice:</strong> Real TLS WebSocket (`wss://`) listening runs inside the compiled Tauri 2 Rust backend (<code>crates/aura-companion</code>). Pairing QR codes generated here use Web Crypto random secrets so you can inspect the pairing UI and test expiry/validation safely.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-[12.5px] text-rose-700 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {/* Gateway Status */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              {companionSnapshot.gateway_running ? (
                <Wifi className="h-4 w-4 text-emerald-500" />
              ) : (
                <WifiOff className="h-4 w-4 text-[var(--fg-tertiary)]" />
              )}
              Companion Gateway
              <Badge variant={companionSnapshot.gateway_running ? 'success' : 'neutral'}>
                {companionSnapshot.gateway_running ? 'Listening (TLS)' : 'Stopped'}
              </Badge>
            </CardTitle>
            <CardDescription className="mt-1">
              Encrypted endpoint:{' '}
              <span className="font-mono text-[11.5px]">
                wss://{companionSnapshot.listen_host}:{companionSnapshot.listen_port}
              </span>
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant={companionSnapshot.gateway_running ? 'secondary' : 'default'}
            disabled={busy}
            onClick={() =>
              void runAction(
                companionSnapshot.gateway_running ? onStopGateway : onStartGateway,
              )
            }
          >
            {companionSnapshot.gateway_running ? 'Stop Gateway' : 'Start Gateway'}
          </Button>
        </CardHeader>
        <CardContent className="space-y-2 text-[12px] text-[var(--fg-secondary)]">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>Pinned TLS SHA-256 fingerprint:</span>
            <code
              data-testid="tls-fingerprint"
              className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]"
              title={companionSnapshot.cert_sha256}
            >
              {fingerprintPreview}
            </code>
          </div>
          {companionSnapshot.last_error && (
            <p className="text-rose-600 dark:text-rose-300">{companionSnapshot.last_error}</p>
          )}
        </CardContent>
      </Card>

      {/* QR Pairing */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-[var(--accent)]" />
              Pair Mobile Device (QR Code)
            </CardTitle>
            <CardDescription>
              Single-use, short-lived cryptographic pairing offer with pinned TLS certificate verification.
            </CardDescription>
          </div>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              setNowMs(Date.now());
              void runAction(onCreatePairingOffer);
            }}
          >
            <QrCode className="h-3.5 w-3.5" />
            {offer && remainingSecs > 0 ? 'Regenerate QR' : 'Generate Pairing QR'}
          </Button>
        </CardHeader>
        <CardContent>
          {offer && remainingSecs > 0 ? (
            <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              <QrCodeSvg value={offer.pairing_uri} size={184} />
              <div className="min-w-0 flex-1 space-y-2.5 text-[12.5px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="accent">Expires in {remainingSecs}s</Badge>
                  <Badge variant="neutral">Single-use ticket</Badge>
                </div>
                <p className="text-[var(--fg-secondary)]">
                  Scan this QR code in the <strong>AURA Mobile Companion</strong> app (iOS / Android) on the same local Wi-Fi network.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={offer.pairing_uri}
                    aria-label="Pairing URI"
                    className="h-8.5 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] text-[var(--fg-primary)]"
                  />
                  <Button variant="secondary" size="sm" onClick={() => void handleCopyUri()}>
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[12.5px] text-[var(--fg-secondary)]">
              No active pairing QR code. Click <strong>Generate Pairing QR</strong> to create a short-lived single-use offer ({settings.companion.pairing_ttl_secs}s lifetime).
            </p>
          )}
        </CardContent>
      </Card>

      {/* Paired Devices */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[var(--accent)]" />
            Paired Devices ({companionSnapshot.devices.length})
          </CardTitle>
          <CardDescription>
            Session tokens are stored as SHA-256 hashes only — plaintext secrets never persist on Desktop.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {companionSnapshot.devices.length === 0 ? (
            <p className="text-[12.5px] text-[var(--fg-tertiary)]">
              No mobile devices paired yet. Scan a QR code above using the Expo / React Native companion app in <code>mobile/</code>.
            </p>
          ) : (
            <ul className="space-y-3">
              {companionSnapshot.devices.map((dev) => {
                const badge = STATE_BADGE[dev.state];
                const isCam = companionSnapshot.active_camera_device_id === dev.device_id;
                const isOnline =
                  dev.state === 'connected' ||
                  dev.state === 'streaming_camera' ||
                  dev.state === 'paused_background';
                return (
                  <li
                    key={dev.device_id}
                    className="flex flex-col gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[13.5px] text-[var(--fg-primary)]">
                          {dev.device_name}
                        </span>
                        <Badge variant="neutral">{dev.platform.toUpperCase()}</Badge>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>
                      <div className="flex flex-wrap gap-3 text-[11.5px] text-[var(--fg-secondary)] tabular-nums">
                        <span>RTT: {dev.latency_ms ?? '—'} ms</span>
                        <span>Bitrate: {dev.bandwidth_kbps ?? '—'} kbps</span>
                        <span>Target FPS: {dev.target_fps ?? '—'}</span>
                        <span>Frames: {dev.frames_received}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!dev.revoked && isOnline && (
                        <Button
                          size="sm"
                          variant={isCam ? 'secondary' : 'default'}
                          disabled={busy}
                          onClick={() =>
                            void runAction(() =>
                              isCam
                                ? onStopPhoneCamera()
                                : onSelectPhoneCamera(dev.device_id),
                            )
                          }
                        >
                          <Camera className="h-3.5 w-3.5" />
                          {isCam ? 'Stop Camera' : 'Use Phone Camera'}
                        </Button>
                      )}
                      {isOnline && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() =>
                            void runAction(() => onDisconnectDevice(dev.device_id))
                          }
                        >
                          <Link2Off className="h-3.5 w-3.5" />
                          Disconnect
                        </Button>
                      )}
                      {!dev.revoked && (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() =>
                            void runAction(() => onRevokeDevice(dev.device_id))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revoke Pairing
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Adaptive Streaming & Permissions */}
      <Card>
        <CardHeader>
          <CardTitle>Adaptive Streaming &amp; Permissions</CardTitle>
          <CardDescription>
            Controls bandwidth ceiling, pairing expiration, mobile voice access, and remote task alerts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-[12.5px]">
              <span className="font-medium text-[var(--fg-primary)]">
                Max camera bandwidth (kbps, 100–2500)
              </span>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={100}
                  max={2500}
                  value={bwInput}
                  aria-label="Max camera bandwidth kbps"
                  onChange={(e) => setBwInput(e.target.value)}
                  className="h-8.5 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12.5px]"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    savePrefsPatch({ max_bandwidth_kbps: Number(bwInput) })
                  }
                >
                  Save
                </Button>
              </div>
            </label>

            <label className="space-y-1 text-[12.5px]">
              <span className="font-medium text-[var(--fg-primary)]">
                QR pairing TTL (seconds, 60–600)
              </span>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={60}
                  max={600}
                  value={ttlInput}
                  aria-label="Pairing TTL seconds"
                  onChange={(e) => setTtlInput(e.target.value)}
                  className="h-8.5 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12.5px]"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    savePrefsPatch({ pairing_ttl_secs: Number(ttlInput) })
                  }
                >
                  Save
                </Button>
              </div>
            </label>
          </div>

          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[13px] font-medium text-[var(--fg-primary)]">
                  Allow mobile voice input
                </div>
                <p className="text-[12px] text-[var(--fg-secondary)]">
                  Permit paired phones to stream microphone audio to Desktop AURA.
                </p>
              </div>
              <Switch
                aria-label="Allow mobile voice input"
                checked={settings.companion.allow_voice_input}
                onCheckedChange={(checked) =>
                  savePrefsPatch({ allow_voice_input: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[13px] font-medium text-[var(--fg-primary)]">
                  Remote task notifications
                </div>
                <p className="text-[12px] text-[var(--fg-secondary)]">
                  Send task completion, failure, and approval alerts to paired devices.
                </p>
              </div>
              <Switch
                aria-label="Remote task notifications"
                checked={settings.companion.allow_task_notifications}
                onCheckedChange={(checked) =>
                  savePrefsPatch({ allow_task_notifications: checked })
                }
              />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3 text-[11.5px] text-[var(--fg-secondary)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong>Mobile OS restriction:</strong> iOS and Android automatically suspend background camera capture. The companion app pauses streaming immediately whenever moved to the background and resumes only when brought back to the foreground.
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
