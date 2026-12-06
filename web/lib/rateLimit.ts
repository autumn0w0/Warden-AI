import { NextRequest, NextResponse } from 'next/server';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

export type RateLimitPolicyName = 'general' | 'expensive' | 'upload' | 'auth';

export interface RateLimitPolicy {
  name: RateLimitPolicyName;
  limit: number;
  windowSeconds: number;
}

export const RATE_LIMIT_POLICIES: Record<RateLimitPolicyName, RateLimitPolicy> = {
  general: { name: 'general', limit: 60, windowSeconds: 60 },
  expensive: { name: 'expensive', limit: 10, windowSeconds: 60 },
  upload: { name: 'upload', limit: 20, windowSeconds: 60 },
  auth: { name: 'auth', limit: 10, windowSeconds: 60 },
};

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetUnixSeconds: number;
  retryAfterSeconds: number;
  misconfigured?: boolean;
  backendError?: boolean;
}

const memoryBuckets = new Map<string, number[]>();
const upstashLimiters = new Map<RateLimitPolicyName, Ratelimit>();

export function resetInMemoryRateLimiter(): void {
  memoryBuckets.clear();
}

export function isRateLimitExempt(pathname: string): boolean {
  return pathname === '/api/health' || pathname.startsWith('/api/internal/');
}

export function classifyRateLimitPolicy(pathname: string, method: string): RateLimitPolicyName {
  const upperMethod = method.toUpperCase();

  if (pathname.startsWith('/api/auth')) {
    return 'auth';
  }

  if (
    upperMethod === 'POST' &&
    (/^\/api\/assessments\/[^/]+\/run\/(data-risk|explainability|governance|security)$/.test(
      pathname,
    ) ||
      /^\/api\/assessments\/[^/]+\/score$/.test(pathname) ||
      /^\/api\/reports\/[^/]+$/.test(pathname))
  ) {
    return 'expensive';
  }

  if (
    upperMethod === 'POST' &&
    (/^\/api\/assessments\/[^/]+\/artifacts$/.test(pathname) || pathname === '/api/systems')
  ) {
    return 'upload';
  }

  return 'general';
}

export function getClientIdentifier(request: NextRequest): string {
  // On Vercel, x-vercel-forwarded-for is set by the trusted edge proxy and cannot be spoofed.
  const vercelIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelIp) {
    return vercelIp;
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return realIp;
  }

  // Only fall back to x-forwarded-for in non-production local environments.
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) {
      return forwarded;
    }
  }

  return 'unknown-client';
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

function getUpstashLimiter(policy: RateLimitPolicy): Ratelimit | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) {
    return null;
  }

  const cached = upstashLimiters.get(policy.name);
  if (cached) {
    return cached;
  }

  const redis = new Redis({ url, token });
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(policy.limit, `${policy.windowSeconds} s`),
    prefix: `wardenai:rl:${policy.name}`,
  });
  upstashLimiters.set(policy.name, limiter);
  return limiter;
}

function checkInMemoryLimit(identifier: string, policy: RateLimitPolicy): RateLimitDecision {
  const nowMs = Date.now();
  const windowMs = policy.windowSeconds * 1000;
  const key = `${policy.name}:${identifier}`;
  const existing = (memoryBuckets.get(key) ?? []).filter((ts) => nowMs - ts < windowMs);

  if (existing.length >= policy.limit) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    memoryBuckets.set(key, existing);
    return {
      allowed: false,
      limit: policy.limit,
      remaining: 0,
      resetUnixSeconds: Math.ceil((oldest + windowMs) / 1000),
      retryAfterSeconds,
    };
  }

  existing.push(nowMs);
  memoryBuckets.set(key, existing);
  return {
    allowed: true,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - existing.length),
    resetUnixSeconds: Math.ceil((nowMs + windowMs) / 1000),
    retryAfterSeconds: 0,
  };
}

export async function checkRateLimit(
  request: NextRequest,
  policyName: RateLimitPolicyName = classifyRateLimitPolicy(
    request.nextUrl.pathname,
    request.method,
  ),
): Promise<RateLimitDecision> {
  const policy = RATE_LIMIT_POLICIES[policyName];
  const identifier = getClientIdentifier(request);
  const upstash = getUpstashLimiter(policy);

  if (!upstash) {
    if (isProductionEnv()) {
      return {
        allowed: false,
        limit: policy.limit,
        remaining: 0,
        resetUnixSeconds: Math.ceil(Date.now() / 1000) + policy.windowSeconds,
        retryAfterSeconds: policy.windowSeconds,
        misconfigured: true,
      };
    }
    return checkInMemoryLimit(identifier, policy);
  }

  try {
    const result = await upstash.limit(identifier);
    const resetUnixSeconds = Math.ceil(result.reset / 1000);
    const retryAfterSeconds = result.success
      ? 0
      : Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));

    return {
      allowed: result.success,
      limit: result.limit,
      remaining: Math.max(0, result.remaining),
      resetUnixSeconds,
      retryAfterSeconds,
    };
  } catch {
    if (isProductionEnv()) {
      return {
        allowed: false,
        limit: policy.limit,
        remaining: 0,
        resetUnixSeconds: Math.ceil(Date.now() / 1000) + policy.windowSeconds,
        retryAfterSeconds: policy.windowSeconds,
        backendError: true,
      };
    }
    return checkInMemoryLimit(identifier, policy);
  }
}

export async function applyRateLimit(request: NextRequest): Promise<NextResponse | null> {
  const pathname = request.nextUrl.pathname;
  if (!pathname.startsWith('/api/') || isRateLimitExempt(pathname)) {
    return null;
  }

  const decision = await checkRateLimit(request);
  if (decision.allowed) {
    return null;
  }

  if (decision.misconfigured || decision.backendError) {
    return NextResponse.json(
      {
        error: {
          message: 'Service temporarily unavailable. Rate limiting is not ready.',
        },
      },
      {
        status: 503,
        headers: {
          'Retry-After': String(decision.retryAfterSeconds),
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  return NextResponse.json(
    {
      error: {
        message: 'Too many requests. Please wait before trying again.',
      },
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(decision.retryAfterSeconds),
        'X-RateLimit-Limit': String(decision.limit),
        'X-RateLimit-Remaining': String(decision.remaining),
        'X-RateLimit-Reset': String(decision.resetUnixSeconds),
        'Cache-Control': 'no-store',
      },
    },
  );
}
