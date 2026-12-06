import { afterEach, describe, expect, it, vi } from 'vitest';

const originalWindow = globalThis.window;

describe('fetchMlService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('sends X-API-Key from ML_SERVICE_API_KEY on server-side requests', async () => {
    Object.defineProperty(globalThis, 'window', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    vi.stubEnv('ML_SERVICE_API_KEY', 'server-secret-key');

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const { fetchMlService } = await import('./mlClient');
    const data = await fetchMlService<{ status: string }>('/health');

    expect(data).toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get('X-API-Key')).toBe('server-secret-key');
  });

  it('never leaks ML_SERVICE_API_KEY in thrown MlServiceError messages', async () => {
    Object.defineProperty(globalThis, 'window', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    vi.stubEnv('ML_SERVICE_API_KEY', 'super-secret-value');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 })),
    );

    const { fetchMlService } = await import('./mlClient');
    await expect(fetchMlService('/m2/data-risk')).rejects.toThrow(/ML service returned 401/);
    await expect(fetchMlService('/m2/data-risk')).rejects.not.toThrow(/super-secret-value/);
  });

  it('refuses execution when called in a browser environment', async () => {
    Object.defineProperty(globalThis, 'window', {
      value: {},
      configurable: true,
      writable: true,
    });

    const { fetchMlService } = await import('./mlClient');
    await expect(fetchMlService('/health')).rejects.toThrow(
      /must only be called from server-side code/i,
    );
  });
});
