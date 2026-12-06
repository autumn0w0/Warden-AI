import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageMocks = vi.hoisted(() => ({
  getFile: vi.fn(),
  isCloudStorageEnabled: vi.fn(() => true),
}));

vi.mock('@/lib/storage', () => ({
  getStorageProvider: () => ({
    getFile: storageMocks.getFile,
    uploadFile: vi.fn(),
    deleteFile: vi.fn(),
  }),
  getStorageRoot: () => '/tmp/storage',
  isCloudStorageEnabled: storageMocks.isCloudStorageEnabled,
}));

import { readM3ModelPayload } from './m3-analysis';

describe('readM3ModelPayload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.isCloudStorageEnabled.mockReturnValue(true);
  });

  it('reads model bytes from configured storage and returns base64 payload + filename', async () => {
    storageMocks.getFile.mockResolvedValue(Buffer.from('model-bytes'));

    const payload = await readM3ModelPayload({
      id: 'art-1',
      kind: 'model',
      filename: 'hr_model.joblib',
      mime: 'application/octet-stream',
      storageKey: 'artifacts/uuid-hr_model.joblib',
    });

    expect(storageMocks.getFile).toHaveBeenCalledWith('artifacts/uuid-hr_model.joblib');
    expect(payload.modelFilename).toBe('hr_model.joblib');
    expect(Buffer.from(payload.modelBase64 ?? '', 'base64').toString('utf8')).toBe('model-bytes');
  });

  it('uses signed modelTransferUrl for large models exceeding 2.5 MB', async () => {
    vi.stubEnv('ARTIFACT_TRANSFER_SECRET', 'transfer-secret-123');
    vi.stubEnv('APP_BASE_URL', 'https://wardenai.example.com');

    const payload = await readM3ModelPayload(
      {
        id: 'art-large',
        kind: 'model',
        filename: 'large_model.joblib',
        mime: 'application/octet-stream',
        storageKey: 'artifacts/uuid-large_model.joblib',
        size: 10 * 1024 * 1024,
      },
      'asmt-1',
    );

    expect(payload.modelBase64).toBeUndefined();
    expect(payload.modelFilename).toBe('large_model.joblib');
    expect(payload.modelTransferUrl).toContain(
      'https://wardenai.example.com/api/internal/artifacts/art-large/transfer?assessmentId=asmt-1',
    );
    expect(storageMocks.getFile).not.toHaveBeenCalled();
  });

  it('rejects unsupported model extensions before reading storage', async () => {
    await expect(
      readM3ModelPayload({
        id: 'art-bad',
        kind: 'model',
        filename: 'payload.exe',
        mime: 'application/octet-stream',
        storageKey: 'artifacts/payload.exe',
      }),
    ).rejects.toThrow(/Unsupported model format/i);

    expect(storageMocks.getFile).not.toHaveBeenCalled();
  });

  it('rejects empty and oversized (>50 MB) model artifacts', async () => {
    storageMocks.getFile.mockResolvedValueOnce(Buffer.alloc(0));
    await expect(
      readM3ModelPayload({
        id: 'art-empty',
        kind: 'model',
        filename: 'empty.joblib',
        mime: 'application/octet-stream',
        storageKey: 'artifacts/empty.joblib',
      }),
    ).rejects.toThrow(/is empty/i);

    storageMocks.getFile.mockResolvedValueOnce(Buffer.alloc(50 * 1024 * 1024 + 1));
    await expect(
      readM3ModelPayload({
        id: 'art-big',
        kind: 'model',
        filename: 'huge.joblib',
        mime: 'application/octet-stream',
        storageKey: 'artifacts/huge.joblib',
      }),
    ).rejects.toThrow(/50 MB/i);
  });
});
