import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import {
  getDemoUser,
  isMemoryAssessmentInDemoWorkspace,
  demoAssessmentWhere,
} from '@/lib/demoWorkspace';

export async function GET() {
  const user = await getDemoUser();

  try {
    const assessments = await prisma.assessment.findMany({
      where: { ...demoAssessmentWhere(user.id), status: 'completed' },
      include: {
        aiSystem: { select: { name: true, domainContext: true } },
        findings: true,
        scores: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return NextResponse.json({
      data: assessments.map((assessment) => ({
        id: assessment.id,
        systemId: assessment.aiSystemId,
        systemName: assessment.aiSystem.name,
        domain: assessment.aiSystem.domainContext,
        status: assessment.status,
        riskScore: assessment.scores[0]?.overall ?? null,
        findingCount: assessment.findings.length,
        generatedAt: assessment.updatedAt,
      })),
    });
  } catch (error) {
    console.warn('Unable to load reports from PostgreSQL; checking shared local records.', error);
  }

  const data = Array.from(dbStore.assessments.values())
    .filter(
      (assessment) =>
        assessment.status === 'completed' && isMemoryAssessmentInDemoWorkspace(user.id, assessment.id),
    )
    .map((assessment) => {
      const system = dbStore.systems.get(assessment.systemId);
      return {
        id: assessment.id,
        systemId: assessment.systemId,
        systemName: system?.name ?? 'Unknown system',
        domain: system?.domainContext ?? 'Unknown domain',
        status: assessment.status,
        riskScore: assessment.overallScore ?? null,
        findingCount: Array.from(dbStore.findings.values()).filter(
          (finding) => finding.assessmentId === assessment.id,
        ).length,
        generatedAt: assessment.updatedAt,
      };
    })
    .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));

  return NextResponse.json({ data });
}
