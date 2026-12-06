import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { getStorageProvider, sanitizeStorageFileName } from '../../../../lib/storage';
import { dbStore } from '@/lib/store';
import {
  getDemoUser,
  demoArtifactAccess,
  demoArtifactWhere,
  isMemoryArtifactInDemoWorkspace,
} from '@/lib/demoWorkspace';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoArtifactAccess(user.id, id);
    if (accessError) return accessError;

    let artifact: {
      id: string;
      filename: string;
      mime: string;
      storageKey: string;
    } | null = null;

    try {
      artifact = await prisma.artifact.findFirst({
        where: demoArtifactWhere(user.id, id),
      });
    } catch {
      const memArtifact = dbStore.artifacts.get(id);
      if (memArtifact && isMemoryArtifactInDemoWorkspace(user.id, id)) {
        artifact = memArtifact;
      }
    }

    if (!artifact) {
      return NextResponse.json({ error: { message: 'Artifact not found' } }, { status: 404 });
    }

    if (request.nextUrl.searchParams.get('download') === '1') {
      const buffer = await getStorageProvider().getFile(artifact.storageKey);
      const safeFilename = sanitizeStorageFileName(artifact.filename);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type': artifact.mime || 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${safeFilename}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      });
    }

    return NextResponse.json({ data: artifact });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          message: error instanceof Error ? error.message : 'Unable to fetch artifact',
        },
      },
      { status: 400 },
    );
  }
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();

  try {
    const { id } = await params;
    const accessError = await demoArtifactAccess(user.id, id);
    if (accessError) return accessError;
    const artifact = await prisma.artifact.findFirst({
      where: demoArtifactWhere(user.id, id),
    });

    if (!artifact) {
      return NextResponse.json({ error: { message: 'Artifact not found' } }, { status: 404 });
    }

    await getStorageProvider().deleteFile(artifact.storageKey);
    const deleted = await prisma.artifact.deleteMany({
      where: demoArtifactWhere(user.id, id),
    });
    if (deleted.count === 0) {
      return NextResponse.json({ error: { message: 'Artifact not found' } }, { status: 404 });
    }

    return NextResponse.json({ data: { deleted: true, id } });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          message: error instanceof Error ? error.message : 'Unable to delete artifact',
        },
      },
      { status: 400 },
    );
  }
}
