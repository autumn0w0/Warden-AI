import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { computeAssessmentScore } from '@/lib/scoring/engine';
import type { PersistedScoreSnapshot } from '@/lib/scoring/service';
import type { FindingDomain } from '@/lib/types/finding';
import FullAssessmentRunner from './FullAssessmentRunner';
import RiskScoreCard from './RiskScoreCard';

describe('FullAssessmentRunner', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('labels the M3 step as Explainability rather than Security', () => {
    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk
        runSecurity
        runGovernance
        onComplete={() => {}}
      />,
    );

    const m3Step = screen.getByTestId('runner-step-m3');
    expect(m3Step.textContent).toContain('M3 Explainability');
    expect(m3Step.textContent).not.toContain('Security');
  });

  it('polls M2 queued -> running -> completed before running M3, M4, and scoring in order', async () => {
    const calls: string[] = [];
    let pollCount = 0;
    const onComplete = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);

        if (method === 'POST' && url.endsWith('/run/data-risk')) {
          return new Response(
            JSON.stringify({ data: { jobId: 'job-1', status: 'queued' } }),
            { status: 202 },
          );
        }
        if (method === 'GET' && url.includes('/run/data-risk?jobId=job-1')) {
          pollCount += 1;
          const status = pollCount === 1 ? 'queued' : pollCount === 2 ? 'running' : 'completed';
          return new Response(
            JSON.stringify({ data: { job: { id: 'job-1', status, error: null }, findings: [] } }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
      }),
    );

    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk
        runSecurity
        runGovernance
        onComplete={onComplete}
        pollIntervalMs={5}
        pollTimeoutMs={2000}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });

    expect(calls).toEqual([
      'POST /api/assessments/asmt-1/run/data-risk',
      'GET /api/assessments/asmt-1/run/data-risk?jobId=job-1',
      'GET /api/assessments/asmt-1/run/data-risk?jobId=job-1',
      'GET /api/assessments/asmt-1/run/data-risk?jobId=job-1',
      'POST /api/assessments/asmt-1/run/explainability',
      'POST /api/assessments/asmt-1/run/governance',
      'POST /api/assessments/asmt-1/score',
      'PATCH /api/assessments/asmt-1',
    ]);
    expect(calls.some((c) => c.includes('/run/security'))).toBe(false);
    expect(screen.getByTestId('runner-step-m3-security').textContent).toContain('M3 Mock Security');
  });

  it('runs controlled mock security scan only when explicitly authorized and completes assessment', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    let secPollCount = 0;
    const onComplete = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, url, body: parsedBody });

        if (method === 'POST' && url.endsWith('/run/data-risk')) {
          return new Response(
            JSON.stringify({ data: { jobId: 'job-1', status: 'queued' } }),
            { status: 202 },
          );
        }
        if (method === 'GET' && url.includes('/run/data-risk?jobId=job-1')) {
          return new Response(
            JSON.stringify({ data: { job: { id: 'job-1', status: 'completed', error: null }, findings: [] } }),
            { status: 200 },
          );
        }
        if (method === 'POST' && url.endsWith('/run/security')) {
          return new Response(
            JSON.stringify({ data: { scanId: 'scan-1', status: 'queued' } }),
            { status: 202 },
          );
        }
        if (method === 'GET' && url.includes('/run/security?scanId=scan-1')) {
          secPollCount += 1;
          const status = secPollCount === 1 ? 'running' : 'completed';
          return new Response(
            JSON.stringify({ data: { scan: { id: 'scan-1', status, error: null } } }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
      }),
    );

    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk
        runSecurity
        runGovernance
        onComplete={onComplete}
        pollIntervalMs={5}
        pollTimeoutMs={2000}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });

    const secPost = calls.find((c) => c.method === 'POST' && c.url.endsWith('/run/security'));
    expect(secPost?.body).toEqual({
      authorized: true,
      useMockTarget: true,
    });
    const patchCall = calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/assessments/asmt-1'));
    expect(patchCall?.body).toEqual({ status: 'completed' });
  });

  it('does not mark assessment completed when scoring fails', async () => {
    const calls: string[] = [];
    const onComplete = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);
        if (method === 'POST' && url.endsWith('/score')) {
          return new Response(
            JSON.stringify({ error: { message: 'Unable to compute assessment score.' } }),
            { status: 503 },
          );
        }
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
      }),
    );

    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk={false}
        runSecurity={false}
        runGovernance={false}
        onComplete={onComplete}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Unable to compute assessment score');
    });

    expect(onComplete).not.toHaveBeenCalled();
    expect(calls.some((c) => c.startsWith('PATCH '))).toBe(false);
  });

  it('stops on M2 failure and does not invoke M3, M4, or score', async () => {
    const calls: string[] = [];
    const onComplete = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);

        if (method === 'POST' && url.endsWith('/run/data-risk')) {
          return new Response(
            JSON.stringify({ data: { jobId: 'job-fail', status: 'queued' } }),
            { status: 202 },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              job: { id: 'job-fail', status: 'failed', error: 'ML service unreachable' },
              findings: [],
            },
          }),
          { status: 200 },
        );
      }),
    );

    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk
        runSecurity
        runGovernance
        onComplete={onComplete}
        pollIntervalMs={5}
        pollTimeoutMs={2000}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('ML service unreachable');
    });

    expect(onComplete).not.toHaveBeenCalled();
    expect(calls.some((c) => c.includes('/run/explainability'))).toBe(false);
    expect(calls.some((c) => c.includes('/run/governance'))).toBe(false);
    expect(calls.some((c) => c.endsWith('/score'))).toBe(false);
  });

  it('stops on M2 polling timeout and does not invoke M3, M4, or score', async () => {
    const calls: string[] = [];
    const onComplete = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);

        if (method === 'POST' && url.endsWith('/run/data-risk')) {
          return new Response(
            JSON.stringify({ data: { jobId: 'job-slow', status: 'queued' } }),
            { status: 202 },
          );
        }
        return new Response(
          JSON.stringify({ data: { job: { id: 'job-slow', status: 'running', error: null }, findings: [] } }),
          { status: 200 },
        );
      }),
    );

    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk
        runSecurity
        runGovernance
        onComplete={onComplete}
        pollIntervalMs={10}
        pollTimeoutMs={25}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('timed out');
    });

    expect(onComplete).not.toHaveBeenCalled();
    expect(calls.some((c) => c.includes('/run/governance'))).toBe(false);
    expect(calls.some((c) => c.endsWith('/score'))).toBe(false);
  });

  it('cleans up polling when unmounted while M2 job is still queued', async () => {
    let pollCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (method === 'POST' && url.endsWith('/run/data-risk')) {
          return new Response(
            JSON.stringify({ data: { jobId: 'job-unmount', status: 'queued' } }),
            { status: 202 },
          );
        }
        pollCalls += 1;
        return new Response(
          JSON.stringify({ data: { job: { id: 'job-unmount', status: 'queued', error: null }, findings: [] } }),
          { status: 200 },
        );
      }),
    );

    const { unmount } = render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk
        runSecurity
        runGovernance
        onComplete={() => {}}
        pollIntervalMs={15}
        pollTimeoutMs={2000}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(pollCalls).toBeGreaterThanOrEqual(1);
    });

    const countAtUnmount = pollCalls;
    unmount();

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(pollCalls).toBe(countAtUnmount);
  });

  it('keeps security marked as Not assessed when no security scan was executed', () => {
    const computed = computeAssessmentScore({
      assessmentId: 'asmt-no-sec',
      findings: [],
      assessedDomains: new Set<FindingDomain>([
        'data_quality',
        'fairness',
        'explainability',
        'governance',
      ]),
    });
    const snapshot: PersistedScoreSnapshot = {
      id: 'snap-no-sec',
      assessmentId: 'asmt-no-sec',
      overall: computed.overall,
      band: computed.band,
      coverage: computed.coverage,
      coveragePercent: computed.coveragePercent,
      assessedDomains: computed.assessedDomains,
      notAssessedDomains: computed.notAssessedDomains,
      domains: computed.domains,
      topContributors: computed.topContributors,
      configVersion: computed.configVersion,
      createdAt: '2026-12-02T12:00:00.000Z',
    };

    render(<RiskScoreCard snapshot={snapshot} />);

    expect(screen.getByTestId('score-coverage').textContent).toBe('75% coverage');
    expect(screen.getByText('Security: Not assessed')).toBeDefined();
    expect(screen.getByText('Explainability: Assessed')).toBeDefined();
  });

  it('shows progress bar, retry action on failure, and recovers on retry', async () => {
    let dataRiskAttempts = 0;
    const onComplete = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (method === 'POST' && url.endsWith('/run/data-risk')) {
          dataRiskAttempts += 1;
          if (dataRiskAttempts === 1) {
            return new Response(
              JSON.stringify({ error: { message: 'Temporary ML service error' } }),
              { status: 503 },
            );
          }
          return new Response(
            JSON.stringify({ data: { jobId: 'job-retry', status: 'queued' } }),
            { status: 202 },
          );
        }

        if (method === 'GET' && url.includes('/run/data-risk?jobId=job-retry')) {
          return new Response(
            JSON.stringify({ data: { job: { id: 'job-retry', status: 'completed', error: null }, findings: [] } }),
            { status: 200 },
          );
        }

        if (method === 'POST' && url.endsWith('/run/explainability')) {
          return new Response(JSON.stringify({ data: { findings: [] } }), { status: 200 });
        }

        if (method === 'POST' && url.endsWith('/run/governance')) {
          return new Response(JSON.stringify({ data: { findings: [] } }), { status: 200 });
        }

        if (method === 'POST' && url.endsWith('/score')) {
          return new Response(
            JSON.stringify({ data: { snapshot: { id: 'snap-retry', overall: 15, band: 'Low' } } }),
            { status: 201 },
          );
        }

        if (method === 'PATCH' && url.endsWith('/assessments/asmt-1')) {
          return new Response(JSON.stringify({ data: { id: 'asmt-1', status: 'completed' } }), {
            status: 200,
          });
        }

        return new Response('Not Found', { status: 404 });
      }),
    );

    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk
        runSecurity
        runGovernance
        onComplete={onComplete}
        pollIntervalMs={5}
        pollTimeoutMs={1000}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Temporary ML service error');
    });

    const retryBtn = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });

    const progressBar = screen.getByRole('progressbar');
    expect(progressBar.getAttribute('aria-valuenow')).toBe('100');
  });

  it('stops on M3 mock security failure without calling M4 or scoring', async () => {
    const calls: string[] = [];
    const onComplete = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);

        if (method === 'POST' && url.endsWith('/run/explainability')) {
          return new Response(JSON.stringify({ data: { findings: [] } }), { status: 200 });
        }

        if (method === 'POST' && url.endsWith('/run/security')) {
          return new Response(
            JSON.stringify({ error: { message: 'Security scanner unavailable' } }),
            { status: 503 },
          );
        }

        return new Response('Not Found', { status: 404 });
      }),
    );

    render(
      <FullAssessmentRunner
        assessmentId="asmt-1"
        runDataRisk={false}
        runSecurity
        runGovernance
        onComplete={onComplete}
        pollIntervalMs={5}
        pollTimeoutMs={1000}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Run full assessment/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Security scanner unavailable');
    });

    expect(onComplete).not.toHaveBeenCalled();
    expect(calls.some((c) => c.includes('/run/governance'))).toBe(false);
    expect(calls.some((c) => c.endsWith('/score'))).toBe(false);
    expect(calls.some((c) => c.startsWith('PATCH '))).toBe(false);
  });
});
