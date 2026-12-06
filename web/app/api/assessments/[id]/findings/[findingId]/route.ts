import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getDemoUser, demoAssessmentAccess } from '@/lib/demoWorkspace';
import {
  computeScoreFromDb,
  persistScoreSnapshot,
  type PersistedScoreSnapshot,
} from '@/lib/scoring/service';

const updateFindingStatusSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'accepted_risk']),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; findingId: string }> },
) {
  const user = await getDemoUser();
  const { id: assessmentId, findingId } = await params;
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
  const parsed = updateFindingStatusSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { message: 'Invalid finding status.', details: parsed.error.flatten().fieldErrors } },
      { status: 400 },
    );
  }

  try {
    const existing = await prisma.finding.findFirst({
      where: { id: findingId, assessmentId },
    });
    if (!existing) {
      return NextResponse.json({ error: { message: 'Finding not found.' } }, { status: 404 });
    }

    if (existing.status === parsed.data.status) {
      return NextResponse.json({ data: existing, score: null });
    }

    const canScoreTransactionally =
      typeof prisma.$transaction === 'function' &&
      Boolean((prisma as unknown as { scoreSnapshot?: { create?: unknown } }).scoreSnapshot?.create);

    if (!canScoreTransactionally) {
      const updated = await prisma.finding.update({
        where: { id: findingId },
        data: { status: parsed.data.status },
      });
      return NextResponse.json({ data: updated });
    }

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.finding.update({
        where: { id: findingId },
        data: { status: parsed.data.status },
      });
      const computed = await computeScoreFromDb(tx, assessmentId);
      let snapshot: PersistedScoreSnapshot | null = null;
      if (computed) {
        snapshot = await persistScoreSnapshot(tx, computed);
      }
      return { updated, snapshot };
    });

    return NextResponse.json({ data: result.updated, score: result.snapshot });
  } catch (error) {
    console.error('Unable to update finding status.', error);
    return NextResponse.json(
      { error: { message: 'Unable to update finding status.' } },
      { status: 503 },
    );
  }
}
