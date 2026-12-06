'use client';

import React, { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Download,
  Printer,
  RefreshCw,
} from 'lucide-react';
import type { AuditReport } from '@/lib/reporting/buildReport';
import { DOMAIN_LABELS, getBandBadgeClasses } from '@/lib/scoring/priority';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';

function ReportViewContent({ assessmentId }: { assessmentId: string }) {
  const [report, setReport] = useState<AuditReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async (method: 'GET' | 'POST' = 'GET') => {
    if (method === 'POST') {
      setRegenerating(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const response = await fetch(
        `/api/reports/${encodeURIComponent(assessmentId)}?format=json`,
        { method },
      );
      const payload = (await response.json().catch(() => null)) as
        | AuditReport
        | { data?: AuditReport; error?: { message?: string } }
        | null;

      if (!response.ok) {
        const msg =
          payload && 'error' in payload ? payload.error?.message : undefined;
        throw new Error(msg ?? 'Unable to load assessment report.');
      }

      const resolved =
        payload && 'data' in payload && payload.data
          ? payload.data
          : (payload as AuditReport);
      setReport(resolved);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load assessment report.');
    } finally {
      setLoading(false);
      setRegenerating(false);
    }
  }, [assessmentId]);

  useEffect(() => {
    let active = true;
    fetch(`/api/reports/${encodeURIComponent(assessmentId)}?format=json`)
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as
          | AuditReport
          | { data?: AuditReport; error?: { message?: string } }
          | null;
        if (!response.ok) {
          const msg =
            payload && 'error' in payload ? payload.error?.message : undefined;
          throw new Error(msg ?? 'Unable to load assessment report.');
        }
        return payload && 'data' in payload && payload.data
          ? payload.data
          : (payload as AuditReport);
      })
      .then((resolved) => {
        if (active) {
          setReport(resolved);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load assessment report.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [assessmentId]);

  if (loading) {
    return <LoadingSpinner label="Generating audit report..." />;
  }

  if (error || !report) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center space-y-4">
        <AlertTriangle className="w-8 h-8 text-rose-700 mx-auto" />
        <h1 className="font-serif text-2xl font-bold text-[#2A0913]">Report unavailable</h1>
        <p role="alert" className="text-sm text-[#6B5A5F]">
          {error ?? 'Assessment report not found.'}
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            href="/reports"
            className="px-4 py-2 text-sm font-semibold rounded-xl border border-[#D5C7B8] text-[#2A0913] bg-white"
          >
            Back to Reports
          </Link>
          <button
            type="button"
            onClick={() => void loadReport('GET')}
            className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#5C1A2B] text-white"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16 print:max-w-none print:pb-0">
      {/* Toolbar (hidden in print) */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-[#E8DFD5] print:hidden">
        <div className="flex items-center gap-3 text-xs">
          {report.aiSystem.id && (
            <Link
              href={`/systems/${encodeURIComponent(report.aiSystem.id)}`}
              className="font-semibold text-[#5C1A2B] hover:underline"
            >
              &larr; Back to {report.aiSystem.name}
            </Link>
          )}
          <span className="text-[#8C7B80]">|</span>
          <Link href="/reports" className="text-[#6B5A5F] hover:underline">
            All Reports
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={regenerating}
            onClick={() => void loadReport('POST')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[#D5C7B8] bg-white text-[#2A0913] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
            {regenerating ? 'Regenerating…' : 'Regenerate'}
          </button>
          <a
            href={`/api/reports/${encodeURIComponent(report.id)}?format=json`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[#D5C7B8] bg-white text-[#2A0913]"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[#D5C7B8] bg-white text-[#2A0913]"
          >
            <Printer className="w-3.5 h-3.5" />
            Print view
          </button>
          <a
            href={`/api/reports/${encodeURIComponent(report.id)}?format=pdf`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#5C1A2B] text-white hover:bg-[#4A101D]"
          >
            <Download className="w-3.5 h-3.5" />
            Download PDF
          </a>
        </div>
      </div>

      {/* Report Body */}
      <article className="bg-white rounded-2xl p-8 border border-[#E8DFD5] space-y-8 print:border-0 print:p-0">
        {/* Title & Metadata */}
        <header className="border-b border-[#E8DFD5] pb-6 flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-wider font-semibold text-[#5C1A2B]">
              Warden AI Pre-Deployment Audit Report
            </p>
            <h1 className="font-serif text-3xl font-bold text-[#2A0913]">
              {report.aiSystem.name}
            </h1>
            <p className="text-xs text-[#6B5A5F]">
              {report.aiSystem.domainContext} &bull; {report.aiSystem.modelType} &bull; Risk tier:{' '}
              {report.aiSystem.riskTier ?? 'Not classified'}
            </p>
          </div>

          <div className="text-xs text-[#6B5A5F] font-mono space-y-1 md:text-right">
            <p>Assessment: {report.id}</p>
            <p>Assessor: {report.metadata.assessor}</p>
            <p>
              Config v{report.metadata.configVersion} &bull; Report v{report.metadata.reportVersion}
            </p>
            <p>Generated: {new Date(report.metadata.generatedAt).toLocaleString()}</p>
          </div>
        </header>

        {/* Executive Summary & Overall Score */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-[#300712] text-white rounded-2xl p-6 flex flex-col justify-between">
            <span className="text-xs uppercase tracking-wider text-[#D8BCC3] font-semibold">
              Overall Risk Score
            </span>
            <div className="my-4">
              <span className="font-serif text-5xl font-bold">
                {report.scoreSummary.overall !== null ? report.scoreSummary.overall : '—'}
              </span>
              {report.scoreSummary.overall !== null && (
                <span className="text-sm font-mono text-[#D8BCC3]"> / 100</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${getBandBadgeClasses(report.scoreSummary.band)}`}
              >
                {report.scoreSummary.bandLabel}
              </span>
              <span className="text-xs font-mono text-[#D8BCC3]">
                {report.scoreSummary.coveragePercent}% coverage
              </span>
            </div>
          </div>

          <div className="md:col-span-2 bg-[#FAF6F0] rounded-2xl p-6 border border-[#E8DFD5] space-y-2">
            <h2 className="font-serif text-xl font-bold text-[#2A0913]">Executive Summary</h2>
            <p className="text-sm text-[#2A0913] leading-relaxed">{report.executiveSummary}</p>
            {report.aiSystem.purpose && (
              <p className="text-xs text-[#6B5A5F] pt-2">
                <strong className="text-[#2A0913]">System purpose:</strong> {report.aiSystem.purpose}
              </p>
            )}
          </div>
        </section>

        {/* Domain Breakdown */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-[#2A0913]">
            Domain Scores &amp; Coverage
          </h2>
          <div className="overflow-x-auto rounded-xl border border-[#E8DFD5]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#4A101D] text-white">
                <tr>
                  <th className="py-2.5 px-4">Domain</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Contribution</th>
                  <th className="py-2.5 px-4">Domain Risk</th>
                  <th className="py-2.5 px-4">Findings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E8DF]">
                {report.domainBreakdown.map((row) => (
                  <tr key={row.domain}>
                    <td className="py-2.5 px-4 font-semibold text-[#2A0913]">{row.label}</td>
                    <td className="py-2.5 px-4">
                      {row.status === 'assessed' ? 'Assessed' : 'Not assessed'}
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      {row.status === 'assessed' ? `${row.contribution} / ${row.weight}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      {row.status === 'assessed' && row.risk !== null
                        ? `${Math.round(row.risk * 100)}%`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono">{row.findingCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Prioritised Actions */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-[#2A0913]">
            Prioritised Remediation Plan
          </h2>
          {report.prioritisedActions.length === 0 ? (
            <p className="text-xs text-[#6B5A5F] bg-[#FAF6F0] p-4 rounded-xl border border-[#E8DFD5]">
              No unresolved priority actions recorded.
            </p>
          ) : (
            <ol className="space-y-2.5">
              {report.prioritisedActions.map((action) => (
                <li
                  key={action.id}
                  className="p-4 rounded-xl border border-[#E8DFD5] text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#5C1A2B] text-white font-bold uppercase text-[10px]">
                      {action.severity}
                    </span>
                    <span className="font-mono text-[#6B5A5F]">
                      {DOMAIN_LABELS[action.domain]} &bull; {action.checkId} &bull; {action.status}
                    </span>
                  </div>
                  <p className="font-bold text-[#2A0913] text-sm">{action.title}</p>
                  <p className="text-[#6B5A5F]">{action.recommendation}</p>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Findings by Severity */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-[#2A0913]">
            Findings &amp; Evidence ({report.findings.length})
          </h2>
          {report.findings.length === 0 ? (
            <p className="text-xs text-[#6B5A5F] bg-[#FAF6F0] p-4 rounded-xl border border-[#E8DFD5]">
              No findings were recorded for this assessment.
            </p>
          ) : (
            <div className="space-y-3">
              {(['critical', 'high', 'medium', 'low'] as const).map((severity) => {
                const list = report.findingsBySeverity[severity];
                if (list.length === 0) return null;
                return (
                  <div key={severity} className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C1A2B]">
                      {severity} ({list.length})
                    </h3>
                    {list.map((finding) => (
                      <div
                        key={finding.id}
                        className="p-3.5 rounded-xl border border-[#E8DFD5] text-xs space-y-1"
                      >
                        <div className="flex justify-between gap-2">
                          <span className="font-bold text-[#2A0913]">
                            {finding.checkId}: {finding.title}
                          </span>
                          <span className="font-mono text-[#6B5A5F]">
                            {finding.module} / {DOMAIN_LABELS[finding.domain]} &bull; {finding.status}
                          </span>
                        </div>
                        <p className="text-[#6B5A5F]">{finding.description}</p>
                        <p className="font-mono text-[11px] text-[#4A101D]">
                          Evidence: {finding.evidence.metric} = {finding.evidence.value}
                        </p>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Governance Control Mappings */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-[#2A0913]">
            Governance Control Mappings
          </h2>
          {report.controlMappings.length === 0 ? (
            <p className="text-xs text-[#6B5A5F] bg-[#FAF6F0] p-4 rounded-xl border border-[#E8DFD5]">
              Governance mapping (M4) has not been executed or no controls were mapped.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#E8DFD5]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF6F0] text-[#2A0913] border-b border-[#E8DFD5]">
                  <tr>
                    <th className="py-2 px-3">Framework</th>
                    <th className="py-2 px-3">Control</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Priority</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E8DF]">
                  {report.controlMappings.map((c) => (
                    <tr key={`${c.framework}-${c.controlId}`}>
                      <td className="py-2 px-3 font-medium">{c.framework}</td>
                      <td className="py-2 px-3">
                        <span className="font-mono">{c.controlId}</span> — {c.title}
                      </td>
                      <td className="py-2 px-3">{c.status}</td>
                      <td className="py-2 px-3 font-mono">{c.remediationPriority}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Score History */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-[#2A0913]">
            Score Snapshot History
          </h2>
          {report.scoreHistory.length === 0 ? (
            <p className="text-xs text-[#6B5A5F]">No score snapshots recorded.</p>
          ) : (
            <ul className="space-y-1.5 text-xs font-mono text-[#6B5A5F]">
              {report.scoreHistory.map((snap) => (
                <li key={snap.id}>
                  {new Date(snap.createdAt).toLocaleString()} —{' '}
                  {snap.overall !== null
                    ? `${snap.overall}/100 (${snap.band})`
                    : 'Not assessed'}{' '}
                  ({snap.coveragePercent}% coverage)
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Legal Disclaimer */}
        <footer className="border-t border-[#E8DFD5] pt-5 text-[11px] text-[#6B5A5F] leading-relaxed">
          {report.disclaimer}
        </footer>
      </article>
    </div>
  );
}

function ReportWrapper({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ReportViewContent assessmentId={id} />;
}

export default function AssessmentReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <React.Suspense fallback={<LoadingSpinner label="Loading report..." />}>
      <ReportWrapper params={params} />
    </React.Suspense>
  );
}
