import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { maskLlmConfig } from '@/lib/m1-validation';
import { getSuggestedRiskTier } from '@/lib/risk-tier';
import { z } from 'zod';
import {
  getDemoUser,
  notFoundResponse,
  demoSystemAccess,
  demoSystemWhere,
} from '@/lib/demoWorkspace';
import { modelTypeEnum, riskTierEnum } from '@/lib/m1-validation';

const updateSystemSchema = z.object({
  name: z.string().min(3).max(100).optional(),
  description: z.string().nullable().optional(),
  purpose: z.string().min(10).optional(),
  intendedUse: z.string().min(10).optional(),
  modelType: modelTypeEnum.optional(),
  domainContext: z.string().min(2).optional(),
  sensitiveAttributes: z.array(z.string()).optional(),
  riskTier: riskTierEnum.nullable().optional(),
  owner: z.string().min(2).optional(),
  llmConfig: z.record(z.string(), z.json()).nullable().optional(),
}).strict();

function serializeSystem<
  T extends { llmConfig?: unknown; createdByUserId?: string | null },
>(system: T) {
  const { createdByUserId: _createdByUserId, ...publicSystem } = system;
  void _createdByUserId;
  return {
    ...publicSystem,
    llmConfig: system.llmConfig ? maskLlmConfig(system.llmConfig) : undefined,
  };
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoSystemAccess(user.id, id);
    if (accessError) return accessError;

    try {
      const system = await prisma.aiSystem.findUnique({
        where: { id },
        include: {
          assessments: {
            include: {
              artifacts: true,
              findings: true,
              scores: { orderBy: { createdAt: 'desc' } },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      });
      if (!system) return notFoundResponse('System');
      return NextResponse.json({ data: serializeSystem(system) });
    } catch (error) {
      console.warn('PostgreSQL unavailable; checking the shared in-memory demo store.', error);
    }

    const memorySystem = dbStore.systems.get(id);
    if (!memorySystem) {
      return notFoundResponse('System');
    }
    const assessments = Array.from(dbStore.assessments.values())
      .filter((assessment) => assessment.systemId === id)
      .map((assessment) => ({
        ...assessment,
        findings: Array.from(dbStore.findings.values()).filter(
          (finding) => finding.assessmentId === assessment.id,
        ),
      }));
    return NextResponse.json({
      data: serializeSystem({
        ...memorySystem,
        assessments,
        artifacts: assessments.flatMap((assessment) => assessment.artifacts ?? []),
      }),
    });
  } catch (error) {
    console.error('Unable to retrieve AI system from the demo workspace.', error);
    return NextResponse.json(
      { error: { message: 'Unable to retrieve AI system.' } },
      { status: 503 },
    );
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoSystemAccess(user.id, id);
    if (accessError) return accessError;

    const parsedBody = updateSystemSchema.safeParse(await request.json());
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: { message: 'Invalid system update.', details: parsedBody.error.flatten().fieldErrors } },
        { status: 400 },
      );
    }
    const body = parsedBody.data;
    const { llmConfig, ...systemFields } = body;

    const existing = await prisma.aiSystem.findFirst({
      where: demoSystemWhere(user.id, id),
    });
    if (!existing) return notFoundResponse('System');

    const nextRiskTier =
      body.riskTier ??
      (body.domainContext || body.modelType
        ? getSuggestedRiskTier({
            domainContext: body.domainContext ?? existing.domainContext,
            modelType: body.modelType ?? existing.modelType,
          })
        : existing.riskTier);

    const updated = await prisma.aiSystem.update({
      where: { id },
      data: {
        ...systemFields,
        ...(llmConfig === undefined
          ? {}
          : { llmConfig: llmConfig === null ? Prisma.DbNull : llmConfig }),
        riskTier: nextRiskTier,
      },
    });
    return NextResponse.json({ data: serializeSystem(updated) });
  } catch (error) {
    console.error('Unable to update AI system in the demo workspace.', error);
    return NextResponse.json(
      { error: { message: 'Unable to update AI system.' } },
      { status: 503 },
    );
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoSystemAccess(user.id, id);
    if (accessError) return accessError;

    const deleted = await prisma.aiSystem.deleteMany({
      where: demoSystemWhere(user.id, id),
    });
    if (deleted.count === 0) return notFoundResponse('System');
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Unable to delete AI system from the demo workspace.', error);
    return NextResponse.json(
      { error: { message: 'Unable to delete AI system.' } },
      { status: 503 },
    );
  }
}
