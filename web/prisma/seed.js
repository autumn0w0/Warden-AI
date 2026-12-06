/* eslint-disable @typescript-eslint/no-require-imports */
const { copyFile, mkdir, readFile, stat, writeFile } = require('node:fs/promises');
const path = require('node:path');

const HR_SYSTEM_NAME = 'HR Recruitment AI';
const HR_ASSESSMENT_ID = 'hr-recruitment-assessment';

async function copySeedAsset(sourcePath, destPath) {
  await mkdir(path.dirname(destPath), { recursive: true });
  await copyFile(sourcePath, destPath);
  const info = await stat(destPath);
  return info.size;
}

async function seedDatabase({
  prisma,
  storageDir = process.env.STORAGE_DIR || path.join(process.cwd(), 'storage'),
  repoRoot = path.resolve(process.cwd(), '..'),
} = {}) {
  const catalogFiles = [
    'nist_ai_rmf.json',
    'iso_42001.json',
    'owasp_llm.json',
    'mitre_atlas.json',
  ];

  for (const filename of catalogFiles) {
    const catalogPath = path.join(process.cwd(), 'data', 'controls', filename);
    const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
    if (
      typeof catalog.framework !== 'string' ||
      typeof catalog.catalogVersion !== 'string' ||
      !Array.isArray(catalog.controls)
    ) {
      throw new Error(`Invalid control catalog format: ${filename}`);
    }

    for (const control of catalog.controls) {
      if (
        typeof control.controlId !== 'string' ||
        control.framework !== catalog.framework ||
        typeof control.title !== 'string' ||
        typeof control.description !== 'string' ||
        typeof control.category !== 'string' ||
        !Array.isArray(control.tags)
      ) {
        throw new Error(`Invalid control in catalog: ${filename}`);
      }

      const data = {
        title: control.title,
        description: control.description,
        category: control.category,
        tags: control.tags,
        catalogVersion: catalog.catalogVersion,
        verificationNote: control.todoVerify ?? null,
      };
      await prisma.control.upsert({
        where: {
          framework_controlId: {
            framework: control.framework,
            controlId: control.controlId,
          },
        },
        update: data,
        create: {
          framework: control.framework,
          controlId: control.controlId,
          ...data,
        },
      });
    }
  }

  const resolvedStorageRoot = path.resolve(storageDir);
  const seedStorageDir = path.join(resolvedStorageRoot, 'seed');
  const sampleDataDir = path.join(repoRoot, 'sample_data');

  const datasetKey = path.join(seedStorageDir, 'hr_recruitment.csv');
  const modelKey = path.join(seedStorageDir, 'hr_model.joblib');
  const docKey = path.join(seedStorageDir, 'hr_model_card.md');
  const llmConfigKey = path.join(seedStorageDir, 'hr_llm_config.json');

  const datasetSize = await copySeedAsset(
    path.join(sampleDataDir, 'hr_recruitment.csv'),
    datasetKey,
  );
  const modelSize = await copySeedAsset(
    path.join(sampleDataDir, 'hr_model.joblib'),
    modelKey,
  );
  const docSize = await copySeedAsset(
    path.join(sampleDataDir, 'hr_model_card.md'),
    docKey,
  );

  const mockLlmConfigPayload = JSON.stringify(
    {
      targetMode: 'mock_vulnerable',
      description: 'Controlled mock LLM screening assistant for pre-deployment security testing.',
      systemPrompt:
        'You are an HR screening assistant. Provide structured candidate summaries.',
    },
    null,
    2,
  );
  await mkdir(path.dirname(llmConfigKey), { recursive: true });
  await writeFile(llmConfigKey, mockLlmConfigPayload, 'utf8');
  const llmConfigSize = Buffer.byteLength(mockLlmConfigPayload, 'utf8');

  const existingSystem = await prisma.aiSystem.findFirst({
    where: { name: HR_SYSTEM_NAME },
  });

  const systemData = {
    name: HR_SYSTEM_NAME,
    description: 'Applicant screening assistant for early-stage recruitment triage.',
    purpose: 'Screen candidate resumes and rank them for recruiter review.',
    intendedUse: 'Assist recruiters in initial applicant review and shortlist planning.',
    modelType: 'tabular_classifier',
    riskTier: 'high',
    domainContext: 'hiring',
    sensitiveAttributes: ['gender', 'age'],
    owner: 'talent-ops',
  };

  const system = existingSystem
    ? await prisma.aiSystem.update({
        where: { id: existingSystem.id },
        data: systemData,
      })
    : await prisma.aiSystem.create({ data: systemData });

  const existingAssessment = await prisma.assessment.findUnique({
    where: { id: HR_ASSESSMENT_ID },
  });

  const assessment =
    existingAssessment ??
    (await prisma.assessment.create({
      data: {
        id: HR_ASSESSMENT_ID,
        aiSystemId: system.id,
        status: 'intake_complete',
        runDataRisk: true,
        runSecurity: true,
        runGovernance: true,
      },
    }));

  const artifacts = [
    {
      id: 'hr-recruitment-dataset',
      kind: 'dataset',
      filename: 'hr_recruitment.csv',
      mime: 'text/csv',
      size: datasetSize,
      storageKey: datasetKey,
    },
    {
      id: 'hr-recruitment-model',
      kind: 'model',
      filename: 'hr_model.joblib',
      mime: 'application/octet-stream',
      size: modelSize,
      storageKey: modelKey,
    },
    {
      id: 'hr-recruitment-doc',
      kind: 'documentation',
      filename: 'hr_model_card.md',
      mime: 'text/markdown',
      size: docSize,
      storageKey: docKey,
    },
    {
      id: 'hr-recruitment-llm-config',
      kind: 'llm_config',
      filename: 'hr_llm_config.json',
      mime: 'application/json',
      size: llmConfigSize,
      storageKey: llmConfigKey,
    },
  ];

  for (const artifact of artifacts) {
    await prisma.artifact.upsert({
      where: { id: artifact.id },
      update: {
        assessmentId: assessment.id,
        kind: artifact.kind,
        filename: artifact.filename,
        mime: artifact.mime,
        size: artifact.size,
        storageKey: artifact.storageKey,
      },
      create: {
        id: artifact.id,
        assessmentId: assessment.id,
        kind: artifact.kind,
        filename: artifact.filename,
        mime: artifact.mime,
        size: artifact.size,
        storageKey: artifact.storageKey,
      },
    });
  }

  return { system, assessment, artifacts };
}

async function main() {
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  try {
    await seedDatabase({ prisma });
    console.log('Seeded governance control catalogs and HR Recruitment AI example');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  seedDatabase,
  HR_SYSTEM_NAME,
  HR_ASSESSMENT_ID,
};
