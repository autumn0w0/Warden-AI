import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const upstashMocks = vi.hoisted(() => ({
  limit: vi.fn(),
  slidingWindow: vi.fn(() => 'mock-sliding-window'),
}));

vi.mock('@upstash/redis', () => ({
  Redis: class {
    constructor(public config: { url: string; token: string }) {}
  },
}));

vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = upstashMocks.limit;
    },
    {
      slidingWindow: upstashMocks.slidingWindow,
    },
  ),
}));

import {
  applyRateLimit,
  classifyRateLimitPolicy,
  getClientIdentifier,
  RATE_LIMIT_POLICIES,
  resetInMemoryRateLimiter,
} from './rateLimit';

describe('rateLimit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetInMemoryRateLimiter();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('classifies general, expensive, upload, and auth endpoints accurately', () => {
    expect(classifyRateLimitPolicy('/api/assessments/a1/run/data-risk', 'POST')).toBe('expensive');
    expect(classifyRateLimitPolicy('/api/assessments/a1/run/explainability', 'POST')).toBe('expensive');
    expect(classifyRateLimitPolicy('/api/assessments/a1/run/governance', 'POST')).toBe('expensive');
    expect(classifyRateLimitPolicy('/api/assessments/a1/run/security', 'POST')).toBe('expensive');
    expect(classifyRateLimitPolicy('/api/assessments/a1/score', 'POST')).toBe('expensive');
    expect(classifyRateLimitPolicy('/api/assessments/a1/run/data-risk', 'GET')).toBe('general');
    expect(classifyRateLimitPolicy('/api/assessments/a1/artifacts', 'POST')).toBe('upload');
    expect(classifyRateLimitPolicy('/api/systems', 'POST')).toBe('upload');
    expect(classifyRateLimitPolicy('/api/auth/signin', 'POST')).toBe('auth');
    expect(classifyRateLimitPolicy('/api/systems', 'GET')).toBe('general');
  });

  it('allows requests below the limit and returns 429 with Retry-After when exceeded', async () => {
    const req = () =>
      new NextRequest('http://localhost:3000/api/assessments/a1/run/data-risk', {
        method: 'POST',
        headers: { 'x-real-ip': '203.0.113.10' },
      });

    for (let i = 0; i < RATE_LIMIT_POLICIES.expensive.limit; i += 1) {
      const res = await applyRateLimit(req());
      expect(res).toBeNull();
    }

    const blocked = await applyRateLimit(req());
    expect(blocked).not.toBeNull();
    expect(blocked?.status).toBe(429);
    const retryAfter = Number(blocked?.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    const body = (await blocked?.json()) as { error: { message: string } };
    expect(body.error.message).toMatch(/Too many requests/i);
  });

  it('excludes /api/health and /api/internal/* from rate limiting even in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');

    const healthReq = new NextRequest('https://wardenai.example.com/api/health');
    const transferReq = new NextRequest(
      'https://wardenai.example.com/api/internal/artifacts/art-1/transfer',
    );

    expect(await applyRateLimit(healthReq)).toBeNull();
    expect(await applyRateLimit(transferReq)).toBeNull();
  });

  it('fails closed (503) in production when Upstash Redis configuration is missing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');

    const req = new NextRequest('https://wardenai.example.com/api/systems', {
      headers: { 'x-vercel-forwarded-for': '198.51.100.5' },
    });
    const res = await applyRateLimit(req);

    expect(res?.status).toBe(503);
    const text = await res?.text();
    expect(text).not.toContain('UPSTASH');
  });

  it('fails closed (503) in production when Redis throws without leaking credentials', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://secret-redis.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'super-secret-redis-token');
    upstashMocks.limit.mockRejectedValueOnce(new Error('Connection failed to secret-redis.upstash.io'));

    const req = new NextRequest('https://wardenai.example.com/api/systems', {
      headers: { 'x-vercel-forwarded-for': '198.51.100.5' },
    });
    const res = await applyRateLimit(req);

    expect(res?.status).toBe(503);
    const text = await res?.text();
    expect(text).not.toContain('secret-redis');
    expect(text).not.toContain('super-secret-redis-token');
  });

  it('uses trusted Vercel headers and ignores spoofed X-Forwarded-For in production', () => {
    vi.stubEnv('NODE_ENV', 'production');

    const spoofedOnly = new NextRequest('https://wardenai.example.com/api/systems', {
      headers: { 'x-forwarded-for': '1.2.3.4' },
    });
    expect(getClientIdentifier(spoofedOnly)).toBe('unknown-client');

    const vercelTrusted = new NextRequest('https://wardenai.example.com/api/systems', {
      headers: {
        'x-forwarded-for': '1.2.3.4',
        'x-vercel-forwarded-for': '198.51.100.42, 10.0.0.1',
      },
    });
    expect(getClientIdentifier(vercelTrusted)).toBe('198.51.100.42');
  });
});
