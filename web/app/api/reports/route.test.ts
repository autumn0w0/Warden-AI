import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const mocks = vi.hoisted(() => ({
  assessmentFindMany: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { assessment: { findMany: mocks.assessmentFindMany } },
}));

describe('GET /api/reports', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists completed reports in the shared demo workspace', async () => {
    mocks.assessmentFindMany.mockResolvedValue([
      {
        id: 'assessment-a',
        aiSystemId: 'system-a',
        aiSystem: { name: 'Owned system', domainContext: 'Hiring' },
        status: 'completed',
        scores: [{ overall: 43 }],
        findings: [{ id: 'finding-a' }],
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.assessmentFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'completed',
        },
      }),
    );
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toBe('assessment-a');
  });
});
