'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Download, FileText, Search } from 'lucide-react';

interface ReportItem {
  id: string;
  systemId: string;
  systemName: string;
  domain: string;
  status: string;
  riskScore: number | null;
  findingCount: number;
  generatedAt: string;
}

export default function ReportsPage() {
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'high' | 'low'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/reports')
      .then(async (response) => {
        if (!response.ok) throw new Error('Unable to load your reports.');
        return (await response.json()) as { data: ReportItem[] };
      })
      .then(({ data }) => {
        if (active) setReports(data);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load your reports.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredReports = useMemo(() => reports.filter((report) => {
    const matchesSearch = `${report.systemName} ${report.domain}`.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === 'high') return report.riskScore !== null && report.riskScore >= 60;
    if (filter === 'low') return report.riskScore === null || report.riskScore < 60;
    return true;
  }), [filter, reports, search]);

  const downloadReport = async (report: ReportItem, format: 'json' | 'pdf') => {
    setDownloadError(null);
    setDownloading(`${report.id}:${format}`);
    try {
      const response = await fetch(`/api/reports/${encodeURIComponent(report.id)}?format=${format}`);
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? 'Unable to export this report.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${report.systemName.replace(/[^a-zA-Z0-9_-]+/g, '_')}_audit_report.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (downloadFailure: unknown) {
      setDownloadError(downloadFailure instanceof Error ? downloadFailure.message : 'Unable to export this report.');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-8 max-w-[1360px] mx-auto pb-16">
      <header>
        <h1 className="font-serif text-3xl md:text-4xl font-bold tracking-tight text-[#2A0913]">
          Audit Reports
        </h1>
        <p className="text-[#6B5A5F] text-sm mt-1">
          Completed assessments for systems you own. Export reports as JSON or PDF.
        </p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl p-5 border border-[#E8DFD5]">
          <p className="text-xs font-medium text-[#6B5A5F]">Your reports</p>
          <p className="text-3xl font-serif font-bold text-[#2A0913] mt-2">{loading ? '—' : reports.length}</p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-[#E8DFD5]">
          <p className="text-xs font-medium text-[#6B5A5F]">High-risk reports</p>
          <p className="text-3xl font-serif font-bold text-[#4A101D] mt-2">
            {loading ? '—' : reports.filter((report) => report.riskScore !== null && report.riskScore >= 60).length}
          </p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-[#E8DFD5]">
          <p className="text-xs font-medium text-[#6B5A5F]">Average risk score</p>
          <p className="text-3xl font-serif font-bold text-[#2A0913] mt-2">
            {loading
              ? '—'
              : reports.length
                ? Math.round(reports.reduce((sum, report) => sum + (report.riskScore ?? 0), 0) / reports.length)
                : '—'}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <label className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-[#8C7B80]" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search reports or systems"
            className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#D5C7B8] rounded-xl text-[#2A0913]"
          />
        </label>
        <div className="flex items-center gap-2">
          {(['all', 'high', 'low'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                filter === value ? 'bg-[#4A101D] text-white' : 'bg-white border border-[#D5C7B8] text-[#6B5A5F]'
              }`}
            >
              {value === 'all' ? 'All reports' : value === 'high' ? 'High risk' : 'Other scores'}
            </button>
          ))}
        </div>
      </div>

      {downloadError && (
        <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl p-3">
          {downloadError}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl p-4">
          {error}
        </p>
      )}
      {loading && <p role="status" className="text-sm text-[#6B5A5F]">Loading your reports…</p>}
      {!loading && !error && filteredReports.length === 0 && (
        <div className="bg-white rounded-2xl p-12 text-center border border-[#E8DFD5]">
          <FileText className="w-10 h-10 text-[#8C7B80] mx-auto mb-3" />
          <h2 className="font-serif text-lg font-bold text-[#2A0913]">
            {reports.length ? 'No reports matched your query' : 'No completed reports yet'}
          </h2>
          <p className="text-xs text-[#6B5A5F] mt-1">
            {reports.length ? 'Try another search or filter.' : 'Complete an assessment to see its report here.'}
          </p>
        </div>
      )}

      <div className="space-y-4">
        {filteredReports.map((report) => (
          <article
            key={report.id}
            className="bg-white rounded-2xl p-6 border border-[#E8DFD5] flex flex-col lg:flex-row lg:items-center justify-between gap-6"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-lg font-bold text-[#2A0913]">{report.systemName}</h2>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#EFE8E0] text-[#6B5A5F]">{report.domain}</span>
                {report.riskScore !== null && (
                  <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                    report.riskScore >= 60 ? 'bg-[#4A101D] text-white' : 'bg-[#EFE8E0] text-[#2A0913]'
                  }`}>
                    Score: {report.riskScore}/100
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B5A5F]">
                Completed {new Date(report.generatedAt).toLocaleString()} · {report.findingCount} findings
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <Link
                href={`/assessments/${encodeURIComponent(report.id)}/report`}
                className="px-3.5 py-2 text-xs font-semibold text-[#2A0913] bg-white border border-[#D5C7B8] rounded-xl"
              >
                View report
              </Link>
              <Link
                href={`/systems/${encodeURIComponent(report.systemId)}`}
                className="px-3.5 py-2 text-xs font-semibold text-[#2A0913] bg-white border border-[#D5C7B8] rounded-xl"
              >
                View system
              </Link>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void downloadReport(report, 'json')}
                className="px-3.5 py-2 text-xs font-semibold text-[#2A0913] bg-white border border-[#D5C7B8] rounded-xl disabled:opacity-50"
              >
                JSON
              </button>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void downloadReport(report, 'pdf')}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#4A101D] rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {report.riskScore !== null && report.riskScore >= 60
                  ? <AlertTriangle className="w-3.5 h-3.5" />
                  : <Download className="w-3.5 h-3.5" />}
                {downloading === `${report.id}:pdf` ? 'Preparing…' : 'Download PDF'}
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
