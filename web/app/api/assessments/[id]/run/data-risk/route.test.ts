import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { LocalStorageProvider } from '@/lib/storage';
import { dbStore } from '@/lib/store';
import { GET, POST } from './route';

const mocks = vi.hoisted(() => ({
  scheduled: [] as Array<() => Promise<void>>,
  fetchMlService: vi.fn(),
  assessmentFindUnique: vi.fn(),
  assessmentFindFirst: vi.fn(),
  assessmentUpdate: vi.fn(),
  analysisJobFindFirst: vi.fn(),
  analysisJobCreate: vi.fn(),
  analysisJobUpdate: vi.fn(),
  findingDeleteMany: vi.fn(),
  findingCreateMany: vi.fn(),
  findingFindMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return {
    ...actual,
    after: (callback: () => Promise<void>) => mocks.scheduled.push(callback),
  };
});

vi.mock('@/lib/mlClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mlClient')>();
  return { ...actual, fetchMlService: mocks.fetchMlService };
});

vi.mock('@/lib/prisma', () => ({
  prisma: {
    assessment: {
      findUnique: mocks.assessmentFindUnique,
      findFirst: mocks.assessmentFindFirst,
      update: mocks.assessmentUpdate,
    },
    analysisJob: {
      findFirst: mocks.analysisJobFindFirst,
      create: mocks.analysisJobCreate,
      update: mocks.analysisJobUpdate,
    },
    finding: {
      deleteMany: mocks.findingDeleteMany,
      createMany: mocks.findingCreateMany,
      findMany: mocks.findingFindMany,
    },
    $transaction: mocks.transaction,
  },
}));

const assessmentId = '63143e73-7890-4b9e-98b7-31cdb54d32d5';
const dataQualityFindingId = '1c881125-d934-4388-aa28-00c640ee3f1e';
const fairnessFindingId = '2e1ac0c1-ce17-4cb0-a2a8-81d93cecd7dc';
const dataset = Buffer.from('gender,hired\nMale,1\nFemale,0\n');

function finding(id: string, domain: 'data_quality' | 'fairness', checkId: string) {
  return {
    id,
    assessmentId,
    module: 'M2' as const,
    domain,
    checkId,
    title: `${checkId} result`,
    description: 'Finding description',
    severity: 'high' as const,
    evidence: { metric: 'test_metric', value: 0.5, details: { column: 'gender' } },
    recommendation: 'Review the affected data.',
    status: 'open' as const,
  };
}

function setAssessmentFixture() {
  mocks.assessmentFindFirst.mockResolvedValue({ id: assessmentId });
  mocks.assessmentFindUnique.mockResolvedValue({
    id: assessmentId,
    status: 'intake_complete',
    runDataRisk: true,
    artifacts: [
      {
        id: 'dataset-artifact',
        kind: 'dataset',
        filename: 'hr.csv',
        storageKey: 'dataset-key',
      },
    ],
    aiSystem: { sensitiveAttributes: ['gender'] },
  });
  mocks.analysisJobFindFirst.mockResolvedValue(null);
  mocks.assessmentUpdate.mockResolvedValue({});
  mocks.analysisJobCreate.mockResolvedValue({});
  mocks.analysisJobUpdate.mockResolvedValue({});
  mocks.findingDeleteMany.mockResolvedValue({ count: 0 });
  mocks.findingCreateMany.mockResolvedValue({ count: 2 });
  mocks.findingFindMany.mockResolvedValue([]);
  mocks.transaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  vi.spyOn(LocalStorageProvider.prototype, 'getFile').mockResolvedValue(dataset);
}

function dataQualityResponse() {
  return {
    assessmentId,
    findings: [finding(dataQualityFindingId, 'data_quality', 'DQ-001')],
    domainRisk: 0.3,
    fairnessRisk: 0,
    summary: { totalRows: 2, totalColumns: 2, columns: ['gender', 'hired'] },
    detectedSensitiveAttributes: ['gender'],
  };
}

function fairnessResponse() {
  return {
    assessmentId,
    findings: [finding(fairnessFindingId, 'fairness', 'FAIR-001')],
    domainRisk: 0.7,
    metrics: {
      gender: {
        group_metrics: {
          Male: { selection_rate: 1 },
          Female: { selection_rate: 0 },
        },
      },
    },
  };
}

describe('POST /api/assessments/[id]/run/data-risk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.scheduled.length = 0;
    setAssessmentFixture();
  });

  it('queues an analysis and replaces persisted M2 findings with contract-shaped results', async () => {
    mocks.fetchMlService
      .mockResolvedValueOnce(dataQualityResponse())
      .mockResolvedValueOnce(fairnessResponse());

    const request = new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/data-risk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const response = await POST(request, { params: Promise.resolve({ id: assessmentId }) });

    expect(response.status).toBe(202);
    expect(mocks.scheduled).toHaveLength(1);
    await mocks.scheduled[0]();

    expect(mocks.fetchMlService).toHaveBeenNthCalledWith(
      1,
      '/m2/data-quality',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mocks.fetchMlService).toHaveBeenNthCalledWith(
      2,
      '/m2/fairness',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mocks.findingDeleteMany).toHaveBeenCalledWith({
      where: { assessmentId, module: 'M2' },
    });
    const savedFindingCall = mocks.findingCreateMany.mock.calls[0][0] as {
      data: Array<{ checkId: string }>;
    };
    expect(savedFindingCall.data).toHaveLength(2);
    expect(savedFindingCall.data.map((item) => item.checkId)).toEqual([
      'DQ-001',
      'FAIR-001',
    ]);
    expect(mocks.analysisJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'completed',
          targetColumn: 'hired',
          metrics: expect.objectContaining({ groupRateAttribute: 'gender' }),
          dataQualityRisk: 0.3,
          fairnessRisk: 0.7,
        }),
      }),
    );

    const queuedResponse = (await response.json()) as { data: { jobId: string } };
    const metrics = {
      dataQualityRisk: 0.3,
      fairnessRisk: 0.7,
      totalRows: 2,
      totalColumns: 2,
      targetColumn: 'hired',
      groupRateAttribute: 'gender',
      groupRates: [
        { group: 'Male', selectionRate: 1 },
        { group: 'Female', selectionRate: 0 },
      ],
      selectionRateThreshold: 0.8,
      missingValues: [{ column: 'gender', percentage: 0.5 }],
      classDistribution: [
        { label: '1', count: 1 },
        { label: '0', count: 1 },
      ],
      fairnessNotice: null,
      modelWarning: null,
    };
    mocks.analysisJobFindFirst.mockResolvedValue({
      id: queuedResponse.data.jobId,
      assessmentId,
      status: 'completed',
      targetColumn: 'hired',
      error: null,
      metrics,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:05Z'),
    });
    mocks.findingFindMany.mockResolvedValue([
      finding(dataQualityFindingId, 'data_quality', 'DQ-001'),
      finding(fairnessFindingId, 'fairness', 'FAIR-001'),
    ]);

    const refreshed = await GET(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/data-risk`),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    const refreshedPayload = (await refreshed.json()) as {
      data: { job: { metrics: typeof metrics }; findings: Array<{ checkId: string }> };
    };
    expect(refreshedPayload.data.job.metrics.groupRateAttribute).toBe('gender');
    expect(refreshedPayload.data.findings.map((item) => item.checkId)).toContain('FAIR-001');
  });

  it('stores a failed job with an actionable ML service error', async () => {
    mocks.fetchMlService.mockRejectedValue(new TypeError('fetch failed'));

    const request = new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/data-risk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const response = await POST(request, { params: Promise.resolve({ id: assessmentId }) });
    expect(response.status).toBe(202);

    await mocks.scheduled[0]();

    expect(mocks.analysisJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          error: expect.stringContaining('ML service'),
        }),
      }),
    );
  });

  it('stores an actionable failure when the dataset cannot be read', async () => {
    vi.spyOn(LocalStorageProvider.prototype, 'getFile').mockRejectedValue(
      new Error('Artifact file is unavailable'),
    );

    const request = new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/data-risk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const response = await POST(request, { params: Promise.resolve({ id: assessmentId }) });

    expect(response.status).toBe(202);
    await mocks.scheduled[0]();

    expect(mocks.fetchMlService).not.toHaveBeenCalled();
    expect(mocks.analysisJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          error: expect.stringContaining('Could not read "hr.csv"'),
        }),
      }),
    );
  });

  it('stores an actionable failure when the requested target column is missing', async () => {
    const request = new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/data-risk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetColumn: 'missing_outcome' }),
    });
    const response = await POST(request, { params: Promise.resolve({ id: assessmentId }) });

    expect(response.status).toBe(202);
    await mocks.scheduled[0]();

    expect(mocks.fetchMlService).not.toHaveBeenCalled();
    expect(mocks.analysisJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          error: expect.stringContaining('Target column "missing_outcome" was not found'),
        }),
      }),
    );
  });

  it('stores an actionable timeout error on the failed job', async () => {
    mocks.fetchMlService.mockRejectedValue(
      Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }),
    );

    const request = new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/data-risk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const response = await POST(request, { params: Promise.resolve({ id: assessmentId }) });

    expect(response.status).toBe(202);
    await mocks.scheduled[0]();

    expect(mocks.analysisJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          error: expect.stringContaining('M2 analysis timed out'),
        }),
      }),
    );
  });
});

describe('GET /api/assessments/[id]/run/data-risk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.scheduled.length = 0;
  });

  it('returns an empty result for a local demo assessment before its first run when the database is unavailable', async () => {
    const demoAssessmentId = 'asmt-hr-01';
    expect(dbStore.assessments.has(demoAssessmentId)).toBe(true);
    mocks.analysisJobFindFirst.mockRejectedValue(new Error('Database unavailable'));

    const response = await GET(
      new NextRequest(`http://localhost/api/assessments/${demoAssessmentId}/run/data-risk`),
      { params: Promise.resolve({ id: demoAssessmentId }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: null });
  });

  it('does not start analysis for an assessment that does not exist', async () => {
    mocks.assessmentFindFirst.mockResolvedValueOnce(null);

    const response = await POST(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/data-risk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.fetchMlService).not.toHaveBeenCalled();
    expect(mocks.analysisJobCreate).not.toHaveBeenCalled();
    expect(mocks.findingDeleteMany).not.toHaveBeenCalled();
  });

  it('does not return an in-memory job for a different assessment', async () => {
    const demoAssessmentId = 'asmt-hr-01';
    const foreignJobId = 'foreign-job-for-another-assessment';
    mocks.assessmentFindFirst.mockResolvedValueOnce({ id: demoAssessmentId });
    mocks.analysisJobFindFirst.mockRejectedValueOnce(new Error('Database unavailable'));
    dbStore.analysisJobs.set(foreignJobId, {
      id: foreignJobId,
      assessmentId: 'assessment-owned-by-user-b',
      status: 'completed',
      targetColumn: null,
      error: null,
      metrics: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    try {
      const response = await GET(
        new NextRequest(`http://localhost/api/assessments/${demoAssessmentId}/run/data-risk?jobId=${foreignJobId}`),
        { params: Promise.resolve({ id: demoAssessmentId }) },
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { message: 'Assessment not found' } });
    } finally {
      dbStore.analysisJobs.delete(foreignJobId);
    }
  });
});
