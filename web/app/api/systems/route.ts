import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { AiSystem, Assessment, Artifact } from '@/lib/types/system';
import { suggestRiskTier } from '@/lib/riskHelper';
import { getStorageProvider } from '@/lib/storage';
import {
  artifactUploadSchema,
  artifactKindEnum,
  maskLlmConfig,
  modelTypeEnum,
  riskTierEnum,
  sanitizeFilename,
} from '@/lib/m1-validation';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  getDemoUser,
  demoSystemWhere,
} from '@/lib/demoWorkspace';

const createSystemApiSchema = z.object({
  name: z.string().min(3).max(100),
  description: z.string().optional(),
  purpose: z.string().min(10),
  intendedUse: z.string().min(10),
  modelType: modelTypeEnum,
  domainContext: z.string().min(2),
  sensitiveAttributes: z.array(z.string()).default([]),
  riskTier: riskTierEnum.optional(),
  owner: z.string().min(2),
  llmConfig: z
    .object({
      endpointUrl: z.string().url(),
      authHeaderName: z.string().optional(),
      authHeaderValue: z.string().optional(),
      systemPrompt: z.string().min(10),
      description: z.string().optional(),
    })
    .optional(),
  assessmentScope: z
    .object({
      runDataRisk: z.boolean().default(true),
      runSecurity: z.boolean().default(true),
      runGovernance: z.boolean().default(true),
    })
    .optional(),
  artifacts: z
    .array(
      z.object({
        kind: artifactKindEnum,
        filename: z.string(),
        mime: z.string(),
        size: z.number(),
        storageKey: z.string().optional(),
      })
    )
    .optional(),
}).strict();

function getStorage() {
  return getStorageProvider();
}

function sanitizeSystem<
  T extends { llmConfig?: unknown; createdByUserId?: string | null },
>(system: T) {
  const { createdByUserId: _createdByUserId, ...publicSystem } = system;
  void _createdByUserId;
  return {
    ...publicSystem,
    llmConfig: system.llmConfig ? maskLlmConfig(system.llmConfig) : undefined,
  };
}

export async function GET(request: NextRequest) {
  const user = await getDemoUser();

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.toLowerCase().trim() || '';
    const riskTier = searchParams.get('riskTier') || '';
    const modelType = searchParams.get('modelType') || '';

    // Attempt Prisma first
    try {
      const dbSystems = await prisma.aiSystem.findMany({
        where: demoSystemWhere(user.id),
        include: {
          assessments: {
            include: { artifacts: true, findings: true, scores: true },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      let list = dbSystems;
      if (search) {
        list = list.filter(
          (s) =>
            s.name.toLowerCase().includes(search) ||
            s.description?.toLowerCase().includes(search) ||
            s.domainContext.toLowerCase().includes(search) ||
            s.owner.toLowerCase().includes(search)
        );
      }
      if (riskTier && riskTier !== 'all') {
        list = list.filter((s) => s.riskTier === riskTier);
      }
      if (modelType && modelType !== 'all') {
        list = list.filter((s) => s.modelType === modelType);
      }
      return NextResponse.json({ data: list.map(sanitizeSystem) });
    } catch {
      console.warn('PostgreSQL unavailable; using the in-memory demo store for systems.');
    }

    let list = Array.from(dbStore.systems.values())
      .map((system) => ({
      ...system,
      assessments: Array.from(dbStore.assessments.values())
        .filter((assessment) => assessment.systemId === system.id)
        .map((assessment) => ({
          ...assessment,
          findings: Array.from(dbStore.findings.values()).filter(
            (finding) => finding.assessmentId === assessment.id,
          ),
        })),
      }));
    if (search) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(search) ||
          s.description?.toLowerCase().includes(search) ||
          s.domainContext.toLowerCase().includes(search) ||
          s.owner.toLowerCase().includes(search)
      );
    }
    if (riskTier && riskTier !== 'all') {
      list = list.filter((s) => s.riskTier === riskTier);
    }
    if (modelType && modelType !== 'all') {
      list = list.filter((s) => s.modelType === modelType);
    }
    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    return NextResponse.json({
      data: list.map(sanitizeSystem),
    });
  } catch (error) {
    console.error('Error fetching systems:', error);
    return NextResponse.json(
      { error: 'Failed to retrieve AI systems' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const user = await getDemoUser();

  const uploadedStorageKeys: string[] = [];
  try {
    const contentType = request.headers.get('content-type') || '';
    let body: unknown;
    let files: File[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const payload = formData.get('payload');
      if (typeof payload !== 'string') {
        return NextResponse.json({ error: 'A JSON payload is required' }, { status: 400 });
      }
      try {
        body = JSON.parse(payload);
      } catch {
        return NextResponse.json({ error: 'The JSON payload is invalid' }, { status: 400 });
      }
      files = formData.getAll('artifactFiles').filter(
        (file): file is File =>
          typeof file !== 'string' &&
          typeof file.name === 'string' &&
          typeof file.arrayBuffer === 'function',
      );
    } else {
      try {
        body = await request.json();
      } catch {
        return NextResponse.json({ error: 'The JSON payload is invalid' }, { status: 400 });
      }
    }

    const parsed = createSystemApiSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Validation failed',
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (
      ['tabular_classifier', 'tabular_regressor'].includes(data.modelType) &&
      !data.artifacts?.some((artifact) => artifact.kind === 'dataset')
    ) {
      return NextResponse.json(
        { error: 'A dataset CSV is required for tabular risk analysis.' },
        { status: 400 },
      );
    }
    if (files.length !== (data.artifacts?.length ?? 0)) {
      return NextResponse.json(
        { error: 'Upload the file bytes for every artifact; metadata-only uploads are not accepted.' },
        { status: 400 },
      );
    }

    const uploads: { file: File; kind: Artifact['kind']; mime: string; filename: string }[] = [];
    for (const [index, rawFile] of files.entries()) {
      const metadata = data.artifacts?.[index];
      if (!metadata || metadata.filename !== rawFile.name || metadata.size !== rawFile.size) {
        return NextResponse.json(
          { error: 'Artifact metadata does not match the uploaded file.' },
          { status: 400 },
        );
      }

      const fileType = rawFile.type || metadata.mime || 'application/octet-stream';
      const validatedFile = artifactUploadSchema.safeParse({
        kind: metadata.kind,
        file: { name: rawFile.name, size: rawFile.size, type: fileType },
      });
      if (!validatedFile.success) {
        return NextResponse.json(
          { error: validatedFile.error.issues.map((issue) => issue.message).join(' ') },
          { status: 400 },
        );
      }

      const filename = sanitizeFilename(rawFile.name);
      uploads.push({ file: rawFile, kind: metadata.kind, mime: fileType, filename });
    }

    const storage = getStorage();
    const artifacts: Artifact[] = [];
    for (const upload of uploads) {
      const { file, kind, mime, filename } = upload;
      const storageKey = await storage.uploadFile(Buffer.from(await file.arrayBuffer()), filename);
      uploadedStorageKeys.push(storageKey);
      artifacts.push({
        id: randomUUID(),
        assessmentId: '',
        kind,
        filename,
        mime,
        size: file.size,
        storageKey,
        uploadedAt: new Date().toISOString(),
      });
    }

    const systemId = randomUUID();
    const now = new Date().toISOString();

    const suggestion = suggestRiskTier(data.domainContext, data.modelType);
    const riskTier = data.riskTier || suggestion.suggestedTier;
    const llmConfig: Prisma.InputJsonObject | undefined = data.llmConfig
      ? {
          endpointUrl: data.llmConfig.endpointUrl,
          systemPrompt: data.llmConfig.systemPrompt,
          ...(data.llmConfig.authHeaderName !== undefined && {
            authHeaderName: data.llmConfig.authHeaderName,
          }),
          ...(data.llmConfig.authHeaderValue !== undefined && {
            authHeaderValue: data.llmConfig.authHeaderValue,
          }),
          ...(data.llmConfig.description !== undefined && {
            description: data.llmConfig.description,
          }),
        }
      : undefined;

    const assessmentId = randomUUID();
    const assessmentStatus = artifacts.length > 0 || data.llmConfig ? 'intake_complete' : 'draft';

    // Attempt Prisma persistence
    try {
      const createdDbSystem = await prisma.aiSystem.create({
        data: {
          id: systemId,
          createdByUserId: user.id,
          name: data.name,
          description: data.description || '',
          purpose: data.purpose,
          intendedUse: data.intendedUse,
          modelType: data.modelType,
          domainContext: data.domainContext,
          sensitiveAttributes: data.sensitiveAttributes,
          riskTier,
          owner: data.owner,
          llmConfig,
          ...(data.assessmentScope && {
            assessments: {
              create: {
                id: assessmentId,
                status: assessmentStatus,
                runDataRisk: data.assessmentScope.runDataRisk,
                runSecurity: data.assessmentScope.runSecurity,
                runGovernance: data.assessmentScope.runGovernance,
                artifacts: {
                  create: artifacts.map((artifact) => ({
                    id: artifact.id,
                    kind: artifact.kind,
                    filename: artifact.filename,
                    mime: artifact.mime,
                    size: artifact.size,
                    storageKey: artifact.storageKey,
                  })),
                },
              },
            },
          }),
        },
        include: { assessments: { include: { artifacts: true } } },
      });
      return NextResponse.json(
        { data: sanitizeSystem(createdDbSystem) },
        { status: 201 }
      );
    } catch (error) {
      console.warn('Prisma system creation unavailable; using the in-memory demo store.', error);
    }

    const newSystem: AiSystem = {
      id: systemId,
      createdByUserId: user.id,
      name: data.name,
      description: data.description,
      purpose: data.purpose,
      intendedUse: data.intendedUse,
      modelType: data.modelType,
      domainContext: data.domainContext,
      sensitiveAttributes: data.sensitiveAttributes,
      riskTier,
      suggestedRiskTier: suggestion.suggestedTier,
      riskRationale: suggestion.rationale,
      owner: data.owner,
      llmConfig: data.llmConfig,
      createdAt: now,
      updatedAt: now,
      assessments: [],
      artifacts: [],
    };

    if (data.assessmentScope) {
      const assessmentArtifacts = artifacts.map((artifact) => ({
        ...artifact,
        assessmentId,
      }));

      const initialAssessment: Assessment = {
        id: assessmentId,
        systemId,
        status: assessmentStatus,
        runDataRisk: data.assessmentScope.runDataRisk,
        runSecurity: data.assessmentScope.runSecurity,
        runGovernance: data.assessmentScope.runGovernance,
        createdAt: now,
        updatedAt: now,
        artifacts: assessmentArtifacts,
      };

      dbStore.assessments.set(assessmentId, initialAssessment);
      newSystem.assessments = [initialAssessment];
      newSystem.artifacts = assessmentArtifacts;
      assessmentArtifacts.forEach((artifact) => dbStore.artifacts.set(artifact.id, artifact));
    }

    dbStore.systems.set(systemId, newSystem);

    return NextResponse.json(
      { data: sanitizeSystem(newSystem) },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error creating AI system:', error);
    if (uploadedStorageKeys.length > 0) {
      const storage = getStorage();
      await Promise.all(uploadedStorageKeys.map((storageKey) => storage.deleteFile(storageKey)));
    }
    return NextResponse.json(
      { error: 'Internal server error creating AI system' },
      { status: 500 }
    );
  }
}
