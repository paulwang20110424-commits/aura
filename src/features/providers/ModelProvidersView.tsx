import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Globe,
  KeyRound,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AuraSettings,
  ModelRoutingConfig,
  ProviderProfile,
  ProviderRuntimeStatus,
  UsageSummary,
} from '@/types/aura';
import { auraIpc } from '@/lib/ipc';
import { PROVIDER_KIND_META } from './providerPresets';
import { ProviderEditorDialog } from './ProviderEditorDialog';
import { ModelRoutingPanel } from './ModelRoutingPanel';
import { UsagePanel } from './UsagePanel';
import { AuraDialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

interface ModelProvidersViewProps {
  settings: AuraSettings;
  providerStatuses: ProviderRuntimeStatus[];
  usageSummary: UsageSummary;
  onUpdateSettings: (next: AuraSettings) => void;
  onUpsertProvider: (profile: ProviderProfile, apiKey: string | null) => Promise<void>;
  onDeleteProvider: (providerId: string) => Promise<void>;
  onClearProviderApiKey: (providerId: string) => Promise<void>;
  onTestProvider: (providerId: string) => Promise<void>;
  onAutoConnectAll: () => Promise<void>;
  onUpdateRouting: (routing: ModelRoutingConfig) => void;
  onResetUsage: () => void;
}

export function ModelProvidersView({
  settings,
  providerStatuses,
  usageSummary,
  onUpdateSettings,
  onUpsertProvider,
  onDeleteProvider,
  onClearProviderApiKey,
  onTestProvider,
  onAutoConnectAll,
  onUpdateRouting,
  onResetUsage,
}: ModelProvidersViewProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingStatus, setEditingStatus] = useState<ProviderRuntimeStatus | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProviderProfile | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [autoConnecting, setAutoConnecting] = useState(false);

  const connectedCount = providerStatuses.filter((s) => s.last_test?.ok).length;

  const handleAutoConnectAll = async () => {
    setAutoConnecting(true);
    try {
      await onAutoConnectAll();
    } finally {
      setAutoConnecting(false);
    }
  };

  const openAdd = () => {
    setEditingStatus(null);
    setEditorOpen(true);
  };

  const openEdit = (status: ProviderRuntimeStatus) => {
    setEditingStatus(status);
    setEditorOpen(true);
  };

  const handleTest = async (providerId: string) => {
    setTestingId(providerId);
    try {
      await onTestProvider(providerId);
    } finally {
      setTestingId(null);
    }
  };

  const toggleEnabled = (profile: ProviderProfile, enabled: boolean) => {
    void onUpsertProvider({ ...profile, enabled }, null);
  };

  const setActive = (id: string) => {
    const nextProviders = settings.providers.map((p) =>
      p.id === id ? { ...p, enabled: true } : p,
    );
    onUpdateSettings({
      ...settings,
      active_provider_id: id,
      providers: nextProviders,
    });
  };

  const applyDiscoveredModel = (profile: ProviderProfile, modelId: string) => {
    void onUpsertProvider({ ...profile, default_model: modelId }, null);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
                Model Hub
              </h2>
              <Badge variant={connectedCount > 0 ? 'success' : 'neutral'}>
                {connectedCount > 0
                  ? `${connectedCount} Connected`
                  : 'Ready to Connect'}
              </Badge>
            </div>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
              Add any provider with its official website link, API Key, and API request URL. AURA automatically connects on save and startup with OS keychain isolation and SSRF protection.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            disabled={autoConnecting}
            onClick={() => void handleAutoConnectAll()}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', autoConnecting && 'animate-spin')} />
            {autoConnecting ? 'Connecting…' : 'Auto-Connect All'}
          </Button>
          <Button onClick={openAdd}>
            <Plus className="h-4 w-4" />
            Add Provider
          </Button>
        </div>
      </div>

      <Card className="flex items-start gap-3 bg-[var(--bg-subtle)]/70 p-3.5 shadow-none">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
        <p className="text-[12px] leading-relaxed text-[var(--fg-secondary)]">
          API keys are stored exclusively in native secure storage (macOS Keychain / Windows Credential Manager / Linux Secret Service) and never exposed to browser logs, DevTools, or `settings.json`. Cloud metadata IPs and unsafe redirects are blocked automatically.
        </p>
      </Card>

      <Tabs defaultValue="providers">
        <TabsList>
          <TabsTrigger value="providers">
            Providers ({providerStatuses.length})
          </TabsTrigger>
          <TabsTrigger value="routing">Model Routing (7)</TabsTrigger>
          <TabsTrigger value="usage">Usage &amp; Diagnostics</TabsTrigger>
        </TabsList>

        <TabsContent value="providers" className="space-y-3">
          {providerStatuses.length === 0 ? (
            <Card className="p-8 text-center space-y-3">
              <p className="text-[13.5px] text-[var(--fg-secondary)]">
                No AI providers configured yet.
              </p>
              <Button onClick={openAdd}>
                <Plus className="h-4 w-4" />
                Add Your First Provider
              </Button>
            </Card>
          ) : (
            providerStatuses.map((status) => {
              const { profile } = status;
              const isActive = settings.active_provider_id === profile.id;
              const test = status.last_test;

              return (
                <Card
                  key={profile.id}
                  className={cn(
                    'p-4 space-y-3 transition-colors',
                    isActive && 'border-[var(--accent)]/45',
                  )}
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[14px] font-semibold text-[var(--fg-primary)]">
                          {profile.name}
                        </h3>
                        {isActive && <Badge variant="accent">Default</Badge>}
                        {test?.ok && (
                          <Badge variant="success">
                            <CheckCircle2 className="h-3 w-3" />
                            Connected · {test.latency_ms} ms
                          </Badge>
                        )}
                        <Badge variant="neutral">
                          {PROVIDER_KIND_META[profile.kind]?.label ?? profile.kind}
                        </Badge>
                        {status.has_api_key ? (
                          <Badge variant="success">
                            <KeyRound className="h-3 w-3" />
                            Key {status.api_key_hint ?? 'stored'}
                          </Badge>
                        ) : (
                          PROVIDER_KIND_META[profile.kind]?.requiresApiKey && (
                            <Badge variant="warning">No key stored</Badge>
                          )
                        )}
                        {profile.auto_connect !== false && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-tertiary)]">
                            Auto-connect
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11.5px] text-[var(--fg-secondary)]">
                        {profile.website_url && (
                          <button
                            type="button"
                            onClick={() => {
                              void auraIpc.openExternalUrl(profile.website_url!);
                            }}
                            aria-label={`Open ${profile.name} website`}
                            className="inline-flex items-center gap-1 font-sans text-[11.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            <Globe className="h-3 w-3" />
                            <span className="max-w-[200px] truncate">
                              {profile.website_url.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
                            </span>
                            <ExternalLink className="h-2.5 w-2.5 opacity-80" />
                          </button>
                        )}
                        <span className="truncate">{profile.base_url}</span>
                        <span className="text-[var(--fg-tertiary)]">
                          model: {profile.default_model}
                        </span>
                        <span className="text-[var(--fg-tertiary)]">
                          timeout: {Math.round(profile.timeout_ms / 1000)}s
                        </span>
                        <span className="text-[var(--fg-tertiary)]">
                          stream: {profile.streaming.enabled ? profile.streaming.protocol : 'off'}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {profile.capabilities.supported_categories.map((cat) => (
                          <span
                            key={cat}
                            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-secondary)]"
                          >
                            {cat.replace(/_/g, ' ')}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={testingId === profile.id}
                        onClick={() => void handleTest(profile.id)}
                      >
                        <PlugZap className="h-3.5 w-3.5" />
                        {testingId === profile.id ? 'Testing…' : 'Test'}
                      </Button>
                      {!isActive && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setActive(profile.id)}
                        >
                          Set Default
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${profile.name}`}
                        onClick={() => openEdit(status)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${profile.name}`}
                        onClick={() => setDeleteTarget(profile)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                      <Switch
                        checked={profile.enabled}
                        onCheckedChange={(checked) => toggleEnabled(profile, checked)}
                        aria-label={`Enable ${profile.name}`}
                      />
                    </div>
                  </div>

                  {/* Inline connection test diagnostic */}
                  {test && (
                    <div
                      role="status"
                      className={cn(
                        'rounded-xl border px-3.5 py-2.5 text-[12px] space-y-1.5',
                        test.ok
                          ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-800 dark:text-emerald-200'
                          : 'border-amber-500/30 bg-amber-500/8 text-amber-900 dark:text-amber-200',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          {test.ok ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5" />
                          )}
                          {test.message}
                        </span>
                        <span className="font-mono text-[11px] opacity-80">
                          {test.latency_ms} ms
                          {test.status_code ? ` · HTTP ${test.status_code}` : ''}
                        </span>
                      </div>
                      {test.error_detail && (
                        <p className="text-[11.5px] opacity-90 break-words">
                          {test.error_detail}
                        </p>
                      )}
                      {test.discovered_models.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] opacity-80">Discovered:</span>
                          {test.discovered_models.slice(0, 8).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => applyDiscoveredModel(profile, m)}
                              className="rounded-md border border-current/25 px-1.5 py-0.5 font-mono text-[10.5px] hover:bg-black/10 cursor-pointer"
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="routing">
          <ModelRoutingPanel settings={settings} onUpdateRouting={onUpdateRouting} />
        </TabsContent>

        <TabsContent value="usage">
          <UsagePanel usage={usageSummary} onReset={onResetUsage} />
        </TabsContent>
      </Tabs>

      <ProviderEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        existingProfile={editingStatus?.profile ?? null}
        hasStoredKey={editingStatus?.has_api_key ?? false}
        storedKeyHint={editingStatus?.api_key_hint ?? null}
        credentialBackend={
          editingStatus?.credential_backend ?? 'OS Secure Storage'
        }
        onSave={onUpsertProvider}
        onClearApiKey={onClearProviderApiKey}
      />

      <AuraDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete ${deleteTarget.name}?` : 'Delete provider?'}
        description="This removes the provider configuration, unassigns any routes pointing to it, and deletes its stored API key from OS secure storage."
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              if (!deleteTarget) return;
              const id = deleteTarget.id;
              setDeleteTarget(null);
              void onDeleteProvider(id);
            }}
          >
            Delete Provider
          </Button>
        </div>
      </AuraDialog>
    </div>
  );
}
