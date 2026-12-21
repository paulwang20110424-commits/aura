import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Code2,
  Plug,
  Play,
  Plus,
  ShieldAlert,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  PLUGIN_PERMISSION_LABELS,
  type AuraSettings,
  type McpAuthKind,
  type McpEcosystemSnapshot,
  type McpServerConfig,
  type McpTransportKind,
  type PluginManifest,
  type PluginPermission,
} from '@/types/aura';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface McpPluginsViewProps {
  settings: AuraSettings;
  mcpSnapshot: McpEcosystemSnapshot;
  isTauri: boolean;
  onUpsertServer: (config: McpServerConfig, authToken: string | null) => Promise<void>;
  onDeleteServer: (serverId: string) => Promise<void>;
  onConnectServer: (serverId: string) => Promise<void>;
  onDisconnectServer: (serverId: string) => Promise<void>;
  onToggleTool: (serverId: string, toolName: string, enabled: boolean) => Promise<void>;
  onInstallPlugin: (manifest: PluginManifest) => Promise<void>;
  onTogglePlugin: (pluginId: string, enabled: boolean) => Promise<void>;
  onUpdatePluginPermissions: (pluginId: string, permissions: PluginPermission[]) => Promise<void>;
  onInvokeTool: (toolId: string, args: Record<string, unknown>) => Promise<unknown>;
  onRespondApproval: (approvalId: string, approve: boolean) => Promise<void>;
}

const EXAMPLE_CALENDAR_MANIFEST: PluginManifest = {
  id: 'calendar-mcp-plugin',
  name: 'Calendar MCP Plugin',
  version: '0.1.0',
  description: 'Read upcoming calendar events and create new events with approval.',
  author: 'Project AURA Examples',
  category: 'calendar',
  permissions: ['calendar_read', 'calendar_write'],
  entry_command: 'node',
  entry_args: ['examples/plugins/calendar-mcp-plugin/index.mjs'],
  tools: [
    {
      name: 'list_upcoming_events',
      description: 'List upcoming calendar events.',
      input_schema: {
        type: 'object',
        properties: { limit: { type: 'integer' } },
      },
    },
    {
      name: 'create_calendar_event',
      description: 'Create a new calendar event (sensitive write action).',
      sensitive: true,
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          start_iso: { type: 'string' },
        },
        required: ['title', 'start_iso'],
      },
    },
  ],
};

export function McpPluginsView({
  mcpSnapshot,
  isTauri,
  onUpsertServer,
  onDeleteServer,
  onConnectServer,
  onDisconnectServer,
  onToggleTool,
  onInstallPlugin,
  onTogglePlugin,
  onUpdatePluginPermissions,
  onInvokeTool,
  onRespondApproval,
}: McpPluginsViewProps) {
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Add MCP server form
  const [srvName, setSrvName] = useState('');
  const [transport, setTransport] = useState<McpTransportKind>('stdio');
  const [srvUrl, setSrvUrl] = useState('');
  const [srvCmd, setSrvCmd] = useState('node');
  const [srvArgs, setSrvArgs] = useState('');
  const [authKind, setAuthKind] = useState<McpAuthKind>('none');
  const [authToken, setAuthToken] = useState('');
  const [allowLan, setAllowLan] = useState(false);

  // Plugin manifest install
  const [manifestJson, setManifestJson] = useState('');

  // Tool invocation args by tool ID
  const [toolArgsMap, setToolArgsMap] = useState<Record<string, string>>({});

  const handleAddServer = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const id = srvName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const config: McpServerConfig = {
      id: id || `mcp-${Date.now()}`,
      name: srvName.trim(),
      transport,
      url: transport === 'stdio' ? null : srvUrl.trim(),
      command: transport === 'stdio' ? srvCmd.trim() : null,
      args:
        transport === 'stdio'
          ? srvArgs
              .split(/\s+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      working_dir: null,
      env_allowlist: [],
      auth_kind: authKind,
      auth_header_name: authKind === 'api_key_header' ? 'x-api-key' : null,
      enabled: true,
      timeout_ms: 30_000,
      allow_private_lan: allowLan,
      disabled_tools: [],
    };
    try {
      await onUpsertServer(config, authToken.trim() || null);
      setSrvName('');
      setSrvUrl('');
      setSrvArgs('');
      setAuthToken('');
      setFeedback({ kind: 'ok', text: `Saved MCP server "${config.name}".` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleInstallManifest = async () => {
    setFeedback(null);
    try {
      const parsed = JSON.parse(manifestJson) as PluginManifest;
      await onInstallPlugin(parsed);
      setManifestJson('');
      setFeedback({ kind: 'ok', text: `Installed plugin "${parsed.name}".` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTestTool = async (toolId: string) => {
    setFeedback(null);
    try {
      const raw = toolArgsMap[toolId]?.trim() || '{}';
      const args = JSON.parse(raw) as Record<string, unknown>;
      await onInvokeTool(toolId, args);
      setFeedback({ kind: 'ok', text: `Tool call validated for ${toolId}.` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const togglePerm = (pluginId: string, current: PluginPermission[], perm: PluginPermission, grant: boolean) => {
    const next = grant
      ? Array.from(new Set([...current, perm]))
      : current.filter((p) => p !== perm);
    void onUpdatePluginPermissions(pluginId, next);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Plug className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
                MCP &amp; Plugins
              </h2>
              <Badge variant="neutral">{mcpSnapshot.servers.length} servers</Badge>
              <Badge variant="accent">{mcpSnapshot.tools.length} tools</Badge>
              <Badge variant="success">{mcpSnapshot.plugins.length} plugins</Badge>
            </div>
            <p className="mt-1 text-[13.5px] text-[var(--fg-secondary)]">
              Connect local stdio or remote Streamable HTTP MCP servers and manage permission-gated third-party plugins.
            </p>
          </div>
        </div>
      </div>

      {!isTauri && (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-800 dark:text-amber-200"
        >
          <strong>Preview Harness Active:</strong> SSRF checks, Keychain-isolated ephemeral tokens, schema/arg validation, permission gates, and approvals run here. Live stdio subprocesses and HTTP MCP transports run inside the compiled Tauri 2 Rust backend (<code>crates/aura-mcp</code>).
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-2.5 text-[12.5px] ${
            feedback.kind === 'err'
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {mcpSnapshot.pending_approvals.length > 0 && (
        <Card className="border-amber-500/45 bg-amber-500/8 space-y-3">
          {mcpSnapshot.pending_approvals.map((apr) => (
            <div key={apr.id} className="space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-[13.5px] text-amber-800 dark:text-amber-200">
                <ShieldAlert className="h-4 w-4" />
                Sensitive Tool Approval Required: {apr.tool_name}
              </div>
              <p className="text-[12px] text-amber-900/80 dark:text-amber-100/80">
                {apr.reason} · Source: {apr.source_name}
              </p>
              <pre className="rounded bg-[var(--bg-elevated)] p-2 font-mono text-[11px] overflow-x-auto">
                {apr.arguments_preview}
              </pre>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void onRespondApproval(apr.id, true)}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve Once
                </Button>
                <Button size="sm" variant="destructive" onClick={() => void onRespondApproval(apr.id, false)}>
                  <XCircle className="h-3.5 w-3.5" />
                  Deny
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      <Tabs defaultValue="servers">
        <TabsList>
          <TabsTrigger value="servers">MCP Servers ({mcpSnapshot.servers.length})</TabsTrigger>
          <TabsTrigger value="tools">Tools &amp; Schemas ({mcpSnapshot.tools.length})</TabsTrigger>
          <TabsTrigger value="plugins">Plugins ({mcpSnapshot.plugins.length})</TabsTrigger>
          <TabsTrigger value="logs">Execution Logs</TabsTrigger>
          <TabsTrigger value="sdk">Developer SDK</TabsTrigger>
        </TabsList>

        <TabsContent value="servers" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Plus className="h-4 w-4 text-[var(--accent)]" />
                Add MCP Server
              </CardTitle>
              <CardDescription>
                Configure local stdio processes (env-scrubbed) or SSRF-hardened Streamable HTTP / SSE endpoints.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleAddServer(e)} className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  aria-label="MCP server name"
                  placeholder="Display name (e.g. Local Calendar)"
                  value={srvName}
                  onChange={(e) => setSrvName(e.target.value)}
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                />
                <select
                  aria-label="MCP transport"
                  value={transport}
                  onChange={(e) => setTransport(e.target.value as McpTransportKind)}
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                >
                  <option value="stdio">Local Process (stdio)</option>
                  <option value="streamable_http">Streamable HTTP</option>
                  <option value="sse">SSE Endpoint</option>
                </select>

                {transport === 'stdio' ? (
                  <>
                    <input
                      type="text"
                      aria-label="MCP command"
                      placeholder="Command (e.g. node)"
                      value={srvCmd}
                      onChange={(e) => setSrvCmd(e.target.value)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[12.5px]"
                    />
                    <input
                      type="text"
                      aria-label="MCP arguments"
                      placeholder="Arguments (space-separated)"
                      value={srvArgs}
                      onChange={(e) => setSrvArgs(e.target.value)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[12.5px]"
                    />
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      aria-label="MCP server URL"
                      placeholder="https://mcp.example.com/v1"
                      value={srvUrl}
                      onChange={(e) => setSrvUrl(e.target.value)}
                      className="sm:col-span-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[12.5px]"
                    />
                    <select
                      aria-label="MCP auth method"
                      value={authKind}
                      onChange={(e) => setAuthKind(e.target.value as McpAuthKind)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                    >
                      <option value="none">No Auth</option>
                      <option value="bearer_token">Bearer Token</option>
                      <option value="api_key_header">API Key Header</option>
                      <option value="oauth2_token">OAuth2 Token</option>
                    </select>
                    <input
                      type="password"
                      aria-label="MCP auth token"
                      placeholder="Token (stored in OS Keychain)"
                      value={authToken}
                      onChange={(e) => setAuthToken(e.target.value)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                    />
                    <label className="flex items-center gap-2 text-[12px] text-[var(--fg-secondary)]">
                      <Switch checked={allowLan} onCheckedChange={setAllowLan} />
                      Allow private LAN HTTP
                    </label>
                  </>
                )}

                <div className="sm:col-span-2">
                  <Button type="submit" disabled={!srvName.trim()}>
                    Save MCP Server
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2.5">
            {mcpSnapshot.servers.map((srv) => (
              <Card key={srv.config.id} className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[13.5px]">{srv.config.name}</span>
                    <Badge variant="neutral">{srv.config.transport}</Badge>
                    <Badge variant={srv.state === 'connected' ? 'success' : srv.state === 'error' ? 'warning' : 'neutral'}>
                      {srv.state}
                    </Badge>
                    {srv.has_auth_token && (
                      <Badge variant="accent">Token {srv.auth_token_hint}</Badge>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--fg-tertiary)]">
                    {srv.config.transport === 'stdio'
                      ? `${srv.config.command} ${srv.config.args.join(' ')}`
                      : srv.config.url}
                  </div>
                </div>
                <div className="flex gap-2">
                  {srv.state === 'connected' ? (
                    <Button size="sm" variant="secondary" onClick={() => void onDisconnectServer(srv.config.id)}>
                      Disconnect
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() =>
                        void onConnectServer(srv.config.id).catch((err) =>
                          setFeedback({
                            kind: 'err',
                            text: err instanceof Error ? err.message : String(err),
                          }),
                        )
                      }
                    >
                      Connect
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="destructive"
                    aria-label={`Delete ${srv.config.name}`}
                    onClick={() => void onDeleteServer(srv.config.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="tools" className="space-y-3">
          {mcpSnapshot.tools.length === 0 ? (
            <Card className="p-6 text-[13px] text-[var(--fg-secondary)]">
              No tools discovered yet. Connect an MCP server or install a plugin manifest.
            </Card>
          ) : (
            mcpSnapshot.tools.map((tool) => (
              <Card key={tool.id} className="space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Wrench className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span className="font-mono text-[13px] font-semibold">{tool.name}</span>
                      <Badge variant="neutral">{tool.source_name}</Badge>
                      {tool.sensitive && <Badge variant="warning">Sensitive</Badge>}
                    </div>
                    <p className="mt-1 text-[12px] text-[var(--fg-secondary)]">{tool.description}</p>
                  </div>
                  {tool.source_kind === 'mcp_server' && (
                    <Switch
                      aria-label={`Enable ${tool.name}`}
                      checked={tool.enabled}
                      onCheckedChange={(checked) =>
                        void onToggleTool(tool.source_id, tool.name, checked)
                      }
                    />
                  )}
                </div>
                <pre className="overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-2.5 font-mono text-[11px]">
                  {JSON.stringify(tool.input_schema, null, 2)}
                </pre>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    aria-label={`Arguments for ${tool.name}`}
                    placeholder='{"title":"Standup","start_iso":"2026-12-22T09:00:00Z"}'
                    value={toolArgsMap[tool.id] ?? ''}
                    onChange={(e) =>
                      setToolArgsMap((prev) => ({ ...prev, [tool.id]: e.target.value }))
                    }
                    className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11.5px]"
                  />
                  <Button size="sm" variant="secondary" onClick={() => void handleTestTool(tool.id)}>
                    <Play className="h-3.5 w-3.5" />
                    Test Call
                  </Button>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="plugins" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle>Install Plugin Manifest (aura-plugin.json)</CardTitle>
                <CardDescription>
                  Extend AURA without modifying core source code. All schemas are validated on install.
                </CardDescription>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setManifestJson(JSON.stringify(EXAMPLE_CALENDAR_MANIFEST, null, 2))}
              >
                Load Example Calendar Plugin
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              <textarea
                rows={7}
                aria-label="Plugin manifest JSON"
                value={manifestJson}
                onChange={(e) => setManifestJson(e.target.value)}
                placeholder='{ "id": "my-plugin", "name": "...", ... }'
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px]"
              />
              <Button size="sm" disabled={!manifestJson.trim()} onClick={() => void handleInstallManifest()}>
                Install Plugin
              </Button>
            </CardContent>
          </Card>

          {mcpSnapshot.plugins.map((entry) => (
            <Card key={entry.manifest.id} className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[14px]">{entry.manifest.name}</span>
                    <Badge variant="neutral">v{entry.manifest.version}</Badge>
                    <Badge variant="accent">{entry.manifest.category}</Badge>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--fg-secondary)]">
                    {entry.manifest.description} · by {entry.manifest.author}
                  </p>
                </div>
                <Switch
                  aria-label={`Toggle plugin ${entry.manifest.name}`}
                  checked={entry.enabled}
                  onCheckedChange={(checked) => void onTogglePlugin(entry.manifest.id, checked)}
                />
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {entry.manifest.permissions.map((perm) => {
                  const granted = entry.granted_permissions.includes(perm);
                  return (
                    <div
                      key={perm}
                      className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-[12px]"
                    >
                      <span>{PLUGIN_PERMISSION_LABELS[perm]}</span>
                      <Switch
                        aria-label={`Grant ${perm} to ${entry.manifest.name}`}
                        checked={granted}
                        onCheckedChange={(checked) =>
                          togglePerm(entry.manifest.id, entry.granted_permissions, perm, checked)
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="logs">
          <Card>
            <CardHeader>
              <CardTitle>Tool Execution Audit Log</CardTitle>
              <CardDescription>Tracks all MCP/plugin connects, calls, blocks, denials, and errors.</CardDescription>
            </CardHeader>
            <CardContent>
              {mcpSnapshot.logs.length === 0 ? (
                <p className="text-[12.5px] text-[var(--fg-tertiary)]">No tool events recorded yet.</p>
              ) : (
                <ul className="max-h-72 space-y-1.5 overflow-y-auto font-mono text-[11.5px]">
                  {mcpSnapshot.logs.map((log) => (
                    <li
                      key={log.id}
                      className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-2.5 py-1.5"
                    >
                      <span className="mr-2 uppercase text-[var(--accent)]">[{log.status}]</span>
                      <span className="mr-2 font-semibold">{log.tool_name}</span>
                      <span className="text-[var(--fg-secondary)]">{log.summary}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sdk">
          <Card className="space-y-3 text-[13px] text-[var(--fg-secondary)]">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-[var(--accent)]" />
                Open-Source Plugin SDK &amp; Examples
              </CardTitle>
              <CardDescription>
                Build third-party MCP integrations with zero core modifications.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <p>• SDK: <code>packages/aura-plugin-sdk/</code> (zero-dependency Node ESM JSON-RPC 2.0 helper)</p>
              <p>• Calendar Example: <code>examples/plugins/calendar-mcp-plugin/</code></p>
              <p>• DevTools Example: <code>examples/plugins/devtools-file-plugin/</code></p>
              <p>• Config Example: <code>examples/plugins/mcp-config.example.json</code></p>
              <p>• Guides: <code>docs/PLUGIN_DEVELOPMENT.md</code> &amp; <code>docs/MCP_INTEGRATION.md</code></p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
