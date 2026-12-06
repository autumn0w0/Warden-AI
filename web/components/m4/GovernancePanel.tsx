'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Cell, Pie, PieChart } from 'recharts';
import type { Finding, FindingStatus } from '@/lib/types/finding';

type Framework = 'NIST AI RMF' | 'ISO/IEC 42001' | 'OWASP LLM Top 10' | 'MITRE ATLAS';
type ControlStatus =
  | 'not_assessed'
  | 'compliant'
  | 'partially_compliant'
  | 'non_compliant'
  | 'not_applicable';
type Priority = 'P1' | 'P2' | 'P3' | 'P4';

interface Control {
  id: string;
  framework: Framework;
  controlId: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
}

interface EvidenceNote {
  id: string;
  note: string;
  author: string | null;
  createdAt: string;
}

interface ControlAssessment {
  id: string;
  assessmentId: string;
  controlId: string;
  status: ControlStatus;
  linkedFindingIds: string[];
  owner: string | null;
  dueDate: string | null;
  remediationPriority: Priority;
  evidenceNotes: EvidenceNote[];
  control: Control;
}

interface GovernancePanelProps {
  assessmentId?: string;
  findings: Finding[];
  onAssessmentUpdated?: () => void;
}

interface ApiResponse<T> {
  data: T;
  error?: { message?: string };
}

const frameworks: Framework[] = [
  'NIST AI RMF',
  'ISO/IEC 42001',
  'OWASP LLM Top 10',
  'MITRE ATLAS',
];

const controlStatuses: { value: ControlStatus; label: string }[] = [
  { value: 'not_assessed', label: 'Not assessed' },
  { value: 'compliant', label: 'Compliant' },
  { value: 'partially_compliant', label: 'Partially compliant' },
  { value: 'non_compliant', label: 'Non-compliant' },
  { value: 'not_applicable', label: 'Not applicable' },
];

const findingStatuses: { value: FindingStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'accepted_risk', label: 'Accepted risk' },
];

const domains = [
  { id: 'data_quality', label: 'Data quality' },
  { id: 'fairness', label: 'Fairness' },
  { id: 'security', label: 'Security' },
  { id: 'explainability', label: 'Explainability' },
  { id: 'governance', label: 'Governance' },
] as const;

const documentationSectionLabels: Record<string, string> = {
  intended_use: 'Intended use',
  data_provenance: 'Data provenance',
  limitations: 'System limitations',
  human_oversight: 'Human oversight',
  monitoring_plan: 'Monitoring plan',
  incident_process: 'Incident process',
};

const statusStyles: Record<ControlStatus, string> = {
  not_assessed: 'bg-stone-100 text-stone-700',
  compliant: 'bg-emerald-100 text-emerald-800',
  partially_compliant: 'bg-amber-100 text-amber-800',
  non_compliant: 'bg-rose-100 text-rose-800',
  not_applicable: 'bg-stone-100 text-stone-500',
};

const priorityStyles: Record<Priority, string> = {
  P1: 'bg-rose-100 text-rose-800',
  P2: 'bg-orange-100 text-orange-800',
  P3: 'bg-amber-100 text-amber-800',
  P4: 'bg-stone-100 text-stone-700',
};

const statusLabels: Record<ControlStatus, string> = {
  not_assessed: 'Not assessed',
  compliant: 'Compliant',
  partially_compliant: 'Partially compliant',
  non_compliant: 'Non-compliant',
  not_applicable: 'Not applicable',
};

function compliancePercent(records: ControlAssessment[]) {
  const applicable = records.filter(
    ({ status }) => status !== 'not_assessed' && status !== 'not_applicable',
  );
  if (!applicable.length) return 0;
  return Math.round(
    (applicable.filter(({ status }) => status === 'compliant').length / applicable.length) * 100,
  );
}

function displayDate(date: string | null) {
  return date ? new Date(date).toLocaleDateString() : '—';
}

function deriveFindingPriority(finding: Finding, records: ControlAssessment[]): Priority {
  const linkedPriorities = records
    .filter(({ linkedFindingIds }) => linkedFindingIds.includes(finding.id))
    .map(({ remediationPriority }) => remediationPriority);
  if (linkedPriorities.length) {
    return linkedPriorities.reduce((highest, current) =>
      Number(current.slice(1)) < Number(highest.slice(1)) ? current : highest,
    );
  }
  if (finding.severity === 'critical' || finding.severity === 'high') return 'P1';
  if (finding.severity === 'medium') return 'P2';
  return 'P3';
}

async function errorMessage(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as ApiResponse<unknown>;
    return body.error?.message || fallback;
  } catch {
    return fallback;
  }
}

export default function GovernancePanel({
  assessmentId,
  findings,
  onAssessmentUpdated,
}: GovernancePanelProps) {
  const [framework, setFramework] = useState<Framework>('NIST AI RMF');
  const [records, setRecords] = useState<ControlAssessment[]>([]);
  const [findingStatusOverrides, setFindingStatusOverrides] = useState<
    Partial<Record<string, FindingStatus>>
  >({});
  const [loading, setLoading] = useState(Boolean(assessmentId));
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ControlStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [statusDraft, setStatusDraft] = useState<ControlStatus>('not_assessed');
  const [statusComment, setStatusComment] = useState('');
  const [ownerDraft, setOwnerDraft] = useState('');
  const [dueDateDraft, setDueDateDraft] = useState('');
  const [evidenceDraft, setEvidenceDraft] = useState('');
  const [editingEvidenceId, setEditingEvidenceId] = useState<string | null>(null);
  const [editingEvidenceDraft, setEditingEvidenceDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [missingSections, setMissingSections] = useState<string[]>([]);
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);

  const fetchAssessments = useCallback(async () => {
    if (!assessmentId) return [];
    const response = await fetch(`/api/assessments/${assessmentId}/control-assessments`);
    if (!response.ok) {
      throw new Error(await errorMessage(response, 'Unable to load governance controls.'));
    }
    const body = (await response.json()) as ApiResponse<ControlAssessment[]>;
    return body.data;
  }, [assessmentId]);

  useEffect(() => {
    let active = true;
    void fetchAssessments()
      .then((loadedRecords) => {
        if (active) setRecords(loadedRecords);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Unable to load governance controls.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAssessments]);

  const loadAssessments = useCallback(async () => {
    try {
      setRecords(await fetchAssessments());
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Unable to load governance controls.',
      );
    }
  }, [fetchAssessments]);

  const displayedFindings = useMemo(
    () =>
      findings.map((finding) => ({
        ...finding,
        status: findingStatusOverrides[finding.id] ?? finding.status,
      })),
    [findingStatusOverrides, findings],
  );

  const selectedRecord = records.find(({ id }) => id === selectedId) ?? null;
  const selectedFinding = displayedFindings.find(({ id }) => id === selectedFindingId) ?? null;

  useEffect(() => {
    if (selectedId) {
      closeButtonRef.current?.focus();
      return;
    }
    drawerTriggerRef.current?.focus();
    drawerTriggerRef.current = null;
  }, [selectedId]);

  const frameworkRecords = useMemo(
    () => records.filter(({ control }) => control.framework === framework),
    [records, framework],
  );

  const filteredRecords = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return frameworkRecords.filter((record) => {
      const matchesQuery =
        !normalizedQuery ||
        [record.control.controlId, record.control.title, record.control.description]
          .some((value) => value.toLowerCase().includes(normalizedQuery));
      const matchesStatus = statusFilter === 'all' || record.status === statusFilter;
      const matchesPriority =
        priorityFilter === 'all' || record.remediationPriority === priorityFilter;
      return matchesQuery && matchesStatus && matchesPriority;
    });
  }, [frameworkRecords, priorityFilter, query, statusFilter]);

  const documentationFindingGaps = displayedFindings
    .filter(
      (finding) =>
        finding.domain === 'governance' && finding.checkId.startsWith('GOV-DOC-'),
    )
    .map((finding) => finding.title);
  const documentationGaps = [
    ...new Set([
      ...documentationFindingGaps,
      ...missingSections.map((section) => documentationSectionLabels[section] ?? section),
    ]),
  ];

  const openDrawer = (record: ControlAssessment, trigger: HTMLElement) => {
    drawerTriggerRef.current = trigger;
    setStatusDraft(record.status);
    setStatusComment('');
    setOwnerDraft(record.owner ?? '');
    setDueDateDraft(record.dueDate ? record.dueDate.slice(0, 10) : '');
    setEvidenceDraft('');
    setEditingEvidenceId(null);
    setSelectedFindingId(null);
    setSelectedId(record.id);
  };

  const updateControlRecord = (recordId: string, changes: Partial<ControlAssessment>) => {
    setRecords((current) =>
      current.map((record) => (record.id === recordId ? { ...record, ...changes } : record)),
    );
  };

  const updateControlStatus = async () => {
    if (!assessmentId || !selectedRecord) return;
    if (statusDraft !== selectedRecord.status && !statusComment.trim()) {
      setError('Add a comment describing this control status change.');
      return;
    }
    if (statusDraft === selectedRecord.status && !statusComment.trim()) return;

    setSaving(true);
    setError(null);
    const previousStatus = selectedRecord.status;
    updateControlRecord(selectedRecord.id, { status: statusDraft });
    try {
      const response = await fetch(
        `/api/assessments/${assessmentId}/control-assessments/${selectedRecord.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: statusDraft,
            ...(statusComment.trim() ? { comment: statusComment.trim() } : {}),
          }),
        },
      );
      if (!response.ok) {
        throw new Error(await errorMessage(response, 'Unable to update control status.'));
      }
      setStatusComment('');
      await loadAssessments();
    } catch (saveError) {
      updateControlRecord(selectedRecord.id, { status: previousStatus });
      setError(saveError instanceof Error ? saveError.message : 'Unable to update control status.');
    } finally {
      setSaving(false);
    }
  };

  const updateOwnerAndDueDate = async () => {
    if (!assessmentId || !selectedRecord) return;
    setSaving(true);
    setError(null);
    const previous = { owner: selectedRecord.owner, dueDate: selectedRecord.dueDate };
    const nextDueDate = dueDateDraft ? new Date(`${dueDateDraft}T00:00:00.000Z`).toISOString() : null;
    updateControlRecord(selectedRecord.id, { owner: ownerDraft.trim() || null, dueDate: nextDueDate });
    try {
      const response = await fetch(
        `/api/assessments/${assessmentId}/control-assessments/${selectedRecord.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner: ownerDraft.trim() || null, dueDate: nextDueDate }),
        },
      );
      if (!response.ok) {
        throw new Error(await errorMessage(response, 'Unable to save control owner and due date.'));
      }
    } catch (saveError) {
      updateControlRecord(selectedRecord.id, previous);
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'Unable to save control owner and due date.',
      );
    } finally {
      setSaving(false);
    }
  };

  const addEvidenceNote = async () => {
    if (!assessmentId || !selectedRecord || !evidenceDraft.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/assessments/${assessmentId}/control-assessments/${selectedRecord.id}/evidence`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: evidenceDraft.trim() }),
        },
      );
      if (!response.ok) {
        throw new Error(await errorMessage(response, 'Unable to add evidence note.'));
      }
      const body = (await response.json()) as ApiResponse<EvidenceNote>;
      updateControlRecord(selectedRecord.id, {
        evidenceNotes: [...selectedRecord.evidenceNotes, body.data],
      });
      setEvidenceDraft('');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to add evidence note.');
    } finally {
      setSaving(false);
    }
  };

  const saveEvidenceNote = async (evidenceNoteId: string) => {
    if (!assessmentId || !selectedRecord || !editingEvidenceDraft.trim()) return;
    setSaving(true);
    setError(null);
    const previousNotes = selectedRecord.evidenceNotes;
    updateControlRecord(selectedRecord.id, {
      evidenceNotes: previousNotes.map((note) =>
        note.id === evidenceNoteId ? { ...note, note: editingEvidenceDraft.trim() } : note,
      ),
    });
    try {
      const response = await fetch(
        `/api/assessments/${assessmentId}/control-assessments/${selectedRecord.id}/evidence/${evidenceNoteId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: editingEvidenceDraft.trim() }),
        },
      );
      if (!response.ok) {
        throw new Error(await errorMessage(response, 'Unable to update evidence note.'));
      }
      setEditingEvidenceId(null);
    } catch (saveError) {
      updateControlRecord(selectedRecord.id, { evidenceNotes: previousNotes });
      setError(saveError instanceof Error ? saveError.message : 'Unable to update evidence note.');
    } finally {
      setSaving(false);
    }
  };

  const updateFinding = async (findingId: string, status: FindingStatus) => {
    if (!assessmentId) return;
    setError(null);
    const previousStatus = findingStatusOverrides[findingId];
    setFindingStatusOverrides((current) => ({ ...current, [findingId]: status }));
    try {
      const response = await fetch(
        `/api/assessments/${assessmentId}/findings/${findingId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        },
      );
      if (!response.ok) {
        throw new Error(await errorMessage(response, 'Unable to update remediation status.'));
      }
      onAssessmentUpdated?.();
    } catch (saveError) {
      setFindingStatusOverrides((current) => {
        const restored = { ...current };
        if (previousStatus === undefined) delete restored[findingId];
        else restored[findingId] = previousStatus;
        return restored;
      });
      setError(
        saveError instanceof Error ? saveError.message : 'Unable to update remediation status.',
      );
    }
  };

  const runGovernance = async () => {
    if (!assessmentId) return;
    setRunning(true);
    setError(null);
    setMissingSections([]);
    try {
      const response = await fetch(`/api/assessments/${assessmentId}/run/governance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summarizeWithLlm: false }),
      });
      if (!response.ok) {
        throw new Error(await errorMessage(response, 'Unable to run governance mapping.'));
      }
      const body = (await response.json()) as ApiResponse<{
        documentation?: { missingSections?: string[] };
      }>;
      setMissingSections(body.data.documentation?.missingSections ?? []);
      await loadAssessments();
      onAssessmentUpdated?.();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : 'Unable to run governance mapping.');
    } finally {
      setRunning(false);
    }
  };

  const handleDrawerKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      setSelectedId(null);
      return;
    }
    if (event.key !== 'Tab' || !drawerRef.current) return;
    const focusableElements = Array.from(
      drawerRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href]',
      ),
    );
    if (!focusableElements.length) return;
    const first = focusableElements[0];
    const last = focusableElements[focusableElements.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const priorityGroups = useMemo(
    () =>
      (['P1', 'P2', 'P3', 'P4'] as Priority[]).map((priority) => ({
        priority,
        findings: displayedFindings
          .filter((finding) => deriveFindingPriority(finding, records) === priority)
          .sort((left, right) => left.title.localeCompare(right.title)),
      })),
    [displayedFindings, records],
  );

  if (!assessmentId) {
    return (
      <section className="rounded-2xl border border-[#E8DFD5] bg-white p-8 text-center">
        <h2 className="font-serif text-2xl font-bold text-[#2A0913]">Governance</h2>
        <p className="mt-2 text-sm text-[#6B5A5F]">
          Start an assessment to map findings to governance controls.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-6" aria-label="Governance controls and remediation">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-serif text-3xl font-bold text-[#2A0913]">Governance</h2>
          <p className="mt-1 text-sm text-[#6B5A5F]">
            Framework coverage, control evidence, and remediation progress.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runGovernance()}
          disabled={running}
          className="rounded-xl bg-[#5C1A2B] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#481321] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {running ? 'Running governance checks…' : 'Run governance mapping'}
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div role="status" className="rounded-2xl border border-[#E8DFD5] bg-white p-8 text-center text-sm text-[#6B5A5F]">
          Loading governance controls…
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {frameworks.map((item) => {
              const items = records.filter(({ control }) => control.framework === item);
              const percent = compliancePercent(items);
              return (
                <button
                  type="button"
                  key={item}
                  onClick={() => setFramework(item)}
                  aria-pressed={framework === item}
                  className={`flex items-center gap-3 rounded-2xl border bg-white p-4 text-left transition hover:border-[#9B6B75] ${
                    framework === item
                      ? 'border-[#5C1A2B] ring-2 ring-[#5C1A2B]/15'
                      : 'border-[#E8DFD5]'
                  }`}
                >
                  <div className="relative h-[76px] w-[76px] shrink-0" aria-hidden="true">
                    <PieChart width={76} height={76}>
                      <Pie
                        data={[
                          { name: 'Compliant', value: percent },
                          { name: 'Remaining', value: 100 - percent },
                        ]}
                        dataKey="value"
                        cx="50%"
                        cy="50%"
                        innerRadius={25}
                        outerRadius={35}
                        startAngle={90}
                        endAngle={-270}
                        stroke="none"
                      >
                        <Cell fill="#5C1A2B" />
                        <Cell fill="#EFE8E0" />
                      </Pie>
                    </PieChart>
                    <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-[#2A0913]">
                      {percent}%
                    </span>
                  </div>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[#2A0913]">{item}</span>
                    <span className="mt-1 block text-xs text-[#6B5A5F]">
                      {items.filter(({ status }) => status !== 'not_assessed' && status !== 'not_applicable').length}{' '}
                      assessed controls
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
            <section className="overflow-hidden rounded-2xl border border-[#E8DFD5] bg-white">
              <div className="space-y-3 border-b border-[#E8DFD5] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-xl font-bold text-[#2A0913]">
                      {framework} controls
                    </h3>
                    <p className="mt-1 text-xs text-[#6B5A5F]">
                      {frameworkRecords.length} controls · {filteredRecords.length} shown
                    </p>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="sm:col-span-1">
                    <span className="sr-only">Search controls</span>
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search controls"
                      className="w-full rounded-lg border border-[#D8CCC2] px-3 py-2 text-sm text-[#2A0913] outline-none focus:border-[#5C1A2B] focus:ring-2 focus:ring-[#5C1A2B]/20"
                    />
                  </label>
                  <label>
                    <span className="sr-only">Filter controls by status</span>
                    <select
                      value={statusFilter}
                      onChange={(event) => setStatusFilter(event.target.value as ControlStatus | 'all')}
                      className="w-full rounded-lg border border-[#D8CCC2] bg-white px-3 py-2 text-sm text-[#2A0913] focus:border-[#5C1A2B] focus:outline-none"
                    >
                      <option value="all">All statuses</option>
                      {controlStatuses.map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="sr-only">Filter controls by priority</span>
                    <select
                      value={priorityFilter}
                      onChange={(event) => setPriorityFilter(event.target.value as Priority | 'all')}
                      className="w-full rounded-lg border border-[#D8CCC2] bg-white px-3 py-2 text-sm text-[#2A0913] focus:border-[#5C1A2B] focus:outline-none"
                    >
                      <option value="all">All priorities</option>
                      {(['P1', 'P2', 'P3', 'P4'] as Priority[]).map((priority) => (
                        <option key={priority} value={priority}>{priority}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                  <thead className="bg-[#FAF6F0] text-xs uppercase tracking-wide text-[#6B5A5F]">
                    <tr>
                      <th scope="col" className="px-4 py-3">Control</th>
                      <th scope="col" className="px-4 py-3">Status</th>
                      <th scope="col" className="px-4 py-3">Findings</th>
                      <th scope="col" className="px-4 py-3">Priority</th>
                      <th scope="col" className="px-4 py-3">Owner</th>
                      <th scope="col" className="px-4 py-3">Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0E8DF]">
                    {filteredRecords.map((record) => (
                      <tr key={record.id} className="hover:bg-[#FAF6F0]">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={(event) => openDrawer(record, event.currentTarget)}
                            className="text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5C1A2B]"
                            aria-label={`View ${record.control.controlId} details`}
                          >
                            <span className="block font-mono text-xs font-semibold text-[#5C1A2B]">
                              {record.control.controlId}
                            </span>
                            <span className="mt-0.5 block font-medium text-[#2A0913]">
                              {record.control.title}
                            </span>
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[record.status]}`}>
                            {statusLabels[record.status]}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center text-[#4C3B40]">
                          {record.linkedFindingIds.length}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${priorityStyles[record.remediationPriority]}`}>
                            {record.remediationPriority}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[#4C3B40]">{record.owner || '—'}</td>
                        <td className="px-4 py-3 text-[#4C3B40]">{displayDate(record.dueDate)}</td>
                      </tr>
                    ))}
                    {filteredRecords.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#6B5A5F]">
                          {frameworkRecords.length
                            ? 'No controls match these filters.'
                            : 'No controls mapped yet. Run governance mapping to populate this table.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="space-y-6">
              <section className="rounded-2xl border border-[#E8DFD5] bg-white p-5">
                <h3 className="font-serif text-xl font-bold text-[#2A0913]">Coverage heatmap</h3>
                <p className="mt-1 text-xs text-[#6B5A5F]">Assessed controls linked to each finding domain.</p>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[360px] text-left text-xs">
                    <thead>
                      <tr>
                        <th scope="col" className="pb-2 pr-2 font-semibold text-[#6B5A5F]">Domain</th>
                        {frameworks.map((item) => (
                          <th key={item} scope="col" className="px-1 pb-2 text-center font-semibold text-[#6B5A5F]">
                            <span className="sr-only">{item}</span>
                            <span aria-hidden="true">{item === 'NIST AI RMF' ? 'NIST' : item === 'ISO/IEC 42001' ? 'ISO' : item === 'OWASP LLM Top 10' ? 'OWASP' : 'ATLAS'}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {domains.map((domain) => (
                        <tr key={domain.id}>
                          <th scope="row" className="py-1.5 pr-2 font-medium text-[#4C3B40]">{domain.label}</th>
                          {frameworks.map((item) => {
                            const domainRecords = records.filter(
                              ({ control, linkedFindingIds }) =>
                                control.framework === item &&
                                displayedFindings.some(
                                  (finding) =>
                                    finding.domain === domain.id &&
                                    linkedFindingIds.includes(finding.id),
                                ),
                            );
                            const percent = compliancePercent(domainRecords);
                            return (
                              <td key={item} className="px-1 py-1.5 text-center">
                                <span
                                  title={`${item}: ${percent}% of linked assessed controls compliant`}
                                  aria-label={`${domain.label}, ${item}: ${percent}% compliant`}
                                  className={`inline-flex min-w-12 justify-center rounded px-2 py-1 font-semibold ${
                                    percent >= 75
                                      ? 'bg-[#5C1A2B] text-white'
                                      : percent >= 40
                                        ? 'bg-[#C8A8AD] text-[#2A0913]'
                                        : percent > 0
                                          ? 'bg-[#F1D9CE] text-[#54201C]'
                                          : 'bg-[#F3EFEA] text-[#8C7B80]'
                                  }`}
                                >
                                  {domainRecords.length ? `${percent}%` : '—'}
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="rounded-2xl border border-[#E8DFD5] bg-white p-5">
                <h3 className="font-serif text-xl font-bold text-[#2A0913]">Documentation gaps</h3>
                <p className="mt-1 text-xs text-[#6B5A5F]">
                  Missing evidence sections detected in the uploaded documentation.
                </p>
                {documentationGaps.length ? (
                  <ul className="mt-4 space-y-2">
                    {documentationGaps.map((gap) => (
                      <li key={gap} className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                        <span aria-hidden="true">!</span>
                        <span>{gap}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 rounded-lg bg-[#FAF6F0] px-3 py-3 text-sm text-[#6B5A5F]">
                    No documentation gaps reported. Run governance mapping to analyze uploaded documents.
                  </p>
                )}
              </section>
            </div>
          </div>

          <section className="overflow-hidden rounded-2xl border border-[#E8DFD5] bg-white">
            <div className="border-b border-[#E8DFD5] p-5">
              <h3 className="font-serif text-xl font-bold text-[#2A0913]">Remediation tracker</h3>
              <p className="mt-1 text-xs text-[#6B5A5F]">
                Findings are grouped by their highest linked-control priority. Status changes save immediately.
              </p>
            </div>
            <div className="grid gap-0 divide-y divide-[#E8DFD5] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              {priorityGroups.map(({ priority, findings: groupFindings }) => (
                <section key={priority} aria-label={`${priority} remediation priority`} className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${priorityStyles[priority]}`}>
                      {priority}
                    </h4>
                    <span className="text-xs text-[#6B5A5F]">{groupFindings.length} findings</span>
                  </div>
                  {groupFindings.length ? (
                    <ul className="space-y-3">
                      {groupFindings.map((finding) => (
                        <li key={finding.id} className="rounded-xl border border-[#EFE8E0] p-3">
                          <button
                            type="button"
                            onClick={() => setSelectedFindingId(finding.id)}
                            className="text-left text-sm font-semibold text-[#2A0913] hover:text-[#5C1A2B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5C1A2B]"
                          >
                            {finding.title}
                          </button>
                          <p className="mt-1 text-xs text-[#6B5A5F]">
                            {finding.checkId} · {finding.severity}
                          </p>
                          <label className="mt-3 block">
                            <span className="sr-only">Remediation status for {finding.title}</span>
                            <select
                              value={finding.status}
                              onChange={(event) =>
                                void updateFinding(finding.id, event.target.value as FindingStatus)
                              }
                              className="w-full rounded-lg border border-[#D8CCC2] bg-white px-2.5 py-2 text-xs text-[#2A0913] focus:border-[#5C1A2B] focus:outline-none"
                            >
                              {findingStatuses.map(({ value, label }) => (
                                <option key={value} value={value}>{label}</option>
                              ))}
                            </select>
                          </label>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-4 text-center text-xs text-[#8C7B80]">No findings in this priority.</p>
                  )}
                </section>
              ))}
            </div>
          </section>
        </>
      )}

      {selectedRecord && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedId(null);
          }}
        >
          <section
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="governance-control-title"
            onKeyDown={handleDrawerKeyDown}
            className="h-full w-full max-w-xl overflow-y-auto bg-[#FFFCF8] p-5 shadow-2xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-sm font-semibold text-[#5C1A2B]">
                  {selectedRecord.control.framework} · {selectedRecord.control.controlId}
                </p>
                <h3 id="governance-control-title" className="mt-1 font-serif text-2xl font-bold text-[#2A0913]">
                  {selectedRecord.control.title}
                </h3>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close control details"
                className="rounded-lg p-2 text-[#5C1A2B] hover:bg-[#EFE8E0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5C1A2B]"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <p className="mt-4 text-sm leading-6 text-[#4C3B40]">{selectedRecord.control.description}</p>
            <p className="mt-2 text-xs font-medium uppercase tracking-wide text-[#8C7B80]">
              {selectedRecord.control.category}
            </p>

            <div className="mt-6 border-t border-[#E8DFD5] pt-5">
              <h4 className="font-semibold text-[#2A0913]">Linked findings</h4>
              {selectedRecord.linkedFindingIds.length ? (
                <ul className="mt-2 space-y-2">
                  {selectedRecord.linkedFindingIds.map((findingId) => {
                    const finding = displayedFindings.find(({ id }) => id === findingId);
                    return (
                      <li key={findingId}>
                        <button
                          type="button"
                          onClick={() => setSelectedFindingId(findingId)}
                          className="text-left text-sm font-medium text-[#5C1A2B] underline decoration-[#C8A8AD] underline-offset-2"
                        >
                          {finding?.title ?? findingId}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-[#6B5A5F]">No findings linked to this control.</p>
              )}
            </div>

            <div className="mt-6 border-t border-[#E8DFD5] pt-5">
              <h4 className="font-semibold text-[#2A0913]">Control status</h4>
              <label className="mt-3 block text-sm font-medium text-[#4C3B40]">
                Status
                <select
                  value={statusDraft}
                  onChange={(event) => setStatusDraft(event.target.value as ControlStatus)}
                  className="mt-1 w-full rounded-lg border border-[#D8CCC2] bg-white px-3 py-2 text-sm focus:border-[#5C1A2B] focus:outline-none"
                >
                  {controlStatuses.map(({ value, label }) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="mt-3 block text-sm font-medium text-[#4C3B40]">
                Status comment
                <textarea
                  value={statusComment}
                  onChange={(event) => setStatusComment(event.target.value)}
                  rows={2}
                  placeholder="Explain the status decision"
                  className="mt-1 w-full rounded-lg border border-[#D8CCC2] bg-white px-3 py-2 text-sm focus:border-[#5C1A2B] focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => void updateControlStatus()}
                disabled={saving}
                className="mt-3 rounded-lg bg-[#5C1A2B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#481321] disabled:opacity-60"
              >
                Save status
              </button>
            </div>

            <div className="mt-6 border-t border-[#E8DFD5] pt-5">
              <h4 className="font-semibold text-[#2A0913]">Remediation assignment</h4>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium text-[#4C3B40]">
                  Owner
                  <input
                    value={ownerDraft}
                    onChange={(event) => setOwnerDraft(event.target.value)}
                    maxLength={120}
                    className="mt-1 w-full rounded-lg border border-[#D8CCC2] bg-white px-3 py-2 text-sm focus:border-[#5C1A2B] focus:outline-none"
                  />
                </label>
                <label className="text-sm font-medium text-[#4C3B40]">
                  Due date
                  <input
                    type="date"
                    value={dueDateDraft}
                    onChange={(event) => setDueDateDraft(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D8CCC2] bg-white px-3 py-2 text-sm focus:border-[#5C1A2B] focus:outline-none"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => void updateOwnerAndDueDate()}
                disabled={saving}
                className="mt-3 rounded-lg border border-[#5C1A2B] px-4 py-2 text-sm font-semibold text-[#5C1A2B] hover:bg-[#F6EFF0] disabled:opacity-60"
              >
                Save assignment
              </button>
            </div>

            <div className="mt-6 border-t border-[#E8DFD5] pt-5">
              <h4 className="font-semibold text-[#2A0913]">Evidence notes</h4>
              <div className="mt-3 space-y-3">
                {selectedRecord.evidenceNotes.map((note) => (
                  <article key={note.id} className="rounded-xl border border-[#E8DFD5] bg-white p-3">
                    {editingEvidenceId === note.id ? (
                      <>
                        <label className="block text-sm font-medium text-[#4C3B40]">
                          Edit evidence note
                          <textarea
                            value={editingEvidenceDraft}
                            onChange={(event) => setEditingEvidenceDraft(event.target.value)}
                            rows={3}
                            maxLength={4000}
                            className="mt-1 w-full rounded-lg border border-[#D8CCC2] px-3 py-2 text-sm focus:border-[#5C1A2B] focus:outline-none"
                          />
                        </label>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => void saveEvidenceNote(note.id)}
                            disabled={saving}
                            className="rounded-lg bg-[#5C1A2B] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                          >
                            Save note
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingEvidenceId(null)}
                            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#5C1A2B]"
                          >
                            Cancel
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="whitespace-pre-wrap text-sm text-[#4C3B40]">{note.note}</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <time className="text-xs text-[#8C7B80]" dateTime={note.createdAt}>
                            {new Date(note.createdAt).toLocaleString()}
                          </time>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEvidenceId(note.id);
                              setEditingEvidenceDraft(note.note);
                            }}
                            className="text-xs font-semibold text-[#5C1A2B] underline underline-offset-2"
                          >
                            Edit
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                ))}
                {!selectedRecord.evidenceNotes.length && (
                  <p className="text-sm text-[#6B5A5F]">No evidence notes have been added.</p>
                )}
              </div>
              <label className="mt-4 block text-sm font-medium text-[#4C3B40]">
                Add evidence
                <textarea
                  value={evidenceDraft}
                  onChange={(event) => setEvidenceDraft(event.target.value)}
                  rows={3}
                  maxLength={4000}
                  placeholder="Record the evidence reviewed for this control"
                  className="mt-1 w-full rounded-lg border border-[#D8CCC2] bg-white px-3 py-2 text-sm focus:border-[#5C1A2B] focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => void addEvidenceNote()}
                disabled={saving || !evidenceDraft.trim()}
                className="mt-2 rounded-lg border border-[#5C1A2B] px-4 py-2 text-sm font-semibold text-[#5C1A2B] hover:bg-[#F6EFF0] disabled:opacity-50"
              >
                Add evidence note
              </button>
            </div>
          </section>
        </div>
      )}

      {selectedFinding && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedFindingId(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="governance-finding-title"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="governance-finding-title" className="font-serif text-xl font-bold text-[#2A0913]">
                {selectedFinding.title}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedFindingId(null)}
                aria-label="Close finding details"
                className="rounded-md px-2 py-1 text-lg text-[#5C1A2B] hover:bg-[#EFE8E0]"
              >
                ×
              </button>
            </div>
            <p className="mt-2 text-xs text-[#6B5A5F]">
              {selectedFinding.checkId} · {selectedFinding.domain} · {selectedFinding.severity}
            </p>
            <p className="mt-4 text-sm leading-6 text-[#4C3B40]">{selectedFinding.description}</p>
            <p className="mt-4 rounded-lg bg-[#FAF6F0] p-3 text-sm text-[#4C3B40]">
              <strong>Recommendation:</strong> {selectedFinding.recommendation}
            </p>
          </section>
        </div>
      )}
    </section>
  );
}
