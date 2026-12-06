import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { demoSystemAccess, getDemoUser } from '@/lib/demoWorkspace';
import { serializeScoreSnapshot } from '@/lib/scoring/service';
import {
  compareAssessments,
  type AssessmentComparisonInput,
} from '@/lib/reporting/compareAssessments';
import type { RiskBand } from '@/lib/scoring/config';

function isValidId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{2,128}$/.test(value);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();
  const { id: systemId } = await params;

  if (!isValidId(systemId)) {
    return NextResponse.json({ error: { message: 'Invalid system ID.' } }, { status: 400 });
  }

  const accessError = await demoSystemAccess(user.id, systemId);
  if (accessError) return accessError;

  const compareBase = request.nextUrl.searchParams.get('compareBase');
  const compareTarget = request.nextUrl.searchParams.get('compareTarget');

  if ((compareBase && !compareTarget) || (!compareBase && compareTarget)) {
    return NextResponse.json(
      { error: { message: 'Both compareBase and compareTarget are required.' } },
      { status: 400 },
    );
  }
  if (
    (compareBase && !isValidId(compareBase)) ||
    (compareTarget && !isValidId(compareTarget))
  ) {
    return NextResponse.json(
      { error: { message: 'Invalid comparison assessment ID.' } },
      { status: 400 },
    );
  }

  let items: AssessmentComparisonInput[] = [];
  let systemName = 'AI System';

  try {
    const system = await prisma.aiSystem.findFirst({
      where: { id: systemId },
      select: {
        name: true,
        assessments: {
          orderBy: { createdAt: 'desc' },
          include: {
            findings: {
              select: {
                id: true,
                checkId: true,
                domain: true,
                title: true,
                severity: true,
                status: true,
              },
            },
            scores: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
            },
          },
        },
      },
    });
    if (!system) {
      return NextResponse.json({ error: { message: 'System not found.' } }, { status: 404 });
    }
    systemName = system.name;
    items = system.assessments.map((assessment) => {
      const latestSnap = assessment.scores[0]
        ? serializeScoreSnapshot(assessment.scores[0])
        : null;
      return {
        id: assessment.id,
        aiSystemId: systemId,
        createdAt: new Date(assessment.createdAt).toISOString(),
        status: assessment.status,
        overallScore: latestSnap?.overall ?? null,
        band: latestSnap?.band ?? ('not_assessed' as RiskBand),
        findings: assessment.findings,
      };
    });
  } catch (error) {
    console.warn('PostgreSQL unavailable; loading assessment history from dbStore.', error);
    const memSystem = dbStore.systems.get(systemId);
    if (!memSystem) {
      return NextResponse.json({ error: { message: 'System not found.' } }, { status: 404 });
    }
    systemName = memSystem.name;
    items = Array.from(dbStore.assessments.values())
      .filter((assessment) => assessment.systemId === systemId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((assessment) => {
        const snapshots = dbStore.scoreSnapshots.get(assessment.id) ?? [];
        const latestSnap = snapshots[0] ?? null;
        const findings = Array.from(dbStore.findings.values()).filter(
          (f) => f.assessmentId === assessment.id,
        );
        return {
          id: assessment.id,
          aiSystemId: systemId,
          createdAt: assessment.createdAt,
          status: assessment.status,
          overallScore: latestSnap?.overall ?? assessment.overallScore ?? null,
          band: latestSnap?.band ?? ('not_assessed' as RiskBand),
          findings,
        };
      });
  }

  const history = items.map((item, index) => {
    const prior = items[index + 1];
    const scoreDelta =
      item.overallScore !== null && prior && prior.overallScore !== null
        ? item.overallScore - prior.overallScore
        : null;

    return {
      id: item.id,
      createdAt: item.createdAt,
      status: item.status,
      overallScore: item.overallScore,
      band: item.band,
      findingCount: item.findings.length,
      openFindingCount: item.findings.filter((f) => f.status !== 'resolved').length,
      scoreDelta,
    };
  });

  let comparison = null;
  if (compareBase && compareTarget) {
    const baseItem = items.find((item) => item.id === compareBase);
    const targetItem = items.find((item) => item.id === compareTarget);
    if (!baseItem || !targetItem) {
      return NextResponse.json(
        { error: { message: 'One or both comparison assessments were not found for this system.' } },
        { status: 404 },
      );
    }
    comparison = compareAssessments(baseItem, targetItem);
  }

  return NextResponse.json({
    data: {
      systemId,
      systemName,
      history,
      comparison,
    },
  });
}
