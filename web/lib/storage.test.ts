import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const blobMocks = vi.hoisted(() => ({
  put: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
  head: vi.fn(),
}));

vi.mock('@vercel/blob', () => ({
  put: blobMocks.put,
  get: blobMocks.get,
  del: blobMocks.del,
  head: blobMocks.head,
}));

import {
  getStorageProvider,
  LocalStorageProvider,
  VercelBlobStorageProvider,
} from './storage';

describe('storage providers', () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('LocalStorageProvider uploads, reads, checks existence, and deletes files', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'warden-storage-'));
    tempDirs.push(dir);
    const provider = new LocalStorageProvider(dir);

    const key = await provider.uploadFile(Buffer.from('candidate_id,hired\n1,1\n'), '../hr data.csv');
    expect(key.startsWith(dir)).toBe(true);
    expect(await provider.fileExists(key)).toBe(true);

    const content = await provider.getFile(key);
    expect(content.toString('utf8')).toContain('candidate_id,hired');

    await provider.deleteFile(key);
    expect(await provider.fileExists(key)).toBe(false);
  });

  it('VercelBlobStorageProvider uses private access for uploads and reads and supports delete/head', async () => {
    blobMocks.put.mockResolvedValue({ pathname: 'artifacts/uuid-hr.csv' });
    blobMocks.get.mockResolvedValue({
      statusCode: 200,
      stream: new Response(Buffer.from('col1,col2\na,b\n')).body,
    });
    blobMocks.head.mockResolvedValue({ pathname: 'artifacts/uuid-hr.csv', size: 14 });
    blobMocks.del.mockResolvedValue(undefined);

    const provider = new VercelBlobStorageProvider('vercel_blob_rw_test_token');
    const key = await provider.uploadFile(Buffer.from('col1,col2\na,b\n'), 'hr.csv');

    expect(key).toBe('artifacts/uuid-hr.csv');
    expect(blobMocks.put).toHaveBeenCalledWith(
      expect.stringMatching(/^artifacts\/.+-hr\.csv$/),
      expect.any(Buffer),
      expect.objectContaining({
        access: 'private',
        addRandomSuffix: false,
        token: 'vercel_blob_rw_test_token',
      }),
    );

    const bytes = await provider.getFile(key);
    expect(bytes.toString('utf8')).toBe('col1,col2\na,b\n');
    expect(blobMocks.get).toHaveBeenCalledWith('artifacts/uuid-hr.csv', {
      access: 'private',
      token: 'vercel_blob_rw_test_token',
    });

    expect(await provider.fileExists(key)).toBe(true);
    expect(blobMocks.head).toHaveBeenCalledWith('artifacts/uuid-hr.csv', {
      token: 'vercel_blob_rw_test_token',
    });

    const rawStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('streamed'));
        controller.close();
      },
    });
    blobMocks.get.mockResolvedValueOnce({ statusCode: 200, stream: rawStream });
    const returnedStream = await provider.getFileStream(key);
    expect(returnedStream).toBe(rawStream);

    await provider.deleteFile(key);
    expect(blobMocks.del).toHaveBeenCalledWith('artifacts/uuid-hr.csv', {
      token: 'vercel_blob_rw_test_token',
    });
  });

  it('fails clearly when STORAGE_PROVIDER=vercel_blob without BLOB_READ_WRITE_TOKEN and never falls back to local disk', () => {
    vi.stubEnv('STORAGE_PROVIDER', 'vercel_blob');
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');
    vi.stubEnv('NODE_ENV', 'production');

    expect(() => getStorageProvider()).toThrow(/BLOB_READ_WRITE_TOKEN is missing/i);
  });

  it('requires cloud storage in production unless local is explicitly selected', () => {
    vi.stubEnv('STORAGE_PROVIDER', '');
    vi.stubEnv('NODE_ENV', 'production');

    expect(() => getStorageProvider()).toThrow(/Cloud artifact storage is required in production/i);
  });

  it('selects VercelBlobStorageProvider when configured with a token', () => {
    vi.stubEnv('STORAGE_PROVIDER', 'vercel_blob');
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_test_token');
    vi.stubEnv('NODE_ENV', 'production');

    expect(getStorageProvider()).toBeInstanceOf(VercelBlobStorageProvider);
  });
});
