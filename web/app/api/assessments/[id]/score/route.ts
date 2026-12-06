import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { demoAssessmentAccess, getDemoUser } from '@/lib/demoWorkspace';
import {
  computeAndPersistMemoryScore,
  computeScoreFromDb,
  getMemoryScoreHistory,
  persistScoreSnapshot,
  serializeScoreSnapshot,
} from '@/lib/scoring/service';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();
  const { id: assessmentId } = await params;
  const accessError = await demoAssessmentAccess(user.id, assessmentId);
  if (accessError) return accessError;

  try {
    const snapshots = await prisma.scoreSnapshot.findMany({
      where: { assessmentId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const history = snapshots.map(serializeScoreSnapshot);
    return NextResponse.json({
      data: {
        latest: history[0] ?? null,
        history,
      },
    });
  } catch (error) {
    console.warn('PostgreSQL unavailable; reading score history from in-memory store.', error);
    const history = getMemoryScoreHistory(assessmentId);
    return NextResponse.json({
      data: {
        latest: history[0] ?? null,
        history,
      },
    });
  }
}

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();
  const { id: assessmentId } = await params;
  const accessError = await demoAssessmentAccess(user.id, assessmentId);
  if (accessError) return accessError;

  try {
    const snapshot = await prisma.$transaction(async (tx) => {
      const score = await computeScoreFromDb(tx, assessmentId);
      if (!score) return null;
      return persistScoreSnapshot(tx, score);
    });

    if (!snapshot) {
      return NextResponse.json({ error: { message: 'Assessment not found.' } }, { status: 404 });
    }

    return NextResponse.json({ data: snapshot }, { status: 201 });
  } catch (error) {
    console.warn('PostgreSQL unavailable or failed; checking in-memory store for score.', error);
    const memorySnapshot = computeAndPersistMemoryScore(assessmentId);
    if (memorySnapshot) {
      return NextResponse.json({ data: memorySnapshot }, { status: 201 });
    }

    return NextResponse.json(
      { error: { message: 'Unable to compute assessment score.' } },
      { status: 503 },
    );
  }
}
