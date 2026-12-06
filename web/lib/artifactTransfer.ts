import { createHmac, timingSafeEqual } from 'crypto';

const DEFAULT_TRANSFER_TTL_SECONDS = 120;

function getTransferSecret(): string {
  const explicit = (process.env.ARTIFACT_TRANSFER_SECRET || '').trim();
  const mlApiKey = (process.env.ML_SERVICE_API_KEY || '').trim();

  if (process.env.NODE_ENV === 'production') {
    if (!explicit) {
      throw new Error(
        'ARTIFACT_TRANSFER_SECRET must be configured independently in production.',
      );
    }
    if (mlApiKey && explicit === mlApiKey) {
      throw new Error(
        'ARTIFACT_TRANSFER_SECRET must be distinct from ML_SERVICE_API_KEY in production.',
      );
    }
    return explicit;
  }

  const secret = explicit || mlApiKey;
  if (!secret) {
    throw new Error(
      'ARTIFACT_TRANSFER_SECRET or ML_SERVICE_API_KEY is required for large-model transfer.',
    );
  }
  return secret;
}

function signPayload(artifactId: string, assessmentId: string, exp: number, secret: string): string {
  return createHmac('sha256', secret)
    .update(`${artifactId}:${assessmentId}:${exp}`)
    .digest('hex');
}

export function createArtifactTransferToken(
  artifactId: string,
  assessmentId: string,
  ttlSeconds: number = DEFAULT_TRANSFER_TTL_SECONDS,
): { exp: number; sig: string } {
  const secret = getTransferSecret();
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = signPayload(artifactId, assessmentId, exp, secret);
  return { exp, sig };
}

export function verifyArtifactTransferToken(
  artifactId: string,
  assessmentId: string,
  expRaw: string | null,
  sigRaw: string | null,
): boolean {
  if (!expRaw || !sigRaw || !/^\d+$/.test(expRaw) || !/^[a-f0-9]{64}$/i.test(sigRaw)) {
    return false;
  }

  const exp = Number.parseInt(expRaw, 10);
  if (exp < Math.floor(Date.now() / 1000)) {
    return false;
  }

  let secret: string;
  try {
    secret = getTransferSecret();
  } catch {
    return false;
  }

  const expected = signPayload(artifactId, assessmentId, exp, secret);
  const actualBuf = Buffer.from(sigRaw.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function getAppBaseUrl(): string {
  const explicit = (process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }
  const vercelUrl = (process.env.VERCEL_URL || '').trim();
  if (vercelUrl) {
    return vercelUrl.startsWith('http') ? vercelUrl.replace(/\/+$/, '') : `https://${vercelUrl}`;
  }
  if (process.env.NODE_ENV !== 'production') {
    return 'http://localhost:3000';
  }
  throw new Error('APP_BASE_URL or VERCEL_URL must be configured in production for large-model transfer.');
}

export function buildArtifactTransferUrl(artifactId: string, assessmentId: string): string {
  const baseUrl = getAppBaseUrl();
  if (process.env.NODE_ENV === 'production' && !baseUrl.startsWith('https://')) {
    throw new Error('Artifact transfer URL must use HTTPS in production.');
  }
  const { exp, sig } = createArtifactTransferToken(artifactId, assessmentId);
  return `${baseUrl}/api/internal/artifacts/${encodeURIComponent(artifactId)}/transfer?assessmentId=${encodeURIComponent(assessmentId)}&exp=${exp}&sig=${sig}`;
}
