import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { Artifact } from '@/lib/types/system';
import { getStorageProvider } from '@/lib/storage';
import { artifactUploadSchema, sanitizeFilename } from '@/lib/m1-validation';
import {
  getDemoUser,
  isMemoryAssessmentInDemoWorkspace,
  demoAssessmentAccess,
} from '@/lib/demoWorkspace';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoAssessmentAccess(user.id, id);
    if (accessError) return accessError;

    try {
      const artifacts = await prisma.artifact.findMany({
        where: { assessmentId: id },
        orderBy: { uploadedAt: 'desc' },
      });
      if (artifacts && artifacts.length > 0) {
        return NextResponse.json({ data: artifacts });
      }
    } catch {
      // Fallback
    }

    const assessment = dbStore.assessments.get(id);
    if (!assessment || !isMemoryAssessmentInDemoWorkspace(user.id, id)) {
      return NextResponse.json({ error: 'Assessment not found' }, { status: 404 });
    }

    const artifacts = Array.from(dbStore.artifacts.values()).filter(
      (a) => a.assessmentId === id
    );

    return NextResponse.json({ data: artifacts });
  } catch (error) {
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : 'Unable to list artifacts' } },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();

  try {
    const { id: assessmentId } = await params;
    const accessError = await demoAssessmentAccess(user.id, assessmentId);
    if (accessError) return accessError;

    const contentType = request.headers.get('content-type') || '';

    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        { error: { message: 'Artifact uploads must use multipart form data and include the file bytes.' } },
        { status: 415 },
      );
    }

    const formData = await request.formData();
    const rawKind = String(formData.get('kind') ?? 'documentation');
    const rawFile = formData.get('file');

    if (
      !rawFile ||
      typeof rawFile === 'string' ||
      typeof rawFile.name !== 'string' ||
      typeof rawFile.arrayBuffer !== 'function'
    ) {
      return NextResponse.json({ error: { message: 'A file upload is required' } }, { status: 400 });
    }

    const parsedPayload = artifactUploadSchema.safeParse({
      kind: rawKind,
      file: {
        name: rawFile.name,
        size: rawFile.size,
        type: rawFile.type || 'application/octet-stream',
      },
    });
    if (!parsedPayload.success) {
      return NextResponse.json(
        { error: { message: parsedPayload.error.issues.map((issue) => issue.message).join(' ') } },
        { status: 400 },
      );
    }
    const payload = parsedPayload.data;

    let databaseAssessment: { id: string } | null = null;
    let databaseUnavailable = false;
    try {
      databaseAssessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        select: { id: true },
      });
    } catch (error) {
      databaseUnavailable = true;
      console.warn('PostgreSQL unavailable; checking the in-memory assessment store.', error);
    }

    const memAssessment = dbStore.assessments.get(assessmentId);
    if (!databaseAssessment && (!databaseUnavailable || !memAssessment || !isMemoryAssessmentInDemoWorkspace(user.id, assessmentId))) {
      return NextResponse.json({ error: { message: 'Assessment not found' } }, { status: 404 });
    }

    const storage = getStorageProvider();
    const filename = sanitizeFilename(payload.file.name);
    const storageKey = await storage.uploadFile(
      Buffer.from(await rawFile.arrayBuffer()),
      filename,
    );

    if (databaseAssessment) {
      try {
        const artifact = await prisma.artifact.create({
          data: {
            assessmentId,
            kind: payload.kind,
            filename,
            mime: payload.file.type || 'application/octet-stream',
            size: payload.file.size,
            storageKey,
          },
        });
        return NextResponse.json({ data: artifact }, { status: 201 });
      } catch (error) {
        await storage.deleteFile(storageKey);
        console.error('Unable to persist uploaded artifact metadata.', error);
        return NextResponse.json(
          { error: { message: 'File bytes were received, but the artifact record could not be saved.' } },
          { status: 500 },
        );
      }
    }

    if (!memAssessment) {
      await storage.deleteFile(storageKey);
      return NextResponse.json({ error: { message: 'Assessment not found' } }, { status: 404 });
    }

    const artifact: Artifact = {
      id: `art-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      assessmentId,
      kind: payload.kind,
      filename,
      mime: payload.file.type || 'application/octet-stream',
      size: payload.file.size,
      storageKey,
      uploadedAt: new Date().toISOString(),
    };

    dbStore.artifacts.set(artifact.id, artifact);
    memAssessment.artifacts = [...(memAssessment.artifacts || []), artifact];
    memAssessment.updatedAt = new Date().toISOString();
    dbStore.assessments.set(assessmentId, memAssessment);
    return NextResponse.json({ data: artifact }, { status: 201 });
  } catch (error) {
    console.error('Unable to upload artifact bytes.', error);
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : 'Unable to upload artifact' } },
      { status: 500 }
    );
  }
}
