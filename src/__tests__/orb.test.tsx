import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OrbApp } from '@/windows/OrbApp';

describe('AURA Floating Orb Window', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('cycles through assistant modes when clicked', async () => {
    const user = userEvent.setup();
    render(<OrbApp />);

    const orbButton = await screen.findByRole('button', { name: /AURA orb — Ready/i });
    await user.click(orbButton);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /AURA orb — Listening/i })).toBeInTheDocument();
    });
  });

  it('toggles always-on-top pin state', async () => {
    const user = userEvent.setup();
    render(<OrbApp />);

    const pinButton = await screen.findByRole('button', { name: /Unpin orb/i });
    expect(pinButton).toHaveAttribute('aria-pressed', 'true');

    await user.click(pinButton);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Pin orb above windows/i })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });
  });
});
