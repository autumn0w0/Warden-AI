import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getDemoUser, demoAssessmentAccess } from '@/lib/demoWorkspace';

const evidenceSchema = z.object({
  note: z.string().trim().min(1).max(4000),
  author: z.string().trim().max(120).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; controlAssessmentId: string }> },
) {
  const user = await getDemoUser();
  const { id: assessmentId, controlAssessmentId } = await params;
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
  const parsed = evidenceSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { message: 'Invalid evidence note.', details: parsed.error.flatten().fieldErrors } },
      { status: 400 },
    );
  }

  try {
    const controlAssessment = await prisma.controlAssessment.findFirst({
      where: { id: controlAssessmentId, assessmentId },
      select: { id: true },
    });
    if (!controlAssessment) {
      return NextResponse.json(
        { error: { message: 'Control assessment not found.' } },
        { status: 404 },
      );
    }

    const evidenceNote = await prisma.controlEvidenceNote.create({
      data: {
        controlAssessmentId,
        note: parsed.data.note,
        author: parsed.data.author || user.id,
      },
    });
    return NextResponse.json({ data: evidenceNote }, { status: 201 });
  } catch (error) {
    console.error('Unable to add governance evidence note.', error);
    return NextResponse.json(
      { error: { message: 'Unable to save evidence note.' } },
      { status: 503 },
    );
  }
}
