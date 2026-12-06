'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Play, ShieldAlert, XCircle } from 'lucide-react';
import type { DataRiskResult } from '@/lib/types/data-risk';
import type { SecurityScanResult } from '@/lib/types/m3';
import { extractApiErrorMessage } from '@/lib/apiError';
import { ErrorToast } from '@/components/ui/ErrorToast';

interface FullAssessmentRunnerProps {
  assessmentId?: string;
  runDataRisk: boolean;
  runSecurity: boolean;
  runGovernance: boolean;
  onComplete: () => void;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}

type StepStatus = 'pending' | 'running' | 'completed' | 'skipped' | 'failed';

interface StepState {
  id: 'm2' | 'm3' | 'm3-security' | 'm4' | 'score';
  label: string;
  status: StepStatus;
  detail?: string;
}

const DEFAULT_POLL_INTERVAL_MS = 500;
const DEFAULT_POLL_TIMEOUT_MS = 60_000;

function buildInitialSteps(): StepState[] {
  return [
    { id: 'm2', label: 'M2 Data & Fairness', status: 'pending' },
    { id: 'm3', label: 'M3 Explainability', status: 'pending' },
    { id: 'm3-security', label: 'M3 Mock Security', status: 'pending' },
    { id: 'm4', label: 'M4 Governance Mapping', status: 'pending' },
    { id: 'score', label: 'M5 Risk Score & Complete', status: 'pending' },
  ];
}

export default function FullAssessmentRunner({
  assessmentId,
  runDataRisk,
  runSecurity,
  runGovernance,
  onComplete,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  pollTimeoutMs = DEFAULT_POLL_TIMEOUT_MS,
}: FullAssessmentRunnerProps) {
  const [running, setRunning] = useState(false);
  const [authorizeMockSecurity, setAuthorizeMockSecurity] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [steps, setSteps] = useState<StepState[]>(buildInitialSteps);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setStep = (id: StepState['id'], status: StepStatus, detail?: string) => {
    if (!mountedRef.current) return;
    setSteps((prev) =>
      prev.map((step) => (step.id === id ? { ...step, status, detail } : step)),
    );
  };

  const runStepRequest = async <T = unknown>(
    url: string,
    method: 'POST' | 'PATCH',
    body: Record<string, unknown>,
  ): Promise<T> => {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(extractApiErrorMessage(payload, `Step failed (${response.status})`));
    }
    return (payload as { data?: T } | null)?.data as T;
  };

  const waitForM2Completion = async (targetAssessmentId: string, jobId: string) => {
    const startedAt = Date.now();
    const statusUrl = `/api/assessments/${encodeURIComponent(targetAssessmentId)}/run/data-risk?jobId=${encodeURIComponent(jobId)}`;

    while (mountedRef.current) {
      const response = await fetch(statusUrl);
      const payload = (await response.json().catch(() => null)) as
        | { data?: DataRiskResult | null; error?: { message?: string } }
        | null;

      if (!response.ok) {
        throw new Error(
          payload?.error?.message ?? `Unable to check M2 job status (${response.status})`,
        );
      }

      const job = payload?.data?.job;
      if (!job) {
        throw new Error('M2 job status was not found.');
      }

      if (job.status === 'completed') {
        return;
      }

      if (job.status === 'failed') {
        throw new Error(job.error || 'M2 data & fairness analysis failed.');
      }

      setStep('m2', 'running', job.status === 'running' ? 'Running…' : 'Queued…');

      if (Date.now() - startedAt >= pollTimeoutMs) {
        throw new Error('M2 data & fairness analysis timed out.');
      }

      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  };

  const waitForSecurityCompletion = async (targetAssessmentId: string, scanId: string) => {
    const startedAt = Date.now();
    const statusUrl = `/api/assessments/${encodeURIComponent(targetAssessmentId)}/run/security?scanId=${encodeURIComponent(scanId)}`;

    while (mountedRef.current) {
      const response = await fetch(statusUrl);
      const payload = (await response.json().catch(() => null)) as
        | { data?: { scan?: SecurityScanResult | null } | null; error?: { message?: string } }
        | null;

      if (!response.ok) {
        throw new Error(
          payload?.error?.message ?? `Unable to check security scan status (${response.status})`,
        );
      }

      const scan = payload?.data?.scan;
      if (!scan) {
        throw new Error('M3 security scan status was not found.');
      }

      if (scan.status === 'completed') {
        return;
      }

      if (scan.status === 'failed') {
        throw new Error(scan.error || 'M3 security scan failed.');
      }

      setStep('m3-security', 'running', scan.status === 'running' ? 'Running…' : 'Queued…');

      if (Date.now() - startedAt >= pollTimeoutMs) {
        throw new Error('M3 security scan timed out.');
      }

      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  };

  const handleRunFullAssessment = async () => {
    if (!assessmentId || running) return;
    setRunning(true);
    setError(null);
    setSuccessMessage(null);
    setSteps(buildInitialSteps());

    try {
      if (runDataRisk) {
        setStep('m2', 'running', 'Starting…');
        const m2Start = await runStepRequest<{ jobId?: string; status?: string }>(
          `/api/assessments/${encodeURIComponent(assessmentId)}/run/data-risk`,
          'POST',
          {},
        );
        if (!m2Start?.jobId) {
          throw new Error('M2 job ID was not returned.');
        }
        await waitForM2Completion(assessmentId, m2Start.jobId);
        if (!mountedRef.current) return;
        setStep('m2', 'completed');
      } else {
        setStep('m2', 'skipped', 'Disabled in scope');
      }

      if (runSecurity) {
        setStep('m3', 'running', 'Computing SHAP…');
        const explainabilityPromise = runStepRequest(
          `/api/assessments/${encodeURIComponent(assessmentId)}/run/explainability`,
          'POST',
          { operation: 'global' },
        ).then(() => {
          setStep('m3', 'completed');
        });

        const securityPromise = authorizeMockSecurity
          ? (async () => {
              setStep('m3-security', 'running', 'Starting…');
              const secStart = await runStepRequest<{ scanId?: string }>(
                `/api/assessments/${encodeURIComponent(assessmentId)}/run/security`,
                'POST',
                {
                  authorized: true,
                  useMockTarget: true,
                },
              );
              if (!secStart?.scanId) {
                throw new Error('M3 security scan ID was not returned.');
              }
              await waitForSecurityCompletion(assessmentId, secStart.scanId);
              setStep('m3-security', 'completed');
            })()
          : Promise.resolve().then(() => {
              setStep('m3-security', 'skipped', 'Consent not given');
            });

        await Promise.all([explainabilityPromise, securityPromise]);
        if (!mountedRef.current) return;
      } else {
        setStep('m3', 'skipped', 'Disabled in scope');
        setStep('m3-security', 'skipped', 'Disabled in scope');
      }

      if (runGovernance) {
        setStep('m4', 'running');
        await runStepRequest(
          `/api/assessments/${encodeURIComponent(assessmentId)}/run/governance`,
          'POST',
          { summarizeWithLlm: false },
        );
        if (!mountedRef.current) return;
        setStep('m4', 'completed');
      } else {
        setStep('m4', 'skipped', 'Disabled in scope');
      }

      setStep('score', 'running', 'Scoring…');
      await runStepRequest(
        `/api/assessments/${encodeURIComponent(assessmentId)}/score`,
        'POST',
        {},
      );
      if (!mountedRef.current) return;

      setStep('score', 'running', 'Completing…');
      await runStepRequest(
        `/api/assessments/${encodeURIComponent(assessmentId)}`,
        'PATCH',
        { status: 'completed' },
      );
      if (!mountedRef.current) return;

      setStep('score', 'completed');
      setSuccessMessage('Assessment completed and risk score updated.');
      onComplete();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const message = err instanceof Error ? err.message : 'Full assessment run failed.';
      setError(`${message} Check service status and click Retry to run again.`);
      setSteps((prev) =>
        prev.map((step) =>
          step.status === 'running' ? { ...step, status: 'failed', detail: message } : step,
        ),
      );
    } finally {
      if (mountedRef.current) {
        setRunning(false);
      }
    }
  };

  const completedStepsCount = steps.filter(
    (s) => s.status === 'completed' || s.status === 'skipped',
  ).length;
  const progressPercent = Math.round((completedStepsCount / steps.length) * 100);
  const activeStep = steps.find((s) => s.status === 'running');

  return (
    <div className="bg-white p-4 rounded-2xl border border-[#E8DFD5] shadow-xs space-y-3">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[#6B5A5F]">
          <span data-testid="runner-progress-label">
            {activeStep
              ? `Running: ${activeStep.label}${activeStep.detail ? ` (${activeStep.detail})` : ''}`
              : running
                ? 'Preparing assessment…'
                : completedStepsCount === steps.length
                  ? 'All enabled stages finished'
                  : 'Ready to run full assessment'}
          </span>
          <span className="font-mono font-semibold text-[#2A0913]">{progressPercent}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Full assessment progress"
          className="h-1.5 w-full rounded-full bg-[#EFE8E0] overflow-hidden"
        >
          <div
            className="h-full bg-[#5C1A2B] transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {steps.map((step) => (
            <span
              key={step.id}
              data-testid={`runner-step-${step.id}`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
                step.status === 'completed'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : step.status === 'running'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : step.status === 'failed'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-[#FAF6F0] border-[#E8DFD5] text-[#6B5A5F]'
              }`}
            >
              {step.status === 'completed' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : step.status === 'running' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : step.status === 'failed' ? (
                <XCircle className="w-3.5 h-3.5" />
              ) : null}
              <span>{step.label}</span>
              {step.detail && step.status === 'running' && (
                <span className="text-[10px] opacity-80">({step.detail})</span>
              )}
            </span>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void handleRunFullAssessment()}
          disabled={!assessmentId || running}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#5C1A2B] hover:bg-[#4A101D] disabled:opacity-50 transition"
        >
          {running ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          )}
          {running ? 'Running assessment…' : 'Run full assessment'}
        </button>
      </div>

      {runSecurity && (
        <label className="flex items-center gap-2 text-xs text-[#4A2D35] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={authorizeMockSecurity}
            disabled={running}
            onChange={(event) => setAuthorizeMockSecurity(event.target.checked)}
            className="rounded border-[#D5C7B8] text-[#5C1A2B] focus:ring-[#5C1A2B]"
          />
          <ShieldAlert className="w-3.5 h-3.5 text-[#5C1A2B] shrink-0" />
          <span>
            Authorize controlled mock security scan (<code>mock_vulnerable</code> target only)
          </span>
        </label>
      )}

      <ErrorToast
        message={error}
        variant="error"
        actionLabel="Retry"
        onAction={() => void handleRunFullAssessment()}
        onDismiss={() => setError(null)}
      />
      <ErrorToast
        message={successMessage}
        variant="success"
        onDismiss={() => setSuccessMessage(null)}
      />
    </div>
  );
}
