import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getStorageProvider, getStorageRoot, isCloudStorageEnabled } from '@/lib/storage';
import { LLMClient } from '@/lib/llm';
import { buildControlAssessmentPlans, calculateGovernanceRisk } from '@/lib/mapping/engine';
import { analyzeGovernanceDocumentation } from '@/lib/mapping/documentation';
import type { Finding } from '@/lib/types/finding';
import { getDemoUser, demoAssessmentAccess } from '@/lib/demoWorkspace';

const requestSchema = z.object({
  summarizeWithLlm: z.boolean().optional().default(false),
});

const findingSchema = z.object({
  id: z.string().min(1),
  assessmentId: z.string().min(1),
  module: z.enum(['M2', 'M3', 'M4']),
  domain: z.enum(['data_quality', 'fairness', 'security', 'explainability', 'governance']),
  checkId: z.string().min(1),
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

const supportedDocumentationExtensions = new Set(['.md', '.txt']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toInputJson(value: unknown): Prisma.InputJsonValue | null {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => toInputJson(item));
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, toInputJson(item)]),
    ) as Prisma.InputJsonObject;
  }
  throw new Error('Finding evidence contains a value that cannot be persisted as JSON.');
}

async function loadDocumentation(artifacts: Array<{
  filename: string;
  mime: string;
  storageKey: string;
}>) {
  const documents: Array<{ filename: string; text: string }> = [];
  const unsupportedDocuments: string[] = [];
  const storageRoot = `${path.resolve(getStorageRoot())}${path.sep}`;

  for (const artifact of artifacts) {
    const extension = path.extname(artifact.filename).toLowerCase();
    if (!supportedDocumentationExtensions.has(extension)) {
      unsupportedDocuments.push(artifact.filename);
      continue;
    }

    if (isCloudStorageEnabled()) {
      const contents = await getStorageProvider().getFile(artifact.storageKey);
      documents.push({ filename: artifact.filename, text: contents.toString('utf8') });
      continue;
    }

    const resolvedStorageKey = path.resolve(artifact.storageKey);
    if (!resolvedStorageKey.startsWith(storageRoot)) {
      throw new Error(`Documentation artifact "${artifact.filename}" is outside configured storage.`);
    }

    const contents = await getStorageProvider().getFile(resolvedStorageKey);
    documents.push({ filename: artifact.filename, text: contents.toString('utf8') });
  }

  return { documents, unsupportedDocuments };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();
  const { id: assessmentId } = await params;
  const accessError = await demoAssessmentAccess(user.id, assessmentId);
  if (accessError) return accessError;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: 'Request body must be valid JSON.' } },
      { status: 400 },
    );
  }
  const parsedBody = requestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: { message: 'Invalid governance run options.' } },
      { status: 400 },
    );
  }

  try {
    const assessment = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: {
        aiSystem: { select: { riskTier: true } },
        artifacts: {
          where: { kind: 'documentation' },
          select: { filename: true, mime: true, storageKey: true },
        },
        findings: true,
      },
    });
    if (!assessment) {
      return NextResponse.json({ error: { message: 'Assessment not found.' } }, { status: 404 });
    }
    if (!assessment.runGovernance) {
      return NextResponse.json(
        { error: { message: 'Governance mapping is not enabled for this assessment.' } },
        { status: 409 },
      );
    }

    const controls = await prisma.control.findMany({
      select: { id: true, framework: true, controlId: true, tags: true },
      orderBy: [{ framework: 'asc' }, { controlId: 'asc' }],
    });
    if (controls.length === 0) {
      return NextResponse.json(
        { error: { message: 'No governance controls are seeded. Run the Prisma seed command first.' } },
        { status: 503 },
      );
    }

    const { documents, unsupportedDocuments } = await loadDocumentation(assessment.artifacts);
    const gaps = analyzeGovernanceDocumentation(documents);
    const documentFindings: Finding[] = gaps.map((gap) => ({
      id: randomUUID(),
      assessmentId,
      module: 'M4',
      domain: 'governance',
      checkId: gap.checkId,
      title: gap.title,
      description: gap.description,
      severity: 'medium',
      evidence: {
        metric: 'documentation_section_missing',
        value: 1,
        details: {
          section: gap.section,
          documentsScanned: documents.length,
          unsupportedDocumentCount: unsupportedDocuments.length,
        },
      },
      recommendation: gap.recommendation,
      status: 'open',
    }));

    const existingFindings = z.array(findingSchema).parse(assessment.findings)
      .filter((finding) => !finding.checkId.startsWith('GOV-DOC-'));
    const findings = [...existingFindings, ...documentFindings];
    if (findings.some((finding) => finding.assessmentId !== assessmentId)) {
      throw new Error('Assessment contains a finding linked to another assessment.');
    }

    const plans = buildControlAssessmentPlans({
      findings,
      controls,
      riskTier: assessment.aiSystem.riskTier,
    });
    const existingAssessments = await prisma.controlAssessment.findMany({
      where: { assessmentId },
      select: {
        controlId: true,
        status: true,
        statusOverridden: true,
        remediationPriority: true,
        priorityOverridden: true,
      },
    });
    const existingByControlId = new Map(
      existingAssessments.map((controlAssessment) => [
        controlAssessment.controlId,
        controlAssessment,
      ]),
    );

    let llmSummary: string | null = null;
    if (parsedBody.data.summarizeWithLlm) {
      const llmResponse = await new LLMClient().generateResponse(
        `Summarize these missing AI governance documentation sections for an audit report: ${gaps
          .map((gap) => gap.section)
          .join(', ') || 'none'}. Do not add claims beyond this list.`,
      );
      if (llmResponse.status !== 'success') {
        throw new Error('The configured LLM client could not summarize governance gaps.');
      }
      llmSummary = llmResponse.content;
    }

    await prisma.$transaction(async (transaction) => {
      await transaction.finding.deleteMany({
        where: { assessmentId, module: 'M4', checkId: { startsWith: 'GOV-DOC-' } },
      });
      if (documentFindings.length > 0) {
        await transaction.finding.createMany({
          data: documentFindings.map((finding) => ({
            ...finding,
            evidence: toInputJson(finding.evidence) as Prisma.InputJsonObject,
          })),
        });
      }
      for (const plan of plans.plans) {
        const previous = existingByControlId.get(plan.controlId);
        await transaction.controlAssessment.upsert({
          where: { assessmentId_controlId: { assessmentId, controlId: plan.controlId } },
          create: {
            assessmentId,
            controlId: plan.controlId,
            status: plan.status,
            linkedFindingIds: plan.linkedFindingIds,
            remediationPriority: plan.remediationPriority,
          },
          update: {
            linkedFindingIds: plan.linkedFindingIds,
            ...(previous?.statusOverridden ? {} : { status: plan.status }),
            ...(previous?.priorityOverridden
              ? {}
              : { remediationPriority: plan.remediationPriority }),
          },
        });
      }
    });

    const persistedAssessments = plans.plans.map((plan) => {
      const previous = existingByControlId.get(plan.controlId);
      return {
        status: previous?.statusOverridden ? previous.status : plan.status,
        remediationPriority: previous?.priorityOverridden
          ? previous.remediationPriority
          : plan.remediationPriority,
      };
    });
    const domainRisk = calculateGovernanceRisk(persistedAssessments);

    return NextResponse.json({
      data: {
        assessmentId,
        domainRisk,
        controlsAssessed: plans.plans.length,
        findingsCreated: documentFindings.length,
        unmappedFindings: plans.unmappedFindings,
        documentation: {
          documentsScanned: documents.length,
          unsupportedDocuments,
          missingSections: gaps.map((gap) => gap.section),
          ...(llmSummary ? { llmSummary } : {}),
        },
      },
    });
  } catch (error) {
    console.error('Unable to run governance mapping.', error);
    return NextResponse.json(
      {
        error: {
          message: error instanceof Error ? error.message : 'Unable to run governance mapping.',
        },
      },
      { status: 503 },
    );
  }
}
