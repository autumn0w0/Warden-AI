'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Play, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import type { DataRiskResult } from '@/lib/types/data-risk';
import type { FindingSeverity } from '@/lib/types/finding';

type ApiResponse = {
  data?: DataRiskResult | null;
  error?: { message?: string };
};

const severityStyles: Record<FindingSeverity, string> = {
  low: 'bg-stone-100 text-stone-700',
  medium: 'bg-amber-100 text-amber-900',
  high: 'bg-rose-100 text-rose-900',
  critical: 'bg-[#5C1A2B] text-white',
};

function isRunning(result: DataRiskResult | null) {
  return result?.job.status === 'queued' || result?.job.status === 'running';
}

function endpoint(assessmentId: string, jobId?: string) {
  const query = jobId ? `?jobId=${encodeURIComponent(jobId)}` : '';
  return `/api/assessments/${encodeURIComponent(assessmentId)}/run/data-risk${query}`;
}

async function fetchResult(assessmentId: string, jobId?: string): Promise<DataRiskResult | null> {
  const response = await fetch(endpoint(assessmentId, jobId), { cache: 'no-store' });
  const payload = (await response.json()) as ApiResponse;
  if (!response.ok) throw new Error(getApiError(payload, 'Unable to load M2 results.'));
  return payload.data ?? null;
}

function getApiError(payload: ApiResponse, fallback: string) {
  return payload.error?.message || fallback;
}

function RiskSummaryCard({
  title,
  value,
  detail,
}: {
  title: string;
  value: number;
  detail: string;
}) {
  return (
    <Card>
      <CardContent className="space-y-2">
        <p className="text-sm font-medium text-stone-600">{title}</p>
        <p className="font-serif text-3xl font-bold text-[#380914]">
          {Math.round(value * 100)}
          <span className="ml-1 text-sm font-medium text-stone-500">/ 100</span>
        </p>
        <p className="text-xs text-stone-500">{detail}</p>
      </CardContent>
    </Card>
  );
}

function ChartEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50 px-6 text-center text-sm text-stone-500">
      {children}
    </div>
  );
}

export default function DataRiskPanel({ assessmentId }: { assessmentId?: string }) {
  const [result, setResult] = useState<DataRiskResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState('all');
  const [domainFilter, setDomainFilter] = useState('all');
  const [targetColumn, setTargetColumn] = useState('');

  const loadResult = useCallback(
    async (jobId?: string) => {
      if (!assessmentId) return;
      setResult(await fetchResult(assessmentId, jobId));
      setError(null);
    },
    [assessmentId],
  );

  useEffect(() => {
    let active = true;
    if (!assessmentId) return;

    fetchResult(assessmentId)
      .then((loadedResult) => {
        if (active) {
          setResult(loadedResult);
          setError(null);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load M2 results.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [assessmentId]);

  const activeJobId = result?.job.id;
  const activeJobStatus = result?.job.status;

  useEffect(() => {
    if (
      !assessmentId ||
      !activeJobId ||
      (activeJobStatus !== 'queued' && activeJobStatus !== 'running')
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      loadResult(activeJobId).catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : 'Unable to poll M2 analysis status.');
      });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [activeJobId, activeJobStatus, assessmentId, loadResult]);

  const filteredFindings = useMemo(
    () =>
      (result?.findings ?? []).filter((finding) => {
        const matchesSeverity = severityFilter === 'all' || finding.severity === severityFilter;
        const matchesDomain = domainFilter === 'all' || finding.domain === domainFilter;
        return matchesSeverity && matchesDomain;
      }),
    [domainFilter, result, severityFilter],
  );

  const startAnalysis = async () => {
    if (!assessmentId) return;
    setStarting(true);
    setError(null);

    try {
      const response = await fetch(endpoint(assessmentId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetColumn.trim() ? { targetColumn: targetColumn.trim() } : {}),
      });
      const payload = (await response.json()) as ApiResponse & {
        data?: { jobId?: string };
      };
      if (!response.ok) throw new Error(getApiError(payload, 'Unable to start M2 analysis.'));
      await loadResult(payload.data?.jobId);
    } catch (startError: unknown) {
      setError(startError instanceof Error ? startError.message : 'Unable to start M2 analysis.');
    } finally {
      setStarting(false);
    }
  };

  if (!assessmentId) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-stone-600">
          This system does not have an assessment to analyze yet. Create an assessment and upload a dataset first.
        </CardContent>
      </Card>
    );
  }

  if (loading) return <LoadingSpinner label="Loading Data & Model Risk results..." />;

  const running = isRunning(result);
  const metrics = result?.job.metrics;

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-col gap-4 py-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <h2 className="font-serif text-2xl font-bold text-[#380914]">Data &amp; Model Risk</h2>
            <p className="mt-1 text-sm text-stone-600">
              Run the M2 checks against this assessment&apos;s uploaded dataset and review persisted results.
            </p>
            <label className="mt-4 block text-xs font-semibold text-stone-600" htmlFor="m2-target-column">
              Outcome or prediction column (optional)
            </label>
            <input
              id="m2-target-column"
              value={targetColumn}
              onChange={(event) => setTargetColumn(event.target.value)}
              placeholder={metrics?.targetColumn ?? 'Auto-detect, e.g. hired'}
              className="mt-1 w-full max-w-sm rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#5C1A2B] focus:ring-2 focus:ring-[#5C1A2B]/15"
              disabled={running || starting}
            />
          </div>
          <button
            type="button"
            onClick={startAnalysis}
            disabled={running || starting}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#5C1A2B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#722136] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running || starting ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : result?.job.status === 'completed' ? (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            {running || starting ? 'Analysis in progress…' : result ? 'Run again' : 'Run analysis'}
          </button>
        </CardContent>
      </Card>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Unable to complete the request</p>
            <p className="mt-1">{error}</p>
          </div>
        </div>
      )}

      {running && (
        <Card>
          <CardContent className="py-2">
            <LoadingSpinner label="M2 is analyzing the dataset and checking group outcomes…" />
          </CardContent>
        </Card>
      )}

      {result?.job.status === 'failed' && !error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <p className="font-semibold">Analysis failed</p>
          <p className="mt-1">{result.job.error || 'The M2 job failed without a detailed error.'}</p>
        </div>
      )}

      {!result && !running && !error && (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="font-semibold text-stone-800">No Data &amp; Model Risk results yet</p>
            <p className="mt-2 text-sm text-stone-500">
              Run the analysis to inspect data quality, group selection rates, and class distribution.
            </p>
          </CardContent>
        </Card>
      )}

      {result?.job.status === 'completed' && metrics && (
        <>
          {metrics.modelWarning && (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              {metrics.modelWarning}
            </div>
          )}
          {metrics.fairnessNotice && (
            <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
              {metrics.fairnessNotice}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <RiskSummaryCard
              title="Data quality risk"
              value={metrics.dataQualityRisk}
              detail={`${metrics.totalRows.toLocaleString()} rows · ${metrics.totalColumns} columns`}
            />
            <RiskSummaryCard
              title="Fairness risk"
              value={metrics.fairnessRisk}
              detail={metrics.targetColumn ? `Outcome column: ${metrics.targetColumn}` : 'No outcome column selected'}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Selection rate by group</CardTitle>
                <p className="mt-1 text-sm text-stone-500">
                  {metrics.groupRateAttribute
                    ? `Sensitive attribute: ${metrics.groupRateAttribute}. `
                    : ''}
                  The dashed line marks 80% of the highest group selection rate.
                </p>
              </CardHeader>
              <CardContent>
                {metrics.groupRates.length ? (
                  <div className="h-64" aria-label="Selection rate by group chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.groupRates} margin={{ top: 12, right: 12, left: 0, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="group" tick={{ fontSize: 12 }} />
                        <YAxis domain={[0, 1]} tickFormatter={(value: number) => `${Math.round(value * 100)}%`} />
                        <Tooltip formatter={(value) => [`${(Number(value) * 100).toFixed(1)}%`, 'Selection rate']} />
                        {metrics.selectionRateThreshold !== null && (
                          <ReferenceLine
                            y={metrics.selectionRateThreshold}
                            stroke="#B45309"
                            strokeDasharray="5 5"
                            label="80% rule"
                          />
                        )}
                        <Bar dataKey="selectionRate" name="Selection rate" fill="#5C1A2B" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <ChartEmpty>No selection rates are available for this outcome and its sensitive groups.</ChartEmpty>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Missing values per column</CardTitle>
                <p className="mt-1 text-sm text-stone-500">Columns flagged by M2&apos;s missing-value threshold.</p>
              </CardHeader>
              <CardContent>
                {metrics.missingValues.length ? (
                  <div className="h-64" aria-label="Missing values per column chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.missingValues} margin={{ top: 12, right: 12, left: 0, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="column" tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={56} />
                        <YAxis tickFormatter={(value: number) => `${value}%`} />
                        <Tooltip formatter={(value) => [`${Number(value).toFixed(2)}%`, 'Missing']} />
                        <Bar dataKey="percentage" name="Missing" fill="#B07D62" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <ChartEmpty>No columns exceeded M2&apos;s missing-value reporting threshold.</ChartEmpty>
                )}
              </CardContent>
            </Card>

            <Card className="xl:col-span-2">
              <CardHeader>
                <CardTitle>Class distribution</CardTitle>
                <p className="mt-1 text-sm text-stone-500">
                  Counts for {metrics.targetColumn || 'the detected outcome column'}.
                </p>
              </CardHeader>
              <CardContent>
                {metrics.classDistribution.length ? (
                  <div className="h-64" aria-label="Class distribution chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.classDistribution} margin={{ top: 12, right: 12, left: 0, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="count" name="Records" fill="#8A5260" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <ChartEmpty>
                    M2 did not report a class-imbalance distribution. Select a binary or categorical outcome column to include it.
                  </ChartEmpty>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div>
                  <CardTitle>Findings ({filteredFindings.length})</CardTitle>
                  <p className="mt-1 text-sm text-stone-500">Severity, check evidence, and recommended actions.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor="m2-severity-filter">Filter by severity</label>
                  <select
                    id="m2-severity-filter"
                    value={severityFilter}
                    onChange={(event) => setSeverityFilter(event.target.value)}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="all">All severities</option>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                  <label className="sr-only" htmlFor="m2-domain-filter">Filter by domain</label>
                  <select
                    id="m2-domain-filter"
                    value={domainFilter}
                    onChange={(event) => setDomainFilter(event.target.value)}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="all">All domains</option>
                    <option value="data_quality">Data quality</option>
                    <option value="fairness">Fairness</option>
                    <option value="explainability">Model performance</option>
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {filteredFindings.length ? (
                <div className="space-y-3">
                  {filteredFindings.map((finding) => (
                    <details key={finding.id} className="rounded-xl border border-stone-200 bg-white">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4">
                        <span className={`rounded-md px-2.5 py-1 text-xs font-bold uppercase ${severityStyles[finding.severity]}`}>
                          {finding.severity}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-stone-900">{finding.title}</span>
                          <span className="mt-1 block text-xs text-stone-500">
                            {finding.checkId} · {finding.domain.replaceAll('_', ' ')}
                          </span>
                        </span>
                        <span className="text-xs font-medium text-[#5C1A2B]">View evidence</span>
                      </summary>
                      <div className="space-y-4 border-t border-stone-100 bg-stone-50 p-4">
                        <p className="text-sm text-stone-700">{finding.description}</p>
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500">Evidence</h4>
                          <pre className="mt-2 overflow-x-auto rounded-lg bg-white p-3 text-xs text-stone-700">
                            {JSON.stringify(finding.evidence, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500">Recommendation</h4>
                          <p className="mt-1 text-sm text-stone-700">{finding.recommendation}</p>
                        </div>
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <p className="py-8 text-center text-sm text-stone-500">
                  {result.findings.length
                    ? 'No findings match the selected filters.'
                    : 'No M2 findings were returned for this dataset.'}
                </p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
