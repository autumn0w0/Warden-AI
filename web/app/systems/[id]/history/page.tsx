'use client';

import React, { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, GitCompare } from 'lucide-react';
import type { AssessmentComparisonResult } from '@/lib/reporting/compareAssessments';
import type { RiskBand } from '@/lib/scoring/config';
import { getBandBadgeClasses, getBandLabel } from '@/lib/scoring/priority';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';

interface HistoryItem {
  id: string;
  createdAt: string;
  status: string;
  overallScore: number | null;
  band: RiskBand;
  findingCount: number;
  openFindingCount: number;
  scoreDelta: number | null;
}

interface HistoryPayload {
  systemId: string;
  systemName: string;
  history: HistoryItem[];
  comparison: AssessmentComparisonResult | null;
}

function SystemHistoryContent({ systemId }: { systemId: string }) {
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [baseId, setBaseId] = useState('');
  const [targetId, setTargetId] = useState('');

  const loadHistory = useCallback(
    async (compareBase?: string, compareTarget?: string) => {
      setLoading(true);
      setError(null);
      try {
        const query =
          compareBase && compareTarget
            ? `?compareBase=${encodeURIComponent(compareBase)}&compareTarget=${encodeURIComponent(compareTarget)}`
            : '';
        const response = await fetch(
          `/api/systems/${encodeURIComponent(systemId)}/history${query}`,
        );
        const payload = (await response.json().catch(() => null)) as
          | { data?: HistoryPayload; error?: { message?: string } }
          | null;
        if (!response.ok || !payload?.data) {
          throw new Error(payload?.error?.message ?? 'Unable to load assessment history.');
        }
        setData(payload.data);
        if (!compareBase && payload.data.history.length >= 2) {
          setTargetId(payload.data.history[0].id);
          setBaseId(payload.data.history[1].id);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to load assessment history.');
      } finally {
        setLoading(false);
      }
    },
    [systemId],
  );

  useEffect(() => {
    let active = true;
    fetch(`/api/systems/${encodeURIComponent(systemId)}/history`)
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as
          | { data?: HistoryPayload; error?: { message?: string } }
          | null;
        if (!response.ok || !payload?.data) {
          throw new Error(payload?.error?.message ?? 'Unable to load assessment history.');
        }
        return payload.data;
      })
      .then((resolved) => {
        if (!active) return;
        setData(resolved);
        setError(null);
        if (resolved.history.length >= 2) {
          setTargetId(resolved.history[0].id);
          setBaseId(resolved.history[1].id);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load assessment history.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [systemId]);

  if (loading && !data) {
    return <LoadingSpinner label="Loading assessment history..." />;
  }

  if (error || !data) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center space-y-4">
        <AlertTriangle className="w-8 h-8 text-rose-700 mx-auto" />
        <p role="alert" className="text-sm text-[#6B5A5F]">
          {error ?? 'Unable to load history.'}
        </p>
        <Link
          href={`/systems/${encodeURIComponent(systemId)}`}
          className="inline-block px-4 py-2 text-sm font-semibold rounded-xl bg-[#5C1A2B] text-white"
        >
          Back to system
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href={`/systems/${encodeURIComponent(systemId)}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C1A2B] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to {data.systemName}
          </Link>
          <h1 className="font-serif text-3xl font-bold text-[#2A0913] mt-1">
            Assessment History &amp; Comparison
          </h1>
        </div>
      </div>

      {/* History Table */}
      <section className="bg-white rounded-2xl p-6 border border-[#E8DFD5] space-y-4">
        <h2 className="font-serif text-xl font-bold text-[#2A0913]">
          Past Assessments ({data.history.length})
        </h2>

        {data.history.length === 0 ? (
          <p className="text-xs text-[#6B5A5F]">No assessments recorded for this system yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E8DFD5]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#4A101D] text-white">
                <tr>
                  <th className="py-2.5 px-4">Assessment</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Score</th>
                  <th className="py-2.5 px-4">Delta</th>
                  <th className="py-2.5 px-4">Findings</th>
                  <th className="py-2.5 px-4 text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E8DF]">
                {data.history.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-4 font-mono text-[#2A0913]">{item.id}</td>
                    <td className="py-2.5 px-4 text-[#6B5A5F]">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4">{item.status}</td>
                    <td className="py-2.5 px-4">
                      {item.overallScore !== null ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-bold font-mono">{item.overallScore}/100</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getBandBadgeClasses(item.band)}`}
                          >
                            {getBandLabel(item.band)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[#6B5A5F]">Not assessed</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      {item.scoreDelta === null
                        ? '—'
                        : item.scoreDelta > 0
                          ? `+${item.scoreDelta}`
                          : item.scoreDelta}
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      {item.openFindingCount} open / {item.findingCount} total
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {item.status === 'completed' ? (
                        <Link
                          href={`/assessments/${encodeURIComponent(item.id)}/report`}
                          className="font-semibold text-[#5C1A2B] hover:underline"
                        >
                          View report
                        </Link>
                      ) : (
                        <span className="text-[#8C7B80]">Incomplete</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Compare Two Runs */}
      {data.history.length >= 2 && (
        <section className="bg-white rounded-2xl p-6 border border-[#E8DFD5] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-bold text-[#2A0913]">
                Compare Two Runs
              </h2>
              <p className="text-xs text-[#6B5A5F]">
                Inspect resolved, newly introduced, and persisting findings between runs
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Baseline assessment"
                value={baseId}
                onChange={(e) => setBaseId(e.target.value)}
                className="rounded-lg border border-[#D5C7B8] px-2.5 py-1.5 bg-white"
              >
                {data.history.map((item) => (
                  <option key={item.id} value={item.id}>
                    Base: {item.id}
                  </option>
                ))}
              </select>
              <select
                aria-label="Target assessment"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="rounded-lg border border-[#D5C7B8] px-2.5 py-1.5 bg-white"
              >
                {data.history.map((item) => (
                  <option key={item.id} value={item.id}>
                    Target: {item.id}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!baseId || !targetId}
                onClick={() => void loadHistory(baseId, targetId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#5C1A2B] text-white font-semibold disabled:opacity-50"
              >
                <GitCompare className="w-3.5 h-3.5" />
                Compare
              </button>
            </div>
          </div>

          {data.comparison && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase text-emerald-900">
                  Resolved ({data.comparison.resolvedFindings.length})
                </h3>
                {data.comparison.resolvedFindings.length === 0 ? (
                  <p className="text-xs text-emerald-800">None resolved</p>
                ) : (
                  <ul className="space-y-1 text-xs text-emerald-950">
                    {data.comparison.resolvedFindings.map((f) => (
                      <li key={f.id}>
                        <span className="font-mono">{f.checkId}</span>: {f.title}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase text-rose-900">
                  New Findings ({data.comparison.newFindings.length})
                </h3>
                {data.comparison.newFindings.length === 0 ? (
                  <p className="text-xs text-rose-800">No new findings</p>
                ) : (
                  <ul className="space-y-1 text-xs text-rose-950">
                    {data.comparison.newFindings.map((f) => (
                      <li key={f.id}>
                        <span className="font-mono">{f.checkId}</span>: {f.title}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-[#E8DFD5] bg-[#FAF6F0] p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase text-[#2A0913]">
                  Persisting ({data.comparison.persistingFindings.length})
                </h3>
                {data.comparison.persistingFindings.length === 0 ? (
                  <p className="text-xs text-[#6B5A5F]">None persisting</p>
                ) : (
                  <ul className="space-y-1 text-xs text-[#2A0913]">
                    {data.comparison.persistingFindings.map((f) => (
                      <li key={f.id}>
                        <span className="font-mono">{f.checkId}</span>: {f.title}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function HistoryWrapper({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <SystemHistoryContent systemId={id} />;
}

export default function SystemHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <React.Suspense fallback={<LoadingSpinner label="Loading assessment history..." />}>
      <HistoryWrapper params={params} />
    </React.Suspense>
  );
}
