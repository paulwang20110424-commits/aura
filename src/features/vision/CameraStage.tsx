import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, RefreshCw, Aperture, AlertTriangle } from 'lucide-react';
import type { CameraDeviceInfo, VisionPreferences } from '@/types/aura';
import { auraIpc } from '@/lib/ipc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface CameraStageProps {
  nativeCameras: CameraDeviceInfo[];
  visionPrefs: VisionPreferences;
  cameraActive: boolean;
  cameraDisconnected: boolean;
  onRefreshCameras: () => void;
  onSelectCamera: (deviceId: string | null) => void;
  onCameraStateChange: (active: boolean, id?: string | null, name?: string | null) => void;
  onCameraDisconnected: (reason: string) => void;
  onFrameCaptured: () => void;
}

interface UnifiedCamera {
  id: string;
  label: string;
  source: 'browser' | 'native';
}

export function CameraStage({
  nativeCameras,
  visionPrefs,
  cameraActive,
  cameraDisconnected,
  onRefreshCameras,
  onSelectCamera,
  onCameraStateChange,
  onCameraDisconnected,
  onFrameCaptured,
}: CameraStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const samplerRef = useRef<number | null>(null);

  const [browserCameras, setBrowserCameras] = useState<UnifiedCamera[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const stopTracks = useCallback(() => {
    if (samplerRef.current !== null) {
      window.clearInterval(samplerRef.current);
      samplerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.onended = null;
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const captureAndSubmit = useCallback(
    async (force: boolean) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) {
        return;
      }
      const maxDim = visionPrefs.max_dimension_px;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.max(1, Math.round(video.videoWidth * scale));
      const h = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', visionPrefs.jpeg_quality / 100);
      await auraIpc.submitCameraFrame(dataUrl, 'camera', 'Live camera frame', force);
      onFrameCaptured();
    },
    [onFrameCaptured, visionPrefs.jpeg_quality, visionPrefs.max_dimension_px],
  );

  const handleStop = useCallback(() => {
    stopTracks();
    onCameraStateChange(false, null, null);
  }, [onCameraStateChange, stopTracks]);

  const handleStart = async () => {
    setLocalError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setLocalError(
        'Camera capture API (getUserMedia) is unavailable in this environment. Launch the native desktop app and grant macOS Camera permission.',
      );
      return;
    }
    setStarting(true);
    try {
      const constraints: MediaStreamConstraints = {
        video: visionPrefs.camera_device_id
          ? { deviceId: { ideal: visionPrefs.camera_device_id } }
          : true,
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      const label = track?.label || 'Camera';
      const settings = track?.getSettings?.();
      const id = settings?.deviceId ?? visionPrefs.camera_device_id ?? 'default';

      if (track) {
        track.onended = () => {
          stopTracks();
          onCameraDisconnected(`Camera "${label}" was disconnected.`);
        };
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      // Refresh browser videoinput labels now that permission was granted.
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      setBrowserCameras(
        devices
          .filter((d) => d.kind === 'videoinput')
          .map((d, idx) => ({
            id: d.deviceId,
            label: d.label || `Camera ${idx + 1}`,
            source: 'browser' as const,
          })),
      );

      onCameraStateChange(true, id, label);

      // Start adaptive interval sampling (change detection runs in Rust backend).
      samplerRef.current = window.setInterval(() => {
        void captureAndSubmit(false);
      }, visionPrefs.capture_interval_ms);
    } catch (err) {
      stopTracks();
      const msg =
        err instanceof Error
          ? `Camera permission denied or unavailable: ${err.message}`
          : 'Failed to open camera.';
      setLocalError(msg);
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    return () => {
      stopTracks();
    };
  }, [stopTracks]);

  // Reflect external privacy-stop clicks (TitleBar / Orb) immediately.
  useEffect(() => {
    if (!cameraActive && streamRef.current) {
      stopTracks();
    }
  }, [cameraActive, stopTracks]);

  const cameraOptions: UnifiedCamera[] =
    browserCameras.length > 0
      ? browserCameras
      : nativeCameras.map((c) => ({ id: c.id, label: c.name, source: 'native' as const }));

  return (
    <Card className="p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[14px] font-semibold text-[var(--fg-primary)]">
            Desktop Camera
          </h3>
          {cameraActive ? (
            <Badge variant="success">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Camera Active
            </Badge>
          ) : (
            <Badge variant="neutral">Off</Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {!cameraActive ? (
            <Button size="sm" disabled={starting} onClick={() => void handleStart()}>
              <Camera className="h-3.5 w-3.5" />
              {starting ? 'Requesting…' : 'Start Camera'}
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void captureAndSubmit(true)}
              >
                <Aperture className="h-3.5 w-3.5" />
                Capture Still
              </Button>
              <Button variant="destructive" size="sm" onClick={handleStop}>
                <CameraOff className="h-3.5 w-3.5" />
                Stop Camera
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Camera selector */}
      <div className="flex items-center gap-2">
        <label htmlFor="aura-camera-select" className="sr-only">
          Camera device
        </label>
        <select
          id="aura-camera-select"
          value={visionPrefs.camera_device_id ?? ''}
          onChange={(e) => onSelectCamera(e.target.value || null)}
          className="h-8.5 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--fg-primary)]"
        >
          <option value="">System default camera</option>
          {cameraOptions.map((cam) => (
            <option key={cam.id} value={cam.id}>
              {cam.label}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Refresh cameras"
          onClick={onRefreshCameras}
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {(localError || cameraDisconnected) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{localError ?? 'Camera disconnected. Reconnect the device and click Start Camera.'}</span>
        </div>
      )}

      {/* Preview surface */}
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-neutral-950/90 flex items-center justify-center">
        <video
          ref={videoRef}
          muted
          playsInline
          className={cameraActive ? 'h-full w-full object-cover' : 'hidden'}
        />
        {!cameraActive && (
          <div className="px-4 text-center text-[12.5px] text-neutral-400 space-y-1">
            <CameraOff className="mx-auto h-6 w-6 opacity-60" />
            <p>Camera is off. Click Start Camera to request permission explicitly.</p>
          </div>
        )}
        <canvas ref={canvasRef} className="hidden" />
      </div>
    </Card>
  );
}
