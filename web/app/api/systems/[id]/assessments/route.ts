import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { Assessment } from '@/lib/types/system';
import { assessmentStatusEnum } from '@/lib/m1-validation';
import { z } from 'zod';
import {
  getDemoUser,
  isMemorySystemInDemoWorkspace,
  demoSystemAccess,
  demoSystemWhere,
} from '@/lib/demoWorkspace';

const createAssessmentSchema = z.object({
  runDataRisk: z.boolean().default(true),
  runSecurity: z.boolean().default(true),
  runGovernance: z.boolean().default(true),
  status: assessmentStatusEnum.optional(),
});

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoSystemAccess(user.id, id);
    if (accessError) return accessError;

    try {
      const assessments = await prisma.assessment.findMany({
        where: { aiSystemId: id },
        include: { artifacts: true },
        orderBy: { createdAt: 'desc' },
      });
      if (assessments && assessments.length > 0) {
        return NextResponse.json({ data: assessments });
      }
    } catch {
      // Fallback
    }

    const system = dbStore.systems.get(id);
    if (!system || !isMemorySystemInDemoWorkspace(user.id, id)) {
      return NextResponse.json({ error: 'System not found' }, { status: 404 });
    }

    const assessments = Array.from(dbStore.assessments.values()).filter(
      (a) => a.systemId === id
    );

    return NextResponse.json({ data: assessments });
  } catch {
    return NextResponse.json(
      { error: 'Failed to retrieve assessments' },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoSystemAccess(user.id, id);
    if (accessError) return accessError;

    const body = await request.json();
    const parsed = createAssessmentSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid assessment scope', details: parsed.error.format() },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();

    try {
      const system = await prisma.aiSystem.findFirst({
        where: demoSystemWhere(user.id, id),
      });
      if (system) {
        const created = await prisma.assessment.create({
          data: {
            aiSystemId: id,
            status: parsed.data.status ?? 'draft',
            runDataRisk: parsed.data.runDataRisk,
            runSecurity: parsed.data.runSecurity,
            runGovernance: parsed.data.runGovernance,
          },
        });
        return NextResponse.json({ data: created }, { status: 201 });
      }
    } catch {
      // Fallback
    }

    const system = dbStore.systems.get(id);
    if (!system || !isMemorySystemInDemoWorkspace(user.id, id)) {
      return NextResponse.json({ error: 'System not found' }, { status: 404 });
    }

    const assessmentId = `asmt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newAssessment: Assessment = {
      id: assessmentId,
      systemId: id,
      status: parsed.data.status ?? 'draft',
      runDataRisk: parsed.data.runDataRisk,
      runSecurity: parsed.data.runSecurity,
      runGovernance: parsed.data.runGovernance,
      createdAt: now,
      updatedAt: now,
      artifacts: [],
    };

    dbStore.assessments.set(assessmentId, newAssessment);
    system.assessments = [newAssessment, ...(system.assessments || [])];
    system.updatedAt = now;
    dbStore.systems.set(id, system);

    return NextResponse.json({ data: newAssessment }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Failed to create assessment' },
      { status: 500 }
    );
  }
}
