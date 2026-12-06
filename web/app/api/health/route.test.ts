import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  fetchMlService: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
  },
}));

vi.mock('@/lib/mlClient', () => ({
  fetchMlService: mocks.fetchMlService,
}));

import { GET } from './route';

describe('GET /api/health', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns ok when both PostgreSQL and ML service respond ok', async () => {
    mocks.queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    mocks.fetchMlService.mockResolvedValue({ status: 'ok', service: 'ml-service' });

    const response = await GET();
    const json = (await response.json()) as {
      status: string;
      services: { database: { status: string }; mlService: { status: string } };
    };

    expect(response.status).toBe(200);
    expect(json).toEqual({
      status: 'ok',
      services: {
        database: { status: 'ok' },
        mlService: { status: 'ok' },
      },
    });
  });

  it('returns degraded status without leaking secrets when services fail', async () => {
    mocks.queryRaw.mockRejectedValue(new Error('postgresql://user:secret@db:5432/wardenai'));
    mocks.fetchMlService.mockRejectedValue(new Error('ML service unavailable'));

    const response = await GET();
    const text = await response.text();
    const json = JSON.parse(text) as {
      status: string;
      services: { database: { status: string }; mlService: { status: string } };
    };

    expect(response.status).toBe(200);
    expect(text).not.toContain('secret');
    expect(json).toEqual({
      status: 'degraded',
      services: {
        database: { status: 'unavailable' },
        mlService: { status: 'unavailable' },
      },
    });
  });
});
