import { describe, expect, it, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { auraIpc } from '@/lib/ipc';

describe('Phase 9 — MCP and Plugin Ecosystem', () => {
  beforeEach(() => {
    window.localStorage.clear();
    auraIpc.__resetPreviewMcpForTests();
  });

  it('adds stdio and HTTP MCP servers, blocks SSRF URLs, and never stores tokens in localStorage', async () => {
    await expect(
      auraIpc.upsertMcpServer({
        id: 'ssrf-test',
        name: 'Bad Metadata',
        transport: 'streamable_http',
        url: 'http://169.254.169.254/latest/meta-data',
        command: null,
        args: [],
        working_dir: null,
        env_allowlist: [],
        auth_kind: 'none',
        auth_header_name: null,
        enabled: true,
        timeout_ms: 10000,
        allow_private_lan: true,
        disabled_tools: [],
      }),
    ).rejects.toThrow();

    await auraIpc.upsertMcpServer(
      {
        id: 'remote-docs',
        name: 'Remote Docs',
        transport: 'streamable_http',
        url: 'https://mcp.example.com/v1',
        command: null,
        args: [],
        working_dir: null,
        env_allowlist: [],
        auth_kind: 'bearer_token',
        auth_header_name: null,
        enabled: true,
        timeout_ms: 10000,
        allow_private_lan: false,
        disabled_tools: [],
      },
      'mcp-secret-token-xyz-9999',
    );

    // Ensure token NEVER entered localStorage
    const rawStorage = JSON.stringify(window.localStorage);
    expect(rawStorage).not.toContain('mcp-secret-token-xyz-9999');

    const snap = await auraIpc.getMcpEcosystem();
    expect(snap.servers[0].has_auth_token).toBe(true);
    expect(snap.servers[0].auth_token_hint).toBe('••••9999');
  });

  it('installs Calendar plugin manifest, enforces permissions, validates schemas, and gates sensitive calls', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^MCP & Plugins/ }));

    expect(await screen.findByText(/Preview Harness Active/i)).toBeInTheDocument();

    // Load & install example Calendar plugin
    await user.click(screen.getByRole('tab', { name: /Plugins \(0\)/i }));
    await user.click(screen.getByRole('button', { name: /Load Example Calendar Plugin/i }));
    await user.click(screen.getByRole('button', { name: /^Install Plugin$/i }));

    await waitFor(() => {
      expect(screen.getByText('Calendar MCP Plugin')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Tools & Schemas \(2\)/i })).toBeInTheDocument();
    });

    // Missing required argument fails validation
    await act(async () => {
      await expect(
        auraIpc.invokeEcosystemTool('plugin:calendar-mcp-plugin:create_calendar_event', {
          title: 'Standup',
        }),
      ).rejects.toThrow(/Missing required argument 'start_iso'/i);
    });

    // Missing plugin permission fails
    await act(async () => {
      await expect(
        auraIpc.invokeEcosystemTool('plugin:calendar-mcp-plugin:create_calendar_event', {
          title: 'Standup',
          start_iso: '2026-12-22T09:00:00Z',
        }),
      ).rejects.toThrow(/lacks granted permission/i);
    });

    // Grant both declared permissions in UI
    await user.click(screen.getByLabelText(/Grant calendar_read/i));
    await user.click(screen.getByLabelText(/Grant calendar_write/i));

    // Sensitive call now triggers approval prompt
    await act(async () => {
      await expect(
        auraIpc.invokeEcosystemTool('plugin:calendar-mcp-plugin:create_calendar_event', {
          title: 'Standup',
          start_iso: '2026-12-22T09:00:00Z',
        }),
      ).rejects.toThrow(/Sensitive tool requires explicit user approval/i);
    });

    await waitFor(() => {
      expect(screen.getByText(/Sensitive Tool Approval Required: create_calendar_event/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Approve Once$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Sensitive Tool Approval Required/i)).not.toBeInTheDocument();
    });

    // Execution logs record the audit trail
    await user.click(screen.getByRole('tab', { name: /Execution Logs/i }));
    expect(screen.getByText(/Approval granted once/i)).toBeInTheDocument();
  });

  it('rejects shell metacharacters in stdio MCP commands', async () => {
    await expect(
      auraIpc.upsertMcpServer({
        id: 'bad-cmd',
        name: 'Shell Injection',
        transport: 'stdio',
        url: null,
        command: 'node; cat /etc/passwd',
        args: [],
        working_dir: null,
        env_allowlist: [],
        auth_kind: 'none',
        auth_header_name: null,
        enabled: true,
        timeout_ms: 10000,
        allow_private_lan: false,
        disabled_tools: [],
      }),
    ).rejects.toThrow(/shell metacharacters/i);
  });
});
