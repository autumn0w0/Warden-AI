import { NextRequest, NextResponse } from 'next/server';
import { dbStore } from '@/lib/store';
import { prisma } from '@/lib/prisma';
import { getStorageProvider } from '@/lib/storage';
import {
  getDemoUser,
  isMemoryArtifactInDemoWorkspace,
  isMemoryAssessmentInDemoWorkspace,
  demoArtifactWhere,
  demoAssessmentAccess,
} from '@/lib/demoWorkspace';

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; artifactId: string }> }
) {
  const user = await getDemoUser();

  try {
    const { id: assessmentId, artifactId } = await params;
    const accessError = await demoAssessmentAccess(user.id, assessmentId);
    if (accessError) return accessError;

    const databaseArtifact = await prisma.artifact.findFirst({
      where: demoArtifactWhere(user.id, artifactId, assessmentId),
    });
    if (databaseArtifact) {
      await getStorageProvider().deleteFile(databaseArtifact.storageKey);
      const deleted = await prisma.artifact.deleteMany({
        where: demoArtifactWhere(user.id, artifactId, assessmentId),
      });
      if (deleted.count === 0) {
        return NextResponse.json({ error: 'Artifact not found' }, { status: 404 });
      }
      return NextResponse.json({ data: { success: true, message: 'Artifact deleted' } });
    }

    const assessment = dbStore.assessments.get(assessmentId);
    if (!assessment || !isMemoryAssessmentInDemoWorkspace(user.id, assessmentId)) {
      return NextResponse.json({ error: 'Assessment not found' }, { status: 404 });
    }

    const artifact = dbStore.artifacts.get(artifactId);
    if (!artifact || artifact.assessmentId !== assessmentId || !isMemoryArtifactInDemoWorkspace(user.id, artifactId, assessmentId)) {
      return NextResponse.json({ error: 'Artifact not found' }, { status: 404 });
    }

    // Attempt to delete physical file if on disk
    if (artifact.storageKey && !artifact.storageKey.startsWith('mock/')) {
      try {
        await getStorageProvider().deleteFile(artifact.storageKey);
      } catch (err) {
        console.warn('Could not delete physical file:', err);
      }
    }

    dbStore.artifacts.delete(artifactId);
    assessment.artifacts = (assessment.artifacts || []).filter((a) => a.id !== artifactId);
    assessment.updatedAt = new Date().toISOString();
    dbStore.assessments.set(assessmentId, assessment);

    return NextResponse.json({ data: { success: true, message: 'Artifact deleted' } });
  } catch (error) {
    console.error('Error deleting artifact:', error);
    return NextResponse.json({ error: 'Failed to delete artifact' }, { status: 500 });
  }
}
