import { useId, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  ImagePlus,
  Laptop,
  Monitor,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  LIVE_VISION_PROMPTS,
  VISION_TASKS,
  type AuraSettings,
  type CameraDeviceInfo,
  type CompanionSnapshot,
  type ImageAttachment,
  type InferenceResponse,
  type NavSectionId,
  type ScreenRegion,
  type VisionPreferences,
  type VisionSnapshot,
  type VisionTaskKind,
} from '@/types/aura';
import { auraIpc } from '@/lib/ipc';
import { CameraStage } from './CameraStage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

interface VisionViewProps {
  settings: AuraSettings;
  visionSnapshot: VisionSnapshot;
  companionSnapshot: CompanionSnapshot;
  cameraDevices: CameraDeviceInfo[];
  isTauri: boolean;
  onRefreshCameras: () => void;
  onRefreshVision: () => void;
  onStopAllCapture: () => void;
  onSelectPhoneCamera: (deviceId?: string | null) => Promise<void>;
  onStopPhoneCamera: () => Promise<void>;
  onUpdateVisionPrefs: (vision: VisionPreferences) => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
}

interface UploadedImage {
  attachment: ImageAttachment;
  previewUrl: string;
  selected: boolean;
}

interface VisionHistoryEntry {
  id: string;
  prompt: string;
  taskKind: VisionTaskKind;
  response: InferenceResponse;
  timestampMs: number;
}

export function VisionView({
  settings,
  visionSnapshot,
  companionSnapshot,
  cameraDevices,
  isTauri,
  onRefreshCameras,
  onRefreshVision,
  onStopAllCapture,
  onSelectPhoneCamera,
  onStopPhoneCamera,
  onUpdateVisionPrefs,
  onNavigate,
}: VisionViewProps) {
  const idPrefix = useId();
  const [taskKind, setTaskKind] = useState<VisionTaskKind>('scene_understanding');
  const [question, setQuestion] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<InferenceResponse | null>(null);
  const [visionHistory, setVisionHistory] = useState<VisionHistoryEntry[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [capturingScreen, setCapturingScreen] = useState(false);
  const [uploads, setUploads] = useState<UploadedImage[]>([]);
  const [region, setRegion] = useState<ScreenRegion>({
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  });

  const vision = settings.vision;
  const locality = visionSnapshot.data_locality;

  const updatePref = <K extends keyof VisionPreferences>(
    key: K,
    value: VisionPreferences[K],
  ) => {
    setAnalysisError(null);
    void onUpdateVisionPrefs({ ...vision, [key]: value }).catch((err) => {
      setAnalysisError(err instanceof Error ? err.message : String(err));
    });
  };

  const handleCaptureScreen = async () => {
    setScreenError(null);
    setCapturingScreen(true);
    try {
      await auraIpc.captureScreenFrame(
        vision.screen_capture_mode === 'region' ? region : null,
      );
      onRefreshVision();
    } catch (err) {
      setScreenError(err instanceof Error ? err.message : String(err));
    } finally {
      setCapturingScreen(false);
    }
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    for (const file of files) {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? '');
        const b64 = result.includes(',') ? result.split(',')[1] : result;
        setUploads((prev) => [
          ...prev,
          {
            attachment: {
              id: `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              mime_type: file.type || 'image/jpeg',
              data_base64: b64,
              label: file.name,
            },
            previewUrl: result,
            selected: true,
          },
        ]);
      };
      reader.readAsDataURL(file);
    }
    event.target.value = '';
  };

  const runAnalysis = async (promptText: string, overrideTask?: VisionTaskKind) => {
    const trimmed = promptText.trim();
    if (!trimmed || analyzing) return;
    setAnalysisError(null);
    setAnalyzing(true);
    setQuestion(trimmed);
    const chosenTask = overrideTask ?? taskKind;
    if (overrideTask) setTaskKind(overrideTask);

    try {
      const selectedImages = uploads
        .filter((u) => u.selected)
        .map((u) => u.attachment);
      const resp = await auraIpc.analyzeVision({
        request_id: `vis-${Date.now()}`,
        task_kind: chosenTask,
        prompt: trimmed,
        images: selectedImages,
        include_live_frame: vision.auto_attach_live_context || selectedImages.length === 0,
        stream: true,
      });
      setAnalysisResult(resp);
      setVisionHistory((prev) => [
        {
          id: `vh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          prompt: trimmed,
          taskKind: chosenTask,
          response: resp,
          timestampMs: Date.now(),
        },
        ...prev.slice(0, 5),
      ]);
      onRefreshVision();
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const anyActive = visionSnapshot.camera_active || visionSnapshot.screen_capture_active;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Eye className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
                Live Vision
              </h2>
              <Badge variant="neutral">Multimodal</Badge>
              {anyActive && (
                <Badge variant="success">Capture Active</Badge>
              )}
            </div>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
              Multimodal camera and desktop screen awareness with adaptive change detection, multi-image comparison, OCR, and explicit data-locality disclosures.
            </p>
          </div>
        </div>
        {anyActive && (
          <Button variant="destructive" size="sm" onClick={onStopAllCapture}>
            Stop All Capture
          </Button>
        )}
      </div>

      {/* Explicit Data Locality Banner */}
      <Card className="flex flex-col gap-2 bg-[var(--bg-subtle)]/70 p-3.5 shadow-none sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-[12px] text-[var(--fg-secondary)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
          <div>
            {locality.mode === 'local_only' && (
              <span>
                <strong className="text-[var(--fg-primary)]">Local processing only:</strong>{' '}
                Visual frames stay on this device via {locality.provider_name} (
                <code className="font-mono">{locality.endpoint}</code>).
              </span>
            )}
            {locality.mode === 'remote_provider' && (
              <span>
                <strong className="text-[var(--fg-primary)]">Remote provider active:</strong>{' '}
                Only sampled/selected frames are sent to {locality.provider_name} (
                <code className="font-mono">{locality.host}</code>).
              </span>
            )}
            {locality.mode === 'unconfigured' && (
              <span>
                <strong className="text-[var(--fg-primary)]">No vision route enabled:</strong>{' '}
                Enable a vision-capable provider in Model Hub before analyzing images.
              </span>
            )}
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onNavigate('providers')}
          className="shrink-0"
        >
          Configure Route
        </Button>
      </Card>

      {!isTauri && (
        <Card className="bg-[var(--bg-subtle)]/50 p-3 shadow-none text-[12px] text-[var(--fg-secondary)]">
          Native desktop/region screenshots and multimodal vision API calls run inside the compiled Tauri 2 Rust backend (<code className="font-mono">crates/aura-vision</code>). No mock image descriptions are generated.
        </Card>
      )}

      <Tabs defaultValue="live">
        <TabsList>
          <TabsTrigger value="live">Live Camera &amp; Screen</TabsTrigger>
          <TabsTrigger value="images">
            Image Intelligence ({uploads.length})
          </TabsTrigger>
          <TabsTrigger value="settings">Adaptive &amp; Privacy</TabsTrigger>
        </TabsList>

        <TabsContent value="live" className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            <CameraStage
              nativeCameras={cameraDevices}
              visionPrefs={vision}
              cameraActive={visionSnapshot.camera_active}
              cameraDisconnected={visionSnapshot.camera_disconnected}
              onRefreshCameras={onRefreshCameras}
              onSelectCamera={(id) => updatePref('camera_device_id', id)}
              onCameraStateChange={(active, id, name) => {
                void auraIpc
                  .setCameraActive(active, id, name)
                  .then(() => onRefreshVision());
              }}
              onCameraDisconnected={(reason) => {
                void auraIpc
                  .reportCameraDisconnected(reason)
                  .then(() => onRefreshVision());
              }}
              onFrameCaptured={onRefreshVision}
            />

            {/* Authorized Screen Vision */}
            <Card className="p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-[14px] font-semibold text-[var(--fg-primary)]">
                    Screen Vision
                  </h3>
                  {visionSnapshot.screen_capture_active ? (
                    <Badge variant="success">Capturing</Badge>
                  ) : (
                    <Badge variant="neutral">On-demand only</Badge>
                  )}
                </div>
                <Button
                  size="sm"
                  disabled={capturingScreen}
                  onClick={() => void handleCaptureScreen()}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  {capturingScreen ? 'Capturing…' : 'Capture Screen'}
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor={`${idPrefix}-sc-mode`} className="sr-only">
                  Screen capture mode
                </label>
                <select
                  id={`${idPrefix}-sc-mode`}
                  value={vision.screen_capture_mode}
                  onChange={(e) =>
                    updatePref(
                      'screen_capture_mode',
                      e.target.value as VisionPreferences['screen_capture_mode'],
                    )
                  }
                  className="h-8.5 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12px]"
                >
                  <option value="full_display">Full Display</option>
                  <option value="active_window">Active Window</option>
                  <option value="region">Selected Region (x, y, w, h)</option>
                </select>
              </div>

              {vision.screen_capture_mode === 'region' && (
                <div className="grid grid-cols-4 gap-2 text-[11.5px]">
                  {(['x', 'y', 'width', 'height'] as const).map((field) => (
                    <label key={field} className="flex flex-col gap-0.5">
                      <span className="uppercase text-[var(--fg-tertiary)]">
                        {field}
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={region[field]}
                        onChange={(e) =>
                          setRegion((r) => ({
                            ...r,
                            [field]: Number(e.target.value) || 0,
                          }))
                        }
                        className="h-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 font-mono"
                      />
                    </label>
                  ))}
                </div>
              )}

              {screenError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[12px] text-amber-900 dark:text-amber-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{screenError}</span>
                </div>
              )}

              <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-neutral-950/90 flex items-center justify-center">
                {visionSnapshot.latest_frame ? (
                  <img
                    src={`data:${visionSnapshot.latest_frame.mime_type};base64,${visionSnapshot.latest_frame.data_base64}`}
                    alt={visionSnapshot.latest_frame.label ?? 'Latest visual context'}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="px-4 text-center text-[12.5px] text-neutral-400 space-y-1">
                    <Laptop className="mx-auto h-6 w-6 opacity-60" />
                    <p>No frame captured yet. Click Capture Screen or Start Camera.</p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[var(--fg-tertiary)] tabular-nums">
                <span>captured: {visionSnapshot.frames_captured}</span>
                <span>skipped unchanged: {visionSnapshot.frames_skipped_unchanged}</span>
                <span>sent to AI: {visionSnapshot.frames_sent_to_ai}</span>
              </div>
            </Card>
          </div>

          {/* Phone Camera Companion card */}
          {(() => {
            const connectedPhone = companionSnapshot.devices.find(
              (d) =>
                !d.revoked &&
                (d.state === 'connected' ||
                  d.state === 'streaming_camera' ||
                  d.state === 'paused_background'),
            );
            const isPhoneStreaming = Boolean(companionSnapshot.active_camera_device_id);
            return (
              <Card className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Smartphone className="h-4 w-4 text-[var(--accent)]" />
                    <h3 className="text-[14px] font-semibold text-[var(--fg-primary)]">
                      Phone Camera Companion
                    </h3>
                    <Badge
                      variant={
                        isPhoneStreaming
                          ? 'accent'
                          : connectedPhone
                            ? 'success'
                            : 'neutral'
                      }
                    >
                      {isPhoneStreaming
                        ? 'Streaming'
                        : connectedPhone
                          ? connectedPhone.device_name
                          : 'No phone connected'}
                    </Badge>
                  </div>
                  <p className="text-[12px] text-[var(--fg-secondary)]">
                    {connectedPhone
                      ? `Adaptive limit: ${settings.companion.max_bandwidth_kbps} kbps · App state: ${connectedPhone.app_lifecycle}`
                      : 'Pair your iPhone or Android device via QR code, then say "Use my phone camera."'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {connectedPhone ? (
                    <Button
                      size="sm"
                      variant={isPhoneStreaming ? 'secondary' : 'default'}
                      onClick={() =>
                        void (isPhoneStreaming
                          ? onStopPhoneCamera()
                          : onSelectPhoneCamera(connectedPhone.device_id))
                      }
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      {isPhoneStreaming ? 'Stop Phone Camera' : 'Use Phone Camera'}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onNavigate('settings')}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Pair Phone (QR)
                  </Button>
                </div>
              </Card>
            );
          })()}

          {/* Live Vision Conversation */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-[14px] font-semibold text-[var(--fg-primary)]">
                  Live Vision Conversation
                </h3>
              </div>
              <select
                aria-label="Vision task mode"
                value={taskKind}
                onChange={(e) => setTaskKind(e.target.value as VisionTaskKind)}
                className="h-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12px]"
              >
                {VISION_TASKS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {LIVE_VISION_PROMPTS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => void runAnalysis(preset.label, preset.task)}
                  className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1 text-[11.5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAnalysis(question);
              }}
              className="flex gap-2"
            >
              <label htmlFor={`${idPrefix}-q`} className="sr-only">
                Ask about your camera, screen, or uploaded images
              </label>
              <input
                id={`${idPrefix}-q`}
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask AURA about what it sees…"
                className="h-9.5 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 text-[13px] text-[var(--fg-primary)]"
              />
              <Button type="submit" disabled={analyzing || !question.trim()}>
                {analyzing ? 'Analyzing…' : 'Analyze'}
              </Button>
            </form>

            {analysisError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-900 dark:text-amber-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{analysisError}</span>
              </div>
            )}

            {analysisResult && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-4 space-y-2.5">
                <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--fg-primary)]">
                  {analysisResult.text}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-tertiary)] font-mono">
                    <span>{analysisResult.provider_id}</span>
                    <span>{analysisResult.model}</span>
                    <span>{analysisResult.latency_ms} ms</span>
                    {analysisResult.usage && (
                      <span>{analysisResult.usage.total_tokens} tok</span>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (typeof navigator !== 'undefined' && navigator.clipboard) {
                        void navigator.clipboard.writeText(analysisResult.text);
                      }
                      setCopiedId('current');
                      setTimeout(() => setCopiedId((prev) => (prev === 'current' ? null : prev)), 2000);
                    }}
                  >
                    {copiedId === 'current' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Result
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}

            {visionHistory.length > 0 && (
              <div className="border-t border-[var(--border-hairline)] pt-3 space-y-2">
                <div className="text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--fg-tertiary)]">
                  Recent Analyses ({visionHistory.length})
                </div>
                <ul className="space-y-1.5">
                  {visionHistory.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-3 py-2 text-[12px]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setQuestion(entry.prompt);
                          setTaskKind(entry.taskKind);
                          setAnalysisResult(entry.response);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="truncate font-medium text-[var(--fg-primary)]">
                          {entry.prompt}
                        </div>
                        <div className="text-[10.5px] text-[var(--fg-tertiary)] font-mono">
                          {entry.taskKind.replace(/_/g, ' ')} · {entry.response.latency_ms} ms ·{' '}
                          {new Date(entry.timestampMs).toLocaleTimeString()}
                        </div>
                      </button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Copy result for ${entry.prompt}`}
                        onClick={() => {
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            void navigator.clipboard.writeText(entry.response.text);
                          }
                          setCopiedId(entry.id);
                          setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 2000);
                        }}
                      >
                        {copiedId === entry.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="images" className="space-y-4">
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--fg-primary)]">
                  Image Upload &amp; Multi-Image Comparison
                </h3>
                <p className="text-[12.5px] text-[var(--fg-secondary)]">
                  Upload documents, diagrams, or multiple photos for OCR, analysis, and side-by-side comparison.
                </p>
              </div>
              <label className="inline-flex h-8.5 cursor-pointer items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 text-[13px] font-medium text-[var(--accent-fg)]">
                <ImagePlus className="h-4 w-4" />
                <span>Upload Images</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>
            </div>

            {uploads.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center text-[13px] text-[var(--fg-tertiary)]">
                No images uploaded yet. Attach one or more images to run OCR, diagram analysis, or comparison.
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {uploads.map((item, idx) => (
                    <div
                      key={item.attachment.id}
                      className={cn(
                        'overflow-hidden rounded-xl border p-2 space-y-2',
                        item.selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35'
                          : 'border-[var(--border-hairline)]',
                      )}
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.attachment.label ?? `Uploaded image ${idx + 1}`}
                        className="aspect-video w-full rounded-lg object-cover bg-neutral-900"
                      />
                      <div className="flex items-center justify-between gap-2 px-1">
                        <label className="flex items-center gap-1.5 text-[11.5px] truncate cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              setUploads((prev) =>
                                prev.map((u) =>
                                  u.attachment.id === item.attachment.id
                                    ? { ...u, selected: e.target.checked }
                                    : u,
                                ),
                              )
                            }
                            className="accent-[var(--accent)]"
                          />
                          <span className="truncate">
                            {item.attachment.label ?? `Image ${idx + 1}`}
                          </span>
                        </label>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${item.attachment.label ?? 'image'}`}
                          onClick={() =>
                            setUploads((prev) =>
                              prev.filter((u) => u.attachment.id !== item.attachment.id),
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 border-t border-[var(--border-hairline)] pt-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void runAnalysis('Extract all visible text verbatim.', 'ocr')
                    }
                  >
                    Run OCR
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void runAnalysis('Analyze this diagram or schematic in detail.', 'diagram_analysis')
                    }
                  >
                    Analyze Diagram
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={uploads.filter((u) => u.selected).length < 2}
                    onClick={() =>
                      void runAnalysis('Compare the selected images and list key differences.', 'image_comparison')
                    }
                  >
                    Compare Selected ({uploads.filter((u) => u.selected).length})
                  </Button>
                </div>
              </>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <Card className="p-5 space-y-5">
            <CardHeader className="mb-1">
              <CardTitle>Adaptive Sampling &amp; Compression</CardTitle>
              <CardDescription>
                Prevents sending redundant camera frames to AI providers while preserving visual clarity.
              </CardDescription>
            </CardHeader>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-[var(--fg-secondary)]">
                  Capture interval (ms)
                </span>
                <input
                  type="number"
                  min={500}
                  max={30000}
                  step={250}
                  value={vision.capture_interval_ms}
                  onChange={(e) =>
                    updatePref('capture_interval_ms', Number(e.target.value) || 2500)
                  }
                  className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px]"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-[var(--fg-secondary)]">
                  Max image resolution (px)
                </span>
                <input
                  type="number"
                  min={320}
                  max={2048}
                  step={64}
                  value={vision.max_dimension_px}
                  onChange={(e) =>
                    updatePref('max_dimension_px', Number(e.target.value) || 1024)
                  }
                  className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px]"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="flex justify-between text-[12px] font-medium text-[var(--fg-secondary)]">
                  <span>JPEG compression quality</span>
                  <span className="font-mono tabular-nums">{vision.jpeg_quality}%</span>
                </span>
                <input
                  type="range"
                  min={35}
                  max={95}
                  step={1}
                  value={vision.jpeg_quality}
                  onChange={(e) => updatePref('jpeg_quality', Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="flex justify-between text-[12px] font-medium text-[var(--fg-secondary)]">
                  <span>Change detection threshold</span>
                  <span className="font-mono tabular-nums">
                    {vision.change_threshold.toFixed(2)}
                  </span>
                </span>
                <input
                  type="range"
                  min={0.01}
                  max={0.4}
                  step={0.01}
                  value={vision.change_threshold}
                  onChange={(e) =>
                    updatePref('change_threshold', Number(e.target.value))
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            </div>

            <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[var(--fg-primary)]">
                    Skip unchanged frames (change detection)
                  </div>
                  <p className="text-[12px] text-[var(--fg-secondary)]">
                    Compares a 16×16 perceptual luminance fingerprint locally before updating visual context.
                  </p>
                </div>
                <Switch
                  checked={vision.change_detection_enabled}
                  onCheckedChange={(checked) =>
                    updatePref('change_detection_enabled', checked)
                  }
                  aria-label="Enable change detection"
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[var(--fg-primary)]">
                    Auto-attach latest live frame to Vision questions
                  </div>
                  <p className="text-[12px] text-[var(--fg-secondary)]">
                    Uses your most recent camera or screen frame when answering visual questions.
                  </p>
                </div>
                <Switch
                  checked={vision.auto_attach_live_context}
                  onCheckedChange={(checked) =>
                    updatePref('auto_attach_live_context', checked)
                  }
                  aria-label="Auto-attach latest live frame"
                />
              </div>
            </div>
          </Card>

          <Card className="p-4 space-y-1.5 text-[12px] text-[var(--fg-secondary)]">
            <div className="font-semibold text-[var(--fg-primary)]">
              OS Privacy &amp; Permissions
            </div>
            {visionSnapshot.permissions.platform_guidance.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
