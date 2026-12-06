'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  mapDomainChartData,
  mapScoreTrendData,
  mapSeverityAndModuleData,
} from '@/lib/scoring/priority';
import type { PersistedScoreSnapshot } from '@/lib/scoring/service';
import type { Finding } from '@/lib/types/finding';

interface ScoringChartsProps {
  snapshot: PersistedScoreSnapshot | null;
  history: PersistedScoreSnapshot[];
  findings: Finding[];
}

const DOMAIN_COLORS = ['#4A101D', '#7A243B', '#B07D62', '#8B5E3C', '#D4A373'];
const SEVERITY_COLORS: Record<string, string> = {
  critical: '#2A0610',
  high: '#5C1A2B',
  medium: '#B07D62',
  low: '#D8C5B4',
};

export default function ScoringCharts({
  snapshot,
  history,
  findings,
}: ScoringChartsProps) {
  const domainRows = mapDomainChartData(snapshot);
  const assessedRows = domainRows.filter((row) => row.status === 'assessed');
  const donutRows = assessedRows.filter((row) => row.contribution > 0);
  const { bySeverity, byModule } = mapSeverityAndModuleData(findings);
  const { points: trendPoints, delta } = mapScoreTrendData(history);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Donut: Risk breakdown by domain */}
        <section
          aria-label="Risk breakdown by domain"
          className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4"
        >
          <div>
            <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
              Risk breakdown by domain
            </h2>
            <p className="text-xs text-[#6B5A5F]">
              Assessed domain share of the overall risk score
            </p>
          </div>

          {assessedRows.length === 0 ? (
            <p className="py-12 text-center text-xs text-[#6B5A5F]">
              No assessed domains yet. Run M2, M3, or M4 to populate domain contributions.
            </p>
          ) : donutRows.length === 0 ? (
            <p className="py-12 text-center text-xs text-[#6B5A5F]">
              Assessed domains currently contribute 0 risk points.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutRows}
                      dataKey="contribution"
                      nameKey="label"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={2}
                    >
                      {donutRows.map((entry, index) => (
                        <Cell
                          key={entry.domain}
                          fill={DOMAIN_COLORS[index % DOMAIN_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-2 text-xs">
                {domainRows.map((row, index) => (
                  <li key={row.domain} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[#2A0913]">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{
                          backgroundColor:
                            row.status === 'assessed'
                              ? DOMAIN_COLORS[index % DOMAIN_COLORS.length]
                              : '#E5DDD5',
                        }}
                      />
                      <span>{row.label}</span>
                    </span>
                    <span className="font-mono text-[#6B5A5F]">
                      {row.status === 'assessed'
                        ? `${row.contribution} / ${row.weight}`
                        : 'Not assessed'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Horizontal Bars: Domain contributions */}
        <section
          aria-label="Domain contributions"
          className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4"
        >
          <div>
            <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
              Domain contributions
            </h2>
            <p className="text-xs text-[#6B5A5F]">
              Points contributed per domain (capped by domain weight)
            </p>
          </div>

          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={domainRows}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 24, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#F0E8DF" />
                <XAxis type="number" domain={[0, 25]} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="label" width={92} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="contribution" name="Contribution" radius={[0, 6, 6, 0]}>
                  {domainRows.map((row) => (
                    <Cell
                      key={row.domain}
                      fill={row.status === 'assessed' ? '#5C1A2B' : '#E5DDD5'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Severity distribution + Findings by module */}
        <section
          aria-label="Severity distribution and module counts"
          className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
                Findings breakdown
              </h2>
              <p className="text-xs text-[#6B5A5F]">
                Distribution by severity and assessment module
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {byModule.map((mod) => (
                <span
                  key={mod.module}
                  className="px-2.5 py-1 rounded-full bg-[#FAF6F0] border border-[#E8DFD5] font-mono text-[#2A0913]"
                >
                  {mod.module}: {mod.count}
                </span>
              ))}
            </div>
          </div>

          {findings.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#6B5A5F]">
              No findings recorded for this assessment.
            </p>
          ) : (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bySeverity} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F0E8DF" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Findings" radius={[6, 6, 0, 0]}>
                    {bySeverity.map((row) => (
                      <Cell
                        key={row.severity}
                        fill={SEVERITY_COLORS[row.severity] ?? '#5C1A2B'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Score Trend across ScoreSnapshots */}
        <section
          aria-label="Score trend across runs"
          className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
                Score trend
              </h2>
              <p className="text-xs text-[#6B5A5F]">
                Historical score snapshots (lower is better)
              </p>
            </div>
            {delta !== null && (
              <span
                data-testid="score-delta"
                className={`px-2.5 py-1 rounded-full text-xs font-mono font-bold ${
                  delta <= 0
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-rose-100 text-rose-900'
                }`}
              >
                {delta > 0 ? `+${delta}` : delta} pts vs prior
              </span>
            )}
          </div>

          {trendPoints.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#6B5A5F]">
              No score snapshots recorded yet.
            </p>
          ) : (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendPoints} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F0E8DF" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="overall"
                    name="Overall Score"
                    stroke="#5C1A2B"
                    strokeWidth={3}
                    dot={{ r: 4, fill: '#FFFFFF', stroke: '#5C1A2B', strokeWidth: 2 }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
