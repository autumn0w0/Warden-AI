import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDemoUser: vi.fn(),
  demoArtifactAccess: vi.fn(),
  demoArtifactWhere: vi.fn(),
  findFirst: vi.fn(),
  getFile: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', () => ({
  getDemoUser: mocks.getDemoUser,
  demoArtifactAccess: mocks.demoArtifactAccess,
  demoArtifactWhere: mocks.demoArtifactWhere,
  isMemoryArtifactInDemoWorkspace: vi.fn(() => false),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    artifact: {
      findFirst: mocks.findFirst,
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock('@/lib/storage', () => ({
  getStorageProvider: () => ({
    getFile: mocks.getFile,
    uploadFile: vi.fn(),
    deleteFile: vi.fn(),
  }),
  sanitizeStorageFileName: (name: string) => name,
}));

import { GET } from './route';

describe('GET /api/artifacts/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDemoUser.mockResolvedValue({ id: 'user-1' });
    mocks.demoArtifactWhere.mockImplementation((_userId: string, id: string) => ({ id }));
  });

  it('rejects unauthorized artifact download before accessing storage', async () => {
    mocks.demoArtifactAccess.mockResolvedValue(
      NextResponse.json({ error: { message: 'Artifact not found' } }, { status: 404 }),
    );

    const req = new NextRequest('http://localhost:3000/api/artifacts/art-1?download=1');
    const res = await GET(req, { params: Promise.resolve({ id: 'art-1' }) });

    expect(res.status).toBe(404);
    expect(mocks.getFile).not.toHaveBeenCalled();
  });

  it('streams private artifact bytes with safe download and cache headers when authorized', async () => {
    mocks.demoArtifactAccess.mockResolvedValue(null);
    mocks.findFirst.mockResolvedValue({
      id: 'art-1',
      filename: 'hr_recruitment.csv',
      mime: 'text/csv',
      storageKey: 'artifacts/uuid-hr_recruitment.csv',
    });
    mocks.getFile.mockResolvedValue(Buffer.from('id,hired\n1,1\n'));

    const req = new NextRequest('http://localhost:3000/api/artifacts/art-1?download=1');
    const res = await GET(req, { params: Promise.resolve({ id: 'art-1' }) });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/csv');
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="hr_recruitment.csv"');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.text()).toBe('id,hired\n1,1\n');
  });
});
