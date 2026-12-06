import { afterEach, describe, expect, it, vi } from 'vitest';
import { dbStore } from '@/lib/store';
import {
  demoArtifactAccess,
  demoArtifactWhere,
  demoAssessmentAccess,
  demoAssessmentWhere,
  demoSystemAccess,
  demoSystemWhere,
  getDemoUser,
  notFoundResponse,
} from './demoWorkspace';

const mocks = vi.hoisted(() => ({
  userUpsert: vi.fn(),
  systemFindFirst: vi.fn(),
  assessmentFindFirst: vi.fn(),
  artifactFindFirst: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { upsert: mocks.userUpsert },
    aiSystem: { findFirst: mocks.systemFindFirst },
    assessment: { findFirst: mocks.assessmentFindFirst },
    artifact: { findFirst: mocks.artifactFindFirst },
  },
}));

describe('shared demo workspace', () => {
  afterEach(() => {
    dbStore.systems.delete('demo-system');
    dbStore.assessments.delete('demo-assessment');
    dbStore.artifacts.delete('demo-artifact');
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('uses one server-created demo user without requiring a session', async () => {
    mocks.userUpsert.mockResolvedValue({ id: 'demo-user' });

    await expect(getDemoUser()).resolves.toEqual({ id: 'demo-user' });
    expect(mocks.userUpsert).toHaveBeenCalledWith({
      where: { email: 'demo@wardenai.local' },
      create: { email: 'demo@wardenai.local', name: 'Warden AI Demo' },
      update: {},
      select: { id: true },
    });
  });

  it('uses a stable in-memory identity when PostgreSQL is unavailable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.userUpsert.mockRejectedValue(new Error('database unavailable'));

    await expect(getDemoUser()).resolves.toEqual({ id: 'demo-user' });
  });

  it('does not scope shared systems, assessments, or artifacts to a person', () => {
    expect(demoSystemWhere('demo-user')).toEqual({});
    expect(demoSystemWhere('demo-user', 'system-a')).toEqual({ id: 'system-a' });
    expect(demoAssessmentWhere('demo-user', 'assessment-a')).toEqual({
      id: 'assessment-a',
    });
    expect(demoArtifactWhere('demo-user', 'artifact-a', 'assessment-a')).toEqual({
      id: 'artifact-a',
      assessmentId: 'assessment-a',
    });
  });

  it('allows resources created by any prior account in the demo workspace', async () => {
    mocks.systemFindFirst.mockResolvedValue({ id: 'system-a' });
    mocks.assessmentFindFirst.mockResolvedValue({ id: 'assessment-a' });
    mocks.artifactFindFirst.mockResolvedValue({ id: 'artifact-a' });

    await expect(demoSystemAccess('demo-user', 'system-a')).resolves.toBeNull();
    await expect(demoAssessmentAccess('demo-user', 'assessment-a')).resolves.toBeNull();
    await expect(demoArtifactAccess('demo-user', 'artifact-a')).resolves.toBeNull();
    expect(mocks.systemFindFirst).toHaveBeenCalledWith({
      where: { id: 'system-a' },
      select: { id: true },
    });
  });

  it('allows in-memory resources regardless of their former account owner', async () => {
    const seedSystem = Array.from(dbStore.systems.values())[0];
    if (!seedSystem) throw new Error('Expected seeded system fixture');
    dbStore.systems.set('demo-system', {
      ...seedSystem,
      id: 'demo-system',
      createdByUserId: 'previous-user',
    });
    dbStore.assessments.set('demo-assessment', {
      id: 'demo-assessment',
      systemId: 'demo-system',
      status: 'draft',
      runDataRisk: false,
      runSecurity: false,
      runGovernance: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      artifacts: [{
        id: 'demo-artifact',
        assessmentId: 'demo-assessment',
        kind: 'documentation',
        filename: 'report.txt',
        mime: 'text/plain',
        size: 1,
        storageKey: 'memory://report',
        uploadedAt: new Date().toISOString(),
      }],
    });
    dbStore.artifacts.set('demo-artifact', {
      id: 'demo-artifact',
      assessmentId: 'demo-assessment',
      kind: 'documentation',
      filename: 'report.txt',
      mime: 'text/plain',
      size: 1,
      storageKey: 'memory://report',
      uploadedAt: new Date().toISOString(),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.systemFindFirst.mockRejectedValue(new Error('database unavailable'));
    mocks.assessmentFindFirst.mockRejectedValue(new Error('database unavailable'));
    mocks.artifactFindFirst.mockRejectedValue(new Error('database unavailable'));

    await expect(demoSystemAccess('demo-user', 'demo-system')).resolves.toBeNull();
    await expect(demoAssessmentAccess('demo-user', 'demo-assessment')).resolves.toBeNull();
    await expect(demoArtifactAccess('demo-user', 'demo-artifact')).resolves.toBeNull();
  });

  it('still returns not-found for resources that do not exist', () => {
    const response = notFoundResponse('System');
    expect(response.status).toBe(404);
  });
});
