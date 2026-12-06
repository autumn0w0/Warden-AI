import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createArtifactTransferToken } from '@/lib/artifactTransfer';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  getFile: vi.fn(),
  getFileStream: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    artifact: {
      findFirst: mocks.findFirst,
    },
  },
}));

vi.mock('@/lib/storage', () => ({
  getStorageProvider: () => ({
    getFile: mocks.getFile,
    getFileStream: mocks.getFileStream,
    uploadFile: vi.fn(),
    deleteFile: vi.fn(),
  }),
  sanitizeStorageFileName: (name: string) => name,
}));

import { GET } from './route';

describe('GET /api/internal/artifacts/[id]/transfer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('ML_SERVICE_API_KEY', 'ml-api-key-secret');
    vi.stubEnv('ARTIFACT_TRANSFER_SECRET', 'transfer-secret-123');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects requests without a valid X-API-Key', async () => {
    const { exp, sig } = createArtifactTransferToken('art-1', 'asmt-1');
    const req = new NextRequest(
      `http://localhost:3000/api/internal/artifacts/art-1/transfer?assessmentId=asmt-1&exp=${exp}&sig=${sig}`,
    );

    const res = await GET(req, { params: Promise.resolve({ id: 'art-1' }) });
    expect(res.status).toBe(401);
    expect(mocks.getFile).not.toHaveBeenCalled();
  });

  it('rejects expired or invalid transfer signatures', async () => {
    const { exp, sig } = createArtifactTransferToken('art-1', 'asmt-1', -5);
    const req = new NextRequest(
      `http://localhost:3000/api/internal/artifacts/art-1/transfer?assessmentId=asmt-1&exp=${exp}&sig=${sig}`,
      { headers: { 'X-API-Key': 'ml-api-key-secret' } },
    );

    const res = await GET(req, { params: Promise.resolve({ id: 'art-1' }) });
    expect(res.status).toBe(403);
    expect(mocks.getFile).not.toHaveBeenCalled();
  });

  it('streams private artifact via getFileStream without buffering when X-API-Key and signature are valid', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'art-1',
      assessmentId: 'asmt-1',
      filename: 'hr_model.joblib',
      mime: 'application/octet-stream',
      storageKey: 'artifacts/uuid-hr_model.joblib',
    });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('large-model-bytes'));
        controller.close();
      },
    });
    mocks.getFileStream.mockResolvedValue(stream);

    const { exp, sig } = createArtifactTransferToken('art-1', 'asmt-1', 120);
    const req = new NextRequest(
      `http://localhost:3000/api/internal/artifacts/art-1/transfer?assessmentId=asmt-1&exp=${exp}&sig=${sig}`,
      { headers: { 'X-API-Key': 'ml-api-key-secret' } },
    );

    const res = await GET(req, { params: Promise.resolve({ id: 'art-1' }) });
    expect(res.status).toBe(200);
    expect(mocks.getFileStream).toHaveBeenCalledWith('artifacts/uuid-hr_model.joblib');
    expect(mocks.getFile).not.toHaveBeenCalled();
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await res.text()).toBe('large-model-bytes');
  });

  it('rejects artifact that does not belong to the requested assessment before reading storage', async () => {
    mocks.findFirst.mockResolvedValue(null);

    const { exp, sig } = createArtifactTransferToken('art-1', 'asmt-other', 120);
    const req = new NextRequest(
      `http://localhost:3000/api/internal/artifacts/art-1/transfer?assessmentId=asmt-other&exp=${exp}&sig=${sig}`,
      { headers: { 'X-API-Key': 'ml-api-key-secret' } },
    );

    const res = await GET(req, { params: Promise.resolve({ id: 'art-1' }) });
    expect(res.status).toBe(404);
    expect(mocks.getFileStream).not.toHaveBeenCalled();
    expect(mocks.getFile).not.toHaveBeenCalled();
  });
});
