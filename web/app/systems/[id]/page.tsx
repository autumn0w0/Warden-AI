'use client';

import React, { useState, useEffect, useCallback, use } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ChevronRight,
  Scale,
  Lock,
  ShieldCheck,
  Database,
  AlertTriangle,
} from 'lucide-react';
import { AiSystem } from '@/lib/types/system';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import DataRiskPanel from '@/components/m2/DataRiskPanel';
import SecurityExplainabilityPanel from '@/components/m3/SecurityExplainabilityPanel';
import GovernancePanel from '@/components/m4/GovernancePanel';
import RiskScoreCard from '@/components/m5/RiskScoreCard';
import ScoringCharts from '@/components/m5/ScoringCharts';
import PriorityActions from '@/components/m5/PriorityActions';
import FullAssessmentRunner from '@/components/m5/FullAssessmentRunner';
import type { PersistedScoreSnapshot } from '@/lib/scoring/service';
import { DOMAIN_LABELS } from '@/lib/scoring/priority';

function SystemDetailContent({ id }: { id: string }) {
  const [system, setSystem] = useState<AiSystem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scoreLatest, setScoreLatest] = useState<PersistedScoreSnapshot | null>(null);
  const [scoreHistory, setScoreHistory] = useState<PersistedScoreSnapshot[]>([]);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [recalculatingScore, setRecalculatingScore] = useState(false);
  const [activeFindingTab, setActiveFindingTab] = useState<'all' | 'fairness' | 'security' | 'governance' | 'data'>('all');
  const [expandedFinding, setExpandedFinding] = useState<string | null>(null);
  const [reloadTrigger, setReloadTrigger] = useState(0);
  const [activeModuleTab, setActiveModuleTab] = useState<
    'overview' | 'data-risk' | 'security-explainability' | 'governance'
  >('overview');

  const fetchSystem = useCallback(() => {
    setReloadTrigger((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let isCancelled = false;
    async function loadData() {
      try {
        const res = await fetch(`/api/systems/${id}`);
        if (!res.ok) {
          if (res.status === 404) {
            throw new Error('AI System not found');
          }
          throw new Error('Failed to load system details');
        }
        const json = await res.json();
        if (!isCancelled) {
          setSystem(json.data);
          setError(null);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!isCancelled) {
          const msg = err instanceof Error ? err.message : 'Error loading system';
          setError(msg);
          setLoading(false);
        }
      }
    }

    loadData();
    return () => {
      isCancelled = true;
    };
  }, [id, reloadTrigger]);

  const activeAssessment = system?.assessments?.reduce((latest, assessment) =>
    new Date(assessment.createdAt) > new Date(latest.createdAt) ? assessment : latest,
  );
  const activeAssessmentId = activeAssessment?.id;

  const loadScore = useCallback(async (assessmentId: string) => {
    setScoreLoading(true);
    setScoreError(null);
    try {
      const res = await fetch(`/api/assessments/${encodeURIComponent(assessmentId)}/score`);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        throw new Error(body?.error?.message ?? 'Failed to load assessment score');
      }
      const json = (await res.json()) as {
        data?: { latest: PersistedScoreSnapshot | null; history: PersistedScoreSnapshot[] };
      };
      setScoreLatest(json.data?.latest ?? null);
      setScoreHistory(json.data?.history ?? []);
    } catch (err: unknown) {
      setScoreError(err instanceof Error ? err.message : 'Unable to load assessment score');
    } finally {
      setScoreLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeAssessmentId) return;
    let cancelled = false;

    async function fetchScore() {
      setScoreLoading(true);
      setScoreError(null);
      try {
        const res = await fetch(`/api/assessments/${encodeURIComponent(activeAssessmentId!)}/score`);
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as
            | { error?: { message?: string } }
            | null;
          throw new Error(body?.error?.message ?? 'Failed to load assessment score');
        }
        const json = (await res.json()) as {
          data?: { latest: PersistedScoreSnapshot | null; history: PersistedScoreSnapshot[] };
        };
        if (!cancelled) {
          setScoreLatest(json.data?.latest ?? null);
          setScoreHistory(json.data?.history ?? []);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setScoreError(err instanceof Error ? err.message : 'Unable to load assessment score');
        }
      } finally {
        if (!cancelled) {
          setScoreLoading(false);
        }
      }
    }

    void fetchScore();
    return () => {
      cancelled = true;
    };
  }, [activeAssessmentId, reloadTrigger]);

  const handleRecalculateScore = async () => {
    if (!activeAssessmentId || recalculatingScore) return;
    setRecalculatingScore(true);
    setScoreError(null);
    try {
      const res = await fetch(`/api/assessments/${encodeURIComponent(activeAssessmentId)}/score`, {
        method: 'POST',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        throw new Error(body?.error?.message ?? 'Failed to recalculate score');
      }
      await loadScore(activeAssessmentId);
    } catch (err: unknown) {
      setScoreError(err instanceof Error ? err.message : 'Unable to recalculate score');
    } finally {
      setRecalculatingScore(false);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading audit findings & risk metrics..." />;
  }

  if (error || !system) {
    return (
      <div className="max-w-3xl mx-auto py-16 text-center space-y-4">
        <div className="inline-flex p-4 rounded-full bg-rose-50 text-rose-600 mb-2">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold font-serif text-[#2A0913]">{error || 'System Not Found'}</h2>
        <div className="pt-4 flex justify-center gap-3">
          <Link
            href="/systems"
            className="px-4 py-2 bg-white border border-[#E8DFD5] text-[#2A0913] rounded-xl text-sm font-semibold transition"
          >
            Back to Systems
          </Link>
          <button
            type="button"
            onClick={fetchSystem}
            className="px-4 py-2 bg-[#4A101D] text-white hover:bg-[#5F1525] rounded-xl text-sm font-semibold transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const rawFindings = activeAssessment?.findings ?? [];
  const allFindings = rawFindings.map((finding) => ({
    id: finding.id,
    severity: finding.severity[0].toUpperCase() + finding.severity.slice(1),
    title: finding.title,
    details: finding.description,
    area: finding.domain === 'data_quality' ? 'data' : finding.domain,
    checkId: finding.checkId,
    scoreImpact: '—',
    recommendation: finding.recommendation,
    status: finding.status,
  }));
  const findingCounts = (
    [
      { label: DOMAIN_LABELS.fairness, domain: 'fairness', area: 'fairness', icon: Scale },
      { label: DOMAIN_LABELS.security, domain: 'security', area: 'security', icon: Lock },
      { label: DOMAIN_LABELS.governance, domain: 'governance', area: 'governance', icon: ShieldCheck },
      { label: DOMAIN_LABELS.data_quality, domain: 'data_quality', area: 'data', icon: Database },
    ] as const
  ).map((domain) => ({
    ...domain,
    count: allFindings.filter((finding) => finding.area === domain.area).length,
  }));
  const filteredFindings = allFindings.filter((f) => {
    if (activeFindingTab === 'all') return true;
    return f.area === activeFindingTab;
  });

  return (
    <div className="space-y-7 max-w-[1360px] mx-auto pb-16">
      {/* Top Header Bar matching Figma mockup */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl md:text-4xl font-bold tracking-tight text-[#2A0913]">
            {system.name}
          </h1>
          <div className="flex items-center gap-2 mt-2">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#4A101D] text-white">
              {activeAssessment?.status ?? 'No assessment'}
            </span>
            <span className="text-xs text-[#6B5A5F] font-mono">
              {activeAssessment ? `Updated ${new Date(activeAssessment.updatedAt).toLocaleString()}` : 'Register or start an assessment to see results.'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/systems/${encodeURIComponent(system.id)}/history`}
            className="px-4 py-2 text-sm font-semibold text-[#2A0913] bg-white border border-[#D5C7B8] hover:bg-[#FAF6F0] rounded-xl transition"
          >
            History &amp; compare
          </Link>
          {activeAssessment?.status === 'completed' && (
            <>
              <Link
                href={`/assessments/${encodeURIComponent(activeAssessment.id)}/report`}
                className="px-4 py-2 text-sm font-semibold text-[#2A0913] bg-white border border-[#D5C7B8] hover:bg-[#FAF6F0] rounded-xl transition"
              >
                View report
              </Link>
              <a
                href={`/api/reports/${encodeURIComponent(activeAssessment.id)}?format=pdf`}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#4A101D] hover:bg-[#5F1525] rounded-xl transition shadow-xs"
              >
                Download report (PDF)
              </a>
            </>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="Assessment modules" className="flex gap-2 border-b border-[#E8DFD5]">
        <button
          type="button"
          role="tab"
          aria-selected={activeModuleTab === 'overview'}
          onClick={() => setActiveModuleTab('overview')}
          className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${
            activeModuleTab === 'overview'
              ? 'border-[#5C1A2B] text-[#5C1A2B]'
              : 'border-transparent text-stone-500 hover:text-stone-800'
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeModuleTab === 'data-risk'}
          onClick={() => setActiveModuleTab('data-risk')}
          className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${
            activeModuleTab === 'data-risk'
              ? 'border-[#5C1A2B] text-[#5C1A2B]'
              : 'border-transparent text-stone-500 hover:text-stone-800'
          }`}
        >
          Data &amp; Model Risk
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeModuleTab === 'security-explainability'}
          onClick={() => setActiveModuleTab('security-explainability')}
          className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${
            activeModuleTab === 'security-explainability'
              ? 'border-[#5C1A2B] text-[#5C1A2B]'
              : 'border-transparent text-stone-500 hover:text-stone-800'
          }`}
        >
          Security &amp; Explainability
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeModuleTab === 'governance'}
          onClick={() => setActiveModuleTab('governance')}
          className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${
            activeModuleTab === 'governance'
              ? 'border-[#5C1A2B] text-[#5C1A2B]'
              : 'border-transparent text-stone-500 hover:text-stone-800'
          }`}
        >
          Governance
        </button>
      </div>

      {activeModuleTab === 'data-risk' ? (
        <DataRiskPanel assessmentId={activeAssessment?.id} />
      ) : activeModuleTab === 'security-explainability' ? (
        <SecurityExplainabilityPanel assessmentId={activeAssessment?.id} />
      ) : activeModuleTab === 'governance' ? (
        <GovernancePanel
          assessmentId={activeAssessment?.id}
          findings={activeAssessment?.findings ?? []}
          onAssessmentUpdated={fetchSystem}
        />
      ) : (
        <>
      <FullAssessmentRunner
        assessmentId={activeAssessment?.id}
        runDataRisk={activeAssessment?.runDataRisk ?? false}
        runSecurity={activeAssessment?.runSecurity ?? false}
        runGovernance={activeAssessment?.runGovernance ?? false}
        onComplete={fetchSystem}
      />

      {/* Top Row: AI Risk Score Card & 4 Domain Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <RiskScoreCard
          snapshot={scoreLatest}
          loading={scoreLoading}
          error={scoreError}
          onRecalculate={activeAssessment ? () => void handleRecalculateScore() : undefined}
          recalculating={recalculatingScore}
        />

        {/* Right (2 cols): 4 Domain Metric Cards */}
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-5">
          {findingCounts.map(({ label, domain, count, icon: Icon }) => {
            const detail = scoreLatest?.domains?.[domain];
            const isAssessed = detail?.status === 'assessed';
            return (
              <div key={label} className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#4A101D] text-white">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-right">
                    <span className="block text-xs font-semibold text-[#6B5A5F]">{label}</span>
                    <span className="font-serif text-3xl font-bold text-[#2A0913]">
                      {isAssessed ? `${detail.contribution ?? 0}/${detail.weight}` : '—'}
                    </span>
                  </span>
                </div>
                <p className="mt-4 text-xs text-[#6B5A5F]">
                  {isAssessed
                    ? `${count} finding${count === 1 ? '' : 's'} · ${Math.round((detail.risk ?? 0) * 100)}% domain risk`
                    : `Not assessed · ${count} finding${count === 1 ? '' : 's'}`}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <ScoringCharts
        snapshot={scoreLatest}
        history={scoreHistory}
        findings={rawFindings}
      />

      <PriorityActions
        assessmentId={activeAssessment?.id}
        findings={rawFindings}
        onFindingUpdated={fetchSystem}
        onOpenGovernanceTracker={() => setActiveModuleTab('governance')}
      />

      {/* Bottom Section: Findings Table with Filters & Expansion */}
      <div className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-2">
          <h2 className="font-serif text-2xl font-bold text-[#2A0913]">Findings</h2>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all', label: `All ${allFindings.length}` },
              { id: 'fairness', label: `Fairness ${allFindings.filter((finding) => finding.area === 'fairness').length}` },
              { id: 'security', label: `Security ${allFindings.filter((finding) => finding.area === 'security').length}` },
              { id: 'governance', label: `Governance ${allFindings.filter((finding) => finding.area === 'governance').length}` },
              { id: 'data', label: `Data ${allFindings.filter((finding) => finding.area === 'data').length}` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFindingTab(tab.id as typeof activeFindingTab)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                  activeFindingTab === tab.id
                    ? 'bg-[#4A101D] text-white shadow-xs'
                    : 'bg-[#EFE8E0] text-[#6B5A5F] hover:bg-[#E5DBD0]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Findings List */}
        <div className="rounded-xl overflow-hidden border border-[#E8DFD5]">
          <div className="bg-[#4A101D] text-white text-xs font-semibold px-4 py-2.5 grid grid-cols-12 gap-4">
            <span className="col-span-2">Severity</span>
            <span className="col-span-6">Finding</span>
            <span className="col-span-2">Area</span>
            <span className="col-span-2 text-right">Score Impact</span>
          </div>

          <div className="divide-y divide-[#F0E8DF]">
            {filteredFindings.map((finding) => {
              const isExpanded = expandedFinding === finding.id;

              return (
                <div
                  key={finding.id}
                  id={`finding-${finding.id}`}
                  className="p-4 hover:bg-[#FAF6F0] transition cursor-pointer"
                  onClick={() => setExpandedFinding(isExpanded ? null : finding.id)}
                >
                  <div className="grid grid-cols-12 gap-4 items-center text-xs">
                    {/* Severity Badge */}
                    <div className="col-span-2">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-md font-bold text-[11px] ${
                          finding.severity === 'High'
                            ? 'bg-[#4A101D] text-white'
                            : finding.severity === 'Medium'
                            ? 'bg-[#DBCBC0] text-[#3D141E]'
                            : 'bg-[#E8DFD5] text-[#553830]'
                        }`}
                      >
                        {finding.severity}
                      </span>
                    </div>

                    {/* Finding Title & Details */}
                    <div className="col-span-6">
                      <p className="font-bold text-[#2A0913] text-sm">{finding.title}</p>
                      <p className="text-[11px] text-[#6B5A5F] mt-0.5">{finding.details}</p>
                    </div>

                    {/* Area & Check ID */}
                    <div className="col-span-2 font-mono text-[11px] text-[#6B5A5F]">
                      {finding.area} &bull; {finding.checkId}
                    </div>

                    {/* Score Impact & Expand Toggle */}
                    <div className="col-span-2 flex items-center justify-end gap-2">
                      <span className="font-mono font-bold text-[#4A101D]">
                        {finding.scoreImpact}
                      </span>
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-[#8C7B80]" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#8C7B80]" />
                      )}
                    </div>
                  </div>

                  {/* Expanded Recommendation Accordion */}
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-[#F0E8DF] pl-2 text-xs text-[#2A0913] bg-[#F7F2EB] p-3 rounded-lg flex items-start gap-2">
                      <span className="font-bold text-[#4A101D] shrink-0">&rarr;</span>
                      <p className="leading-relaxed font-medium">
                        {finding.recommendation}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
            {filteredFindings.length === 0 && (
              <p className="p-6 text-center text-sm text-[#6B5A5F]">
                No persisted findings match this filter.
              </p>
            )}
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}

function SystemDetailWrapper({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <SystemDetailContent id={id} />;
}

export default function SystemDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <React.Suspense fallback={<LoadingSpinner label="Loading system details..." />}>
      <SystemDetailWrapper params={params} />
    </React.Suspense>
  );
}
