'use client';

import React, { useState } from 'react';
import { ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { DOMAIN_LABELS, prioritiseActions } from '@/lib/scoring/priority';
import { extractApiErrorMessage } from '@/lib/apiError';
import { ErrorToast } from '@/components/ui/ErrorToast';
import type { Finding, FindingStatus } from '@/lib/types/finding';

interface PriorityActionsProps {
  assessmentId?: string;
  findings: Finding[];
  onFindingUpdated?: () => void;
  onOpenGovernanceTracker?: () => void;
}

const SEVERITY_BADGE: Record<string, string> = {
  critical: 'bg-[#2A0610] text-white',
  high: 'bg-[#5C1A2B] text-white',
  medium: 'bg-amber-100 text-amber-900',
  low: 'bg-stone-200 text-stone-800',
};

export default function PriorityActions({
  assessmentId,
  findings,
  onFindingUpdated,
  onOpenGovernanceTracker,
}: PriorityActionsProps) {
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const actions = prioritiseActions(findings);

  const handleStatusChange = async (findingId: string, nextStatus: FindingStatus) => {
    if (!assessmentId) return;
    setStatusError(null);
    setUpdatingId(findingId);

    try {
      const response = await fetch(
        `/api/assessments/${encodeURIComponent(assessmentId)}/findings/${encodeURIComponent(findingId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(extractApiErrorMessage(body, 'Unable to update finding status.'));
      }
      onFindingUpdated?.();
    } catch (err: unknown) {
      setStatusError(err instanceof Error ? err.message : 'Unable to update finding status.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <section
      aria-label="Top priority actions"
      className="bg-white rounded-2xl p-6 border border-[#E8DFD5] shadow-xs space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="font-serif text-2xl font-bold text-[#2A0913]">
            Top priority actions
          </h2>
          <p className="text-xs text-[#6B5A5F]">
            Unresolved findings ranked by severity, status, and domain weight
          </p>
        </div>
        {onOpenGovernanceTracker && (
          <button
            type="button"
            onClick={onOpenGovernanceTracker}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#5C1A2B] hover:underline self-start sm:self-auto"
          >
            Open remediation tracker
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <ErrorToast
        message={statusError}
        variant="error"
        onDismiss={() => setStatusError(null)}
      />

      {actions.length === 0 ? (
        <div className="py-8 text-center space-y-2 border border-dashed border-[#E8DFD5] rounded-xl">
          <CheckCircle2 className="w-7 h-7 text-emerald-700 mx-auto" />
          <p className="text-sm font-semibold text-[#2A0913]">No unresolved priority actions</p>
          <p className="text-xs text-[#6B5A5F]">
            All findings are resolved or no active risks have been recorded yet.
          </p>
        </div>
      ) : (
        <ol className="space-y-3" data-testid="priority-actions-list">
          {actions.slice(0, 8).map((action) => (
            <li
              key={action.id}
              className="rounded-xl border border-[#E8DFD5] p-4 hover:bg-[#FAF6F0] transition space-y-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                        SEVERITY_BADGE[action.severity] ?? 'bg-stone-200 text-stone-800'
                      }`}
                    >
                      {action.severity}
                    </span>
                    <span className="text-[11px] font-mono text-[#6B5A5F]">
                      {DOMAIN_LABELS[action.domain]} &bull; {action.checkId}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#EFE8E0] text-[#4A2D35] font-medium">
                      {action.status.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-[#2A0913]">{action.title}</h3>
                  <p className="text-xs text-[#6B5A5F]">{action.description}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {assessmentId && (
                    <select
                      aria-label={`Update status for ${action.title}`}
                      value={action.status}
                      disabled={updatingId === action.id}
                      onChange={(event) =>
                        void handleStatusChange(action.id, event.target.value as FindingStatus)
                      }
                      className="text-xs rounded-lg border border-[#D5C7B8] bg-white px-2.5 py-1.5 text-[#2A0913] disabled:opacity-50"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In progress</option>
                      <option value="accepted_risk">Accepted risk</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  )}
                  <a
                    href={action.href}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5C7B8] text-xs font-semibold text-[#2A0913] hover:bg-white transition"
                  >
                    View finding
                  </a>
                </div>
              </div>

              <p className="text-xs text-[#2A0913] bg-[#F7F2EB] rounded-lg px-3 py-2">
                <span className="font-semibold text-[#5C1A2B]">Action: </span>
                {action.recommendation}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
