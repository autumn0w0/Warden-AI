import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  assessmentFindFirst: vi.fn(),
  artifactCreate: vi.fn(),
  uploadFile: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    assessment: { findFirst: mocks.assessmentFindFirst },
    artifact: { create: mocks.artifactCreate },
  },
}));
vi.mock('@/lib/storage', () => ({
  LocalStorageProvider: class {
    uploadFile = mocks.uploadFile;
    deleteFile = mocks.deleteFile;
  },
}));

import { POST } from './route';

const assessmentId = 'assessment-a';

describe('assessment artifact upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.assessmentFindFirst.mockResolvedValue({ id: assessmentId });
    mocks.uploadFile.mockResolvedValue('stored-file-key');
  });

  it('rejects uploads for nonexistent assessments before writing files', async () => {
    mocks.assessmentFindFirst.mockResolvedValue(null);

    const response = await POST(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/artifacts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: 'report.pdf', size: 12 }),
      }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.uploadFile).not.toHaveBeenCalled();
    expect(mocks.artifactCreate).not.toHaveBeenCalled();
  });

  it('rejects metadata-only uploads instead of creating fake storage keys', async () => {
    const response = await POST(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/artifacts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: 'report.pdf', size: 12 }),
      }),
      { params: Promise.resolve({ id: assessmentId }) },
    );

    expect(response.status).toBe(415);
    expect(mocks.uploadFile).not.toHaveBeenCalled();
    expect(mocks.artifactCreate).not.toHaveBeenCalled();
  });
});
