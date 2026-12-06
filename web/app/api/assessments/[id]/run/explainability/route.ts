import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { fetchMlService, MlServiceError } from '@/lib/mlClient';
import {
  assertM3DatasetSize,
  inferM3TargetColumn,
  loadM3Assessment,
  m3FailureMessage,
  readM3Artifact,
  readM3ModelPayload,
  sanitizeEvidence,
} from '@/lib/m3-analysis';
import type { ExplainabilityResult, LocalExplanation } from '@/lib/types/m3';
import type { Finding } from '@/lib/types/finding';
import {
  getDemoUser,
  demoAssessmentAccess,
} from '@/lib/demoWorkspace';

export const maxDuration = 60;

const MAX_LOCAL_EXPLANATION_ROW_INDEX = 199;

const findingSchema = z.object({
  id: z.uuid(),
  assessmentId: z.string().min(1),
  module: z.literal('M3'),
  domain: z.literal('explainability'),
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

const featureImportanceSchema = z.object({
  feature: z.string(),
  importance: z.number(),
  rank: z.number().int(),
  percentage: z.number(),
  is_sensitive: z.boolean(),
});

const globalResponseSchema = z.object({
  assessmentId: z.string(),
  findings: z.array(findingSchema),
  domainRisk: z.number().min(0).max(1),
  featureImportances: z.array(featureImportanceSchema),
  explainerType: z.string(),
  stabilityScore: z.number(),
  summary: z.record(z.string(), z.unknown()),
});

const contributionSchema = z.object({
  feature: z.string(),
  value: z.unknown(),
  contribution: z.number(),
  is_positive: z.boolean(),
});

const localResponseSchema = z.object({
  assessmentId: z.string(),
  rowIndex: z.number().int().nonnegative(),
  prediction: z.unknown(),
  predictionProbability: z.number().nullable(),
  baseValue: z.number(),
  contributions: z.array(contributionSchema),
  topPositive: z.array(contributionSchema),
  topNegative: z.array(contributionSchema),
  summary: z.record(z.string(), z.unknown()),
});

const requestSchema = z.object({
  operation: z.enum(['global', 'local']),
  rowIndex: z.number().int().min(0).max(1_000_000).optional(),
  targetColumn: z.string().trim().min(1).optional(),
});

type DbExplainabilityResult = {
  assessmentId: string;
  domainRisk: number;
  featureImportances: Prisma.JsonValue;
  explainerType: string;
  stabilityScore: number;
  summary: Prisma.JsonValue;
  localExplanation: Prisma.JsonValue | null;
  updatedAt: Date | string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toInputJson(value: unknown): Prisma.InputJsonValue | null {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    return value.map((item) => toInputJson(item));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, toInputJson(item)]),
    ) as Prisma.InputJsonObject;
  }
  throw new Error('Explainability result contains a value that cannot be persisted as JSON.');
}

function serializeExplainability(
  row: DbExplainabilityResult,
  findings: Finding[],
): ExplainabilityResult {
  return {
    assessmentId: row.assessmentId,
    domainRisk: row.domainRisk,
    featureImportances: z.array(featureImportanceSchema).parse(row.featureImportances),
    explainerType: row.explainerType,
    stabilityScore: row.stabilityScore,
    summary: isRecord(row.summary) ? row.summary : {},
    localExplanation:
      row.localExplanation === null ? null : localResponseSchema.parse(row.localExplanation),
    findings,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function sanitizeLocalExplanation(
  local: LocalExplanation,
  sensitiveAttributes: string[],
): LocalExplanation {
  const isSensitive = (feature: string) => {
    const normalized = feature.toLowerCase();
    return (
      /(?:name|email|phone|address|ssn|secret|token|password)/i.test(feature) ||
      sensitiveAttributes.some((attribute) => normalized.includes(attribute.toLowerCase()))
    );
  };
  const sanitizeContribution = (item: LocalExplanation['contributions'][number]) => ({
    ...item,
    value: isSensitive(item.feature) ? '[REDACTED]' : sanitizeEvidence(item.value),
  });

  return {
    ...local,
    prediction: sanitizeEvidence(local.prediction),
    summary: z.record(z.string(), z.unknown()).parse(sanitizeEvidence(local.summary)),
    contributions: local.contributions.map(sanitizeContribution),
    topPositive: local.topPositive.map(sanitizeContribution),
    topNegative: local.topNegative.map(sanitizeContribution),
  };
}

async function findStoredResult(assessmentId: string): Promise<ExplainabilityResult | null> {
  try {
    const row = await prisma.explainabilityResult.findUnique({ where: { assessmentId } });
    if (!row) return dbStore.explainabilityResults.get(assessmentId) ?? null;
    const findings = z.array(findingSchema).parse(await prisma.finding.findMany({
      where: { assessmentId, module: 'M3', domain: 'explainability' },
      orderBy: [{ severity: 'desc' }, { checkId: 'asc' }],
    }));
    return serializeExplainability(row, findings);
  } catch (error) {
    const result = dbStore.explainabilityResults.get(assessmentId);
    if (result) return result;
    if (dbStore.assessments.has(assessmentId)) return null;
    throw error;
  }
}

function apiErrorStatus(error: unknown): number {
  if (error instanceof MlServiceError) {
    return error.status === 400 || error.status === 403 ? 422 : 502;
  }
  if (error instanceof Error && error.name === 'AbortError') return 504;
  if (
    error instanceof Error &&
    (error.message.startsWith('Could not read') ||
      error.message.startsWith('Could not locate') ||
      error.message.startsWith('Target column') ||
      error.message.startsWith('The dataset exceeds'))
  ) {
    return 400;
  }
  return 500;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();

  const { id: assessmentId } = await params;
  const accessError = await demoAssessmentAccess(user.id, assessmentId);
  if (accessError) return accessError;

  try {
    const result = await findStoredResult(assessmentId);
    return NextResponse.json({ data: result });
  } catch (error) {
    console.error('Unable to retrieve M3 explainability results.', error);
    return NextResponse.json(
      { error: { message: 'Unable to retrieve explainability results. Check the database connection.' } },
      { status: 503 },
    );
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

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    if (
      isRecord(body) &&
      body.operation === 'local' &&
      typeof body.rowIndex === 'number' &&
      body.rowIndex > 199
    ) {
      return NextResponse.json(
        { error: { message: 'Local explanations support dataset rows 0 through 199. Choose a lower row index.' } },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { error: { message: 'Choose a valid explainability operation and dataset row.' } },
      { status: 400 },
    );
  }
  if (
    parsed.data.operation === 'local' &&
    (parsed.data.rowIndex ?? 0) > MAX_LOCAL_EXPLANATION_ROW_INDEX
  ) {
    return NextResponse.json(
      {
        error: {
          message: `Local explanations support dataset rows 0 through ${MAX_LOCAL_EXPLANATION_ROW_INDEX}. Choose a lower row index.`,
        },
      },
      { status: 400 },
    );
  }

  let assessment;
  try {
    assessment = await loadM3Assessment(assessmentId);
  } catch (error) {
    return NextResponse.json(
      { error: { message: m3FailureMessage(error, 'Explainability analysis') } },
      { status: 503 },
    );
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

  const datasetArtifact = assessment.artifacts.find((artifact) => artifact.kind === 'dataset');
  const modelArtifact = assessment.artifacts.find((artifact) => artifact.kind === 'model');
  if (!datasetArtifact || !modelArtifact) {
    return NextResponse.json(
      { error: { message: 'Upload both a CSV dataset and a trusted model artifact before running explainability.' } },
      { status: 400 },
    );
  }

  let csvContent: string;
  let modelPayload: { modelBase64?: string; modelTransferUrl?: string; modelFilename: string };
  let targetColumn: string | null;
  try {
    const dataset = await readM3Artifact(datasetArtifact);
    assertM3DatasetSize(dataset);
    csvContent = dataset.toString('utf8');
    targetColumn = inferM3TargetColumn(csvContent, parsed.data.targetColumn);
    modelPayload = await readM3ModelPayload(modelArtifact, assessmentId);
  } catch (error) {
    return NextResponse.json(
      { error: { message: m3FailureMessage(error, 'Explainability analysis') } },
      { status: 400 },
    );
  }

  try {
    const commonPayload = {
      assessment_id: assessmentId,
      csv_content: csvContent,
      ...(modelPayload.modelBase64 ? { model_base64: modelPayload.modelBase64 } : {}),
      ...(modelPayload.modelTransferUrl
        ? { model_transfer_url: modelPayload.modelTransferUrl }
        : {}),
      model_filename: modelPayload.modelFilename,
      ...(targetColumn ? { target_column: targetColumn } : {}),
    };

    if (parsed.data.operation === 'local') {
      const current = await findStoredResult(assessmentId);
      if (!current) {
        return NextResponse.json(
          { error: { message: 'Run global SHAP analysis before explaining an individual prediction.' } },
          { status: 409 },
        );
      }

      const rawLocal = await fetchMlService<unknown>(
        '/m3/explainability/local',
        {
          method: 'POST',
          body: JSON.stringify({
            ...commonPayload,
            row_index: parsed.data.rowIndex ?? 0,
            top_n: 10,
          }),
        },
        60000,
      );
      const local = localResponseSchema.parse(rawLocal);
      if (local.assessmentId !== assessmentId) {
        throw new Error('The ML service returned an explanation for a different assessment.');
      }
      const safeLocal = sanitizeLocalExplanation(local, assessment.sensitiveAttributes);
      const localJson = toInputJson(safeLocal);
      if (localJson === null) throw new Error('The local explanation is empty.');
      const updatedAt = new Date().toISOString();
      const nextResult: ExplainabilityResult = {
        ...current,
        localExplanation: safeLocal,
        updatedAt,
      };

      try {
        await prisma.explainabilityResult.update({
          where: { assessmentId },
          data: {
            localExplanation: localJson,
            localRowIndex: safeLocal.rowIndex,
          },
        });
      } catch (error) {
        if (!dbStore.assessments.has(assessmentId)) throw error;
        dbStore.explainabilityResults.set(assessmentId, nextResult);
      }

      if (dbStore.assessments.has(assessmentId)) {
        dbStore.explainabilityResults.set(assessmentId, nextResult);
      }
      return NextResponse.json({ data: nextResult });
    }

    const rawGlobal = await fetchMlService<unknown>(
      '/m3/explainability/global',
      {
        method: 'POST',
        body: JSON.stringify({
          ...commonPayload,
          sensitive_attributes: assessment.sensitiveAttributes,
          top_n: 10,
          sample_size: 500,
        }),
      },
      60000,
    );
    const global = globalResponseSchema.parse(rawGlobal);
    if (global.assessmentId !== assessmentId) {
      throw new Error('The ML service returned results for a different assessment.');
    }
    const findings = global.findings.map((finding) =>
      findingSchema.parse({
        ...finding,
        evidence: sanitizeEvidence(finding.evidence),
      }),
    );
    if (findings.some((finding) => finding.assessmentId !== assessmentId)) {
      throw new Error('The ML service returned findings for a different assessment.');
    }
    const safeSummary = sanitizeEvidence(global.summary);
    if (!isRecord(safeSummary)) throw new Error('The ML service returned an invalid explanation summary.');
    const updatedAt = new Date().toISOString();
    const featureImportancesJson = toInputJson(global.featureImportances);
    const summaryJson = toInputJson(safeSummary);
    if (featureImportancesJson === null || summaryJson === null) {
      throw new Error('The global explanation is empty.');
    }
    const result: ExplainabilityResult = {
      assessmentId,
      domainRisk: global.domainRisk,
      featureImportances: global.featureImportances,
      explainerType: global.explainerType,
      stabilityScore: global.stabilityScore,
      summary: safeSummary,
      localExplanation: null,
      findings,
      updatedAt,
    };

    try {
      await prisma.$transaction([
        prisma.finding.deleteMany({
          where: { assessmentId, module: 'M3', domain: 'explainability' },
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
        prisma.explainabilityResult.upsert({
          where: { assessmentId },
          create: {
            assessmentId,
            domainRisk: global.domainRisk,
            featureImportances: featureImportancesJson,
            explainerType: global.explainerType,
            stabilityScore: global.stabilityScore,
            summary: summaryJson,
          },
          update: {
            domainRisk: global.domainRisk,
            featureImportances: featureImportancesJson,
            explainerType: global.explainerType,
            stabilityScore: global.stabilityScore,
            summary: summaryJson,
            localExplanation: Prisma.DbNull,
            localRowIndex: null,
          },
        }),
      ]);
    } catch (error) {
      if (!dbStore.assessments.has(assessmentId)) throw error;
      dbStore.explainabilityResults.set(assessmentId, result);
      for (const [findingId, finding] of dbStore.findings) {
        if (
          finding.assessmentId === assessmentId &&
          finding.module === 'M3' &&
          finding.domain === 'explainability'
        ) {
          dbStore.findings.delete(findingId);
        }
      }
      findings.forEach((finding) => dbStore.findings.set(finding.id, finding));
    }

    if (dbStore.assessments.has(assessmentId)) {
      dbStore.explainabilityResults.set(assessmentId, result);
    }
    return NextResponse.json({ data: result });
  } catch (error) {
    console.error('M3 explainability analysis failed.', error);
    return NextResponse.json(
      { error: { message: m3FailureMessage(error, 'Explainability analysis') } },
      { status: apiErrorStatus(error) },
    );
  }
}
