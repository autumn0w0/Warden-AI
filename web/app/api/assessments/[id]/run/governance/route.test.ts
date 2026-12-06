import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import path from 'node:path';
import { getStorageRoot, LocalStorageProvider } from '@/lib/storage';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  assessmentFindUnique: vi.fn(),
  controlFindMany: vi.fn(),
  controlAssessmentFindMany: vi.fn(),
  controlAssessmentUpsert: vi.fn(),
  findingDeleteMany: vi.fn(),
  findingCreateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', () => ({
  getDemoUser: async () => ({ id: 'user-a' }),
  demoAssessmentAccess: async () => null,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    assessment: { findUnique: mocks.assessmentFindUnique },
    control: { findMany: mocks.controlFindMany },
    controlAssessment: {
      findMany: mocks.controlAssessmentFindMany,
      upsert: mocks.controlAssessmentUpsert,
    },
    finding: {
      deleteMany: mocks.findingDeleteMany,
      createMany: mocks.findingCreateMany,
    },
    $transaction: mocks.transaction,
  },
}));

const assessmentId = '63143e73-7890-4b9e-98b7-31cdb54d32d5';

function existingFinding(
  checkId: string,
  domain: 'fairness' | 'security',
): Record<string, unknown> {
  return {
    id: `${checkId}-finding`,
    assessmentId,
    module: domain === 'fairness' ? 'M2' : 'M3',
    domain,
    checkId,
    title: domain === 'fairness' ? 'Gender fairness disparity' : 'Prompt injection detected',
    description: 'A governance-relevant risk was identified.',
    severity: 'high',
    evidence: { metric: 'risk_detected', value: 1, details: {} },
    recommendation: 'Review and mitigate the risk.',
    status: 'open',
  };
}

const controls = [
  {
    id: 'nist-measure',
    framework: 'NIST AI RMF',
    controlId: 'MEASURE 2',
    tags: ['fairness', 'bias', 'security'],
  },
  {
    id: 'nist-manage',
    framework: 'NIST AI RMF',
    controlId: 'MANAGE 1',
    tags: ['fairness', 'bias'],
  },
  {
    id: 'owasp-prompt',
    framework: 'OWASP LLM Top 10',
    controlId: 'LLM01',
    tags: ['security', 'prompt_injection'],
  },
  {
    id: 'atlas-prompt',
    framework: 'MITRE ATLAS',
    controlId: 'AML.T0051',
    tags: ['security', 'prompt_injection'],
  },
  {
    id: 'iso-docs',
    framework: 'ISO/IEC 42001:2023',
    controlId: 'A.8.2',
    tags: ['documentation', 'governance'],
  },
];

function request(body: unknown = {}) {
  return new NextRequest(`http://localhost/api/assessments/${assessmentId}/run/governance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/assessments/[id]/run/governance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv('LLM_MODE', 'mock');
    mocks.assessmentFindUnique.mockResolvedValue({
      id: assessmentId,
      runGovernance: true,
      aiSystem: { riskTier: 'high' },
      artifacts: [],
      findings: [
        existingFinding('FAIR-001', 'fairness'),
        existingFinding('SEC-PI-001', 'security'),
      ],
    });
    mocks.controlFindMany.mockResolvedValue(controls);
    mocks.controlAssessmentFindMany.mockResolvedValue([]);
    mocks.controlAssessmentUpsert.mockResolvedValue({});
    mocks.findingDeleteMany.mockResolvedValue({ count: 0 });
    mocks.findingCreateMany.mockResolvedValue({ count: 6 });
    mocks.transaction.mockImplementation(
      async (
        callback: (transaction: {
          finding: { deleteMany: typeof mocks.findingDeleteMany; createMany: typeof mocks.findingCreateMany };
          controlAssessment: { upsert: typeof mocks.controlAssessmentUpsert };
        }) => Promise<unknown>,
      ) =>
        callback({
          finding: {
            deleteMany: mocks.findingDeleteMany,
            createMany: mocks.findingCreateMany,
          },
          controlAssessment: { upsert: mocks.controlAssessmentUpsert },
        }),
    );
  });

  it('maps HR fairness and prompt-injection findings, saves gap findings, and returns weighted risk', async () => {
    const response = await POST(request(), { params: Promise.resolve({ id: assessmentId }) });
    const payload = (await response.json()) as {
      data: {
        domainRisk: number;
        findingsCreated: number;
        unmappedFindings: unknown[];
        documentation: { missingSections: string[] };
      };
    };

    expect(response.status).toBe(200);
    expect(payload.data.domainRisk).toBeGreaterThan(0);
    expect(payload.data.findingsCreated).toBe(6);
    expect(payload.data.unmappedFindings).toEqual([]);
    expect(payload.data.documentation.missingSections).toContain('intended_use');

    const upsertCalls = mocks.controlAssessmentUpsert.mock.calls.map(([args]) => args);
    expect(upsertCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          where: { assessmentId_controlId: { assessmentId, controlId: 'nist-measure' } },
          create: expect.objectContaining({
            status: 'non_compliant',
            linkedFindingIds: expect.arrayContaining(['FAIR-001-finding']),
          }),
        }),
        expect.objectContaining({
          where: { assessmentId_controlId: { assessmentId, controlId: 'nist-manage' } },
          create: expect.objectContaining({
            linkedFindingIds: expect.arrayContaining(['FAIR-001-finding']),
          }),
        }),
        expect.objectContaining({
          where: { assessmentId_controlId: { assessmentId, controlId: 'owasp-prompt' } },
          create: expect.objectContaining({
            linkedFindingIds: expect.arrayContaining(['SEC-PI-001-finding']),
          }),
        }),
        expect.objectContaining({
          where: { assessmentId_controlId: { assessmentId, controlId: 'atlas-prompt' } },
          create: expect.objectContaining({
            linkedFindingIds: expect.arrayContaining(['SEC-PI-001-finding']),
          }),
        }),
      ]),
    );

    expect(mocks.findingDeleteMany).toHaveBeenCalledWith({
      where: { assessmentId, module: 'M4', checkId: { startsWith: 'GOV-DOC-' } },
    });
    expect(mocks.findingCreateMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({
          module: 'M4',
          domain: 'governance',
          checkId: 'GOV-DOC-001',
        }),
      ]),
    });
  });

  it('rejects runs for assessments without governance enabled', async () => {
    mocks.assessmentFindUnique.mockResolvedValueOnce({
      id: assessmentId,
      runGovernance: false,
      aiSystem: { riskTier: 'high' },
      artifacts: [],
      findings: [],
    });

    const response = await POST(request(), { params: Promise.resolve({ id: assessmentId }) });
    expect(response.status).toBe(409);
    expect(mocks.controlAssessmentUpsert).not.toHaveBeenCalled();
  });

  it('scans uploaded text documentation and does not report covered sections as gaps', async () => {
    const text = [
      'Intended use: applicant triage.',
      'Data provenance: internal applicant records.',
      'Limitations: outputs need review.',
      'Human oversight: recruiters review every decision.',
      'Monitoring plan: monthly quality checks.',
      'Incident response: notify the governance team.',
    ].join('\n');
    mocks.assessmentFindUnique.mockResolvedValueOnce({
      id: assessmentId,
      runGovernance: true,
      aiSystem: { riskTier: 'high' },
      artifacts: [
        {
          filename: 'model-card.md',
          mime: 'text/markdown',
          storageKey: path.join(getStorageRoot(), 'model-card.md'),
        },
      ],
      findings: [],
    });
    vi.spyOn(LocalStorageProvider.prototype, 'getFile').mockResolvedValue(Buffer.from(text));

    const response = await POST(request(), { params: Promise.resolve({ id: assessmentId }) });
    const payload = (await response.json()) as {
      data: { documentation: { documentsScanned: number; missingSections: string[] } };
    };

    expect(response.status).toBe(200);
    expect(payload.data.documentation).toMatchObject({
      documentsScanned: 1,
      unsupportedDocuments: [],
      missingSections: [],
    });
    expect(mocks.findingCreateMany).not.toHaveBeenCalled();
  });

  it('uses the configured mock LLM only when a summary is requested', async () => {
    const response = await POST(
      request({ summarizeWithLlm: true }),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    const payload = (await response.json()) as {
      data: { documentation: { llmSummary: string } };
    };

    expect(response.status).toBe(200);
    expect(payload.data.documentation.llmSummary).toContain('MOCK RESPONSE');
  });
});
