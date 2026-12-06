import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { dbStore } from '@/lib/store';
import { GET, POST } from './route';

const mocks = vi.hoisted(() => ({
  getDemoUser: vi.fn(),
  demoAssessmentAccess: vi.fn(),
  assessmentFindUnique: vi.fn(),
  scoreSnapshotCreate: vi.fn(),
  scoreSnapshotFindMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', () => ({
  getDemoUser: mocks.getDemoUser,
  demoAssessmentAccess: mocks.demoAssessmentAccess,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    assessment: { findUnique: mocks.assessmentFindUnique },
    scoreSnapshot: {
      create: mocks.scoreSnapshotCreate,
      findMany: mocks.scoreSnapshotFindMany,
    },
    $transaction: mocks.transaction,
  },
}));

const assessmentId = 'asmt-score-01';

describe('GET & POST /api/assessments/[id]/score', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDemoUser.mockResolvedValue({ id: 'user-a' });
    mocks.demoAssessmentAccess.mockResolvedValue(null);
    mocks.transaction.mockImplementation(
      async (op: (tx: { assessment: { findUnique: typeof mocks.assessmentFindUnique }; scoreSnapshot: { create: typeof mocks.scoreSnapshotCreate } }) => Promise<unknown>) =>
        op({
          assessment: { findUnique: mocks.assessmentFindUnique },
          scoreSnapshot: { create: mocks.scoreSnapshotCreate },
        }),
    );
  });

  it('enforces assessment ownership/access checks on GET and POST', async () => {
    const denied = new Response(JSON.stringify({ error: { message: 'Assessment not found' } }), {
      status: 404,
    });
    mocks.demoAssessmentAccess.mockResolvedValueOnce(denied).mockResolvedValueOnce(denied);

    const getRes = await GET(new NextRequest(`http://localhost/api/assessments/${assessmentId}/score`), {
      params: Promise.resolve({ id: assessmentId }),
    });
    const postRes = await POST(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/score`, { method: 'POST' }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(getRes.status).toBe(404);
    expect(postRes.status).toBe(404);
    expect(mocks.scoreSnapshotCreate).not.toHaveBeenCalled();
  });

  it('treats governance as not_assessed when runGovernance is true but no ControlAssessment exists', async () => {
    mocks.assessmentFindUnique.mockResolvedValueOnce({
      id: assessmentId,
      findings: [
        {
          id: 'f-1',
          assessmentId,
          domain: 'data_quality',
          checkId: 'DQ-001',
          title: 'Missing values',
          severity: 'high',
          status: 'open',
        },
      ],
      analysisJobs: [{ id: 'job-1', dataQualityRisk: 0.3, fairnessRisk: null }],
      securityScans: [],
      explainabilityResult: null,
      controlAssessments: [],
    });

    mocks.scoreSnapshotCreate.mockImplementationOnce(async ({ data }: { data: { overall: number; domains: unknown } }) => ({
      id: 'snap-1',
      assessmentId,
      overall: data.overall,
      domains: data.domains,
      createdAt: new Date('2026-12-02T12:00:00Z'),
    }));

    const res = await POST(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/score`, { method: 'POST' }),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.data.overall).toBe(6);
    expect(body.data.band).toBe('low');
    expect(body.data.coverage).toBe(0.2);
    expect(body.data.assessedDomains).toEqual(['data_quality']);
    expect(body.data.notAssessedDomains).toContain('governance');
  });

  it('persists not_assessed when no module has completed', async () => {
    mocks.assessmentFindUnique.mockResolvedValueOnce({
      id: assessmentId,
      findings: [],
      analysisJobs: [],
      securityScans: [],
      explainabilityResult: null,
      controlAssessments: [],
    });
    mocks.scoreSnapshotCreate.mockImplementationOnce(async ({ data }: { data: { overall: number; domains: unknown } }) => ({
      id: 'snap-empty',
      assessmentId,
      overall: data.overall,
      domains: data.domains,
      createdAt: new Date('2026-12-02T12:00:00Z'),
    }));

    const res = await POST(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/score`, { method: 'POST' }),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.data.overall).toBeNull();
    expect(body.data.band).toBe('not_assessed');
    expect(body.data.coverage).toBe(0);
  });

  afterEach(() => {
    dbStore.assessments.delete('asmt-mem-score');
    dbStore.analysisJobs.delete('job-mem-1');
    dbStore.findings.delete('f-mem-1');
    dbStore.scoreSnapshots.delete('asmt-mem-score');
  });

  it('returns latest snapshot and full snapshot history on GET', async () => {
    mocks.scoreSnapshotFindMany.mockResolvedValueOnce([
      {
        id: 'snap-2',
        assessmentId,
        overall: 6,
        domains: {
          overall: 6,
          band: 'low',
          coverage: 0.4,
          coveragePercent: 40,
          assessedDomains: ['data_quality', 'fairness'],
          notAssessedDomains: ['security', 'governance', 'explainability'],
          domains: {},
          topContributors: {},
          configVersion: '1.0.0',
        },
        createdAt: new Date('2026-12-02T12:05:00Z'),
      },
      {
        id: 'snap-1',
        assessmentId,
        overall: 12,
        domains: {
          overall: 12,
          band: 'low',
          coverage: 0.4,
          coveragePercent: 40,
          assessedDomains: ['data_quality', 'fairness'],
          notAssessedDomains: ['security', 'governance', 'explainability'],
          domains: {},
          topContributors: {},
          configVersion: '1.0.0',
        },
        createdAt: new Date('2026-12-02T12:00:00Z'),
      },
    ]);

    const res = await GET(new NextRequest(`http://localhost/api/assessments/${assessmentId}/score`), {
      params: Promise.resolve({ id: assessmentId }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.latest.id).toBe('snap-2');
    expect(body.data.latest.overall).toBe(6);
    expect(body.data.history).toHaveLength(2);
    expect(body.data.history[1].id).toBe('snap-1');
    expect(body.data.history[1].overall).toBe(12);
  });

  it('falls back to dbStore on POST and GET when PostgreSQL is unavailable', async () => {
    const memAssessmentId = 'asmt-mem-score';
    dbStore.assessments.set(memAssessmentId, {
      id: memAssessmentId,
      systemId: 'sys-hr-recruitment-01',
      status: 'running',
      runDataRisk: true,
      runSecurity: false,
      runGovernance: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    dbStore.analysisJobs.set('job-mem-1', {
      id: 'job-mem-1',
      assessmentId: memAssessmentId,
      status: 'completed',
      targetColumn: 'hired',
      error: null,
      metrics: {
        dataQualityRisk: 0.3,
        fairnessRisk: 0,
        totalRows: 100,
        totalColumns: 5,
        targetColumn: 'hired',
        groupRateAttribute: null,
        groupRates: [],
        selectionRateThreshold: null,
        missingValues: [],
        classDistribution: [],
        fairnessNotice: null,
        modelWarning: null,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    dbStore.findings.set('f-mem-1', {
      id: 'f-mem-1',
      assessmentId: memAssessmentId,
      module: 'M2',
      domain: 'data_quality',
      checkId: 'DQ-001',
      title: 'Missing values',
      description: 'Missing values detected',
      severity: 'high',
      evidence: { metric: 'missing_pct', value: 12, details: {} },
      recommendation: 'Impute missing values',
      status: 'open',
    });

    mocks.transaction.mockRejectedValueOnce(new Error('Database unavailable'));
    const postRes = await POST(
      new NextRequest(`http://localhost/api/assessments/${memAssessmentId}/score`, {
        method: 'POST',
      }),
      { params: Promise.resolve({ id: memAssessmentId }) },
    );
    const postBody = await postRes.json();

    expect(postRes.status).toBe(201);
    expect(postBody.data.overall).toBe(6);
    expect(postBody.data.band).toBe('low');
    expect(postBody.data.assessedDomains).toEqual(['fairness', 'data_quality']);

    mocks.scoreSnapshotFindMany.mockRejectedValueOnce(new Error('Database unavailable'));
    const getRes = await GET(
      new NextRequest(`http://localhost/api/assessments/${memAssessmentId}/score`),
      { params: Promise.resolve({ id: memAssessmentId }) },
    );
    const getBody = await getRes.json();

    expect(getRes.status).toBe(200);
    expect(getBody.data.latest.id).toBe(postBody.data.id);
    expect(getBody.data.history).toHaveLength(1);
  });
});
