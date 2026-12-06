import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getDemoUser, demoAssessmentAccess } from '@/lib/demoWorkspace';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();
  const { id: assessmentId } = await params;
  const accessError = await demoAssessmentAccess(user.id, assessmentId);
  if (accessError) return accessError;

  try {
    const controlAssessments = await prisma.controlAssessment.findMany({
      where: { assessmentId },
      include: {
        control: true,
        evidenceNotes: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return NextResponse.json({ data: controlAssessments });
  } catch (error) {
    console.error('Unable to list governance control assessments.', error);
    return NextResponse.json(
      { error: { message: 'Unable to list control assessments. Check the database connection.' } },
      { status: 503 },
    );
  }
}
