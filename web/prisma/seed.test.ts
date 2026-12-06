import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeGovernanceDocumentation } from '@/lib/mapping/documentation';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { seedDatabase, HR_ASSESSMENT_ID, HR_SYSTEM_NAME } = require('./seed.js');

function createMockPrisma() {
  const controls = new Map<string, Record<string, unknown>>();
  const systems = new Map<string, Record<string, unknown>>();
  const assessments = new Map<string, Record<string, unknown>>();
  const artifacts = new Map<string, Record<string, unknown>>();

  return {
    controls,
    systems,
    assessments,
    artifacts,
    prisma: {
      control: {
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: { framework_controlId: { framework: string; controlId: string } };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const key = `${where.framework_controlId.framework}::${where.framework_controlId.controlId}`;
          const existing = controls.get(key);
          const next = existing ? { ...existing, ...update } : { id: key, ...create };
          controls.set(key, next);
          return next;
        },
      },
      aiSystem: {
        findFirst: async ({ where }: { where: { name: string } }) =>
          Array.from(systems.values()).find((s) => s.name === where.name) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const created = { id: 'sys-hr-seeded', ...data };
          systems.set(created.id as string, created);
          return created;
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const updated = { ...systems.get(where.id), ...data };
          systems.set(where.id, updated);
          return updated;
        },
      },
      assessment: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          assessments.get(where.id) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const created = { ...data };
          assessments.set(created.id as string, created);
          return created;
        },
      },
      artifact: {
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: { id: string };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const existing = artifacts.get(where.id);
          const next = existing ? { ...existing, ...update } : { ...create };
          artifacts.set(where.id, next);
          return next;
        },
      },
    },
  };
}

describe('prisma/seed.js', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('seeds HR Recruitment AI with readable sample_data assets and is idempotent', async () => {
    const storageDir = await mkdtemp(path.join(os.tmpdir(), 'warden-seed-'));
    tempDirs.push(storageDir);
    const repoRoot = path.resolve(process.cwd(), '..');
    const mock = createMockPrisma();

    await seedDatabase({ prisma: mock.prisma, storageDir, repoRoot });
    await seedDatabase({ prisma: mock.prisma, storageDir, repoRoot });

    expect(mock.systems.size).toBe(1);
    expect(mock.assessments.size).toBe(1);
    expect(mock.artifacts.size).toBe(4);
    expect(mock.systems.get('sys-hr-seeded')?.name).toBe(HR_SYSTEM_NAME);
    expect(mock.assessments.get(HR_ASSESSMENT_ID)?.status).toBe('intake_complete');

    for (const artifact of mock.artifacts.values()) {
      const key = artifact.storageKey as string;
      expect(key.startsWith(path.resolve(storageDir))).toBe(true);
      const info = await stat(key);
      expect(info.size).toBe(artifact.size);
      expect(info.size).toBeGreaterThan(0);
    }

    const docArtifact = mock.artifacts.get('hr-recruitment-doc');
    const docText = await readFile(docArtifact?.storageKey as string, 'utf8');
    const gaps = analyzeGovernanceDocumentation([
      { filename: 'hr_model_card.md', text: docText },
    ]);
    // Deliberate gaps: limitations, human_oversight, monitoring_plan, incident_process
    expect(gaps.map((g) => g.section)).toEqual([
      'limitations',
      'human_oversight',
      'monitoring_plan',
      'incident_process',
    ]);
  });
});
