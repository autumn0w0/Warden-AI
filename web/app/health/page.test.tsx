import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import HealthPage from './page';

describe('HealthPage', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('queries same-origin /api/health and renders database and ML service statuses', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: 'degraded',
          services: {
            database: { status: 'ok' },
            mlService: { status: 'unavailable' },
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<HealthPage />);

    await waitFor(() => {
      expect(screen.getByText('Status detail: ok')).toBeDefined();
      expect(screen.getByText('Status detail: unavailable')).toBeDefined();
    });

    expect(fetchMock).toHaveBeenCalledWith('/api/health');
  });
});
