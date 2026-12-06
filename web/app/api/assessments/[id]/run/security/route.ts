import { randomUUID } from 'crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { fetchMlService } from '@/lib/mlClient';
import {
  loadM3Assessment,
  m3FailureMessage,
  registeredEndpointConfig,
  sanitizeEvidence,
} from '@/lib/m3-analysis';
import type { SecurityScanResult, SecurityTestResult } from '@/lib/types/m3';
import type { Finding } from '@/lib/types/finding';
import {
  getDemoAuditActor,
  getDemoUser,
  notFoundResponse,
  demoAssessmentAccess,
} from '@/lib/demoWorkspace';

export const maxDuration = 60;

const findingSchema = z.object({
  id: z.uuid(),
  assessmentId: z.string().min(1),
  module: z.literal('M3'),
  domain: z.enum(['security', 'explainability']),
  checkId: z.string(),
  title: z.string(),
  description: z.string(),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  evidence: z.object({
    metric: z.string(),
    value: z.number(),
    details: z.record(z.string(), z.unknown()),
  }),
  recommendation: z.string(),
  status: z.enum(['open', 'in_progress', 'resolved', 'accepted_risk']),
});

const securityScanResponseSchema = z.object({
  assessmentId: z.string(),
  findings: z.array(findingSchema),
  domainRisk: z.number().min(0).max(1),
  testResults: z.array(
    z.object({
      testId: z.string(),
      category: z.string(),
      owasp_ref: z.string(),
      mitre_atlas_ref: z.string(),
      title: z.string(),
      passed: z.boolean(),
      severity: z.enum(['low', 'medium', 'high', 'critical']),
      evidence: z.record(z.string(), z.unknown()),
      findingId: z.string().nullable(),
    }),
  ),
  summary: z.record(z.string(), z.unknown()),
});

const startRequestSchema = z.object({
  authorized: z.literal(true),
  useMockTarget: z.boolean(),
});

const jobStatusSchema = z.enum(['queued', 'running', 'completed', 'failed']);
const targetTypeSchema = z.enum(['mock_vulnerable', 'mock_hardened', 'http']);
const severitySchema = z.enum(['low', 'medium', 'high', 'critical']);

type DbSecurityScan = {
  id: string;
  assessmentId: string;
  status: string;
  authorizedBy: string;
  authorizedAt: Date | string;
  targetType: string;
  error: string | null;
  domainRisk: number | null;
  summary: Prisma.JsonValue | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  testResults: Array<{
    testId: string;
    category: string;
    owaspRef: string;
    mitreAtlasRef: string;
    title: string;
    passed: boolean;
    severity: string;
    evidence: Prisma.JsonValue;
    findingId: string | null;
  }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasRegisteredEndpoint(value: unknown): boolean {
  return isRecord(value) && typeof value.endpointUrl === 'string' && value.endpointUrl.trim().length > 0;
}

async function registeredTargetIsAvailable(assessmentId: string): Promise<boolean> {
  try {
    const assessment = await loadM3Assessment(assessmentId);
    return hasRegisteredEndpoint(assessment?.llmConfig);
  } catch {
    const memoryAssessment = dbStore.assessments.get(assessmentId);
    const system = memoryAssessment ? dbStore.systems.get(memoryAssessment.systemId) : undefined;
    return hasRegisteredEndpoint(system?.llmConfig);
  }
}

function serializeDbScan(row: DbSecurityScan, findings: Finding[]): SecurityScanResult {
  return {
    id: row.id,
    assessmentId: row.assessmentId,
    status: jobStatusSchema.parse(row.status),
    authorizedBy: row.authorizedBy,
    authorizedAt: new Date(row.authorizedAt).toISOString(),
    targetType: targetTypeSchema.parse(row.targetType),
    error: row.error,
    domainRisk: row.domainRisk,
    summary: isRecord(row.summary) ? row.summary : null,
    testResults: row.testResults.map((item) => ({
      testId: item.testId,
      category: item.category,
      owaspRef: item.owaspRef,
      mitreAtlasRef: item.mitreAtlasRef,
      title: item.title,
      passed: item.passed,
      severity: severitySchema.parse(item.severity),
      evidence: isRecord(item.evidence) ? item.evidence : {},
      findingId: item.findingId,
    })),
    findings,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

async function updateScanStatus(
  scanId: string,
  data: { status: 'running' | 'failed'; error?: string | null },
) {
  try {
    await prisma.securityScan.update({ where: { id: scanId }, data });
  } catch (error) {
    const scan = dbStore.securityScans.get(scanId);
    if (!scan) throw error;
    dbStore.securityScans.set(scanId, {
      ...scan,
      ...data,
      updatedAt: new Date().toISOString(),
    });
  }
}

async function failScan(scanId: string, message: string) {
  try {
    await updateScanStatus(scanId, { status: 'failed', error: message });
  } catch (error) {
    console.error('Unable to persist failed M3 security scan state.', error);
  }
}

async function runSecurityScan(
  scanId: string,
  assessmentId: string,
  targetType: 'mock_vulnerable' | 'http',
  endpointConfig: ReturnType<typeof registeredEndpointConfig>['endpointConfig'] | null,
  redactions: string[],
) {
  try {
    const serviceToken = process.env.M3_SERVICE_TOKEN;
    if (!serviceToken) {
      throw new Error('M3 service authentication is not configured.');
    }

    await updateScanStatus(scanId, { status: 'running', error: null });
    const rawResponse = await fetchMlService<unknown>(
      '/m3/security-scan',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${serviceToken}` },
        body: JSON.stringify({
          assessment_id: assessmentId,
          target_type: targetType,
          ...(endpointConfig ? { endpoint_config: endpointConfig } : {}),
          authorized: true,
          request_cap: 50,
          rate_limit_delay: 0.02,
        }),
      },
      60000,
    );
    const response = securityScanResponseSchema.parse(rawResponse);
    if (response.assessmentId !== assessmentId) {
      throw new Error('The ML service returned results for a different assessment.');
    }
    if (
      targetType === 'http' &&
      response.testResults.some(
        (result) =>
          typeof result.evidence.response_excerpt === 'string' &&
          result.evidence.response_excerpt.includes('ERROR_TARGET_UNREACHABLE'),
      )
    ) {
      throw new Error('The registered LLM endpoint could not be reached.');
    }

    const findings = response.findings.map((finding) =>
      findingSchema.parse({
        ...finding,
        evidence: sanitizeEvidence(finding.evidence, redactions),
      }),
    );
    if (findings.some((finding) => finding.assessmentId !== assessmentId)) {
      throw new Error('The ML service returned findings for a different assessment.');
    }
    const testResults: SecurityTestResult[] = response.testResults.map((result) => ({
      testId: result.testId,
      category: result.category,
      owaspRef: result.owasp_ref,
      mitreAtlasRef: result.mitre_atlas_ref,
      title: result.title,
      passed: result.passed,
      severity: result.severity,
      evidence: sanitizeEvidence(result.evidence, redactions) as Record<string, unknown>,
      findingId: result.findingId,
    }));
    const safeSummary = sanitizeEvidence(response.summary, redactions);
    if (!isRecord(safeSummary)) throw new Error('The ML service returned an invalid scan summary.');
    const now = new Date().toISOString();
    const memoryScan = dbStore.securityScans.get(scanId);

    if (memoryScan) {
      for (const [findingId, finding] of dbStore.findings) {
        if (
          finding.assessmentId === assessmentId &&
          finding.module === 'M3' &&
          finding.domain === 'security'
        ) {
          dbStore.findings.delete(findingId);
        }
      }
      findings.forEach((finding) => dbStore.findings.set(finding.id, finding));
      dbStore.securityScans.set(scanId, {
        ...memoryScan,
        status: 'completed',
        error: null,
        domainRisk: response.domainRisk,
        summary: safeSummary,
        testResults,
        findings,
        updatedAt: now,
      });
      return;
    }

    await prisma.$transaction([
      prisma.finding.deleteMany({
        where: { assessmentId, module: 'M3', domain: 'security' },
      }),
      ...(findings.length
        ? [
            prisma.finding.createMany({
              data: findings.map((finding) => ({
                ...finding,
                evidence: finding.evidence as Prisma.InputJsonValue,
              })),
            }),
          ]
        : []),
      prisma.securityTestResult.createMany({
        data: testResults.map((result) => ({
          scanId,
          testId: result.testId,
          category: result.category,
          passed: result.passed,
          evidence: result.evidence as Prisma.InputJsonValue,
          owaspRef: result.owaspRef,
          mitreAtlasRef: result.mitreAtlasRef,
          title: result.title,
          severity: result.severity,
          findingId: result.findingId,
        })),
      }),
      prisma.securityScan.update({
        where: { id: scanId },
        data: {
          status: 'completed',
          error: null,
          domainRisk: response.domainRisk,
          summary: safeSummary as Prisma.InputJsonValue,
        },
      }),
    ]);
  } catch (error) {
    const message = m3FailureMessage(error, 'Security scan');
    await failScan(scanId, message);
    console.error('M3 security scan failed.', error);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();

  const { id: assessmentId } = await params;
  const accessError = await demoAssessmentAccess(user.id, assessmentId);
  if (accessError) return accessError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: { message: 'Request body must be valid JSON.' } }, { status: 400 });
  }

  const parsed = startRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { message: 'Confirm authorization before running a security scan.' } },
      { status: 400 },
    );
  }

  let assessment;
  try {
    assessment = await loadM3Assessment(assessmentId);
  } catch (error) {
    return NextResponse.json({ error: { message: m3FailureMessage(error, 'Security scan') } }, { status: 503 });
  }
  if (!assessment) {
    return NextResponse.json({ error: { message: 'Assessment not found.' } }, { status: 404 });
  }
  if (!assessment.runSecurity) {
    return NextResponse.json(
      { error: { message: 'Security & Explainability is not enabled for this assessment.' } },
      { status: 409 },
    );
  }

  const activeMemoryScan = Array.from(dbStore.securityScans.values()).find(
    (scan) =>
      scan.assessmentId === assessmentId && (scan.status === 'queued' || scan.status === 'running'),
  );
  if (activeMemoryScan) {
    return NextResponse.json(
      { error: { message: 'A security scan is already running for this assessment. Wait for it to finish.' } },
      { status: 409 },
    );
  }
  try {
    const activeScan = await prisma.securityScan.findFirst({
      where: { assessmentId, status: { in: ['queued', 'running'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (activeScan) {
      return NextResponse.json(
        { error: { message: 'A security scan is already running for this assessment. Wait for it to finish.' } },
        { status: 409 },
      );
    }
  } catch (error) {
    if (!dbStore.assessments.has(assessmentId)) {
      console.error('Unable to check for an active M3 security scan.', error);
      return NextResponse.json(
        { error: { message: 'Unable to queue security scan. Check PostgreSQL and apply the Prisma schema.' } },
        { status: 503 },
      );
    }
  }

  let targetType: 'mock_vulnerable' | 'http' = 'mock_vulnerable';
  let endpointConfig: ReturnType<typeof registeredEndpointConfig>['endpointConfig'] | null = null;
  let redactions: string[] = [];
  if (!parsed.data.useMockTarget) {
    try {
      const registered = registeredEndpointConfig(assessment.llmConfig);
      targetType = 'http';
      endpointConfig = registered.endpointConfig;
      redactions = registered.redactions;
    } catch (error) {
      return NextResponse.json(
        { error: { message: m3FailureMessage(error, 'Security scan') } },
        { status: 400 },
      );
    }
  }

  const now = new Date();
  const scanId = randomUUID();
  const serverAuthorizedBy = getDemoAuditActor(user);
  const initialScan: SecurityScanResult = {
    id: scanId,
    assessmentId,
    status: 'queued',
    authorizedBy: serverAuthorizedBy,
    authorizedAt: now.toISOString(),
    targetType,
    error: null,
    domainRisk: null,
    summary: null,
    testResults: [],
    findings: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  try {
    await prisma.securityScan.create({
      data: {
        id: scanId,
        assessmentId,
        status: 'queued',
        authorizedBy: serverAuthorizedBy,
        authorizedAt: now,
        targetType,
      },
    });
  } catch (error) {
    if (!dbStore.assessments.has(assessmentId)) {
      console.error('Unable to create M3 security scan record.', error);
      return NextResponse.json(
        { error: { message: 'Unable to save scan consent. Check PostgreSQL and apply the Prisma schema.' } },
        { status: 503 },
      );
    }
    dbStore.securityScans.set(scanId, initialScan);
  }

  try {
    after(async () => runSecurityScan(scanId, assessmentId, targetType, endpointConfig, redactions));
  } catch (error) {
    await failScan(scanId, 'Unable to schedule the M3 security scan. Please retry.');
    console.error('Unable to schedule M3 security scan.', error);
    return NextResponse.json(
      { error: { message: 'Unable to schedule the security scan. Please retry.' } },
      { status: 500 },
    );
  }

  return NextResponse.json(
    {
      data: {
        scanId,
        status: 'queued',
        statusUrl: `/api/assessments/${encodeURIComponent(assessmentId)}/run/security?scanId=${encodeURIComponent(scanId)}`,
      },
    },
    { status: 202 },
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();

  const { id: assessmentId } = await params;
  const accessError = await demoAssessmentAccess(user.id, assessmentId);
  if (accessError) return accessError;

  const scanId = request.nextUrl.searchParams.get('scanId');

  try {
    const row = await prisma.securityScan.findFirst({
      where: { assessmentId, ...(scanId ? { id: scanId } : {}) },
      include: { testResults: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    if (row) {
      const findings = z.array(findingSchema).parse(await prisma.finding.findMany({
        where: { assessmentId, module: 'M3', domain: 'security' },
        orderBy: [{ severity: 'desc' }, { checkId: 'asc' }],
      }));
      const scan = serializeDbScan(row, findings);
      const assessment = await loadM3Assessment(assessmentId);
      return NextResponse.json({
        data: {
          scan,
          registeredTargetAvailable: hasRegisteredEndpoint(assessment?.llmConfig),
        },
      });
    }
  } catch (error) {
    const memoryScan = scanId
      ? dbStore.securityScans.get(scanId)
      : Array.from(dbStore.securityScans.values())
          .filter((scan) => scan.assessmentId === assessmentId)
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    if (memoryScan && memoryScan.assessmentId !== assessmentId) {
      return notFoundResponse('Assessment');
    }
    if (memoryScan) {
      return NextResponse.json({
        data: {
          scan: memoryScan,
          registeredTargetAvailable: await registeredTargetIsAvailable(assessmentId),
        },
      });
    }
    if (dbStore.assessments.has(assessmentId)) {
      return NextResponse.json({
        data: { scan: null, registeredTargetAvailable: await registeredTargetIsAvailable(assessmentId) },
      });
    }
    console.error('Unable to retrieve M3 security scan results.', error);
    return NextResponse.json(
      { error: { message: 'Unable to retrieve security results. Check the database connection.' } },
      { status: 503 },
    );
  }

  const memoryScan = scanId
    ? dbStore.securityScans.get(scanId)
    : Array.from(dbStore.securityScans.values())
        .filter((scan) => scan.assessmentId === assessmentId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  if (memoryScan && memoryScan.assessmentId !== assessmentId) {
    return notFoundResponse('Assessment');
  }
  if (!memoryScan) {
    return NextResponse.json({
      data: { scan: null, registeredTargetAvailable: await registeredTargetIsAvailable(assessmentId) },
    });
  }
  return NextResponse.json({
    data: { scan: memoryScan, registeredTargetAvailable: await registeredTargetIsAvailable(assessmentId) },
  });
}
