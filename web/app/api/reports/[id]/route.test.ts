import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { dbStore } from '@/lib/store';

const mocks = vi.hoisted(() => ({
  assessmentFindFirst: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { assessment: { findFirst: mocks.assessmentFindFirst } },
}));

import { GET, POST } from './route';

const reportId = 'assessment-owned-by-user-a';
const memorySystemId = 'report-memory-system-a';

function request(format = 'json') {
  return new NextRequest(`http://localhost/api/reports/${reportId}?format=${format}`);
}

function params() {
  return { params: Promise.resolve({ id: reportId }) };
}

describe('GET /api/reports/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.assessmentFindFirst.mockResolvedValue(null);
  });

  afterEach(() => {
    dbStore.assessments.delete(reportId);
    dbStore.systems.delete(memorySystemId);
  });

  it('returns not found when the requested assessment does not exist', async () => {
    const response = await GET(request(), params());

    expect(response.status).toBe(404);
    expect(mocks.assessmentFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: reportId,
        },
      }),
    );
  });

  it('returns reports from any prior owner in the shared in-memory workspace', async () => {
    const template = Array.from(dbStore.systems.values())[0];
    if (!template) throw new Error('Expected base system fixture');
    dbStore.systems.set(memorySystemId, {
      ...template,
      id: memorySystemId,
      createdByUserId: 'user-b',
    });
    const assessmentTemplate = Array.from(dbStore.assessments.values())[0];
    if (!assessmentTemplate) throw new Error('Expected base assessment fixture');
    dbStore.assessments.set(reportId, {
      ...assessmentTemplate,
      id: reportId,
      systemId: memorySystemId,
      status: 'completed',
    });
    mocks.assessmentFindFirst.mockRejectedValueOnce(new Error('database unavailable'));

    const response = await GET(request(), params());

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.id).toBe(reportId);
  });

  it('returns valid JSON for an owned completed report', async () => {
    mocks.assessmentFindFirst.mockResolvedValue({
      id: reportId,
      status: 'completed',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      aiSystem: {
        name: 'Owned system',
        domainContext: 'Hiring',
        modelType: 'tabular_classifier',
        riskTier: 'high',
      },
      findings: [],
      scores: [{ overall: 27, domains: {}, createdAt: new Date() }],
    });

    const response = await GET(request(), params());
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('content-disposition')).toContain('.json');
    expect(json.id).toBe(reportId);
    expect(json.aiSystem.name).toBe('Owned system');
  });

  it('returns a PDF attachment with a valid PDF signature', async () => {
    mocks.assessmentFindFirst.mockResolvedValue({
      id: reportId,
      status: 'completed',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      aiSystem: {
        name: 'Owned system',
        domainContext: 'Hiring',
        modelType: 'tabular_classifier',
        riskTier: 'high',
      },
      findings: [],
      scores: [],
    });

    const response = await GET(request('pdf'), params());
    const bytes = Buffer.from(await response.arrayBuffer());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toContain('.pdf');
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.toString('ascii')).toContain('%%EOF');
  });

  it('does not export an owned report until its assessment is complete', async () => {
    mocks.assessmentFindFirst.mockResolvedValue({
      id: reportId,
      status: 'draft',
      createdAt: new Date(),
      updatedAt: new Date(),
      aiSystem: { name: 'Owned system', domainContext: 'Hiring', modelType: 'other', riskTier: null },
      findings: [],
      scores: [],
    });

    const response = await GET(request(), params());

    expect(response.status).toBe(409);
  });

  it('rejects invalid assessment IDs with 400', async () => {
    const response = await GET(
      new NextRequest('http://localhost/api/reports/bad!id?format=json'),
      { params: Promise.resolve({ id: 'bad!id' }) },
    );
    expect(response.status).toBe(400);
  });

  it('generates a multi-page PDF with all sections and supports POST regeneration', async () => {
    const manyFindings = Array.from({ length: 14 }, (_, idx) => ({
      id: `f-${idx + 1}`,
      assessmentId: reportId,
      module: 'M2',
      domain: 'fairness',
      checkId: `FAIR-${String(idx + 1).padStart(3, '0')}`,
      title: `Disparity finding ${idx + 1}`,
      description: 'Detailed disparity description for multi-page PDF verification.',
      severity: idx < 4 ? 'critical' : 'high',
      recommendation: 'Reweigh training features and validate demographic parity.',
      status: 'open',
      evidence: { metric: 'disparate_impact', value: 0.55, details: {} },
    }));

    mocks.assessmentFindFirst.mockResolvedValue({
      id: reportId,
      status: 'completed',
      runDataRisk: true,
      runSecurity: true,
      runGovernance: true,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-02T00:00:00.000Z'),
      aiSystem: {
        id: 'sys-hr-recruitment-01',
        name: 'Hiring Screener v3',
        domainContext: 'hiring',
        modelType: 'tabular_classifier',
        riskTier: 'high',
        owner: 'People Ops',
      },
      findings: manyFindings,
      scores: [
        {
          id: 'snap-1',
          assessmentId: reportId,
          overall: 72,
          domains: { overall: 72, band: 'high', coverage: 1, coveragePercent: 100 },
          createdAt: new Date('2026-12-02T00:00:00.000Z'),
        },
      ],
      controlAssessments: [],
      analysisJobs: [],
      securityScans: [],
      explainabilityResult: null,
    });

    const pdfRes = await GET(request('pdf'), params());
    const bytes = Buffer.from(await pdfRes.arrayBuffer());
    const ascii = bytes.toString('ascii');

    expect(pdfRes.status).toBe(200);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(ascii).toContain('%%EOF');
    expect(ascii).toContain('Page 2 of');
    expect(ascii).toContain('EXECUTIVE SUMMARY');
    expect(ascii).toContain('LEGAL & COMPLIANCE DISCLAIMER');

    const regenRes = await POST(
      new NextRequest(`http://localhost/api/reports/${reportId}`, { method: 'POST' }),
      params(),
    );
    const regenBody = await regenRes.json();
    expect(regenRes.status).toBe(200);
    expect(regenBody.data.scoreSummary.overall).toBe(72);
    expect(regenBody.data.findingsBySeverity.critical).toHaveLength(4);
  });
});
