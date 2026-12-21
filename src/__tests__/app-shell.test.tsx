import { describe, expect, it, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';

const REQUIRED_SECTIONS = [
  'Home',
  'Assistant',
  'Live Voice',
  'Vision',
  'Computer Control',
  'Tasks',
  'Agents',
  'Memory',
  'Model Providers',
  'MCP & Plugins',
  'Settings',
];

describe('AURA MainApp Shell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders and navigates cleanly across all 11 sections', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    for (const label of REQUIRED_SECTIONS) {
      const navButton = within(sidebar).getByRole('button', { name: new RegExp(`^${label}`) });
      await user.click(navButton);
      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: label })).toBeInTheDocument();
      });
    }
  });

  it('supports Cmd/Ctrl keyboard navigation to Settings and persists theme toggles', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', metaKey: true }));
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    });

    const darkButton = await screen.findByRole('button', { name: /^Dark$/i });
    await user.click(darkButton);
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    });

    const lightButton = screen.getByRole('button', { name: /^Light$/i });
    await user.click(lightButton);
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });
  });

  it('displays explicit UI Preview Harness notice when running outside Tauri', async () => {
    render(<MainApp />);
    expect(await screen.findByRole('note')).toHaveTextContent(/UI Preview Harness/i);
  });
});
