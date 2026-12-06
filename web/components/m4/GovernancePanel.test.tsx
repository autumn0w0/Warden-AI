import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import GovernancePanel from './GovernancePanel';
import type { Finding } from '@/lib/types/finding';

const assessmentId = 'assessment-1';
const finding: Finding = {
  id: 'finding-1',
  assessmentId,
  module: 'M2',
  domain: 'fairness',
  checkId: 'FAIR-001',
  title: 'Gender fairness gap',
  description: 'Selection outcomes differ by gender.',
  severity: 'high',
  evidence: { metric: 'selection_rate', value: 0.62, details: {} },
  recommendation: 'Review the model and training data for bias.',
  status: 'open',
};

interface TestRecord {
  id: string;
  assessmentId: string;
  controlId: string;
  status: string;
  linkedFindingIds: string[];
  owner: string | null;
  dueDate: string | null;
  remediationPriority: string;
  evidenceNotes: {
    id: string;
    note: string;
    author: string | null;
    createdAt: string;
  }[];
  control: {
    id: string;
    framework: string;
    controlId: string;
    title: string;
    description: string;
    category: string;
    tags: string[];
  };
}

const initialRecords: TestRecord[] = [
  {
    id: 'control-assessment-1',
    assessmentId,
    controlId: 'control-1',
    status: 'compliant',
    linkedFindingIds: ['finding-1'],
    owner: 'Risk team',
    dueDate: null,
    remediationPriority: 'P1',
    evidenceNotes: [
      {
        id: 'evidence-1',
        note: 'Initial fairness review.',
        author: 'auditor',
        createdAt: '2025-01-01T00:00:00.000Z',
      },
    ],
    control: {
      id: 'control-1',
      framework: 'NIST AI RMF',
      controlId: 'MEASURE 1',
      title: 'Measurement methods',
      description: 'Select methods and metrics to evaluate AI risks.',
      category: 'MEASURE',
      tags: ['fairness'],
    },
  },
  {
    id: 'control-assessment-2',
    assessmentId,
    controlId: 'control-2',
    status: 'non_compliant',
    linkedFindingIds: [],
    owner: null,
    dueDate: null,
    remediationPriority: 'P2',
    evidenceNotes: [],
    control: {
      id: 'control-2',
      framework: 'NIST AI RMF',
      controlId: 'MEASURE 2',
      title: 'Trustworthiness evaluation',
      description: 'Evaluate the relevant trustworthiness characteristics.',
      category: 'MEASURE',
      tags: ['fairness'],
    },
  },
];

function setupApi({ failFindingUpdate = false }: { failFindingUpdate?: boolean } = {}) {
  let records: TestRecord[] = structuredClone(initialRecords);
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/control-assessments') && !init?.method) {
      return Response.json({ data: records });
    }
    if (url.endsWith('/control-assessments/control-assessment-1') && init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as {
        status?: string;
        owner?: string | null;
        dueDate?: string | null;
        comment?: string;
      };
      records = records.map((record) =>
        record.id === 'control-assessment-1'
          ? {
              ...record,
              ...(body.status ? { status: body.status } : {}),
              ...(body.owner !== undefined ? { owner: body.owner } : {}),
              ...(body.dueDate !== undefined ? { dueDate: body.dueDate } : {}),
              ...(body.comment
                ? {
                    evidenceNotes: [
                      ...record.evidenceNotes,
                      {
                        id: 'status-comment-1',
                        note: body.comment,
                        author: 'auditor',
                        createdAt: '2025-01-02T00:00:00.000Z',
                      },
                    ],
                  }
                : {}),
            }
          : record,
      );
      return Response.json({ data: records[0] });
    }
    if (url.endsWith('/control-assessments/control-assessment-1/evidence') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { note: string };
      const note = {
        id: 'evidence-2',
        note: body.note,
        author: 'auditor',
        createdAt: '2025-01-02T00:00:00.000Z',
      };
      records[0].evidenceNotes.push(note);
      return Response.json({ data: note }, { status: 201 });
    }
    if (
      url.endsWith('/control-assessments/control-assessment-1/evidence/evidence-1') &&
      init?.method === 'PATCH'
    ) {
      const body = JSON.parse(String(init.body)) as { note: string };
      records[0].evidenceNotes = records[0].evidenceNotes.map((note) =>
        note.id === 'evidence-1' ? { ...note, note: body.note } : note,
      );
      return Response.json({ data: records[0].evidenceNotes[0] });
    }
    if (url.endsWith('/findings/finding-1') && init?.method === 'PATCH') {
      if (failFindingUpdate) {
        return Response.json(
          { error: { message: 'Status save failed.' } },
          { status: 503 },
        );
      }
      return Response.json({ data: { id: 'finding-1', status: 'in_progress' } });
    }
    if (url.endsWith('/run/governance') && init?.method === 'POST') {
      return Response.json({
        data: { documentation: { missingSections: ['human_oversight'] } },
      });
    }
    return Response.json({ error: { message: 'Unexpected request.' } }, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GovernancePanel', () => {
  it('switches frameworks and shows compliance summaries and controls', async () => {
    setupApi();
    render(<GovernancePanel assessmentId={assessmentId} findings={[finding]} />);

    expect(await screen.findByText('NIST AI RMF controls')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getByText('Measurement methods')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /OWASP LLM Top 10/ }));
    expect(screen.getByRole('heading', { name: 'OWASP LLM Top 10 controls' })).toBeTruthy();
    expect(screen.getByText(/No controls mapped yet/)).toBeTruthy();
  });

  it('opens the control drawer and closes it with Escape, restoring focus', async () => {
    setupApi();
    render(<GovernancePanel assessmentId={assessmentId} findings={[finding]} />);
    const trigger = await screen.findByRole('button', { name: 'View MEASURE 1 details' });
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: /Measurement methods/ });
    expect(screen.getByText('Initial fairness review.')).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('saves status with a comment and adds evidence notes', async () => {
    const { calls } = setupApi();
    render(<GovernancePanel assessmentId={assessmentId} findings={[finding]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'View MEASURE 1 details' }));

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'partially_compliant' } });
    fireEvent.change(screen.getByLabelText('Status comment'), {
      target: { value: 'Some evidence is still outstanding.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }));

    await waitFor(() => {
      const statusRequest = calls.find(
        ({ url, init }) =>
          url.endsWith('/control-assessment-1') && init?.method === 'PATCH',
      );
      expect(statusRequest).toBeTruthy();
      expect(JSON.parse(String(statusRequest?.init?.body))).toEqual({
        status: 'partially_compliant',
        comment: 'Some evidence is still outstanding.',
      });
    });

    fireEvent.change(screen.getByLabelText('Add evidence'), {
      target: { value: 'Reviewed model card.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add evidence note' }));
    expect(await screen.findByText('Reviewed model card.')).toBeTruthy();
  });

  it('saves owner and due date and edits existing evidence', async () => {
    const { calls } = setupApi();
    render(<GovernancePanel assessmentId={assessmentId} findings={[finding]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'View MEASURE 1 details' }));

    fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'Governance team' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-03-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save assignment' }));

    await waitFor(() => {
      const assignmentRequest = calls.find(
        ({ url, init }) =>
          url.endsWith('/control-assessment-1') && init?.method === 'PATCH',
      );
      expect(JSON.parse(String(assignmentRequest?.init?.body))).toEqual({
        owner: 'Governance team',
        dueDate: '2026-03-15T00:00:00.000Z',
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Edit evidence note'), {
      target: { value: 'Updated fairness review.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Updated fairness review.')).toBeTruthy();
  });

  it('rolls back a remediation status change when the API fails', async () => {
    setupApi({ failFindingUpdate: true });
    render(<GovernancePanel assessmentId={assessmentId} findings={[finding]} />);
    const select = await screen.findByLabelText('Remediation status for Gender fairness gap');
    fireEvent.change(select, { target: { value: 'in_progress' } });

    await waitFor(() => {
      expect((select as HTMLSelectElement).value).toBe('open');
      expect(screen.getByRole('alert').textContent).toContain('Status save failed.');
    });
  });

  it('runs governance mapping and refreshes the assessment', async () => {
    const onAssessmentUpdated = vi.fn();
    setupApi();
    render(
      <GovernancePanel
        assessmentId={assessmentId}
        findings={[finding]}
        onAssessmentUpdated={onAssessmentUpdated}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Run governance mapping' }));

    expect(await screen.findByText('Human oversight')).toBeTruthy();
    expect(onAssessmentUpdated).toHaveBeenCalledOnce();
  });
});
