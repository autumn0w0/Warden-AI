import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from './route';

const mocks = vi.hoisted(() => ({
  assessmentFindFirst: vi.fn(),
  fetchMlService: vi.fn(),
  loadM3Assessment: vi.fn(),
  readM3Artifact: vi.fn(),
  readM3ModelPayload: vi.fn(),
  inferM3TargetColumn: vi.fn(),
  assertM3DatasetSize: vi.fn(),
  m3FailureMessage: vi.fn((_error: unknown, operation: string) => `${operation} failed safely.`),
  sanitizeEvidence: vi.fn((value: unknown) => value),
  findingDeleteMany: vi.fn(),
  findingCreateMany: vi.fn(),
  findingFindMany: vi.fn(),
  resultFindUnique: vi.fn(),
  resultUpdate: vi.fn(),
  resultUpsert: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));

vi.mock('@/lib/mlClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mlClient')>();
  return { ...actual, fetchMlService: mocks.fetchMlService };
});

vi.mock('@/lib/m3-analysis', () => ({
  assertM3DatasetSize: mocks.assertM3DatasetSize,
  readM3ModelPayload: mocks.readM3ModelPayload,
  inferM3TargetColumn: mocks.inferM3TargetColumn,
  loadM3Assessment: mocks.loadM3Assessment,
  m3FailureMessage: mocks.m3FailureMessage,
  readM3Artifact: mocks.readM3Artifact,
  sanitizeEvidence: mocks.sanitizeEvidence,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    assessment: { findFirst: mocks.assessmentFindFirst },
    explainabilityResult: {
      findUnique: mocks.resultFindUnique,
      update: mocks.resultUpdate,
      upsert: mocks.resultUpsert,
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
const findingId = '1c881125-d934-4388-aa28-00c640ee3f1e';

function finding() {
  return {
    id: findingId,
    assessmentId,
    module: 'M3',
    domain: 'explainability',
    checkId: 'EXP-001',
    title: 'Sensitive feature importance',
    description: 'A sensitive feature has high global importance.',
    severity: 'high',
    evidence: { metric: 'sensitive_feature_rank', value: 1, details: { feature: 'gender' } },
    recommendation: 'Review feature use.',
    status: 'open',
  };
}

function globalResponse() {
  return {
    assessmentId,
    findings: [finding()],
    domainRisk: 0.45,
    featureImportances: [
      { feature: 'gender', importance: 0.42, rank: 1, percentage: 0.45, is_sensitive: true },
      { feature: 'technical_score', importance: 0.28, rank: 2, percentage: 0.3, is_sensitive: false },
    ],
    explainerType: 'TreeExplainer',
    stabilityScore: 0.88,
    summary: { sampleSize: 120, featureCount: 2 },
  };
}

function storedGlobalResult() {
  return {
    assessmentId,
    domainRisk: 0.45,
    featureImportances: globalResponse().featureImportances,
    explainerType: 'TreeExplainer',
    stabilityScore: 0.88,
    summary: globalResponse().summary,
    localExplanation: null,
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

function setupAssessment() {
  mocks.assessmentFindFirst.mockResolvedValue({ id: assessmentId });
  mocks.loadM3Assessment.mockResolvedValue({
    id: assessmentId,
    runSecurity: true,
    artifacts: [
      { id: 'dataset-artifact', kind: 'dataset', filename: 'hr.csv', mime: 'text/csv', storageKey: 'dataset-key' },
      {
        id: 'model-artifact',
        kind: 'model',
        filename: 'hr_model.joblib',
        mime: 'application/octet-stream',
        storageKey: 'model-key',
      },
    ],
    sensitiveAttributes: ['gender'],
    llmConfig: null,
  });
  mocks.readM3Artifact.mockResolvedValue(Buffer.from('gender,hired\nFemale,1\nMale,0\n'));
  mocks.readM3ModelPayload.mockResolvedValue({
    modelBase64: Buffer.from('fake-joblib-bytes').toString('base64'),
    modelFilename: 'hr_model.joblib',
  });
  mocks.inferM3TargetColumn.mockReturnValue('hired');
  mocks.assertM3DatasetSize.mockImplementation(() => undefined);
  mocks.findingDeleteMany.mockResolvedValue({ count: 0 });
  mocks.findingCreateMany.mockResolvedValue({ count: 1 });
  mocks.findingFindMany.mockResolvedValue([finding()]);
  mocks.resultFindUnique.mockResolvedValue(null);
  mocks.resultUpdate.mockResolvedValue({});
  mocks.resultUpsert.mockResolvedValue({});
  mocks.transaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
}

function request(body: unknown) {
  return new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/explainability`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/assessments/[id]/run/explainability', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAssessment();
  });

  it('does not explain predictions for an assessment that does not exist', async () => {
    mocks.assessmentFindFirst.mockResolvedValueOnce(null);

    const response = await POST(
      request({ operation: 'global' }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.fetchMlService).not.toHaveBeenCalled();
    expect(mocks.resultUpsert).not.toHaveBeenCalled();
    expect(mocks.findingDeleteMany).not.toHaveBeenCalled();
  });

  it('runs global SHAP, persists contract-shaped findings, and returns chart data', async () => {
    mocks.fetchMlService.mockResolvedValue(globalResponse());
    const response = await POST(
      request({ operation: 'global' }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.fetchMlService).toHaveBeenCalledWith(
      '/m3/explainability/global',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"model_base64":'),
      }),
      60000,
    );
    const [, init] = mocks.fetchMlService.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sentBody.model_filename).toBe('hr_model.joblib');
    expect(sentBody.model_path).toBeUndefined();
    expect(sentBody.target_column).toBe('hired');
    expect(mocks.findingDeleteMany).toHaveBeenCalledWith({
      where: { assessmentId, module: 'M3', domain: 'explainability' },
    });
    expect(mocks.resultUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assessmentId },
        create: expect.objectContaining({
          domainRisk: 0.45,
          explainerType: 'TreeExplainer',
        }),
      }),
    );
    const payload = (await response.json()) as {
      data: { featureImportances: Array<{ feature: string }>; findings: Array<{ checkId: string }> };
    };
    expect(payload.data.featureImportances.map((item) => item.feature)).toEqual([
      'gender',
      'technical_score',
    ]);
    expect(payload.data.findings[0].checkId).toBe('EXP-001');
  });

  it('explains a selected row and redacts declared sensitive feature values', async () => {
    mocks.resultFindUnique.mockResolvedValue(storedGlobalResult());
    mocks.findingFindMany.mockResolvedValue([finding()]);
    mocks.fetchMlService.mockResolvedValue({
      assessmentId,
      rowIndex: 1,
      prediction: 1,
      predictionProbability: 0.91,
      baseValue: 0.4,
      contributions: [
        { feature: 'gender', value: 'Female', contribution: 0.2, is_positive: true },
        { feature: 'technical_score', value: 88.4, contribution: -0.05, is_positive: false },
      ],
      topPositive: [{ feature: 'gender', value: 'Female', contribution: 0.2, is_positive: true }],
      topNegative: [
        { feature: 'technical_score', value: 88.4, contribution: -0.05, is_positive: false },
      ],
      summary: { rowIndex: 1 },
    });

    const response = await POST(
      request({ operation: 'local', rowIndex: 1 }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.fetchMlService).toHaveBeenCalledWith(
      '/m3/explainability/local',
      expect.objectContaining({ body: expect.stringContaining('"row_index":1') }),
      60000,
    );
    const payload = (await response.json()) as {
      data: { localExplanation: { contributions: Array<{ feature: string; value: unknown }> } };
    };
    expect(payload.data.localExplanation.contributions[0]).toEqual({
      feature: 'gender',
      value: '[REDACTED]',
      contribution: 0.2,
      is_positive: true,
    });
    expect(mocks.resultUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assessmentId },
        data: expect.objectContaining({ localRowIndex: 1 }),
      }),
    );
  });

  it('requires global results before a local prediction explanation', async () => {
    mocks.resultFindUnique.mockResolvedValue(null);
    const response = await POST(
      request({ operation: 'local', rowIndex: 0 }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(409);
    expect(mocks.fetchMlService).not.toHaveBeenCalled();
  });

  it('rejects local rows outside the ML service explanation window', async () => {
    const response = await POST(
      request({ operation: 'local', rowIndex: 200 }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { message: 'Local explanations support dataset rows 0 through 199. Choose a lower row index.' },
    });
    expect(mocks.loadM3Assessment).not.toHaveBeenCalled();
    expect(mocks.fetchMlService).not.toHaveBeenCalled();
  });

  it('returns an actionable error when the dataset target column is invalid', async () => {
    mocks.inferM3TargetColumn.mockImplementation(() => {
      throw new Error('Target column "missing" was not found in the uploaded dataset.');
    });
    const response = await POST(
      request({ operation: 'global', targetColumn: 'missing' }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.fetchMlService).not.toHaveBeenCalled();
  });
});

describe('GET /api/assessments/[id]/run/explainability', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAssessment();
  });

  it('returns stored global results and findings after refresh', async () => {
    mocks.resultFindUnique.mockResolvedValue(storedGlobalResult());
    const response = await GET(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/explainability`),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      data: { assessmentId: string; featureImportances: Array<{ feature: string }>; findings: unknown[] };
    };
    expect(payload.data.assessmentId).toBe(assessmentId);
    expect(payload.data.featureImportances).toHaveLength(2);
    expect(payload.data.findings).toHaveLength(1);
  });

  it('does not return results for an assessment that does not exist', async () => {
    mocks.assessmentFindFirst.mockResolvedValueOnce(null);
    const response = await GET(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/explainability`),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    expect(response.status).toBe(404);
    expect(mocks.resultFindUnique).not.toHaveBeenCalled();
    expect(mocks.findingFindMany).not.toHaveBeenCalled();
  });
});
