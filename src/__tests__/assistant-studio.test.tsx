import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MarkdownMessage } from '@/components/ui/MarkdownMessage';
import { ErrorBoundary } from '@/components/shell/ErrorBoundary';
import {
  CHAT_STORAGE_KEY,
  createEmptySession,
  deriveSessionTitle,
  loadChatSessions,
  saveChatSessions,
} from '@/lib/chatStore';
import { MainApp } from '@/windows/MainApp';

function Bomb({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Boom render failure');
  }
  return <div>Recovered UI</div>;
}

describe('v1.2.0 — Assistant Studio Pro, Markdown, Chat Store & ErrorBoundary', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders Markdown safely, provides code copy, and blocks javascript: URLs', () => {
    const md = [
      '# Title',
      '',
      'Here is **bold** and `inline()` code.',
      '',
      '```ts',
      'const answer = 42;',
      '```',
      '',
      'Safe: [OpenAI](https://platform.openai.com) | Bad: [Evil](javascript:alert(1))',
    ].join('\n');

    render(<MarkdownMessage content={md} />);

    expect(screen.getByText('Title')).toBeInTheDocument();
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.getByText('inline()').tagName).toBe('CODE');
    expect(screen.getByRole('button', { name: 'Copy code block' })).toBeInTheDocument();
    expect(screen.getByText('const answer = 42;')).toBeInTheDocument();
    // Safe link is a button invoking openExternalUrl; unsafe link is plain text only
    expect(screen.getByRole('button', { name: /OpenAI/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Evil/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Evil/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Evil/)).toBeInTheDocument();
  });

  it('persists multi-session chat history while stripping large base64 previews', () => {
    const session = createEmptySession();
    session.title = deriveSessionTitle('   Explain   Rust ownership in depth for desktop apps  ');
    session.turns.push({
      id: 'u1',
      role: 'user',
      text: 'Inspect screenshot',
      images: [
        {
          id: 'img1',
          label: 'screen.png',
          mime_type: 'image/png',
          preview_data_url: 'data:image/png;base64,SUPER_LARGE_BLOB',
        },
      ],
    });

    saveChatSessions([session]);
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY) ?? '';
    expect(raw).not.toContain('SUPER_LARGE_BLOB');

    const loaded = loadChatSessions();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].turns[0].text).toBe('Inspect screenshot');
    expect(loaded[0].turns[0].images?.[0].label).toBe('screen.png');
    expect(loaded[0].turns[0].images?.[0].preview_data_url).toBeUndefined();
  });

  it('catches rendering errors in ErrorBoundary and supports recovery', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { rerender } = render(
      <ErrorBoundary>
        <Bomb shouldThrow={true} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Boom render failure/)).toBeInTheDocument();

    rerender(
      <ErrorBoundary>
        <Bomb shouldThrow={false} />
      </ErrorBoundary>,
    );
    await user.click(screen.getByRole('button', { name: /Try Recovering/i }));
    expect(screen.getByText('Recovered UI')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('persists Assistant conversation across navigation and supports starter chips & New Chat', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Assistant/ }));

    expect(await screen.findByRole('button', { name: 'Use my phone camera' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use my phone camera' }));
    await user.click(screen.getByRole('button', { name: 'Send prompt' }));

    await waitFor(() => {
      expect(screen.getByText(/Unable to activate phone camera|Switched visual input/i)).toBeInTheDocument();
    });

    // Switch away to Home and come back to Assistant — conversation must persist!
    await user.click(within(sidebar).getByRole('button', { name: /^Home/ }));
    await user.click(within(sidebar).getByRole('button', { name: /^Assistant/ }));

    expect(await screen.findByText(/Unable to activate phone camera|Switched visual input/i)).toBeInTheDocument();

    // Start a New Chat session cleanly
    await user.click(screen.getByRole('button', { name: /New Chat/i }));
    expect(await screen.findByRole('button', { name: 'Use my phone camera' })).toBeInTheDocument();
  }, 20000);
});
