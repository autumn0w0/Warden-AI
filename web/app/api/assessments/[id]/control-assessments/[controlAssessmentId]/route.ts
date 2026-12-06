import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getDemoUser, demoAssessmentAccess } from '@/lib/demoWorkspace';

const updateSchema = z
  .object({
    status: z
      .enum(['not_assessed', 'compliant', 'partially_compliant', 'non_compliant', 'not_applicable'])
      .optional(),
    owner: z.string().trim().max(120).nullable().optional(),
    dueDate: z.iso.datetime().nullable().optional(),
    remediationPriority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
    comment: z.string().trim().max(4000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be updated.')
  .refine(
    (value) => !value.comment || value.status !== undefined,
    'A status comment must be provided with a status update.',
  );

export async function PATCH(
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
  const parsed = updateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { message: 'Invalid control assessment update.', details: parsed.error.flatten().fieldErrors } },
      { status: 400 },
    );
  }

  try {
    const existing = await prisma.controlAssessment.findFirst({
      where: { id: controlAssessmentId, assessmentId },
      select: { id: true, status: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: { message: 'Control assessment not found.' } },
        { status: 404 },
      );
    }

    const { status, remediationPriority, dueDate, comment, ...rest } = parsed.data;
    const updateData = {
      ...rest,
      ...(status ? { status, statusOverridden: true } : {}),
      ...(remediationPriority ? { remediationPriority, priorityOverridden: true } : {}),
      ...(dueDate !== undefined ? { dueDate: dueDate ? new Date(dueDate) : null } : {}),
    };
    const include = { control: true, evidenceNotes: { orderBy: { createdAt: 'asc' as const } } };
    const updated = comment
      ? await prisma.$transaction(async (transaction) => {
          const record = await transaction.controlAssessment.update({
            where: { id: controlAssessmentId },
            data: updateData,
            include,
          });
          await transaction.controlEvidenceNote.create({
            data: {
              controlAssessmentId,
              note: status
                ? `Status changed from ${existing.status} to ${status}: ${comment}`
                : comment,
              author: user.id,
            },
          });
          return record;
        })
      : await prisma.controlAssessment.update({
          where: { id: controlAssessmentId },
          data: updateData,
          include,
        });
    return NextResponse.json({ data: updated });
  } catch (error) {
    console.error('Unable to update governance control assessment.', error);
    return NextResponse.json(
      { error: { message: 'Unable to update control assessment.' } },
      { status: 503 },
    );
  }
}
