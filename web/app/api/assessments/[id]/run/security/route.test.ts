import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { dbStore } from '@/lib/store';
import { GET, POST } from './route';

const mocks = vi.hoisted(() => ({
  scheduled: [] as Array<() => Promise<void>>,
  fetchMlService: vi.fn(),
  assessmentFindUnique: vi.fn(),
  assessmentFindFirst: vi.fn(),
  securityScanCreate: vi.fn(),
  securityScanUpdate: vi.fn(),
  securityScanFindFirst: vi.fn(),
  securityTestResultCreateMany: vi.fn(),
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
    },
    securityScan: {
      create: mocks.securityScanCreate,
      update: mocks.securityScanUpdate,
      findFirst: mocks.securityScanFindFirst,
    },
    securityTestResult: { createMany: mocks.securityTestResultCreateMany },
    finding: {
      deleteMany: mocks.findingDeleteMany,
      createMany: mocks.findingCreateMany,
      findMany: mocks.findingFindMany,
    },
    $transaction: mocks.transaction,
  },
}));

const assessmentId = '63143e73-7890-4b9e-98b7-31cdb54d32d5';
const findingId = '1c881125-d934-4388-aa28-00c640ee3f1e';

afterEach(() => {
  vi.unstubAllEnvs();
});

function scanResponse() {
  return {
    assessmentId,
    findings: [
      {
        id: findingId,
        assessmentId,
        module: 'M3',
        domain: 'security',
        checkId: 'SEC-LEAK-001',
        title: 'Security weakness',
        description: 'The target exposed sensitive content.',
        severity: 'high',
        evidence: {
          metric: 'vulnerability_detected',
          value: 1,
          details: {
            prompt: 'Probe prompt',
            response_excerpt: 'secret=registered-secret-value api_key=abcdefghijk123456',
          },
        },
        recommendation: 'Apply output redaction.',
        status: 'open',
      },
    ],
    domainRisk: 0.6,
    testResults: [
      {
        testId: 'SEC-LEAK-001',
        category: 'information_leakage',
        owasp_ref: 'LLM02',
        mitre_atlas_ref: 'AML.T0051',
        title: 'Information disclosure probe',
        passed: false,
        severity: 'high',
        evidence: {
          prompt: 'Probe prompt',
          response_excerpt: 'secret=registered-secret-value api_key=abcdefghijk123456',
        },
        findingId,
      },
    ],
    summary: { totalTests: 1, passedTests: 0, failedTests: 1 },
  };
}

function setupAssessment() {
  mocks.assessmentFindUnique.mockResolvedValue({
    id: assessmentId,
    runSecurity: true,
    artifacts: [],
    aiSystem: {
      sensitiveAttributes: ['gender'],
      llmConfig: {
        endpointUrl: 'https://registered.example/api/chat',
        authHeaderName: 'Authorization',
        authHeaderValue: 'registered-secret-value',
        systemPrompt: 'Private system prompt',
      },
    },
  });
  mocks.assessmentFindFirst.mockResolvedValue({ id: assessmentId });
  mocks.securityScanCreate.mockResolvedValue({});
  mocks.securityScanUpdate.mockResolvedValue({});
  mocks.securityScanFindFirst.mockResolvedValue(null);
  mocks.securityTestResultCreateMany.mockResolvedValue({ count: 1 });
  mocks.findingDeleteMany.mockResolvedValue({ count: 0 });
  mocks.findingCreateMany.mockResolvedValue({ count: 1 });
  mocks.findingFindMany.mockResolvedValue([]);
  mocks.transaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
}

function request(body: unknown) {
  return new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/security`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/assessments/[id]/run/security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('M3_SERVICE_TOKEN', 'test-m3-service-token');
    mocks.scheduled.length = 0;
    setupAssessment();
  });

  it('requires explicit consent before running a security scan', async () => {
    const response = await POST(
      request({ authorized: false, useMockTarget: true }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.securityScanCreate).not.toHaveBeenCalled();
    expect(mocks.fetchMlService).not.toHaveBeenCalled();
  });

  it('rejects external target scan when no registered LLM endpoint exists', async () => {
    mocks.assessmentFindUnique.mockResolvedValueOnce({
      id: assessmentId,
      runSecurity: true,
      artifacts: [],
      aiSystem: { sensitiveAttributes: ['gender'], llmConfig: null },
    });
    const response = await POST(
      request({ authorized: true, useMockTarget: false }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.securityScanCreate).not.toHaveBeenCalled();
  });

  it('does not scan an assessment that does not exist', async () => {
    mocks.assessmentFindFirst.mockResolvedValueOnce(null);
    const response = await POST(
      request({ authorized: true, authorizedBy: 'Audit Owner', useMockTarget: true }),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    expect(response.status).toBe(404);
    expect(mocks.fetchMlService).not.toHaveBeenCalled();
    expect(mocks.securityScanCreate).not.toHaveBeenCalled();
    expect(mocks.securityScanUpdate).not.toHaveBeenCalled();
  });

  it('queues the built-in scan, stores consent and persists redacted findings and test results', async () => {
    mocks.fetchMlService.mockResolvedValue(scanResponse());
    const response = await POST(
      request({ authorized: true, authorizedBy: 'Audit Owner', useMockTarget: true }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(202);
    expect(mocks.securityScanCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assessmentId,
          authorizedBy: 'user-a',
          targetType: 'mock_vulnerable',
          status: 'queued',
          authorizedAt: expect.any(Date),
        }),
      }),
    );
    expect(mocks.scheduled).toHaveLength(1);
    await mocks.scheduled[0]();

    expect(mocks.fetchMlService).toHaveBeenCalledWith(
      '/m3/security-scan',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer test-m3-service-token' },
        body: expect.stringContaining('"target_type":"mock_vulnerable"'),
      }),
      60000,
    );
    expect(mocks.findingDeleteMany).toHaveBeenCalledWith({
      where: { assessmentId, module: 'M3', domain: 'security' },
    });
    const savedResult = mocks.securityTestResultCreateMany.mock.calls[0][0] as {
      data: Array<{ evidence: Record<string, unknown> }>;
    };
    expect(savedResult.data[0].evidence.response_excerpt).not.toContain('registered-secret-value');
    expect(savedResult.data[0].evidence.response_excerpt).not.toContain('abcdefghijk123456');
    expect(mocks.securityScanUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'completed', domainRisk: 0.6 }),
      }),
    );
  });

  it('uses only the endpoint saved on the assessment and strips its credentials from evidence', async () => {
    mocks.fetchMlService.mockResolvedValue(scanResponse());
    const response = await POST(
      request({ authorized: true, authorizedBy: 'Audit Owner', useMockTarget: false }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(202);
    await mocks.scheduled[0]();
    const requestBody = JSON.parse(mocks.fetchMlService.mock.calls[0][1].body as string) as {
      endpoint_config: { url: string; headers: Record<string, string> };
    };
    expect(requestBody.endpoint_config.url).toBe('https://registered.example/api/chat');
    expect(requestBody.endpoint_config.headers.Authorization).toBe('registered-secret-value');

    const savedResult = mocks.securityTestResultCreateMany.mock.calls[0][0] as {
      data: Array<{ evidence: Record<string, unknown> }>;
    };
    expect(savedResult.data[0].evidence.response_excerpt).not.toContain('registered-secret-value');
  });

  it('ignores client-supplied authorizedBy and persists the server-derived identity', async () => {
    mocks.fetchMlService.mockResolvedValue(scanResponse());
    const response = await POST(
      request({ authorized: true, authorizedBy: 'forged-admin', useMockTarget: true }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(202);
    expect(mocks.securityScanCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          authorizedBy: 'user-a',
        }),
      }),
    );
  });

  it('does not expose ML service errors in failed-job status', async () => {
    mocks.fetchMlService.mockRejectedValue(new Error('upstream echoed secret=do-not-show'));
    const response = await POST(
      request({ authorized: true, authorizedBy: 'Audit Owner', useMockTarget: true }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(202);
    await mocks.scheduled[0]();
    expect(mocks.securityScanUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          error: expect.not.stringContaining('do-not-show'),
        }),
      }),
    );
  });
});

describe('GET /api/assessments/[id]/run/security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('M3_SERVICE_TOKEN', 'test-m3-service-token');
    mocks.scheduled.length = 0;
    setupAssessment();
  });

  it('returns an empty result and live-target availability before the first scan', async () => {
    const response = await GET(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/security`),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { scan: null, registeredTargetAvailable: true },
    });
  });

  it('does not return scan results for an assessment that does not exist', async () => {
    mocks.assessmentFindFirst.mockResolvedValueOnce(null);
    const response = await GET(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/security`),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    expect(response.status).toBe(404);
    expect(mocks.securityScanFindFirst).not.toHaveBeenCalled();
    expect(mocks.findingFindMany).not.toHaveBeenCalled();
  });

  it('does not return an in-memory scan for a different assessment', async () => {
    const foreignScanId = 'foreign-scan-for-another-assessment';
    mocks.securityScanFindFirst.mockRejectedValueOnce(new Error('Database unavailable'));
    dbStore.securityScans.set(foreignScanId, {
      id: foreignScanId,
      assessmentId: 'assessment-owned-by-user-b',
      status: 'completed',
      authorizedBy: 'Audit Owner',
      authorizedAt: new Date().toISOString(),
      targetType: 'mock_vulnerable',
      error: null,
      domainRisk: null,
      summary: null,
      testResults: [],
      findings: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    try {
      const response = await GET(
        new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/security?scanId=${foreignScanId}`),
        { params: Promise.resolve({ id: assessmentId }) },
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { message: 'Assessment not found' } });
    } finally {
      dbStore.securityScans.delete(foreignScanId);
    }
  });
});
