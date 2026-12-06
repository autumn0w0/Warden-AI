import { randomUUID } from 'crypto';
import { readFile } from 'fs/promises';
import path from 'path';
import { after, NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { getStorageProvider } from '@/lib/storage';
import { fetchMlService, MlServiceError } from '@/lib/mlClient';
import type { DataRiskJob, DataRiskMetrics } from '@/lib/types/data-risk';
import type { Finding } from '@/lib/types/finding';
import type { AssessmentStatus } from '@/lib/types/system';
import {
  getDemoUser,
  notFoundResponse,
  demoAssessmentAccess,
} from '@/lib/demoWorkspace';

export const maxDuration = 60;

const findingSchema = z.object({
  id: z.uuid(),
  assessmentId: z.string().min(1),
  module: z.literal('M2'),
  domain: z.enum(['data_quality', 'fairness', 'security', 'explainability', 'governance']),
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

const dataQualityResponseSchema = z.object({
  assessmentId: z.string(),
  findings: z.array(findingSchema),
  domainRisk: z.number().min(0).max(1),
  fairnessRisk: z.number().min(0).max(1).optional(),
  summary: z.object({
    totalRows: z.number().int().nonnegative(),
    totalColumns: z.number().int().nonnegative(),
    columns: z.array(z.string()),
  }),
  detectedSensitiveAttributes: z.array(z.string()),
});

const fairnessResponseSchema = z.object({
  assessmentId: z.string(),
  findings: z.array(findingSchema),
  domainRisk: z.number().min(0).max(1),
  metrics: z.record(
    z.string(),
    z.object({
      group_metrics: z.record(
        z.string(),
        z.object({ selection_rate: z.number().min(0).max(1) }),
      ),
    }),
  ),
});

const modelResponseSchema = z.object({
  assessmentId: z.string(),
  findings: z.array(findingSchema),
  domainRisk: z.number().min(0).max(1),
  metrics: z.record(z.string(), z.unknown()),
});

const metricsSchema = z.object({
  dataQualityRisk: z.number().min(0).max(1),
  fairnessRisk: z.number().min(0).max(1),
  totalRows: z.number().int().nonnegative(),
  totalColumns: z.number().int().nonnegative(),
  targetColumn: z.string().nullable(),
  groupRateAttribute: z.string().nullable(),
  groupRates: z.array(z.object({ group: z.string(), selectionRate: z.number() })),
  selectionRateThreshold: z.number().nullable(),
  missingValues: z.array(z.object({ column: z.string(), percentage: z.number() })),
  classDistribution: z.array(z.object({ label: z.string(), count: z.number() })),
  fairnessNotice: z.string().nullable(),
  modelWarning: z.string().nullable(),
});

const startRequestSchema = z.object({
  targetColumn: z.string().trim().min(1).optional(),
});

type ArtifactRecord = {
  id: string;
  kind: string;
  filename: string;
  mime: string;
  storageKey: string;
};

type LoadedAssessment = {
  id: string;
  status: AssessmentStatus;
  runDataRisk: boolean;
  artifacts: ArtifactRecord[];
  sensitiveAttributes: string[];
};

const dbJobStatusSchema = z.enum(['queued', 'running', 'completed', 'failed']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function loadAssessment(assessmentId: string): Promise<LoadedAssessment | null> {
  let databaseError: unknown;
  try {
    const assessment = await dbStorePrisma().assessment.findUnique({
      where: { id: assessmentId },
      include: {
        artifacts: true,
        aiSystem: { select: { sensitiveAttributes: true } },
      },
    });

    if (assessment) {
      return {
        id: assessment.id,
        status: assessment.status,
        runDataRisk: assessment.runDataRisk,
        artifacts: assessment.artifacts,
        sensitiveAttributes: assessment.aiSystem.sensitiveAttributes,
      };
    }
  } catch (error) {
    databaseError = error;
    console.warn('Unable to load assessment from PostgreSQL; checking the local demo store.', error);
  }

  const assessment = dbStore.assessments.get(assessmentId);
  if (!assessment) {
    if (databaseError) {
      throw new Error('Unable to access assessment storage. Check the PostgreSQL connection.', {
        cause: databaseError,
      });
    }
    return null;
  }

  const system = dbStore.systems.get(assessment.systemId);
  const artifacts = Array.from(dbStore.artifacts.values()).filter(
    (artifact) => artifact.assessmentId === assessmentId,
  );
  return {
    id: assessment.id,
    status: assessment.status,
    runDataRisk: assessment.runDataRisk,
    artifacts,
    sensitiveAttributes: system?.sensitiveAttributes ?? [],
  };
}

function dbStorePrisma() {
  return prisma;
}

function parseCsvHeader(csv: string): string[] {
  const header: string[] = [];
  let value = '';
  let quoted = false;
  const normalized = csv.replace(/^\uFEFF/, '');

  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (character === '"') {
      if (quoted && normalized[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      header.push(value.trim());
      value = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && normalized[index + 1] === '\n') index += 1;
      break;
    } else {
      value += character;
    }
  }

  header.push(value.trim());
  return header;
}

function countCsvColumn(csv: string, columns: string[], columnName: string) {
  const columnIndex = columns.indexOf(columnName);
  if (columnIndex < 0) return [];

  const counts = new Map<string, number>();
  const normalized = csv.replace(/^\uFEFF/, '');
  let rowIndex = 0;
  let fieldIndex = 0;
  let fieldValue = '';
  let quoted = false;

  const commitField = () => {
    if (rowIndex > 0 && fieldIndex === columnIndex) {
      const label = fieldValue.trim();
      if (label && !['na', 'n/a', 'nan', 'null', 'none'].includes(label.toLowerCase())) {
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    fieldValue = '';
    fieldIndex += 1;
  };

  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    const isTargetField = rowIndex > 0 && fieldIndex === columnIndex;

    if (character === '"') {
      if (quoted && normalized[index + 1] === '"') {
        if (isTargetField) fieldValue += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      commitField();
    } else if ((character === '\n' || character === '\r') && !quoted) {
      commitField();
      if (character === '\r' && normalized[index + 1] === '\n') index += 1;
      rowIndex += 1;
      fieldIndex = 0;
    } else if (isTargetField) {
      fieldValue += character;
    }
  }

  if (fieldValue || fieldIndex > 0) commitField();
  return Array.from(counts, ([label, count]) => ({ label, count }));
}

function inferTargetColumn(columns: string[], requested?: string): string | null {
  if (requested) {
    if (!columns.includes(requested)) {
      throw new Error(`Target column "${requested}" was not found in the uploaded dataset.`);
    }
    return requested;
  }

  const normalizedColumns = new Map(columns.map((column) => [column.toLowerCase(), column]));
  const candidates = [
    'prediction',
    'predicted',
    'prediction_column',
    'decision',
    'outcome',
    'label',
    'target',
    'class',
    'hired',
    'selected',
    'approved',
    'approval',
    'selection',
    'accepted',
    'is_hired',
    'y',
  ];

  for (const candidate of candidates) {
    const match = normalizedColumns.get(candidate);
    if (match) return match;
  }

  return null;
}

async function readArtifact(artifact: ArtifactRecord): Promise<Buffer> {
  try {
    return await getStorageProvider().getFile(artifact.storageKey);
  } catch (error) {
    const isSeededHrArtifact =
      (artifact.id === 'art-hr-ds-01' && artifact.filename === 'hr_recruitment.csv') ||
      (artifact.id === 'art-hr-mdl-01' && artifact.filename === 'hr_model.joblib');

    if (isSeededHrArtifact) {
      return readFile(path.resolve(process.cwd(), '..', 'sample_data', artifact.filename));
    }

    throw new Error(
      `Could not read "${artifact.filename}" from artifact storage. Upload the file again or check the storage configuration.`,
      { cause: error },
    );
  }
}

function extractMissingValues(findings: Finding[]) {
  return findings.flatMap((finding) => {
    if (finding.checkId !== 'DQ-001') return [];
    const column = finding.evidence.details.column;
    if (typeof column !== 'string') return [];
    return [{ column, percentage: finding.evidence.value }];
  });
}

function extractClassDistribution(findings: Finding[]) {
  const imbalanceFinding = findings.find((finding) => finding.checkId === 'DQ-007');
  const distribution = imbalanceFinding?.evidence.details.class_distribution;
  if (!isRecord(distribution)) return [];

  return Object.entries(distribution).flatMap(([label, count]) =>
    typeof count === 'number' ? [{ label, count }] : [],
  );
}

function assertFindingAssessment(findings: Finding[], assessmentId: string) {
  if (findings.some((finding) => finding.assessmentId !== assessmentId)) {
    throw new Error('The ML service returned findings for a different assessment.');
  }
}

function normalizeJob(row: {
  id: string;
  assessmentId: string;
  status: string;
  targetColumn: string | null;
  error: string | null;
  metrics: Prisma.JsonValue | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}): DataRiskJob {
  const parsedMetrics = metricsSchema.safeParse(row.metrics);
  return {
    id: row.id,
    assessmentId: row.assessmentId,
    status: dbJobStatusSchema.parse(row.status),
    targetColumn: row.targetColumn,
    error: row.error,
    metrics: parsedMetrics.success ? parsedMetrics.data : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function errorForUser(error: unknown): string {
  if (error instanceof MlServiceError) {
    if (error.status === 403) {
      return 'The ML service refused to load this model. Model loading is disabled by default; only enable ALLOW_MODEL_LOAD for trusted model files.';
    }
    return `M2 analysis failed: ${error.message}`;
  }

  if (error instanceof Error && error.name === 'AbortError') {
    return 'M2 analysis timed out. Check that the ML service is reachable and increase its timeout for larger datasets.';
  }

  if (error instanceof Error && error.message.startsWith('Could not read')) {
    return error.message;
  }

  if (error instanceof TypeError) {
    return 'Could not reach the ML service. Confirm ML_SERVICE_URL and that the FastAPI service is running.';
  }

  return error instanceof Error ? error.message : 'M2 analysis failed unexpectedly.';
}

async function saveFailedJob(jobId: string, assessmentId: string, message: string) {
  const now = new Date().toISOString();
  try {
    await dbStorePrisma().$transaction([
      dbStorePrisma().analysisJob.update({
        where: { id: jobId },
        data: { status: 'failed', error: message },
      }),
      dbStorePrisma().assessment.update({
        where: { id: assessmentId },
        data: { status: 'intake_complete' },
      }),
    ]);
  } catch (error) {
    const job = dbStore.analysisJobs.get(jobId);
    const assessment = dbStore.assessments.get(assessmentId);
    if (!job || !assessment) {
      console.error('Unable to persist failed M2 job state.', error);
      return;
    }

    dbStore.analysisJobs.set(jobId, {
      ...job,
      status: 'failed',
      error: message,
      updatedAt: now,
    });
    dbStore.assessments.set(assessmentId, {
      ...assessment,
      status: 'intake_complete',
      updatedAt: now,
    });
  }
}

async function markJobRunning(jobId: string) {
  try {
    await dbStorePrisma().analysisJob.update({
      where: { id: jobId },
      data: { status: 'running' },
    });
  } catch (error) {
    const job = dbStore.analysisJobs.get(jobId);
    if (!job) throw error;

    dbStore.analysisJobs.set(jobId, {
      ...job,
      status: 'running',
      updatedAt: new Date().toISOString(),
    });
  }
}

async function runAnalysis(jobId: string, assessmentId: string, requestedTarget?: string) {
  try {
    await markJobRunning(jobId);
    const assessment = await loadAssessment(assessmentId);
    if (!assessment) throw new Error('Assessment not found while starting M2 analysis.');

    const datasetArtifact = assessment.artifacts.find((artifact) => artifact.kind === 'dataset');
    if (!datasetArtifact) throw new Error('Upload a CSV dataset before running Data & Model Risk.');

    const dataset = await readArtifact(datasetArtifact);
    const csvContent = dataset.toString('utf8');
    const targetColumn = inferTargetColumn(parseCsvHeader(csvContent), requestedTarget);
    const dataQualityPayload = {
      assessment_id: assessmentId,
      csv_content: csvContent,
      ...(targetColumn ? { target_column: targetColumn } : {}),
      ...(assessment.sensitiveAttributes.length
        ? { sensitive_attributes: assessment.sensitiveAttributes }
        : {}),
    };

    const dataQuality = dataQualityResponseSchema.parse(
      await fetchMlService<unknown>('/m2/data-quality', {
        method: 'POST',
        body: JSON.stringify(dataQualityPayload),
      }),
    );
    assertFindingAssessment(dataQuality.findings, assessmentId);

    const findings = [...dataQuality.findings];
    let fairnessRisk = dataQuality.fairnessRisk ?? 0;
    let groupRateAttribute: string | null = null;
    let groupRates: DataRiskMetrics['groupRates'] = [];
    let fairnessNotice: string | null = null;
    let modelWarning: string | null = null;

    if (!targetColumn) {
      fairnessNotice =
        'No outcome column was detected. Supply targetColumn as the dataset decision or prediction column to run fairness analysis.';
    } else if (dataQuality.detectedSensitiveAttributes.length === 0) {
      fairnessNotice =
        'No sensitive attributes were detected. Add sensitive columns to the dataset or declare them on the AI system.';
    } else {
      const fairness = fairnessResponseSchema.parse(
        await fetchMlService<unknown>('/m2/fairness', {
          method: 'POST',
          body: JSON.stringify({
            assessment_id: assessmentId,
            csv_content: csvContent,
            prediction_column: targetColumn,
            target_column: targetColumn,
            sensitive_attributes: dataQuality.detectedSensitiveAttributes,
          }),
        }),
      );
      assertFindingAssessment(fairness.findings, assessmentId);
      findings.push(...fairness.findings);
      fairnessRisk = fairness.domainRisk;

      groupRateAttribute =
        assessment.sensitiveAttributes.find((attribute) => fairness.metrics[attribute]) ??
        dataQuality.detectedSensitiveAttributes.find((attribute) => fairness.metrics[attribute]) ??
        null;
      const groupMetrics = groupRateAttribute
        ? fairness.metrics[groupRateAttribute].group_metrics
        : {};
      groupRates = Object.entries(groupMetrics).map(([group, metrics]) => ({
        group,
        selectionRate: metrics.selection_rate,
      }));
    }

    const modelArtifact = assessment.artifacts.find((artifact) => artifact.kind === 'model');
    if (modelArtifact && targetColumn) {
      try {
        const model = await readArtifact(modelArtifact);
        const formData = new FormData();
        formData.append(
          'file',
          new Blob([new Uint8Array(dataset)], { type: 'text/csv' }),
          datasetArtifact.filename,
        );
        formData.append(
          'model_file',
          new Blob([new Uint8Array(model)], { type: modelArtifact.mime }),
          modelArtifact.filename,
        );
        formData.append('assessment_id', assessmentId);
        formData.append('target_column', targetColumn);

        const modelResult = modelResponseSchema.parse(
          await fetchMlService<unknown>('/m2/model-performance', {
            method: 'POST',
            body: formData,
          }),
        );
        assertFindingAssessment(modelResult.findings, assessmentId);
        findings.push(...modelResult.findings);
      } catch (error) {
        modelWarning =
          error instanceof MlServiceError && error.status === 403
            ? 'Model performance checks were skipped because ALLOW_MODEL_LOAD is disabled. Only enable it for trusted model artifacts.'
            : `Model performance checks were skipped: ${errorForUser(error)}`;
      }
    }

    const classDistribution = targetColumn
      ? countCsvColumn(csvContent, parseCsvHeader(csvContent), targetColumn)
      : [];
    if (classDistribution.length === 0) {
      classDistribution.push(...extractClassDistribution(findings));
    }

    const highestSelectionRate = Math.max(0, ...groupRates.map((rate) => rate.selectionRate));
    const metrics = metricsSchema.parse({
      dataQualityRisk: dataQuality.domainRisk,
      fairnessRisk,
      totalRows: dataQuality.summary.totalRows,
      totalColumns: dataQuality.summary.totalColumns,
      targetColumn,
      groupRateAttribute,
      groupRates,
      selectionRateThreshold: groupRates.length ? highestSelectionRate * 0.8 : null,
      missingValues: extractMissingValues(dataQuality.findings),
      classDistribution,
      fairnessNotice,
      modelWarning,
    });

    const now = new Date();
    const memoryJob = dbStore.analysisJobs.get(jobId);
    if (memoryJob) {
      for (const [findingId, finding] of dbStore.findings) {
        if (finding.assessmentId === assessmentId && finding.module === 'M2') {
          dbStore.findings.delete(findingId);
        }
      }
      findings.forEach((finding) => dbStore.findings.set(finding.id, finding));
      dbStore.analysisJobs.set(jobId, {
        ...memoryJob,
        status: 'completed',
        targetColumn,
        error: null,
        metrics,
        updatedAt: now.toISOString(),
      });
      const memoryAssessment = dbStore.assessments.get(assessmentId);
      if (memoryAssessment) {
        dbStore.assessments.set(assessmentId, {
          ...memoryAssessment,
          status: 'completed',
          updatedAt: now.toISOString(),
        });
      }
      return;
    }

    await dbStorePrisma().$transaction([
      dbStorePrisma().finding.deleteMany({
        where: { assessmentId, module: 'M2' },
      }),
      ...(findings.length
        ? [
            dbStorePrisma().finding.createMany({
              data: findings.map((finding) => ({
                ...finding,
                evidence: finding.evidence as Prisma.InputJsonValue,
              })),
            }),
          ]
        : []),
      dbStorePrisma().analysisJob.update({
        where: { id: jobId },
        data: {
          status: 'completed',
          targetColumn,
          error: null,
          dataQualityRisk: metrics.dataQualityRisk,
          fairnessRisk: metrics.fairnessRisk,
          metrics: metrics as Prisma.InputJsonValue,
        },
      }),
      dbStorePrisma().assessment.update({
        where: { id: assessmentId },
        data: { status: 'completed' },
      }),
    ]);
  } catch (error) {
    await saveFailedJob(jobId, assessmentId, errorForUser(error));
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
      { error: { message: 'Invalid Data & Model Risk request.', details: parsed.error.flatten() } },
      { status: 400 },
    );
  }

  let assessment: LoadedAssessment | null;
  try {
    assessment = await loadAssessment(assessmentId);
  } catch (error) {
    return NextResponse.json(
      { error: { message: errorForUser(error) } },
      { status: 503 },
    );
  }
  if (!assessment) {
    return NextResponse.json({ error: { message: 'Assessment not found.' } }, { status: 404 });
  }
  if (!assessment.runDataRisk) {
    return NextResponse.json(
      { error: { message: 'Data & Model Risk is not enabled for this assessment.' } },
      { status: 409 },
    );
  }
  if (!assessment.artifacts.some((artifact) => artifact.kind === 'dataset')) {
    return NextResponse.json(
      { error: { message: 'Upload a CSV dataset before running Data & Model Risk.' } },
      { status: 400 },
    );
  }

  const memoryActiveJob = Array.from(dbStore.analysisJobs.values()).find(
    (job) =>
      job.assessmentId === assessmentId && (job.status === 'queued' || job.status === 'running'),
  );
  if (memoryActiveJob) {
    return NextResponse.json(
      { data: { jobId: memoryActiveJob.id, status: memoryActiveJob.status } },
      { status: 202 },
    );
  }

  try {
    const activeJob = await dbStorePrisma().analysisJob.findFirst({
      where: { assessmentId, status: { in: ['queued', 'running'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (activeJob) {
      return NextResponse.json(
        { data: { jobId: activeJob.id, status: activeJob.status } },
        { status: 202 },
      );
    }
  } catch (error) {
    if (!dbStore.assessments.has(assessmentId)) {
      console.error('Unable to check for an active M2 analysis job.', error);
      return NextResponse.json(
        { error: { message: 'Unable to queue analysis. Check the PostgreSQL connection and run Prisma db push.' } },
        { status: 503 },
      );
    }
  }

  const jobId = randomUUID();
  const now = new Date();
  let persisted = false;
  try {
    await dbStorePrisma().$transaction([
      dbStorePrisma().analysisJob.create({
        data: {
          id: jobId,
          assessmentId,
          targetColumn: parsed.data.targetColumn ?? null,
          status: 'queued',
        },
      }),
      dbStorePrisma().assessment.update({
        where: { id: assessmentId },
        data: { status: 'running' },
      }),
    ]);
    persisted = true;
  } catch (error) {
    const memoryAssessment = dbStore.assessments.get(assessmentId);
    if (!memoryAssessment) {
      console.error('Unable to create M2 analysis job.', error);
      return NextResponse.json(
        { error: { message: 'Unable to queue analysis. Check the PostgreSQL connection and run Prisma db push.' } },
        { status: 503 },
      );
    }

    const job: DataRiskJob = {
      id: jobId,
      assessmentId,
      status: 'queued',
      targetColumn: parsed.data.targetColumn ?? null,
      error: null,
      metrics: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    dbStore.analysisJobs.set(jobId, job);
    dbStore.assessments.set(assessmentId, {
      ...memoryAssessment,
      status: 'running',
      updatedAt: now.toISOString(),
    });
  }

  try {
    after(async () => runAnalysis(jobId, assessmentId, parsed.data.targetColumn));
  } catch (error) {
    if (persisted) {
      await saveFailedJob(jobId, assessmentId, 'Unable to schedule the M2 analysis job.');
    } else {
      dbStore.analysisJobs.delete(jobId);
      const memoryAssessment = dbStore.assessments.get(assessmentId);
      if (memoryAssessment) {
        dbStore.assessments.set(assessmentId, {
          ...memoryAssessment,
          status: assessment.status,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    console.error('Unable to schedule M2 analysis after the response.', error);
    return NextResponse.json(
      { error: { message: 'Unable to schedule M2 analysis. Please retry the run.' } },
      { status: 500 },
    );
  }

  return NextResponse.json(
    {
      data: {
        jobId,
        status: 'queued',
        statusUrl: `/api/assessments/${assessmentId}/run/data-risk?jobId=${jobId}`,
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

  const jobId = request.nextUrl.searchParams.get('jobId');

  try {
    const job = await dbStorePrisma().analysisJob.findFirst({
      where: { assessmentId, ...(jobId ? { id: jobId } : {}) },
      orderBy: { createdAt: 'desc' },
    });

    if (job) {
      const findings = await dbStorePrisma().finding.findMany({
        where: { assessmentId, module: 'M2' },
        orderBy: [{ severity: 'desc' }, { checkId: 'asc' }],
      });
      return NextResponse.json({ data: { job: normalizeJob(job), findings } });
    }
  } catch (error) {
    const memoryJob = jobId
      ? dbStore.analysisJobs.get(jobId)
      : Array.from(dbStore.analysisJobs.values())
          .filter((job) => job.assessmentId === assessmentId)
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];

    if (memoryJob && memoryJob.assessmentId !== assessmentId) {
      return notFoundResponse('Assessment');
    }

    if (memoryJob) {
      const findings = Array.from(dbStore.findings.values()).filter(
        (finding) => finding.assessmentId === assessmentId && finding.module === 'M2',
      );
      return NextResponse.json({ data: { job: memoryJob, findings } });
    }

    if (dbStore.assessments.has(assessmentId)) {
      return NextResponse.json({ data: null });
    }

    console.error('Unable to retrieve M2 analysis job.', error);
    return NextResponse.json(
      { error: { message: 'Unable to retrieve analysis results. Check the database connection.' } },
      { status: 503 },
    );
  }

  const memoryJob = jobId
    ? dbStore.analysisJobs.get(jobId)
    : Array.from(dbStore.analysisJobs.values())
        .filter((job) => job.assessmentId === assessmentId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  if (memoryJob && memoryJob.assessmentId !== assessmentId) {
    return notFoundResponse('Assessment');
  }
  if (!memoryJob) {
    return NextResponse.json({ data: null });
  }

  const findings = Array.from(dbStore.findings.values()).filter(
    (finding) => finding.assessmentId === assessmentId && finding.module === 'M2',
  );
  return NextResponse.json({ data: { job: memoryJob, findings } });
}
