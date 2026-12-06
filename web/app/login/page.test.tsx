import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from './page';

const mocks = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
}));

describe('demo login page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits the demo form to the dashboard without authenticating', () => {
    render(<LoginPage />);

    expect(screen.getByText(/credentials are never transmitted or saved/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /create a demo profile/i }).getAttribute('href')).toBe('/register');

    fireEvent.submit(screen.getByRole('form', { name: /demo login form/i }));

    expect(mocks.push).toHaveBeenCalledWith('/');
  });
});
