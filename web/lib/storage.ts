import { createReadStream } from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { Readable } from 'stream';
import { randomUUID } from 'crypto';
import { del, get, head, put } from '@vercel/blob';

export interface StorageProvider {
  uploadFile(fileBuffer: Buffer, fileName: string): Promise<string>;
  getFile(fileUrl: string): Promise<Buffer>;
  getFileStream?(fileUrl: string): Promise<ReadableStream<Uint8Array>>;
  deleteFile(fileUrl: string): Promise<void>;
  fileExists?(fileUrl: string): Promise<boolean>;
}

export function getStorageRoot() {
  return path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR || './storage');
}

export function sanitizeStorageFileName(fileName: string): string {
  return (
    (fileName || 'uploaded-file')
      .split('/')
      .pop()
      ?.replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '') || 'uploaded-file'
  );
}

export class LocalStorageProvider implements StorageProvider {
  private baseDir: string;

  constructor(baseDir: string = getStorageRoot()) {
    this.baseDir = path.resolve(/*turbopackIgnore: true*/ baseDir);
    fs.mkdir(this.baseDir, { recursive: true }).catch(console.error);
  }

  async uploadFile(fileBuffer: Buffer, fileName: string): Promise<string> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const safeFileName = sanitizeStorageFileName(fileName);
    const finalName = `${randomUUID()}-${safeFileName}`;
    const filePath = path.join(this.baseDir, finalName);
    await fs.writeFile(filePath, fileBuffer);
    return filePath;
  }

  async getFile(fileUrl: string): Promise<Buffer> {
    return fs.readFile(fileUrl);
  }

  async getFileStream(fileUrl: string): Promise<ReadableStream<Uint8Array>> {
    await fs.access(fileUrl);
    return Readable.toWeb(createReadStream(fileUrl)) as ReadableStream<Uint8Array>;
  }

  async deleteFile(fileUrl: string): Promise<void> {
    await fs.unlink(fileUrl).catch(() => undefined);
  }

  async fileExists(fileUrl: string): Promise<boolean> {
    try {
      await fs.access(fileUrl);
      return true;
    } catch {
      return false;
    }
  }
}

export class VercelBlobStorageProvider implements StorageProvider {
  private token: string;

  constructor(token: string = process.env.BLOB_READ_WRITE_TOKEN ?? '') {
    const trimmed = token.trim();
    if (!trimmed) {
      throw new Error(
        'BLOB_READ_WRITE_TOKEN is required when Vercel Blob storage is enabled.',
      );
    }
    this.token = trimmed;
  }

  async uploadFile(fileBuffer: Buffer, fileName: string): Promise<string> {
    const safeFileName = sanitizeStorageFileName(fileName);
    const pathname = `artifacts/${randomUUID()}-${safeFileName}`;
    const blob = await put(pathname, fileBuffer, {
      access: 'private',
      addRandomSuffix: false,
      token: this.token,
    });
    return blob.pathname;
  }

  async getFileStream(blobPathname: string): Promise<ReadableStream<Uint8Array>> {
    const result = await get(blobPathname, {
      access: 'private',
      token: this.token,
    });
    if (!result || result.statusCode !== 200 || !result.stream) {
      throw new Error('Artifact not found in private cloud storage.');
    }
    return result.stream;
  }

  async getFile(blobPathname: string): Promise<Buffer> {
    const stream = await this.getFileStream(blobPathname);
    const arrayBuffer = await new Response(stream).arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async deleteFile(blobPathname: string): Promise<void> {
    await del(blobPathname, { token: this.token });
  }

  async fileExists(blobPathname: string): Promise<boolean> {
    try {
      await head(blobPathname, { token: this.token });
      return true;
    } catch {
      return false;
    }
  }
}

export function isCloudStorageEnabled(): boolean {
  return (process.env.STORAGE_PROVIDER ?? '').trim().toLowerCase() === 'vercel_blob';
}

export function getStorageProvider(): StorageProvider {
  const provider = (process.env.STORAGE_PROVIDER ?? '').trim().toLowerCase();
  const isProdRuntime =
    process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

  if (provider === 'vercel_blob') {
    const token = (process.env.BLOB_READ_WRITE_TOKEN ?? '').trim();
    if (!token) {
      throw new Error(
        'STORAGE_PROVIDER is set to vercel_blob, but BLOB_READ_WRITE_TOKEN is missing.',
      );
    }
    return new VercelBlobStorageProvider(token);
  }

  if (provider && provider !== 'local') {
    throw new Error(`Unsupported STORAGE_PROVIDER "${provider}".`);
  }

  if (isProdRuntime && provider !== 'local') {
    throw new Error(
      'Cloud artifact storage is required in production. Set STORAGE_PROVIDER=vercel_blob and BLOB_READ_WRITE_TOKEN.',
    );
  }

  return new LocalStorageProvider();
}
