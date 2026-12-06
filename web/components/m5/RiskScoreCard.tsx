'use client';

import React from 'react';
import { RefreshCw } from 'lucide-react';
import { ALL_SCORING_DOMAINS } from '@/lib/scoring/config';
import {
  DOMAIN_LABELS,
  getBandBadgeClasses,
  getBandLabel,
} from '@/lib/scoring/priority';
import type { PersistedScoreSnapshot } from '@/lib/scoring/service';

interface RiskScoreCardProps {
  snapshot: PersistedScoreSnapshot | null;
  loading?: boolean;
  error?: string | null;
  onRecalculate?: () => void;
  recalculating?: boolean;
}

export default function RiskScoreCard({
  snapshot,
  loading = false,
  error = null,
  onRecalculate,
  recalculating = false,
}: RiskScoreCardProps) {
  const band = snapshot?.band ?? 'not_assessed';
  const overall = snapshot?.overall ?? null;
  const coveragePercent = snapshot?.coveragePercent ?? 0;
  const assessedSet = new Set(snapshot?.assessedDomains ?? []);

  return (
    <section
      aria-label="Overall AI Risk Score"
      className="bg-[#300712] text-white rounded-2xl p-6 flex flex-col justify-between shadow-md border border-[#48101E]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wider text-[#D8BCC3] font-semibold">
          AI Risk Score
        </span>
        {onRecalculate && (
          <button
            type="button"
            onClick={onRecalculate}
            disabled={recalculating || loading}
            aria-label="Recalculate risk score"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-3 h-3 ${recalculating ? 'animate-spin' : ''}`} />
            {recalculating ? 'Scoring…' : 'Recalculate'}
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-10 text-center text-xs text-[#D8BCC3]" role="status">
          Loading risk score…
        </div>
      ) : error ? (
        <div
          role="alert"
          className="my-4 rounded-xl bg-rose-950/60 border border-rose-400/40 p-3 text-xs text-rose-100"
        >
          {error}
        </div>
      ) : (
        <div className="my-5 flex flex-col items-center text-center">
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="overall-risk-score"
              className="font-serif text-6xl font-bold tracking-tight text-white leading-none"
            >
              {overall !== null ? overall : '—'}
            </span>
            {overall !== null && (
              <span className="text-sm font-mono text-[#D8BCC3]">/ 100</span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span
              data-testid="risk-band-badge"
              className={`inline-flex px-3 py-1 rounded-full text-xs font-bold ${getBandBadgeClasses(band)}`}
            >
              {getBandLabel(band)}
            </span>
            <span
              data-testid="score-coverage"
              className="inline-flex px-2.5 py-1 rounded-full text-xs font-mono bg-white/10 text-[#E5CBD2]"
            >
              {coveragePercent}% coverage
            </span>
          </div>

          <p className="mt-3 text-xs text-[#D8BCC3] leading-relaxed max-w-xs">
            {band === 'not_assessed'
              ? 'No assessment modules have completed yet. Run an assessment to compute the risk score.'
              : `Assessed across ${snapshot?.assessedDomains.length ?? 0} of ${ALL_SCORING_DOMAINS.length} domains (config v${snapshot?.configVersion ?? '1.0.0'}).`}
          </p>
        </div>
      )}

      <div className="pt-3 border-t border-white/15 space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D8BCC3]">
          Domain assessment status
        </p>
        <div className="flex flex-wrap gap-1.5">
          {ALL_SCORING_DOMAINS.map((domain) => {
            const assessed = assessedSet.has(domain);
            return (
              <span
                key={domain}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                  assessed
                    ? 'bg-white/15 text-white'
                    : 'bg-black/25 text-[#A88A92] border border-white/10'
                }`}
              >
                {DOMAIN_LABELS[domain]}: {assessed ? 'Assessed' : 'Not assessed'}
              </span>
            );
          })}
        </div>
      </div>
    </section>
  );
}
