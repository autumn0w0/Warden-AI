/** @vitest-environment node */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  create: vi.fn(),
  uploadFile: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    aiSystem: {
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
      findUnique: mocks.findUnique,
      create: mocks.create,
    },
  },
}));
vi.mock('@/lib/storage', () => ({
  LocalStorageProvider: class {
    uploadFile = mocks.uploadFile;
    deleteFile = mocks.deleteFile;
  },
  getStorageProvider: () => ({
    uploadFile: mocks.uploadFile,
    deleteFile: mocks.deleteFile,
  }),
}));

import { GET, POST } from './route';
import { GET as getSystem } from './[id]/route';
import { dbStore } from '@/lib/store';

const basePayload = {
  name: 'Test hiring system',
  purpose: 'Assess candidate suitability for a role.',
  intendedUse: 'Support recruiters with candidate screening.',
  modelType: 'tabular_classifier',
  domainContext: 'hiring',
  sensitiveAttributes: ['gender'],
  riskTier: 'high',
  owner: 'People team',
  assessmentScope: { runDataRisk: true, runSecurity: false, runGovernance: false },
};

describe('shared demo systems API and intake', () => {
  let existingSystemIds: Set<string>;

  beforeEach(() => {
    vi.clearAllMocks();
    existingSystemIds = new Set(dbStore.systems.keys());
    mocks.findMany.mockResolvedValue([]);
    mocks.create.mockRejectedValue(new Error('Database unavailable'));
    mocks.uploadFile.mockImplementation(async (_buffer: Buffer, filename: string) => `memory://${filename}`);
  });

  afterEach(() => {
    const createdIds = [...dbStore.systems.keys()].filter((id) => !existingSystemIds.has(id));
    for (const id of createdIds) {
      const system = dbStore.systems.get(id);
      for (const assessment of system?.assessments ?? []) {
        dbStore.assessments.delete(assessment.id);
        for (const artifact of assessment.artifacts ?? []) dbStore.artifacts.delete(artifact.id);
      }
      dbStore.systems.delete(id);
    }
  });

  it('lists systems from the shared demo workspace', async () => {
    const response = await GET(new NextRequest('http://localhost/api/systems'));

    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
        include: {
          assessments: {
            include: { artifacts: true, findings: true, scores: true },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
    );
  });

  it('exposes existing systems in the shared memory workspace when PostgreSQL is unavailable', async () => {
    mocks.findMany.mockRejectedValue(new Error('Database unavailable'));

    const response = await GET(new NextRequest('http://localhost/api/systems'));
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data.length).toBeGreaterThan(0);
  });

  it('allows access to a system created by a previous account', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'system-b' });
    mocks.findUnique.mockResolvedValue({ id: 'system-b', createdByUserId: 'previous-user' });

    const response = await getSystem(
      new NextRequest('http://localhost/api/systems/system-b'),
      { params: Promise.resolve({ id: 'system-b' }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'system-b' },
      }),
    );
  });

  it('returns persisted findings and score snapshots from the shared workspace', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'system-a' });
    mocks.findUnique.mockResolvedValue({
      id: 'system-a',
      createdByUserId: 'user-a',
      assessments: [{
        id: 'assessment-a',
        findings: [{ id: 'finding-a', assessmentId: 'assessment-a' }],
        scores: [{ overall: 42, domains: {}, createdAt: new Date() }],
      }],
    });

    const response = await getSystem(
      new NextRequest('http://localhost/api/systems/system-a'),
      { params: Promise.resolve({ id: 'system-a' }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'system-a' },
      include: {
        assessments: {
          include: {
            artifacts: true,
            findings: true,
            scores: { orderBy: { createdAt: 'desc' } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    }));
    const body = await response.json();
    expect(body.data.assessments[0].findings).toHaveLength(1);
    expect(body.data.assessments[0].scores[0].overall).toBe(42);
    expect(body.data).not.toHaveProperty('createdByUserId');
  });

  it('rejects client-supplied ownership instead of trusting it', async () => {
    const response = await POST(
      new NextRequest('http://localhost/api/systems', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...basePayload,
          modelType: 'llm_app',
          createdByUserId: 'user-b',
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('associates new systems with the shared demo user', async () => {
    mocks.create.mockResolvedValue({
      id: 'system-a',
      createdByUserId: 'user-a',
      llmConfig: null,
    });

    const response = await POST(
      new NextRequest('http://localhost/api/systems', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...basePayload, modelType: 'llm_app', artifacts: [] }),
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ createdByUserId: 'user-a' }),
      }),
    );
    expect((await response.json()).data).not.toHaveProperty('createdByUserId');
  });

  it('rejects tabular registration without a dataset before creating a system', async () => {
    const response = await POST(new NextRequest('http://localhost/api/systems', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...basePayload, artifacts: [] }),
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain('dataset CSV is required');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('rejects metadata-only artifacts instead of persisting an unbacked storage key', async () => {
    const response = await POST(new NextRequest('http://localhost/api/systems', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...basePayload,
        artifacts: [{
          kind: 'dataset',
          filename: 'dataset.csv',
          mime: 'text/csv',
          size: 12,
          storageKey: 'C:/private/another-user.csv',
        }],
      }),
    }));

    expect(response.status).toBe(400);
    expect(mocks.uploadFile).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('rejects malformed multipart JSON with a client error', async () => {
    const formData = new FormData();
    formData.set('payload', '{');

    const response = await POST(new NextRequest('http://localhost/api/systems', {
      method: 'POST',
      body: formData,
    }));

    expect(response.status).toBe(400);
    expect(mocks.uploadFile).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('stores uploaded file bytes with the created assessment in the shared memory store', async () => {
    const csv = 'name,gender\nA,woman';
    const formData = new FormData();
    formData.set('payload', JSON.stringify({
      ...basePayload,
      artifacts: [{ kind: 'dataset', filename: 'candidates.csv', mime: 'text/csv', size: csv.length }],
    }));
    formData.append('artifactFiles', new File([csv], 'candidates.csv', { type: 'text/csv' }));

    const response = await POST(new NextRequest('http://localhost/api/systems', {
      method: 'POST',
      body: formData,
    }));
    const result = await response.json();

    expect(response.status, JSON.stringify(result)).toBe(201);
    expect(mocks.uploadFile).toHaveBeenCalledWith(expect.any(Buffer), 'candidates.csv');
    expect(result.data.createdByUserId).toBeUndefined();
    expect(result.data.assessments).toHaveLength(1);
    expect(result.data.assessments[0].artifacts[0]).toMatchObject({
      filename: 'candidates.csv',
      storageKey: 'memory://candidates.csv',
    });
    const stored = dbStore.systems.get(result.data.id);
    expect(stored?.createdByUserId).toBe('user-a');
  });
});
