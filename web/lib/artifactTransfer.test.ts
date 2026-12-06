import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildArtifactTransferUrl,
  createArtifactTransferToken,
  verifyArtifactTransferToken,
} from './artifactTransfer';

describe('artifactTransfer', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('creates and verifies short-lived HMAC transfer tokens scoped to artifact and assessment', () => {
    vi.stubEnv('ARTIFACT_TRANSFER_SECRET', 'transfer-secret-123');

    const { exp, sig } = createArtifactTransferToken('art-1', 'asmt-1', 120);
    expect(verifyArtifactTransferToken('art-1', 'asmt-1', String(exp), sig)).toBe(true);
    expect(verifyArtifactTransferToken('art-2', 'asmt-1', String(exp), sig)).toBe(false);
    expect(verifyArtifactTransferToken('art-1', 'asmt-2', String(exp), sig)).toBe(false);
  });

  it('rejects expired or tampered tokens', () => {
    vi.stubEnv('ARTIFACT_TRANSFER_SECRET', 'transfer-secret-123');

    const expired = createArtifactTransferToken('art-1', 'asmt-1', -10);
    expect(verifyArtifactTransferToken('art-1', 'asmt-1', String(expired.exp), expired.sig)).toBe(
      false,
    );

    const valid = createArtifactTransferToken('art-1', 'asmt-1', 120);
    expect(
      verifyArtifactTransferToken('art-1', 'asmt-1', String(valid.exp), 'a'.repeat(64)),
    ).toBe(false);
  });

  it('requires HTTPS in production when building transfer URLs', () => {
    vi.stubEnv('ARTIFACT_TRANSFER_SECRET', 'transfer-secret-123');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_BASE_URL', 'http://insecure.example.com');

    expect(() => buildArtifactTransferUrl('art-1', 'asmt-1')).toThrow(/must use HTTPS/i);

    vi.stubEnv('APP_BASE_URL', 'https://wardenai.example.com');
    const url = buildArtifactTransferUrl('art-1', 'asmt-1');
    expect(url.startsWith('https://wardenai.example.com/api/internal/artifacts/art-1/transfer?')).toBe(
      true,
    );
  });

  it('requires ARTIFACT_TRANSFER_SECRET to be independent from ML_SERVICE_API_KEY in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ML_SERVICE_API_KEY', 'shared-key');
    vi.stubEnv('ARTIFACT_TRANSFER_SECRET', '');
    expect(() => createArtifactTransferToken('art-1', 'asmt-1')).toThrow(/independently/i);

    vi.stubEnv('ARTIFACT_TRANSFER_SECRET', 'shared-key');
    expect(() => createArtifactTransferToken('art-1', 'asmt-1')).toThrow(/distinct/i);
  });
});
