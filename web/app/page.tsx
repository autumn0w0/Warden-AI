'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Search,
  Plus,
  ChevronRight,
} from 'lucide-react';
import type { AiSystem } from '@/lib/types/system';
import type { RiskBand } from '@/lib/scoring/config';
import { getRiskBand } from '@/lib/scoring/engine';
import { getBandBadgeClasses, getBandLabel } from '@/lib/scoring/priority';

export default function DashboardPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [bandFilter, setBandFilter] = useState<'all' | RiskBand>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'score_desc' | 'name'>('recent');
  const [systems, setSystems] = useState<AiSystem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch('/api/systems')
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error?.message || result.error || 'Unable to load systems.');
        }
        return result.data as AiSystem[];
      })
      .then((data) => {
        if (active) setSystems(data);
      })
      .catch((cause: unknown) => {
        if (active) setLoadError(cause instanceof Error ? cause.message : 'Unable to load systems.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const assessments = systems.flatMap((system) => system.assessments ?? []);
  const scores = assessments.flatMap((assessment) =>
    assessment.scores ?? (assessment.overallScore === undefined
      ? []
      : [{ overall: assessment.overallScore, domains: {}, createdAt: assessment.updatedAt }]),
  );
  const averageRiskScore = scores.length
    ? Math.round(scores.reduce((sum, score) => sum + score.overall, 0) / scores.length)
    : null;
  const openHighFindings = assessments.flatMap((assessment) =>
    (assessment.findings ?? []).filter(
      (finding) =>
        (finding.status === 'open' || finding.status === 'in_progress') &&
        (finding.severity === 'high' || finding.severity === 'critical'),
    ),
  ).length;
  const highRiskSystems = systems.filter(
    (system) => system.riskTier === 'high' || system.riskTier === 'unacceptable',
  ).length;
  const runningAudits = systems.flatMap((system) =>
    (system.assessments ?? [])
      .filter((assessment) => assessment.status === 'running')
      .map((assessment) => ({ system, assessment })),
  );
  const riskTierCounts = {
    unacceptable: systems.filter((system) => system.riskTier === 'unacceptable').length,
    high: systems.filter((system) => system.riskTier === 'high').length,
    limited: systems.filter((system) => system.riskTier === 'limited').length,
    minimal: systems.filter((system) => system.riskTier === 'minimal').length,
  };
  const latestFindings = systems
    .flatMap((system) =>
      (system.assessments ?? []).flatMap((assessment) =>
        (assessment.findings ?? [])
          .filter((finding) => finding.status === 'open' || finding.status === 'in_progress')
          .map((finding) => ({ ...finding, systemId: system.id, systemName: system.name })),
      ),
    )
    .slice(0, 4);
  const recentAudits = systems.map((system) => {
    const latestAssessment = [...(system.assessments ?? [])].sort(
      (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
    )[0];
    const sortedSnapshots = [...(latestAssessment?.scores ?? [])].sort(
      (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
    );
    const latestSnapshot = sortedSnapshots[0];
    const meta = (latestSnapshot?.domains ?? {}) as { band?: RiskBand; overall?: number | null };
    const isNotAssessed = meta.band === 'not_assessed' || meta.overall === null;
    const latestScore = isNotAssessed
      ? null
      : (latestSnapshot?.overall ?? latestAssessment?.overallScore ?? null);
    const riskBand: RiskBand = isNotAssessed
      ? 'not_assessed'
      : (meta.band ?? getRiskBand(latestScore));
    const latestFindings = latestAssessment?.findings ?? [];
    const updatedTimestamp = latestAssessment
      ? new Date(latestAssessment.updatedAt).getTime()
      : new Date(system.updatedAt).getTime();

    return {
      id: system.id,
      name: system.name,
      domain: system.domainContext,
      status: latestAssessment
        ? ({
            completed: 'Completed',
            running: 'Running',
            intake_complete: 'Ready to run',
            draft: 'Draft',
          }[latestAssessment.status] ?? 'No assessment')
        : 'No assessment',
      riskScore: latestScore,
      riskBand,
      highFindings: latestFindings.filter(
        (finding) =>
          (finding.status === 'open' || finding.status === 'in_progress') &&
          (finding.severity === 'high' || finding.severity === 'critical'),
      ).length,
      lastScan: latestAssessment
        ? new Date(latestAssessment.updatedAt).toLocaleDateString()
        : new Date(system.updatedAt).toLocaleDateString(),
      updatedTimestamp,
      href: `/systems/${encodeURIComponent(system.id)}`,
    };
  });

  const bandPortfolioCounts: Record<RiskBand, number> = {
    critical: recentAudits.filter((a) => a.riskBand === 'critical').length,
    high: recentAudits.filter((a) => a.riskBand === 'high').length,
    medium: recentAudits.filter((a) => a.riskBand === 'medium').length,
    low: recentAudits.filter((a) => a.riskBand === 'low').length,
    not_assessed: recentAudits.filter((a) => a.riskBand === 'not_assessed').length,
  };

  const filteredAudits = recentAudits
    .filter((a) => {
      const matchesSearch =
        a.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.domain.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesBand = bandFilter === 'all' || a.riskBand === bandFilter;
      return matchesSearch && matchesBand;
    })
    .sort((a, b) => {
      if (sortBy === 'score_desc') {
        return (b.riskScore ?? -1) - (a.riskScore ?? -1);
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      return b.updatedTimestamp - a.updatedTimestamp;
    });

  return (
    <div className="space-y-8 max-w-[1360px] mx-auto pb-12">
      {/* Top Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-bold tracking-tight text-[#2A0913]">
            Dashboard
          </h1>
          <p className="text-[#6B5A5F] text-sm mt-1">
            {loading ? 'Loading your systems…' : `${systems.length} systems monitored · ${assessments.length} assessments`}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative w-72">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8C7B80]" />
            <input
              type="text"
              placeholder="Search systems and findings"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm bg-white/90 border border-[#E8DFD5] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4A101D]/20 focus:border-[#4A101D] transition shadow-2xs"
            />
          </div>

          <Link
            href="/systems/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#4A101D] hover:bg-[#5F1525] rounded-xl transition shadow-xs"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            New audit
          </Link>
        </div>
      </div>

      {loadError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {loadError}
        </p>
      )}

      {/* 4 Metric Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Metric 1 */}
        <div className="bg-white rounded-2xl p-5 border border-[#E8DFD5] shadow-xs flex flex-col justify-between">
          <p className="text-xs font-medium text-[#6B5A5F]">Audits run</p>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-4xl font-bold font-serif text-[#2A0913]">{loading ? '—' : assessments.length}</span>
            {/* Sparkline curve */}
            <svg className="w-20 h-7 text-[#4A101D]" viewBox="0 0 80 28" fill="none">
              <path
                d="M 2 24 Q 20 18 35 22 T 60 14 T 78 4"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="78" cy="4" r="3" fill="currentColor" />
            </svg>
          </div>
          <p className="text-xs font-semibold text-[#4A101D] mt-3">Assessments across your systems</p>
        </div>

        {/* Metric 2 */}
        <div className="bg-white rounded-2xl p-5 border border-[#E8DFD5] shadow-xs flex flex-col justify-between">
          <p className="text-xs font-medium text-[#6B5A5F]">Average risk score</p>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-4xl font-bold font-serif text-[#2A0913]">{loading ? '—' : averageRiskScore ?? '—'}</span>
            <svg className="w-20 h-7 text-[#4A101D]" viewBox="0 0 80 28" fill="none">
              <path
                d="M 2 4 Q 25 12 45 15 T 78 22"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="78" cy="22" r="3" fill="currentColor" />
            </svg>
          </div>
          <p className="text-xs font-semibold text-[#4A101D] mt-3">Across saved assessment scores</p>
        </div>

        {/* Metric 3 */}
        <div className="bg-white rounded-2xl p-5 border border-[#E8DFD5] shadow-xs flex flex-col justify-between">
          <p className="text-xs font-medium text-[#6B5A5F]">Open high findings</p>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-4xl font-bold font-serif text-[#2A0913]">{loading ? '—' : openHighFindings}</span>
            <svg className="w-20 h-7 text-[#4A101D]" viewBox="0 0 80 28" fill="none">
              <path
                d="M 2 8 Q 30 10 50 16 T 78 24"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="78" cy="24" r="3" fill="currentColor" />
            </svg>
          </div>
          <p className="text-xs font-semibold text-[#4A101D] mt-3">Open high and critical findings</p>
        </div>

        {/* Metric 4 */}
        <div className="bg-white rounded-2xl p-5 border border-[#E8DFD5] shadow-xs flex flex-col justify-between">
          <p className="text-xs font-medium text-[#6B5A5F]">High / unacceptable risk systems</p>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-4xl font-bold font-serif text-[#2A0913]">{loading ? '—' : highRiskSystems}</span>
            <svg className="w-20 h-7 text-[#4A101D]" viewBox="0 0 80 28" fill="none">
              <path
                d="M 2 24 Q 25 20 45 14 T 78 6"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="78" cy="6" r="3" fill="currentColor" />
            </svg>
          </div>
          <p className="text-xs font-semibold text-[#4A101D] mt-3">Of {systems.length} registered systems</p>
        </div>
      </div>

      {/* Middle Section: Average Risk Score Chart & Scanning Now Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left (2 cols): Average Risk Score Chart */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-7 border border-[#E8DFD5] shadow-xs space-y-6">
          <div>
            <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
              Average risk score
            </h2>
            <p className="text-xs text-[#6B5A5F] mt-0.5">
              Trend visualization is illustrative; the current saved average is {averageRiskScore ?? 'not available'}.
            </p>
          </div>

          {/* Line Chart Component */}
          <div className="relative pt-4 pb-2">
            <div className="h-64 w-full relative flex flex-col justify-between">
              {/* Y Axis Grid lines */}
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none text-[11px] font-mono text-[#A8989D]">
                <div className="flex items-center gap-3">
                  <span className="w-6 text-right">70</span>
                  <div className="flex-1 border-b border-[#F0E8DF]" />
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-6 text-right">60</span>
                  <div className="flex-1 border-b border-[#F0E8DF]" />
                </div>
                <div className="flex items-center gap-3 relative">
                  <span className="w-6 text-right">50</span>
                  <div className="flex-1 border-b border-[#F0E8DF]" />
                </div>
              </div>

              {/* SVG Trend Line with Area Gradient */}
              <svg className="absolute inset-0 w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 600 240">
                <defs>
                  <linearGradient id="scoreGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4A101D" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="#4A101D" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Shaded Area */}
                <path
                  d="M 60 40 L 160 55 L 260 85 L 360 110 L 460 145 L 560 165 L 560 220 L 60 220 Z"
                  fill="url(#scoreGradient)"
                />

                {/* Target Threshold Line at 55 */}
                <line
                  x1="60"
                  y1="185"
                  x2="560"
                  y2="185"
                  stroke="#B84E5D"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                <text
                  x="560"
                  y="204"
                  textAnchor="end"
                  className="text-[11px] font-mono fill-[#B84E5D]"
                >
                  target below 55
                </text>

                {/* Solid Trend Curve */}
                <path
                  d="M 60 40 L 160 55 L 260 85 L 360 110 L 460 145 L 560 165"
                  stroke="#4A101D"
                  strokeWidth="3.5"
                  fill="none"
                  strokeLinecap="round"
                />

                {/* Points with numeric labels */}
                {[
                  { cx: 60, cy: 40, val: '71' },
                  { cx: 160, cy: 55, val: '69' },
                  { cx: 260, cy: 85, val: '66' },
                  { cx: 360, cy: 110, val: '63' },
                  { cx: 460, cy: 145, val: '60' },
                  { cx: 560, cy: 165, val: '58' },
                ].map((pt) => (
                  <g key={pt.val}>
                    <text
                      x={pt.cx}
                      y={pt.cy - 12}
                      textAnchor="middle"
                      className="text-xs font-bold font-mono fill-[#2A0913]"
                    >
                      {pt.val}
                    </text>
                    <circle
                      cx={pt.cx}
                      cy={pt.cy}
                      r="5"
                      fill="#FFFFFF"
                      stroke="#4A101D"
                      strokeWidth="3"
                    />
                  </g>
                ))}
              </svg>

              {/* X Axis Labels */}
              <div className="absolute bottom-0 left-9 right-4 flex justify-between text-xs text-[#6B5A5F] font-medium pt-2">
                <span>May</span>
                <span>Jun</span>
                <span>Jul</span>
                <span>Aug</span>
                <span>Sep</span>
                <span>Oct</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right (1 col): Active Audits Card */}
        <div className="bg-[#380914] text-white rounded-2xl p-6 shadow-md flex flex-col justify-between border border-[#4E1323]">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl font-bold tracking-tight text-white">
                Active audits
              </h2>
              <span className="rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-xs font-semibold">
                {loading ? 'Loading' : runningAudits.length}
              </span>
            </div>
            <div className="mt-5 space-y-3">
              {loading ? (
                <p className="text-sm text-[#D8BCC3]">Loading audit status…</p>
              ) : runningAudits.length ? runningAudits.map(({ system, assessment }) => (
                <Link
                  key={assessment.id}
                  href={`/systems/${encodeURIComponent(system.id)}`}
                  className="block rounded-xl border border-white/15 bg-white/5 p-3 hover:bg-white/10"
                >
                  <span className="block text-sm font-semibold">{system.name}</span>
                  <span className="mt-1 block text-xs text-[#D8BCC3]">
                    Assessment started {new Date(assessment.createdAt).toLocaleDateString()}
                  </span>
                </Link>
              )) : (
                <p className="text-sm text-[#D8BCC3]">
                  No assessments are currently marked as running.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Section: Recent Audits & Risk Level Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left (2 cols): Recent Audits Table */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
            <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
              Recent audits
            </h2>
            <div className="flex items-center gap-3">
              <label className="text-xs text-[#6B5A5F] flex items-center gap-1.5">
                <span>Sort:</span>
                <select
                  aria-label="Sort systems"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="rounded-lg border border-[#D5C7B8] bg-white px-2 py-1 text-xs text-[#2A0913]"
                >
                  <option value="recent">Last assessed</option>
                  <option value="score_desc">Highest risk score</option>
                  <option value="name">System name</option>
                </select>
              </label>
              <Link
                href="/systems"
                className="text-xs font-semibold text-[#4A101D] hover:underline"
              >
                View all
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Portfolio score band summary">
            <button
              type="button"
              onClick={() => setBandFilter('all')}
              className={`px-2.5 py-1 rounded-full font-semibold transition ${
                bandFilter === 'all'
                  ? 'bg-[#4A101D] text-white'
                  : 'bg-[#FAF6F0] border border-[#E8DFD5] text-[#6B5A5F]'
              }`}
            >
              All ({recentAudits.length})
            </button>
            {(['critical', 'high', 'medium', 'low', 'not_assessed'] as const).map((band) => (
              <button
                key={band}
                type="button"
                onClick={() => setBandFilter(band)}
                className={`px-2.5 py-1 rounded-full font-semibold transition ${
                  bandFilter === band
                    ? 'bg-[#4A101D] text-white'
                    : 'bg-[#FAF6F0] border border-[#E8DFD5] text-[#6B5A5F]'
                }`}
              >
                {getBandLabel(band)} ({bandPortfolioCounts[band]})
              </button>
            ))}
          </div>

          <div className="rounded-xl overflow-hidden border border-[#E8DFD5]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#4A101D] text-white text-xs font-semibold">
                <tr>
                  <th className="py-3 px-4">System</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Risk score</th>
                  <th className="py-3 px-4">High</th>
                  <th className="py-3 px-4">Last scan</th>
                  <th className="py-3 px-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E8DF] text-xs">
                {loading ? (
                  <tr><td className="px-4 py-8 text-center text-[#6B5A5F]" colSpan={6}>Loading your systems…</td></tr>
                ) : filteredAudits.length === 0 ? (
                  <tr><td className="px-4 py-8 text-center text-[#6B5A5F]" colSpan={6}>
                    {systems.length ? 'No systems match your search.' : 'No systems registered yet.'}
                  </td></tr>
                ) : filteredAudits.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[#FAF6F0] transition group cursor-pointer"
                  >
                    {/* System Name & Domain */}
                    <td className="py-3 px-4">
                      <Link href={item.href} className="block">
                        <span className="font-bold text-[#2A0913] group-hover:text-[#4A101D]">
                          {item.name}
                        </span>
                        <span className="block text-[11px] text-[#6B5A5F]">
                          {item.domain}
                        </span>
                      </Link>
                    </td>

                    {/* Status Pill */}
                    <td className="py-3 px-4">
                      {item.status.includes('Scanning') ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold bg-[#4A101D] text-white text-[11px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                          {item.status}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full font-medium bg-[#EFE8E0] text-[#4A2D35] text-[11px]">
                          {item.status}
                        </span>
                      )}
                    </td>

                    {/* Risk Score Pill & Band */}
                    <td className="py-3 px-4">
                      {item.riskScore !== null ? (
                        <div className="flex items-center gap-2">
                          <span className="font-serif font-bold text-sm text-[#2A0913]">
                            {item.riskScore}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getBandBadgeClasses(item.riskBand)}`}>
                            {getBandLabel(item.riskBand)}
                          </span>
                        </div>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getBandBadgeClasses('not_assessed')}`}>
                          Not assessed
                        </span>
                      )}
                    </td>

                    {/* High Findings Badge */}
                    <td className="py-3 px-4">
                      {item.highFindings !== null ? (
                        item.highFindings > 0 ? (
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#4A101D] text-white font-mono font-bold text-[11px]">
                            {item.highFindings}
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#E8DFD5] text-[#6B5A5F] font-mono text-[11px]">
                            0
                          </span>
                        )
                      ) : (
                        <span className="text-[#8C7B80]">−</span>
                      )}
                    </td>

                    {/* Last Scan */}
                    <td className="py-3 px-4 text-[#6B5A5F]">
                      {item.lastScan}
                    </td>

                    {/* Chevron */}
                    <td className="py-3 px-3 text-right">
                      <Link href={item.href}>
                        <ChevronRight className="w-4 h-4 text-[#8C7B80] group-hover:text-[#4A101D] inline-block transition" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right (1 col): Systems by Risk Level & Top Open Findings */}
        <div className="space-y-6">
          {/* Systems by Risk Level Card */}
          <div className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4">
            <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
              Systems by risk level
            </h2>

            <div className="flex items-center justify-between pt-2">
              {/* Donut Chart */}
              <div className="relative w-28 h-28 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                  {/* Background Track */}
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke="#EFE8E0"
                    strokeWidth="3.8"
                  />
                  {/* Risk-tier arcs are based on systems in the shared demo workspace. */}
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke="#4A101D"
                    strokeWidth="4"
                    strokeDasharray={`${systems.length ? ((riskTierCounts.high + riskTierCounts.unacceptable) / systems.length) * 100 : 0}, 100`}
                    strokeDashoffset="0"
                  />
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke="#B07D62"
                    strokeWidth="4"
                    strokeDasharray={`${systems.length ? (riskTierCounts.limited / systems.length) * 100 : 0}, 100`}
                    strokeDashoffset={`-${systems.length ? ((riskTierCounts.high + riskTierCounts.unacceptable) / systems.length) * 100 : 0}`}
                  />
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke="#E0D1C1"
                    strokeWidth="4"
                    strokeDasharray={`${systems.length ? (riskTierCounts.minimal / systems.length) * 100 : 0}, 100`}
                    strokeDashoffset={`-${systems.length ? ((riskTierCounts.high + riskTierCounts.unacceptable + riskTierCounts.limited) / systems.length) * 100 : 0}`}
                  />
                </svg>

                {/* Donut Center */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-serif text-2xl font-bold text-[#2A0913] leading-none">
                    {loading ? '—' : systems.length}
                  </span>
                  <span className="text-[10px] text-[#6B5A5F] mt-0.5">systems</span>
                </div>
              </div>

              {/* Legend */}
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center gap-3">
                  <span className="w-3 h-3 rounded-xs bg-[#4A101D]" />
                  <span className="text-[#6B5A5F] w-14">High+</span>
                  <span className="font-bold font-mono text-[#2A0913]">{riskTierCounts.high + riskTierCounts.unacceptable}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-3 h-3 rounded-xs bg-[#B07D62]" />
                  <span className="text-[#6B5A5F] w-14">Limited</span>
                  <span className="font-bold font-mono text-[#2A0913]">{riskTierCounts.limited}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-3 h-3 rounded-xs bg-[#E0D1C1]" />
                  <span className="text-[#6B5A5F] w-14">Minimal</span>
                  <span className="font-bold font-mono text-[#2A0913]">{riskTierCounts.minimal}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Top Open Findings Card */}
          <div className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4">
            <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
              Top open findings
            </h2>

            <div className="space-y-3.5 text-xs">
              {latestFindings.length ? latestFindings.map((finding) => (
                <Link
                  key={finding.id}
                  href={`/systems/${encodeURIComponent(finding.systemId)}`}
                  className="flex items-start gap-3"
                >
                  <span className="mt-0.5 shrink-0 rounded-md bg-[#4A101D] px-2 py-0.5 text-[10px] font-bold text-white">
                    {finding.severity}
                  </span>
                  <span>
                    <span className="block font-bold text-[#2A0913]">{finding.title}</span>
                    <span className="block text-[11px] text-[#6B5A5F]">{finding.systemName}</span>
                  </span>
                </Link>
              )) : (
                <p className="text-xs text-[#6B5A5F]">
                  {loading ? 'Loading findings…' : 'No open findings have been recorded.'}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
