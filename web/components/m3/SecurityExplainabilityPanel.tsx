'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Play, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import type { ExplainabilityResult, SecurityScanResult, SecurityTestResult } from '@/lib/types/m3';
import type { FindingSeverity } from '@/lib/types/finding';

type ApiResponse<T> = {
  data?: T | null;
  error?: { message?: string };
};

type SecurityApiData = {
  scan: SecurityScanResult | null;
  registeredTargetAvailable: boolean;
};

const severityStyles: Record<FindingSeverity, string> = {
  low: 'bg-stone-100 text-stone-700',
  medium: 'bg-amber-100 text-amber-900',
  high: 'bg-rose-100 text-rose-900',
  critical: 'bg-[#5C1A2B] text-white',
};

function errorMessage(payload: ApiResponse<unknown>, fallback: string) {
  return payload.error?.message || fallback;
}

async function getJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url, { cache: 'no-store' });
  const payload = (await response.json()) as ApiResponse<T>;
  if (!response.ok) throw new Error(errorMessage(payload, 'Unable to load M3 results.'));
  return payload.data ?? null;
}

function isRunning(scan: SecurityScanResult | null) {
  return scan?.status === 'queued' || scan?.status === 'running';
}

function displayValue(value: unknown) {
  if (value === null || value === undefined) return 'Not available';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function groupByOwasp(results: SecurityTestResult[]) {
  const groups = new Map<string, SecurityTestResult[]>();
  for (const result of results) {
    const current = groups.get(result.owaspRef) ?? [];
    current.push(result);
    groups.set(result.owaspRef, current);
  }
  return Array.from(groups, ([owaspRef, items]) => ({ owaspRef, items }));
}

function securityChartData(results: SecurityTestResult[]) {
  const groups = new Map<string, number>();
  for (const result of results) {
    if (!result.passed) groups.set(result.owaspRef, (groups.get(result.owaspRef) ?? 0) + 1);
  }
  return Array.from(groups, ([category, vulnerabilities]) => ({ category, vulnerabilities }));
}

function EvidenceDetails({ result, recommendation }: { result: SecurityTestResult; recommendation?: string }) {
  const prompt = result.evidence.prompt;
  const response = result.evidence.response_excerpt;
  return (
    <details className="rounded-xl border border-stone-200 bg-white">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4">
        <span
          className={`rounded-md px-2.5 py-1 text-xs font-bold uppercase ${
            result.passed ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
          }`}
        >
          {result.passed ? 'Passed' : 'Vulnerable'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-stone-900">{result.title}</span>
          <span className="mt-1 block text-xs text-stone-500">
            {result.testId} · {result.mitreAtlasRef}
          </span>
        </span>
        <span className={`rounded-md px-2 py-1 text-xs font-bold uppercase ${severityStyles[result.severity]}`}>
          {result.severity}
        </span>
        <span className="text-xs font-medium text-[#5C1A2B]">Evidence</span>
      </summary>
      <div className="space-y-4 border-t border-stone-100 bg-stone-50 p-4">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500">Probe prompt</h4>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 text-xs text-stone-700">
            {typeof prompt === 'string' ? prompt : 'Prompt evidence is unavailable.'}
          </pre>
        </div>
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500">Redacted response</h4>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 text-xs text-stone-700">
            {typeof response === 'string' ? response : 'No response excerpt was returned.'}
          </pre>
        </div>
        {recommendation && (
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500">Recommendation</h4>
            <p className="mt-1 text-sm text-stone-700">{recommendation}</p>
          </div>
        )}
      </div>
    </details>
  );
}

export default function SecurityExplainabilityPanel({ assessmentId }: { assessmentId?: string }) {
  const [security, setSecurity] = useState<SecurityApiData | null>(null);
  const [securityLoading, setSecurityLoading] = useState(true);
  const [securityStarting, setSecurityStarting] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [useMockTarget, setUseMockTarget] = useState(true);
  const [authorizedBy, setAuthorizedBy] = useState('');
  const [consent, setConsent] = useState(false);

  const [explainability, setExplainability] = useState<ExplainabilityResult | null>(null);
  const [explainabilityLoading, setExplainabilityLoading] = useState(true);
  const [globalStarting, setGlobalStarting] = useState(false);
  const [localStarting, setLocalStarting] = useState(false);
  const [explainabilityError, setExplainabilityError] = useState<string | null>(null);
  const [rowIndex, setRowIndex] = useState(0);
  const [targetColumn, setTargetColumn] = useState('');

  const securityUrl = assessmentId
    ? `/api/assessments/${encodeURIComponent(assessmentId)}/run/security`
    : '';
  const explainabilityUrl = assessmentId
    ? `/api/assessments/${encodeURIComponent(assessmentId)}/run/explainability`
    : '';

  const loadSecurity = useCallback(
    async (scanId?: string) => {
      if (!securityUrl) return;
      const url = scanId ? `${securityUrl}?scanId=${encodeURIComponent(scanId)}` : securityUrl;
      setSecurity(await getJson<SecurityApiData>(url));
      setSecurityError(null);
    },
    [securityUrl],
  );

  useEffect(() => {
    let active = true;
    if (!assessmentId) return;

    getJson<SecurityApiData>(securityUrl)
      .then((result) => {
        if (active) setSecurity(result);
      })
      .catch((error: unknown) => {
        if (active) setSecurityError(error instanceof Error ? error.message : 'Unable to load security results.');
      })
      .finally(() => {
        if (active) setSecurityLoading(false);
      });

    getJson<ExplainabilityResult>(explainabilityUrl)
      .then((result) => {
        if (active) setExplainability(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setExplainabilityError(
            error instanceof Error ? error.message : 'Unable to load explainability results.',
          );
        }
      })
      .finally(() => {
        if (active) setExplainabilityLoading(false);
      });

    return () => {
      active = false;
    };
  }, [assessmentId, explainabilityUrl, securityUrl]);

  const scan = security?.scan ?? null;
  const scanRunning = isRunning(scan);

  useEffect(() => {
    if (!scanRunning || !securityUrl || !scan) return;
    const timer = window.setInterval(() => {
      loadSecurity(scan.id).catch((error: unknown) => {
        setSecurityError(error instanceof Error ? error.message : 'Unable to poll security scan status.');
      });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [loadSecurity, scan, scanRunning, securityUrl]);

  const categoryGroups = useMemo(() => groupByOwasp(scan?.testResults ?? []), [scan]);
  const vulnerabilityData = useMemo(
    () => securityChartData(scan?.testResults ?? []),
    [scan],
  );
  const recommendationByFinding = useMemo(
    () => new Map((scan?.findings ?? []).map((finding) => [finding.checkId, finding.recommendation])),
    [scan],
  );

  const startSecurityScan = async () => {
    if (!assessmentId || !consent || authorizedBy.trim().length < 2) return;
    setSecurityStarting(true);
    setSecurityError(null);
    try {
      const response = await fetch(securityUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorized: true,
          authorizedBy: authorizedBy.trim(),
          useMockTarget,
        }),
      });
      const payload = (await response.json()) as ApiResponse<{ scanId?: string }>;
      if (!response.ok) throw new Error(errorMessage(payload, 'Unable to start the security scan.'));
      await loadSecurity(payload.data?.scanId);
    } catch (error: unknown) {
      setSecurityError(error instanceof Error ? error.message : 'Unable to start the security scan.');
    } finally {
      setSecurityStarting(false);
    }
  };

  const runExplainability = async (operation: 'global' | 'local') => {
    if (!assessmentId) return;
    const setStarting = operation === 'global' ? setGlobalStarting : setLocalStarting;
    setStarting(true);
    setExplainabilityError(null);
    try {
      const response = await fetch(explainabilityUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation,
          rowIndex,
          ...(targetColumn.trim() ? { targetColumn: targetColumn.trim() } : {}),
        }),
      });
      const payload = (await response.json()) as ApiResponse<ExplainabilityResult>;
      if (!response.ok) {
        throw new Error(errorMessage(payload, 'Unable to run explainability analysis.'));
      }
      setExplainability(payload.data ?? null);
    } catch (error: unknown) {
      setExplainabilityError(
        error instanceof Error ? error.message : 'Unable to run explainability analysis.',
      );
    } finally {
      setStarting(false);
    }
  };

  if (!assessmentId) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-stone-600">
          Create an assessment and upload a dataset and trusted model before using Security &amp; Explainability.
        </CardContent>
      </Card>
    );
  }

  if (securityLoading || explainabilityLoading) {
    return <LoadingSpinner label="Loading Security & Explainability results..." />;
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="m3-security-heading" className="space-y-4">
        <Card>
          <CardContent className="space-y-4 py-5">
            <div>
              <h2 id="m3-security-heading" className="font-serif text-2xl font-bold text-[#380914]">
                Security scan
              </h2>
              <p className="mt-1 text-sm text-stone-600">
                Run bounded OWASP LLM probes. Evidence is redacted before it is stored or displayed.
              </p>
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <input
                type="checkbox"
                checked={useMockTarget}
                onChange={(event) => setUseMockTarget(event.target.checked)}
                disabled={scanRunning || securityStarting || !security?.registeredTargetAvailable}
                className="mt-0.5 accent-[#5C1A2B]"
              />
              <span>
                <span className="block font-semibold">Use built-in vulnerable demo app</span>
                <span className="mt-1 block">
                  The deterministic mock is the default target. Turn this off only to test the endpoint registered
                  for this AI system.
                </span>
                {!security?.registeredTargetAvailable && (
                  <span className="mt-1 block text-xs">No registered live endpoint is configured for this system.</span>
                )}
              </span>
            </label>

            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-stone-600" htmlFor="m3-authorized-by">
                  Authorizing user
                  <input
                    id="m3-authorized-by"
                    value={authorizedBy}
                    onChange={(event) => setAuthorizedBy(event.target.value)}
                    autoComplete="name"
                    maxLength={120}
                    placeholder="Name of the person authorizing this scan"
                    disabled={scanRunning || securityStarting}
                    className="mt-1 block w-full max-w-md rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#5C1A2B] focus:ring-2 focus:ring-[#5C1A2B]/15"
                  />
                </label>
                <label className="flex items-start gap-2 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                    disabled={scanRunning || securityStarting}
                    className="mt-1 accent-[#5C1A2B]"
                  />
                  <span>I am authorised to test this system and consent to running the security scan.</span>
                </label>
              </div>
              <button
                type="button"
                onClick={startSecurityScan}
                disabled={!consent || authorizedBy.trim().length < 2 || scanRunning || securityStarting}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#5C1A2B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#722136] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {scanRunning || securityStarting ? (
                  <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
                {scanRunning || securityStarting ? 'Scan in progress…' : scan ? 'Run scan again' : 'Run security scan'}
              </button>
            </div>
          </CardContent>
        </Card>

        {securityError && (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Unable to complete the security request</p>
              <p className="mt-1">{securityError}</p>
            </div>
          </div>
        )}

        {scanRunning && <LoadingSpinner label="Running the bounded security probe suite…" />}
        {scan?.status === 'failed' && !securityError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <p className="font-semibold">Security scan failed</p>
            <p className="mt-1">{scan.error || 'The scan failed without a detailed error.'}</p>
          </div>
        )}

        {scan?.status === 'completed' && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Tests run', scan.testResults.length.toString()],
                ['Vulnerabilities', scan.testResults.filter((item) => !item.passed).length.toString()],
                ['Passed', scan.testResults.filter((item) => item.passed).length.toString()],
                ['Security risk', `${Math.round((scan.domainRisk ?? 0) * 100)} / 100`],
              ].map(([label, value]) => (
                <Card key={label}>
                  <CardContent className="space-y-2">
                    <p className="text-sm font-medium text-stone-600">{label}</p>
                    <p className="font-serif text-3xl font-bold text-[#380914]">{value}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="text-xs text-stone-500">
              Consent recorded for <span className="font-semibold">{scan.authorizedBy}</span> at{' '}
              {new Date(scan.authorizedAt).toLocaleString()} · Target:{' '}
              {scan.targetType === 'mock_vulnerable' ? 'built-in vulnerable demo' : 'registered endpoint'}
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Vulnerabilities by OWASP LLM category</CardTitle>
                  <p className="mt-1 text-sm text-stone-500">Count of probes that exposed a weakness per OWASP category.</p>
                </CardHeader>
                <CardContent>
                  {vulnerabilityData.length ? (
                    <div className="h-72" aria-label="Vulnerabilities by OWASP LLM category chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={vulnerabilityData} margin={{ top: 12, right: 12, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="category" tick={{ fontSize: 12 }} />
                          <YAxis allowDecimals={false} />
                          <Tooltip />
                          <Bar dataKey="vulnerabilities" name="Vulnerabilities" fill="#9F3348" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="flex h-64 items-center justify-center text-center text-sm text-stone-500">
                      No vulnerabilities were detected by this scan.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>OWASP security test results</CardTitle>
                  <p className="mt-1 text-sm text-stone-500">Expand a probe to review its prompt and redacted response.</p>
                </CardHeader>
                <CardContent className="space-y-4">
                  {categoryGroups.map(({ owaspRef, items }) => (
                    <section key={owaspRef} aria-labelledby={`m3-category-${owaspRef}`}>
                      <h3 id={`m3-category-${owaspRef}`} className="mb-2 text-sm font-bold text-[#380914]">
                        {owaspRef} · {items[0]?.category.replaceAll('_', ' ')}
                      </h3>
                      <div className="space-y-2">
                        {items.map((item) => (
                          <EvidenceDetails
                            key={item.testId}
                            result={item}
                            recommendation={recommendationByFinding.get(item.testId)}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </CardContent>
              </Card>
            </div>
          </>
        )}

        {!scan && !securityError && (
          <Card>
            <CardContent className="py-8 text-center text-sm text-stone-600">
              No security scan results yet. Confirm authorization and run the scan to review the demo or registered target.
            </CardContent>
          </Card>
        )}
      </section>

      <section aria-labelledby="m3-explainability-heading" className="space-y-4">
        <Card>
          <CardContent className="space-y-4 py-5">
            <div>
              <h2 id="m3-explainability-heading" className="font-serif text-2xl font-bold text-[#380914]">
                Explainability
              </h2>
              <p className="mt-1 text-sm text-stone-600">
                Compute global SHAP importance, then explain an individual dataset row with signed feature contributions.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
              <label className="block text-xs font-semibold text-stone-600" htmlFor="m3-target-column">
                Outcome column (optional)
                <input
                  id="m3-target-column"
                  value={targetColumn}
                  onChange={(event) => setTargetColumn(event.target.value)}
                  placeholder="Auto-detect, e.g. hired"
                  disabled={globalStarting || localStarting}
                  className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#5C1A2B] focus:ring-2 focus:ring-[#5C1A2B]/15"
                />
              </label>
              <label className="block text-xs font-semibold text-stone-600" htmlFor="m3-row-index">
                Dataset row index (starts at 0)
                <input
                  id="m3-row-index"
                  type="number"
                  min={0}
                  max={199}
                  value={rowIndex}
                  onChange={(event) => setRowIndex(Math.max(0, Number(event.target.value) || 0))}
                  disabled={globalStarting || localStarting}
                  className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#5C1A2B] focus:ring-2 focus:ring-[#5C1A2B]/15"
                />
              </label>
              <button
                type="button"
                onClick={() => runExplainability('global')}
                disabled={globalStarting || localStarting}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#5C1A2B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#722136] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {globalStarting ? (
                  <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
                {globalStarting ? 'Computing…' : explainability ? 'Re-run global SHAP' : 'Run global SHAP'}
              </button>
            </div>
          </CardContent>
        </Card>

        {explainabilityError && (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Unable to complete explainability analysis</p>
              <p className="mt-1">{explainabilityError}</p>
            </div>
          </div>
        )}

        {!explainability && !explainabilityError && (
          <Card>
            <CardContent className="py-8 text-center text-sm text-stone-600">
              No SHAP results yet. Upload a dataset and trusted model, then run global SHAP analysis.
            </CardContent>
          </Card>
        )}

        {explainability && (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardContent className="space-y-2">
                  <p className="text-sm font-medium text-stone-600">Explainability risk</p>
                  <p className="font-serif text-3xl font-bold text-[#380914]">
                    {Math.round(explainability.domainRisk * 100)} <span className="text-sm">/ 100</span>
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-2">
                  <p className="text-sm font-medium text-stone-600">Explainer</p>
                  <p className="font-serif text-xl font-bold text-[#380914]">{explainability.explainerType}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-2">
                  <p className="text-sm font-medium text-stone-600">Stability score</p>
                  <p className="font-serif text-3xl font-bold text-[#380914]">
                    {explainability.stabilityScore.toFixed(2)}
                  </p>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Global feature importance (SHAP)</CardTitle>
                  <p className="mt-1 text-sm text-stone-500">Mean absolute contribution across the analyzed dataset sample.</p>
                </CardHeader>
                <CardContent>
                  {explainability.featureImportances.length ? (
                    <div className="h-80" aria-label="SHAP global feature importance chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={explainability.featureImportances}
                          layout="vertical"
                          margin={{ top: 8, right: 20, left: 16, bottom: 8 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                          <XAxis type="number" />
                          <YAxis type="category" dataKey="feature" width={120} tick={{ fontSize: 11 }} />
                          <Tooltip formatter={(value) => [Number(value).toFixed(4), 'Mean |SHAP|']} />
                          <Bar dataKey="importance" name="Mean |SHAP|" radius={[0, 6, 6, 0]}>
                            {explainability.featureImportances.map((item) => (
                              <Cell
                                key={item.feature}
                                fill={item.is_sensitive ? '#B45309' : '#5C1A2B'}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="flex h-64 items-center justify-center text-sm text-stone-500">
                      The model did not return global feature importances.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Explain an individual prediction</CardTitle>
                  <p className="mt-1 text-sm text-stone-500">
                    Contributions show how each feature moves the prediction relative to the baseline.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  <button
                    type="button"
                    onClick={() => runExplainability('local')}
                    disabled={localStarting || globalStarting}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#5C1A2B] px-4 py-2 text-sm font-semibold text-[#5C1A2B] transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {localStarting && <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {localStarting ? 'Explaining…' : 'Explain selected row'}
                  </button>

                  {explainability.localExplanation ? (
                    <>
                      <div className="rounded-lg bg-stone-50 p-3 text-sm text-stone-700">
                        <span className="font-semibold">Row {explainability.localExplanation.rowIndex}</span>
                        {' · '}Prediction: {displayValue(explainability.localExplanation.prediction)}
                        {explainability.localExplanation.predictionProbability !== null &&
                          ` · Probability: ${(explainability.localExplanation.predictionProbability * 100).toFixed(1)}%`}
                        {' · '}Baseline: {explainability.localExplanation.baseValue.toFixed(4)}
                      </div>
                      {explainability.localExplanation.contributions.length ? (
                        <div className="h-72" aria-label="Local prediction contribution chart">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={explainability.localExplanation.contributions}
                              layout="vertical"
                              margin={{ top: 8, right: 20, left: 16, bottom: 8 }}
                            >
                              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                              <XAxis type="number" />
                              <YAxis type="category" dataKey="feature" width={120} tick={{ fontSize: 11 }} />
                              <Tooltip formatter={(value) => [Number(value).toFixed(5), 'Contribution']} />
                              <Bar dataKey="contribution" name="Contribution" radius={[0, 6, 6, 0]}>
                                {explainability.localExplanation.contributions.map((item, index) => (
                                  <Cell
                                    key={`${item.feature}-${index}`}
                                    fill={item.is_positive ? '#5C1A2B' : '#B07D62'}
                                  />
                                ))}
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <p className="py-8 text-center text-sm text-stone-500">
                          No local feature contributions were returned for this row.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="py-8 text-center text-sm text-stone-500">
                      Run global SHAP first, then choose a row index and request a local explanation.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Explainability findings ({explainability.findings.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {explainability.findings.length ? (
                  explainability.findings.map((finding) => (
                    <details key={finding.id} className="rounded-xl border border-stone-200 bg-white">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4">
                        <span className={`rounded-md px-2.5 py-1 text-xs font-bold uppercase ${severityStyles[finding.severity]}`}>
                          {finding.severity}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-stone-900">{finding.title}</span>
                          <span className="mt-1 block text-xs text-stone-500">{finding.checkId}</span>
                        </span>
                        <span className="text-xs font-medium text-[#5C1A2B]">View evidence</span>
                      </summary>
                      <div className="space-y-3 border-t border-stone-100 bg-stone-50 p-4">
                        <p className="text-sm text-stone-700">{finding.description}</p>
                        <pre className="overflow-x-auto rounded-lg bg-white p-3 text-xs text-stone-700">
                          {JSON.stringify(finding.evidence, null, 2)}
                        </pre>
                        <p className="text-sm text-stone-700">{finding.recommendation}</p>
                      </div>
                    </details>
                  ))
                ) : (
                  <p className="py-6 text-center text-sm text-stone-500">No explainability findings were returned.</p>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </section>
    </div>
  );
}
