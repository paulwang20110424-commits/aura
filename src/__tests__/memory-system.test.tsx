import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { auraIpc } from '@/lib/ipc';

describe('Phase 8 — AURA Memory System UI & Engine', () => {
  beforeEach(() => {
    window.localStorage.clear();
    auraIpc.__resetPreviewMemoryForTests();
  });

  it('saves, deduplicates, searches, edits, and deletes memories across types', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Memory/ }));

    expect(await screen.findByText(/Preview Harness Active/i)).toBeInTheDocument();

    // Add a memory
    await user.click(screen.getByRole('tab', { name: /Add & Summarize/i }));
    await user.type(screen.getByLabelText(/Memory title/i), 'Rust Coding Style');
    await user.type(
      screen.getByLabelText(/Memory content/i),
      'Prefer explicit Result errors and small cohesive crates.',
    );
    await user.click(screen.getByRole('button', { name: /^Save Memory$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Saved "Rust Coding Style"/i)).toBeInTheDocument();
    });

    // Save duplicate -> merged instead of creating second entry
    await user.type(screen.getByLabelText(/Memory title/i), 'Rust Coding Style');
    await user.type(
      screen.getByLabelText(/Memory content/i),
      'Prefer explicit Result errors and small cohesive crates.',
    );
    await user.click(screen.getByRole('button', { name: /^Save Memory$/i }));
    await waitFor(() => {
      expect(screen.getByText(/duplicate detected/i)).toBeInTheDocument();
    });

    // View, edit, and search
    await user.click(screen.getByRole('tab', { name: /Saved Memories \(1\)/i }));
    await user.click(screen.getByRole('button', { name: /Edit Rust Coding Style/i }));
    const editBox = screen.getByLabelText(/Edit memory content/i);
    await user.clear(editBox);
    await user.type(editBox, 'Use small crates and explicit thiserror enums.');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => {
      expect(screen.getByText(/Use small crates and explicit thiserror enums\./i)).toBeInTheDocument();
    });

    // Search
    await user.type(screen.getByLabelText(/Search memories/i), 'thiserror');
    await user.click(screen.getByRole('button', { name: /^Search$/i }));
    await waitFor(() => {
      expect(screen.getByText('Rust Coding Style')).toBeInTheDocument();
    });

    // Delete
    await user.click(screen.getByRole('button', { name: /Delete Rust Coding Style/i }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Saved Memories \(0\)/i })).toBeInTheDocument();
    });
  });

  it('blocks passwords, API keys, and camera recordings via MemoryPrivacyGuard', async () => {
    await expect(
      auraIpc.saveMemory({
        kind: 'user_preference',
        title: 'My secret',
        content: 'My password is supersecretvalue',
      }),
    ).rejects.toThrow(/privacy guard/i);

    await expect(
      auraIpc.saveMemory({
        kind: 'project_info',
        title: 'OpenAI Key',
        content: 'sk-1234567890abcdefghijklmnop',
      }),
    ).rejects.toThrow(/privacy guard/i);

    await expect(
      auraIpc.saveMemory({
        kind: 'task_history',
        title: 'Frame',
        content: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD',
      }),
    ).rejects.toThrow(/privacy guard/i);
  });

  it('performs bounded relevance retrieval, export/import with filtering, and disables cleanly', async () => {
    await auraIpc.saveMemory({
      kind: 'project_info',
      title: 'AURA Aerospace Plan',
      content: 'Comparing five aerospace engineering university programs.',
      tags: ['aerospace'],
    });
    await auraIpc.saveMemory({
      kind: 'user_preference',
      title: 'Coffee Preference',
      content: 'Prefers pour-over light roast Ethiopian beans.',
      tags: ['coffee'],
    });

    const ctx = await auraIpc.retrieveMemoryContext('aerospace engineering comparison');
    expect(ctx.total_memories).toBe(2);
    expect(ctx.items.length).toBe(1);
    expect(ctx.items[0].record.title).toBe('AURA Aerospace Plan');

    // Export & import with a sensitive injected entry
    const exported = JSON.parse(await auraIpc.exportMemoriesJson()) as {
      memories: Array<Record<string, unknown>>;
    };
    exported.memories.push({
      id: 'evil',
      kind: 'personal_instruction',
      title: 'Leak',
      content: 'My password is badsecretpassword',
      tags: [],
    });
    const report = await auraIpc.importMemoriesJson(JSON.stringify(exported));
    expect(report.merged_duplicates).toBe(2);
    expect(report.blocked_sensitive).toBe(1);

    // Disable memory -> context retrieval returns empty and saves throw
    const settings = await auraIpc.getSettings();
    await auraIpc.updateMemoryPreferences({ ...settings.memory, enabled: false });
    const disabledCtx = await auraIpc.retrieveMemoryContext('aerospace');
    expect(disabledCtx.memory_enabled).toBe(false);
    expect(disabledCtx.items.length).toBe(0);
    await expect(
      auraIpc.saveMemory({
        kind: 'task_history',
        title: 'Blocked',
        content: 'Should not save when disabled.',
      }),
    ).rejects.toThrow(/disabled/i);
  });
});
