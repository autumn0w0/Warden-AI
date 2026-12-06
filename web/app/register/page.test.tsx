import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RegisterPage from './page';

const mocks = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
}));

describe('demo registration page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits the demo form to the dashboard without creating an account', () => {
    render(<RegisterPage />);

    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(screen.getByLabelText('Confirm password')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');

    fireEvent.submit(screen.getByRole('form', { name: /demo registration form/i }));

    expect(mocks.push).toHaveBeenCalledWith('/');
  });
});
