import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { dbStore } from '@/lib/store';
import { DELETE as deleteNestedArtifact } from './[id]/artifacts/[artifactId]/route';
import { GET as getAssessment, PATCH as patchAssessment } from './[id]/route';
import { GET as getArtifact } from '../artifacts/[id]/route';

const mocks = vi.hoisted(() => ({
  assessmentFindFirst: vi.fn(),
  assessmentFindUnique: vi.fn(),
  assessmentUpdate: vi.fn(),
  artifactFindFirst: vi.fn(),
  artifactFindMany: vi.fn(),
  artifactDeleteMany: vi.fn(),
  storageDelete: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    assessment: {
      findFirst: mocks.assessmentFindFirst,
      findUnique: mocks.assessmentFindUnique,
      update: mocks.assessmentUpdate,
    },
    artifact: {
      findFirst: mocks.artifactFindFirst,
      findMany: mocks.artifactFindMany,
      deleteMany: mocks.artifactDeleteMany,
    },
  },
}));
vi.mock('@/lib/storage', () => ({
  LocalStorageProvider: class {
    deleteFile = mocks.storageDelete;
  },
}));

const assessmentId = 'assessment-owned-by-user-a';
const artifactId = 'artifact-owned-by-another-assessment';
const memorySystemId = 'memory-system-owned-by-user-b';
const memoryOwnedSystemId = 'memory-system-owned-by-user-a';

function routeParams() {
  return { params: Promise.resolve({ id: assessmentId }) };
}

describe('shared demo assessment and artifact routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    dbStore.systems.delete(memorySystemId);
    dbStore.systems.delete(memoryOwnedSystemId);
    dbStore.assessments.delete(assessmentId);
  });

  it('returns not found for a nonexistent assessment', async () => {
    mocks.assessmentFindFirst.mockResolvedValue(null);

    const readResponse = await getAssessment(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}`),
      routeParams(),
    );
    const updateResponse = await patchAssessment(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed' }),
      }),
      routeParams(),
    );

    expect(readResponse.status).toBe(404);
    expect(updateResponse.status).toBe(404);
    expect(mocks.assessmentFindUnique).not.toHaveBeenCalled();
    expect(mocks.assessmentUpdate).not.toHaveBeenCalled();
  });

  it('looks up artifacts in the shared demo workspace', async () => {
    mocks.artifactFindFirst.mockResolvedValue(null);

    const response = await getArtifact(
      new NextRequest(`http://localhost/api/artifacts/${artifactId}`),
      { params: Promise.resolve({ id: artifactId }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.artifactFindFirst).toHaveBeenCalledWith({
      where: {
        id: artifactId,
      },
      select: { id: true },
    });
  });

  it('rejects a nested artifact ID belonging to a different assessment without deleting it', async () => {
    mocks.assessmentFindFirst.mockResolvedValue({ id: assessmentId });
    mocks.artifactFindFirst.mockResolvedValue(null);

    const response = await deleteNestedArtifact(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/artifacts/${artifactId}`, {
        method: 'DELETE',
      }),
      {
        params: Promise.resolve({ id: assessmentId, artifactId }),
      },
    );

    expect(response.status).toBe(404);
    expect(mocks.artifactFindFirst).toHaveBeenCalledWith({
      where: {
        id: artifactId,
        assessmentId,
      },
    });
    expect(mocks.artifactDeleteMany).not.toHaveBeenCalled();
    expect(mocks.storageDelete).not.toHaveBeenCalled();
  });

  it('returns a prior-owner assessment from the in-memory demo workspace', async () => {
    const seedSystem = Array.from(dbStore.systems.values())[0];
    if (!seedSystem) throw new Error('Expected seeded system fixture');
    dbStore.systems.set(memorySystemId, {
      ...seedSystem,
      id: memorySystemId,
      createdByUserId: 'user-b',
    });
    dbStore.assessments.set(assessmentId, {
      id: assessmentId,
      systemId: memorySystemId,
      status: 'draft',
      runDataRisk: false,
      runSecurity: false,
      runGovernance: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      artifacts: [],
    });
    mocks.assessmentFindFirst
      .mockResolvedValueOnce({ id: assessmentId })
      .mockResolvedValueOnce(null);

    const response = await getAssessment(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}`),
      routeParams(),
    );

    expect(response.status).toBe(200);
  });

  it('masks the LLM auth header in both system fields in the in-memory fallback', async () => {
    const seedSystem = Array.from(dbStore.systems.values())[0];
    if (!seedSystem) throw new Error('Expected seeded system fixture');
    dbStore.systems.set(memoryOwnedSystemId, {
      ...seedSystem,
      id: memoryOwnedSystemId,
      createdByUserId: 'user-a',
      llmConfig: {
        endpointUrl: 'https://llm.example.test',
        authHeaderName: 'Authorization',
        authHeaderValue: 'sensitive-test-token',
        systemPrompt: 'Test prompt',
      },
    });
    dbStore.assessments.set(assessmentId, {
      id: assessmentId,
      systemId: memoryOwnedSystemId,
      status: 'draft',
      runDataRisk: false,
      runSecurity: false,
      runGovernance: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      artifacts: [],
    });
    mocks.assessmentFindFirst
      .mockResolvedValueOnce({ id: assessmentId })
      .mockResolvedValueOnce(null);

    const response = await getAssessment(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}`),
      routeParams(),
    );
    const responseBody = await response.json();

    expect(response.status).toBe(200);
    expect(responseBody.data.system.llmConfig.authHeaderValue).toBe('***redacted***');
    expect(responseBody.data.aiSystem.llmConfig.authHeaderValue).toBe('***redacted***');
    expect(JSON.stringify(responseBody)).not.toContain('sensitive-test-token');
  });

  it('updates a prior-owner assessment in the shared in-memory workspace', async () => {
    const seedSystem = Array.from(dbStore.systems.values())[0];
    if (!seedSystem) throw new Error('Expected seeded system fixture');
    dbStore.systems.set(memorySystemId, {
      ...seedSystem,
      id: memorySystemId,
      createdByUserId: 'user-b',
    });
    dbStore.assessments.set(assessmentId, {
      id: assessmentId,
      systemId: memorySystemId,
      status: 'draft',
      runDataRisk: false,
      runSecurity: false,
      runGovernance: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      artifacts: [],
    });
    mocks.assessmentFindFirst
      .mockResolvedValueOnce({ id: assessmentId })
      .mockRejectedValueOnce(new Error('database unavailable'));

    const response = await patchAssessment(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed' }),
      }),
      routeParams(),
    );

    expect(response.status).toBe(200);
    expect(dbStore.assessments.get(assessmentId)?.status).toBe('completed');
    expect(mocks.assessmentUpdate).not.toHaveBeenCalled();
  });
});
