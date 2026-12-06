import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH } from './route';

const mocks = vi.hoisted(() => ({
  getDemoUser: vi.fn(),
  demoAssessmentAccess: vi.fn(),
  findingFindFirst: vi.fn(),
  findingUpdate: vi.fn(),
  assessmentFindUnique: vi.fn(),
  scoreSnapshotCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', () => ({
  getDemoUser: mocks.getDemoUser,
  demoAssessmentAccess: mocks.demoAssessmentAccess,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    finding: {
      findFirst: mocks.findingFindFirst,
      update: mocks.findingUpdate,
    },
    assessment: {
      findUnique: mocks.assessmentFindUnique,
    },
    scoreSnapshot: {
      create: mocks.scoreSnapshotCreate,
    },
    $transaction: mocks.transaction,
  },
}));

const assessmentId = 'asmt-01';
const findingId = 'finding-01';

describe('PATCH /api/assessments/[id]/findings/[findingId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDemoUser.mockResolvedValue({ id: 'user-a' });
    mocks.demoAssessmentAccess.mockResolvedValue(null);
    mocks.transaction.mockImplementation(
      async (
        op: (tx: {
          finding: { update: typeof mocks.findingUpdate };
          assessment: { findUnique: typeof mocks.assessmentFindUnique };
          scoreSnapshot: { create: typeof mocks.scoreSnapshotCreate };
        }) => Promise<unknown>,
      ) =>
        op({
          finding: { update: mocks.findingUpdate },
          assessment: { findUnique: mocks.assessmentFindUnique },
          scoreSnapshot: { create: mocks.scoreSnapshotCreate },
        }),
    );
  });

  it('rejects requests when ownership/access fails', async () => {
    mocks.demoAssessmentAccess.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'Assessment not found' } }), { status: 404 }),
    );

    const res = await PATCH(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/findings/${findingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' }),
      }),
      { params: Promise.resolve({ id: assessmentId, findingId }) },
    );

    expect(res.status).toBe(404);
    expect(mocks.findingUpdate).not.toHaveBeenCalled();
  });

  it('rejects finding belonging to a different assessment', async () => {
    mocks.findingFindFirst.mockResolvedValueOnce(null);

    const res = await PATCH(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/findings/${findingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' }),
      }),
      { params: Promise.resolve({ id: assessmentId, findingId }) },
    );

    expect(res.status).toBe(404);
    expect(mocks.findingFindFirst).toHaveBeenCalledWith({
      where: { id: findingId, assessmentId },
    });
    expect(mocks.findingUpdate).not.toHaveBeenCalled();
  });

  it('rejects invalid finding status values', async () => {
    const res = await PATCH(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/findings/${findingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'dismissed' }),
      }),
      { params: Promise.resolve({ id: assessmentId, findingId }) },
    );

    expect(res.status).toBe(400);
    expect(mocks.findingUpdate).not.toHaveBeenCalled();
  });

  it('returns existing finding without updating or creating a snapshot when status is unchanged', async () => {
    mocks.findingFindFirst.mockResolvedValueOnce({
      id: findingId,
      assessmentId,
      status: 'open',
      severity: 'high',
    });

    const res = await PATCH(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/findings/${findingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'open' }),
      }),
      { params: Promise.resolve({ id: assessmentId, findingId }) },
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.status).toBe('open');
    expect(body.score).toBeNull();
    expect(mocks.findingUpdate).not.toHaveBeenCalled();
    expect(mocks.scoreSnapshotCreate).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('fails with 503 and does not report success when snapshot creation fails inside the transaction', async () => {
    mocks.findingFindFirst.mockResolvedValueOnce({ id: findingId, status: 'open' });
    mocks.findingUpdate.mockResolvedValueOnce({ id: findingId, assessmentId, status: 'resolved' });
    mocks.assessmentFindUnique.mockResolvedValueOnce({
      id: assessmentId,
      findings: [
        {
          id: findingId,
          assessmentId,
          domain: 'fairness',
          checkId: 'F-001',
          title: 'Disparate impact',
          severity: 'critical',
          status: 'resolved',
        },
      ],
      analysisJobs: [{ id: 'job-1', dataQualityRisk: 0, fairnessRisk: 0.8 }],
      securityScans: [],
      explainabilityResult: null,
      controlAssessments: [],
    });
    mocks.scoreSnapshotCreate.mockRejectedValueOnce(new Error('Snapshot write failed'));

    const res = await PATCH(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/findings/${findingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' }),
      }),
      { params: Promise.resolve({ id: assessmentId, findingId }) },
    );
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.error.message).toBe('Unable to update finding status.');
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });

  it('updates finding to resolved transactionally, lowers score, and creates a new ScoreSnapshot', async () => {
    const snapshots: Array<{ id: string; overall: number; domains: unknown; createdAt: Date }> = [
      { id: 'snap-before', overall: 10, domains: { overall: 10, band: 'low' }, createdAt: new Date() },
    ];

    mocks.findingFindFirst.mockResolvedValueOnce({ id: findingId });
    mocks.findingUpdate.mockResolvedValueOnce({ id: findingId, assessmentId, status: 'resolved' });
    mocks.assessmentFindUnique.mockResolvedValueOnce({
      id: assessmentId,
      findings: [
        {
          id: findingId,
          assessmentId,
          domain: 'fairness',
          checkId: 'F-001',
          title: 'Disparate impact',
          severity: 'critical',
          status: 'resolved',
        },
      ],
      analysisJobs: [{ id: 'job-1', dataQualityRisk: 0, fairnessRisk: 0.8 }],
      securityScans: [],
      explainabilityResult: null,
      controlAssessments: [],
    });
    mocks.scoreSnapshotCreate.mockImplementationOnce(
      async ({ data }: { data: { overall: number; domains: unknown } }) => {
        const created = {
          id: 'snap-after',
          assessmentId,
          overall: data.overall,
          domains: data.domains,
          createdAt: new Date(),
        };
        snapshots.unshift(created);
        return created;
      },
    );

    const res = await PATCH(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/findings/${findingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' }),
      }),
      { params: Promise.resolve({ id: assessmentId, findingId }) },
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.status).toBe('resolved');
    expect(body.score.id).toBe('snap-after');
    expect(body.score.overall).toBe(0);
    expect(body.score.overall).toBeLessThan(snapshots[1].overall);
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1].id).toBe('snap-before');
  });
});
