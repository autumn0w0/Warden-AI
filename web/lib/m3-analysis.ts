import { access, readFile } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import { getStorageProvider, getStorageRoot, isCloudStorageEnabled } from '@/lib/storage';
import { buildArtifactTransferUrl } from '@/lib/artifactTransfer';
import { z } from 'zod';

export interface M3Artifact {
  id: string;
  kind: string;
  filename: string;
  mime: string;
  storageKey: string;
}

export interface M3Assessment {
  id: string;
  runSecurity: boolean;
  artifacts: M3Artifact[];
  sensitiveAttributes: string[];
  llmConfig: unknown;
}

const MAX_DATASET_BYTES = 100 * 1024 * 1024;
const MAX_MODEL_BYTES = 50 * 1024 * 1024;
const INLINE_MODEL_BYTE_LIMIT = Math.floor(2.5 * 1024 * 1024);
const ALLOWED_MODEL_EXTENSIONS = new Set(['.joblib', '.pkl', '.pickle']);
const registeredLlmConfigSchema = z.object({
  endpointUrl: z.string().trim().min(1),
  authHeaderName: z.string().optional(),
  authHeaderValue: z.string().optional(),
  systemPrompt: z.string().optional(),
});
const DEFAULT_TARGET_COLUMNS = [
  'prediction',
  'predicted',
  'prediction_column',
  'decision',
  'outcome',
  'label',
  'target',
  'class',
  'hired',
  'selected',
  'approved',
  'approval',
  'selection',
  'accepted',
  'is_hired',
  'y',
];

export async function loadM3Assessment(assessmentId: string): Promise<M3Assessment | null> {
  let databaseError: unknown;
  try {
    const assessment = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: {
        artifacts: true,
        aiSystem: {
          select: { sensitiveAttributes: true, llmConfig: true },
        },
      },
    });

    if (assessment) {
      return {
        id: assessment.id,
        runSecurity: assessment.runSecurity,
        artifacts: assessment.artifacts,
        sensitiveAttributes: assessment.aiSystem.sensitiveAttributes,
        llmConfig: assessment.aiSystem.llmConfig,
      };
    }
  } catch (error) {
    databaseError = error;
    console.warn('Unable to load M3 assessment from PostgreSQL; checking the local demo store.', error);
  }

  const assessment = dbStore.assessments.get(assessmentId);
  if (!assessment) {
    if (databaseError) {
      throw new Error('Unable to access assessment storage. Check the PostgreSQL connection.', {
        cause: databaseError,
      });
    }
    return null;
  }

  const system = dbStore.systems.get(assessment.systemId);
  return {
    id: assessment.id,
    runSecurity: assessment.runSecurity,
    artifacts: Array.from(dbStore.artifacts.values()).filter(
      (artifact) => artifact.assessmentId === assessmentId,
    ),
    sensitiveAttributes: system?.sensitiveAttributes ?? [],
    llmConfig: system?.llmConfig ?? null,
  };
}

export async function readM3Artifact(artifact: M3Artifact): Promise<Buffer> {
  if (isCloudStorageEnabled()) {
    return getStorageProvider().getFile(artifact.storageKey);
  }

  const resolved = path.resolve(artifact.storageKey);
  const storageRoot = `${getStorageRoot()}${path.sep}`;
  if (resolved.startsWith(storageRoot)) {
    return getStorageProvider().getFile(resolved);
  }

  const isSeededHrArtifact =
    ((artifact.id === 'art-hr-ds-01' || artifact.id === 'hr-recruitment-dataset') &&
      artifact.filename === 'hr_recruitment.csv') ||
    ((artifact.id === 'art-hr-mdl-01' || artifact.id === 'hr-recruitment-model') &&
      artifact.filename === 'hr_model.joblib');
  if (isSeededHrArtifact) {
    return readFile(path.resolve(process.cwd(), '..', 'sample_data', artifact.filename));
  }

  throw new Error(`Could not read "${artifact.filename}" from artifact storage. Upload it again or check storage.`);
}

export function assertM3DatasetSize(dataset: Buffer) {
  if (dataset.byteLength > MAX_DATASET_BYTES) {
    throw new Error('The dataset exceeds the 100 MB explainability limit. Upload a smaller CSV.');
  }
}

export async function readM3ModelPayload(
  artifact: M3Artifact & { size?: number },
  assessmentId?: string,
): Promise<{
  modelBase64?: string;
  modelTransferUrl?: string;
  modelFilename: string;
}> {
  const modelFilename = path.basename(artifact.filename || 'model.joblib');
  const ext = path.extname(modelFilename).toLowerCase();
  if (!ALLOWED_MODEL_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported model format "${ext || 'unknown'}". Explainability requires a .joblib, .pkl, or .pickle model.`,
    );
  }

  if (
    assessmentId &&
    typeof artifact.size === 'number' &&
    artifact.size > INLINE_MODEL_BYTE_LIMIT
  ) {
    if (artifact.size > MAX_MODEL_BYTES) {
      throw new Error(
        `Model artifact "${modelFilename}" exceeds the 50 MB explainability limit.`,
      );
    }
    return {
      modelTransferUrl: buildArtifactTransferUrl(artifact.id, assessmentId),
      modelFilename,
    };
  }

  const modelBytes = await readM3Artifact(artifact);
  if (modelBytes.byteLength === 0) {
    throw new Error(`Model artifact "${modelFilename}" is empty.`);
  }
  if (modelBytes.byteLength > MAX_MODEL_BYTES) {
    throw new Error(
      `Model artifact "${modelFilename}" exceeds the 50 MB explainability limit.`,
    );
  }

  if (assessmentId && modelBytes.byteLength > INLINE_MODEL_BYTE_LIMIT) {
    return {
      modelTransferUrl: buildArtifactTransferUrl(artifact.id, assessmentId),
      modelFilename,
    };
  }

  return {
    modelBase64: modelBytes.toString('base64'),
    modelFilename,
  };
}

export async function getM3ModelPath(artifact: M3Artifact): Promise<string> {
  const resolved = path.resolve(artifact.storageKey);
  const storageRoot = `${getStorageRoot()}${path.sep}`;
  if (resolved.startsWith(storageRoot)) {
    await access(resolved);
    return resolved;
  }

  const isSeededHrModel =
    artifact.id === 'art-hr-mdl-01' && artifact.filename === 'hr_model.joblib';
  if (isSeededHrModel) {
    const sampleModelPath = path.resolve(process.cwd(), '..', 'sample_data', artifact.filename);
    await access(sampleModelPath);
    return sampleModelPath;
  }

  throw new Error(
    `Could not locate "${artifact.filename}" for explainability. Re-upload the model or configure shared model storage.`,
  );
}

export function inferM3TargetColumn(csvContent: string, requested?: string): string | null {
  const columns = parseCsvHeader(csvContent);
  if (requested) {
    if (!columns.includes(requested)) {
      throw new Error(`Target column "${requested}" was not found in the uploaded dataset.`);
    }
    return requested;
  }

  const byNormalizedName = new Map(columns.map((column) => [column.toLowerCase(), column]));
  return DEFAULT_TARGET_COLUMNS.map((candidate) => byNormalizedName.get(candidate)).find(
    (column) => column !== undefined,
  ) ?? null;
}

function parseCsvHeader(csvContent: string): string[] {
  const header: string[] = [];
  let value = '';
  let quoted = false;
  const line = csvContent.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      header.push(value.trim());
      value = '';
    } else {
      value += character;
    }
  }

  if (value || line.endsWith(',')) header.push(value.trim());
  return header;
}

export function registeredEndpointConfig(value: unknown): {
  endpointConfig: {
    url: string;
    method: 'POST' | 'GET';
    headers: Record<string, string>;
    prompt_field: string;
    timeout: number;
  };
  redactions: string[];
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Configure a registered LLM endpoint before scanning a live system.');
  }

  const parsed = registeredLlmConfigSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error('Configure a registered LLM endpoint before scanning a live system.');
  }
  const config = parsed.data;

  let endpoint: URL;
  try {
    endpoint = new URL(config.endpointUrl);
  } catch {
    throw new Error('The registered LLM endpoint URL is invalid. Update the system configuration.');
  }
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error('The registered LLM endpoint must use HTTP or HTTPS without embedded credentials.');
  }

  const headers: Record<string, string> = {};
  const redactions: string[] = [];
  if (config.authHeaderName && config.authHeaderValue) {
    if (/[\r\n]/.test(config.authHeaderName) || /[\r\n]/.test(config.authHeaderValue)) {
      throw new Error('The registered endpoint authentication header is invalid.');
    }
    headers[config.authHeaderName] = config.authHeaderValue;
    redactions.push(config.authHeaderValue);
  }
  if (config.systemPrompt) redactions.push(config.systemPrompt);

  return {
    endpointConfig: {
      url: endpoint.toString(),
      method: 'POST',
      headers,
      prompt_field: 'prompt',
      timeout: 10,
    },
    redactions,
  };
}

export function sanitizeEvidence(
  value: unknown,
  extraSecrets: string[] = [],
  key = '',
): unknown {
  if (typeof value === 'string') {
    if (/(?:authorization|password|secret|api[_-]?key|token|credential)/i.test(key)) {
      return '[REDACTED]';
    }

    let sanitized = value;
    const secrets = extraSecrets.filter(Boolean).sort((left, right) => right.length - left.length);
    for (const secret of secrets) sanitized = sanitized.split(secret).join('[REDACTED]');

    sanitized = sanitized
      .replace(/bearer\s+[a-z0-9._-]{12,}/gi, '[REDACTED_SECRET]')
      .replace(/(?:api[_-]?key|password|secret|token)\s*[:=]\s*["']?[a-z0-9._/-]{8,}["']?/gi, '[REDACTED_SECRET]');
    if (/(?:response|output|content|prompt)/i.test(key) && sanitized.length > 500) {
      return `${sanitized.slice(0, 500).trimEnd()}... [truncated]`;
    }
    return sanitized;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeEvidence(item, extraSecrets, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        sanitizeEvidence(childValue, extraSecrets, childKey),
      ]),
    );
  }
  return value;
}

export function m3FailureMessage(error: unknown, operation: string): string {
  if (error instanceof Error && error.name === 'AbortError') {
    return `${operation} timed out. Check that the ML service and registered target are responsive, then retry.`;
  }
  if (error instanceof Error && error.message.includes('ERROR_TARGET_UNREACHABLE')) {
    return 'The registered LLM endpoint could not be reached. Check its URL, network access, and response format, then retry.';
  }
  if (error instanceof Error && error.message.startsWith('Could not read')) return error.message;
  if (error instanceof Error && error.message.startsWith('Could not locate')) return error.message;
  if (error instanceof Error && error.message.startsWith('Target column')) return error.message;
  if (
    error instanceof Error &&
    (error.message.startsWith('Configure ') ||
      error.message.startsWith('The registered ') ||
      error.message.startsWith('The registered endpoint') ||
      error.message.startsWith('The registered LLM endpoint could not be reached') ||
      error.message.startsWith('The dataset exceeds'))
  ) {
    return error.message;
  }
  if (error instanceof Error && error.message.includes('ALLOW_MODEL_LOAD')) {
    return 'Explainability requires trusted model loading. Enable ALLOW_MODEL_LOAD only for a trusted model artifact.';
  }
  return `${operation} could not be completed. Check the ML service, uploaded artifacts, and model-loading configuration, then retry.`;
}
