import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { verifyArtifactTransferToken } from '@/lib/artifactTransfer';
import { getStorageProvider, sanitizeStorageFileName } from '@/lib/storage';

function hasValidServiceKey(request: NextRequest): boolean {
  const expected = (process.env.ML_SERVICE_API_KEY || '').trim();
  if (!expected) {
    return process.env.NODE_ENV !== 'production';
  }
  const supplied = (request.headers.get('X-API-Key') || '').trim();
  if (!supplied) return false;
  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: artifactId } = await params;
  const assessmentId = request.nextUrl.searchParams.get('assessmentId') ?? '';
  const exp = request.nextUrl.searchParams.get('exp');
  const sig = request.nextUrl.searchParams.get('sig');

  if (!hasValidServiceKey(request)) {
    return NextResponse.json(
      { error: { message: 'Unauthorized service request.' } },
      { status: 401 },
    );
  }

  if (!assessmentId || !verifyArtifactTransferToken(artifactId, assessmentId, exp, sig)) {
    return NextResponse.json(
      { error: { message: 'Invalid or expired artifact transfer token.' } },
      { status: 403 },
    );
  }

  let artifact: {
    id: string;
    assessmentId: string;
    filename: string;
    mime: string;
    storageKey: string;
  } | null = null;

  try {
    artifact = await prisma.artifact.findFirst({
      where: { id: artifactId, assessmentId },
      select: {
        id: true,
        assessmentId: true,
        filename: true,
        mime: true,
        storageKey: true,
      },
    });
  } catch {
    const mem = dbStore.artifacts.get(artifactId);
    if (mem && mem.assessmentId === assessmentId) {
      artifact = mem;
    }
  }

  if (!artifact) {
    return NextResponse.json({ error: { message: 'Artifact not found.' } }, { status: 404 });
  }

  const storage = getStorageProvider();
  const bodyStream = storage.getFileStream
    ? await storage.getFileStream(artifact.storageKey)
    : new Uint8Array(await storage.getFile(artifact.storageKey));
  const safeName = sanitizeStorageFileName(artifact.filename);

  return new NextResponse(bodyStream, {
    status: 200,
    headers: {
      'Content-Type': artifact.mime || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
