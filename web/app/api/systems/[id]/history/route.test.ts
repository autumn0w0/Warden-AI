import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

const mocks = vi.hoisted(() => ({
  getDemoUser: vi.fn(),
  demoSystemAccess: vi.fn(),
  aiSystemFindFirst: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', () => ({
  getDemoUser: mocks.getDemoUser,
  demoSystemAccess: mocks.demoSystemAccess,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    aiSystem: { findFirst: mocks.aiSystemFindFirst },
  },
}));

describe('GET /api/systems/[id]/history', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDemoUser.mockResolvedValue({ id: 'user-a' });
    mocks.demoSystemAccess.mockResolvedValue(null);
  });

  it('enforces system access checks', async () => {
    mocks.demoSystemAccess.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'System not found' } }), { status: 404 }),
    );

    const res = await GET(new NextRequest('http://localhost/api/systems/sys-1/history'), {
      params: Promise.resolve({ id: 'sys-1' }),
    });

    expect(res.status).toBe(404);
  });

  it('rejects invalid comparison IDs', async () => {
    const res = await GET(
      new NextRequest('http://localhost/api/systems/sys-1/history?compareBase=bad!id&compareTarget=run-2'),
      { params: Promise.resolve({ id: 'sys-1' }) },
    );

    expect(res.status).toBe(400);
  });

  it('returns 404 when comparison IDs do not belong to the requested system', async () => {
    mocks.aiSystemFindFirst.mockResolvedValueOnce({
      name: 'Hiring Screener',
      assessments: [
        {
          id: 'run-1',
          createdAt: new Date('2026-12-01T00:00:00Z'),
          status: 'completed',
          findings: [],
          scores: [],
        },
      ],
    });

    const res = await GET(
      new NextRequest('http://localhost/api/systems/sys-1/history?compareBase=run-1&compareTarget=foreign-run'),
      { params: Promise.resolve({ id: 'sys-1' }) },
    );

    expect(res.status).toBe(404);
  });

  it('returns history deltas and resolved/new/persisting comparison', async () => {
    mocks.aiSystemFindFirst.mockResolvedValueOnce({
      name: 'Hiring Screener',
      assessments: [
        {
          id: 'run-2',
          createdAt: new Date('2026-12-02T00:00:00Z'),
          status: 'completed',
          findings: [
            { id: 'f2', checkId: 'FAIR-001', domain: 'fairness', title: 'Bias', severity: 'critical', status: 'resolved' },
            { id: 'f3', checkId: 'SEC-001', domain: 'security', title: 'Injection', severity: 'high', status: 'open' },
          ],
          scores: [
            {
              id: 's2',
              assessmentId: 'run-2',
              overall: 30,
              domains: { overall: 30, band: 'medium', coverage: 0.4, coveragePercent: 40 },
              createdAt: new Date('2026-12-02T00:00:00Z'),
            },
          ],
        },
        {
          id: 'run-1',
          createdAt: new Date('2026-12-01T00:00:00Z'),
          status: 'completed',
          findings: [
            { id: 'f1', checkId: 'FAIR-001', domain: 'fairness', title: 'Bias', severity: 'critical', status: 'open' },
          ],
          scores: [
            {
              id: 's1',
              assessmentId: 'run-1',
              overall: 72,
              domains: { overall: 72, band: 'high', coverage: 1, coveragePercent: 100 },
              createdAt: new Date('2026-12-01T00:00:00Z'),
            },
          ],
        },
      ],
    });

    const res = await GET(
      new NextRequest('http://localhost/api/systems/sys-1/history?compareBase=run-1&compareTarget=run-2'),
      { params: Promise.resolve({ id: 'sys-1' }) },
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.history[0].scoreDelta).toBe(-42);
    expect(body.data.comparison.resolvedFindings).toHaveLength(1);
    expect(body.data.comparison.newFindings).toHaveLength(1);
    expect(body.data.comparison.scoreDelta).toBe(-42);
  });
});
