import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getDemoUser, demoAssessmentAccess } from '@/lib/demoWorkspace';

const updateEvidenceSchema = z.object({
  note: z.string().trim().min(1).max(4000),
});

export async function PATCH(
  request: NextRequest,
  { params }: {
    params: Promise<{
      id: string;
      controlAssessmentId: string;
      evidenceNoteId: string;
    }>;
  },
) {
  const user = await getDemoUser();
  const { id: assessmentId, controlAssessmentId, evidenceNoteId } = await params;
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
  const parsed = updateEvidenceSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { message: 'Invalid evidence note.', details: parsed.error.flatten().fieldErrors } },
      { status: 400 },
    );
  }

  try {
    const existing = await prisma.controlEvidenceNote.findFirst({
      where: {
        id: evidenceNoteId,
        controlAssessmentId,
        controlAssessment: { assessmentId },
      },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: { message: 'Evidence note not found.' } }, { status: 404 });
    }

    const updated = await prisma.controlEvidenceNote.update({
      where: { id: evidenceNoteId },
      data: { note: parsed.data.note },
    });
    return NextResponse.json({ data: updated });
  } catch (error) {
    console.error('Unable to update governance evidence note.', error);
    return NextResponse.json(
      { error: { message: 'Unable to update evidence note.' } },
      { status: 503 },
    );
  }
}
