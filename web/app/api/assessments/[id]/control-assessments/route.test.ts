import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';
import { PATCH } from './[controlAssessmentId]/route';
import { POST as addEvidence } from './[controlAssessmentId]/evidence/route';
import { PATCH as editEvidence } from './[controlAssessmentId]/evidence/[evidenceNoteId]/route';
import { PATCH as updateFindingStatus } from '../findings/[findingId]/route';

const mocks = vi.hoisted(() => ({
  controlAssessmentFindMany: vi.fn(),
  controlAssessmentFindFirst: vi.fn(),
  controlAssessmentUpdate: vi.fn(),
  evidenceNoteFindFirst: vi.fn(),
  evidenceNoteCreate: vi.fn(),
  evidenceNoteUpdate: vi.fn(),
  findingFindFirst: vi.fn(),
  findingUpdate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', () => ({
  getDemoUser: async () => ({ id: 'user-a' }),
  demoAssessmentAccess: async () => null,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    controlAssessment: {
      findMany: mocks.controlAssessmentFindMany,
      findFirst: mocks.controlAssessmentFindFirst,
      update: mocks.controlAssessmentUpdate,
    },
    controlEvidenceNote: {
      findFirst: mocks.evidenceNoteFindFirst,
      create: mocks.evidenceNoteCreate,
      update: mocks.evidenceNoteUpdate,
    },
    finding: { findFirst: mocks.findingFindFirst, update: mocks.findingUpdate },
    $transaction: mocks.transaction,
  },
}));

const assessmentId = 'assessment-1';
const controlAssessmentId = 'control-assessment-1';

describe('governance control assessment endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.controlAssessmentFindMany.mockResolvedValue([{ id: controlAssessmentId }]);
    mocks.controlAssessmentFindFirst.mockResolvedValue({
      id: controlAssessmentId,
      status: 'not_assessed',
    });
    mocks.controlAssessmentUpdate.mockResolvedValue({ id: controlAssessmentId, status: 'compliant' });
    mocks.evidenceNoteFindFirst.mockResolvedValue({ id: 'evidence-1' });
    mocks.evidenceNoteCreate.mockResolvedValue({ id: 'evidence-1', note: 'Reviewed.' });
    mocks.evidenceNoteUpdate.mockResolvedValue({ id: 'evidence-1', note: 'Updated evidence.' });
    mocks.findingFindFirst.mockResolvedValue({ id: 'finding-1' });
    mocks.findingUpdate.mockResolvedValue({ id: 'finding-1', status: 'in_progress' });
    mocks.transaction.mockImplementation(async (
      operation: (transaction: {
        controlAssessment: { update: typeof mocks.controlAssessmentUpdate };
        controlEvidenceNote: { create: typeof mocks.evidenceNoteCreate };
      }) => Promise<unknown>,
    ) => operation({
      controlAssessment: { update: mocks.controlAssessmentUpdate },
      controlEvidenceNote: { create: mocks.evidenceNoteCreate },
    }));
  });

  it('lists control assessments with their controls and evidence notes', async () => {
    const response = await GET(
      new NextRequest(`http://localhost/api/assessments/${assessmentId}/control-assessments`),
      { params: Promise.resolve({ id: assessmentId }) },
    );
    expect(response.status).toBe(200);
    expect(mocks.controlAssessmentFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assessmentId },
        include: expect.objectContaining({ control: true, evidenceNotes: expect.any(Object) }),
      }),
    );
  });

  it('persists user overrides for control status and remediation priority', async () => {
    const response = await PATCH(
      new NextRequest(
        `http://localhost/api/assessments/${assessmentId}/control-assessments/${controlAssessmentId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'compliant', remediationPriority: 'P3' }),
        },
      ),
      { params: Promise.resolve({ id: assessmentId, controlAssessmentId }) },
    );
    expect(response.status).toBe(200);
    expect(mocks.controlAssessmentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: controlAssessmentId },
        data: {
          status: 'compliant',
          statusOverridden: true,
          remediationPriority: 'P3',
          priorityOverridden: true,
        },
      }),
    );
  });

  it('records a comment alongside a control status change', async () => {
    const response = await PATCH(
      new NextRequest(
        `http://localhost/api/assessments/${assessmentId}/control-assessments/${controlAssessmentId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'compliant', comment: 'Evidence reviewed.' }),
        },
      ),
      { params: Promise.resolve({ id: assessmentId, controlAssessmentId }) },
    );
    expect(response.status).toBe(200);
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.evidenceNoteCreate).toHaveBeenCalledWith({
      data: {
        controlAssessmentId,
        note: 'Status changed from not_assessed to compliant: Evidence reviewed.',
        author: 'user-a',
      },
    });
  });

  it('rejects a status comment without a status update', async () => {
    const response = await PATCH(
      new NextRequest(
        `http://localhost/api/assessments/${assessmentId}/control-assessments/${controlAssessmentId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ comment: 'Evidence reviewed.' }),
        },
      ),
      { params: Promise.resolve({ id: assessmentId, controlAssessmentId }) },
    );
    expect(response.status).toBe(400);
    expect(mocks.controlAssessmentUpdate).not.toHaveBeenCalled();
  });

  it('adds a non-empty evidence note to a control assessment', async () => {
    const response = await addEvidence(
      new NextRequest(
        `http://localhost/api/assessments/${assessmentId}/control-assessments/${controlAssessmentId}/evidence`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: 'Reviewed supporting policy.' }),
        },
      ),
      { params: Promise.resolve({ id: assessmentId, controlAssessmentId }) },
    );
    expect(response.status).toBe(201);
    expect(mocks.evidenceNoteCreate).toHaveBeenCalledWith({
      data: {
        controlAssessmentId,
        note: 'Reviewed supporting policy.',
        author: 'user-a',
      },
    });
  });

  it('edits an evidence note belonging to the requested assessment', async () => {
    const response = await editEvidence(
      new NextRequest(
        `http://localhost/api/assessments/${assessmentId}/control-assessments/${controlAssessmentId}/evidence/evidence-1`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: 'Updated evidence.' }),
        },
      ),
      {
        params: Promise.resolve({
          id: assessmentId,
          controlAssessmentId,
          evidenceNoteId: 'evidence-1',
        }),
      },
    );
    expect(response.status).toBe(200);
    expect(mocks.evidenceNoteFindFirst).toHaveBeenCalledWith({
      where: {
        id: 'evidence-1',
        controlAssessmentId,
        controlAssessment: { assessmentId },
      },
      select: { id: true },
    });
    expect(mocks.evidenceNoteUpdate).toHaveBeenCalledWith({
      where: { id: 'evidence-1' },
      data: { note: 'Updated evidence.' },
    });
  });

  it('persists a finding remediation status', async () => {
    const response = await updateFindingStatus(
      new NextRequest(
        `http://localhost/api/assessments/${assessmentId}/findings/finding-1`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'in_progress' }),
        },
      ),
      { params: Promise.resolve({ id: assessmentId, findingId: 'finding-1' }) },
    );
    expect(response.status).toBe(200);
    expect(mocks.findingUpdate).toHaveBeenCalledWith({
      where: { id: 'finding-1' },
      data: { status: 'in_progress' },
    });
  });

  it('rejects updates for a control assessment outside the requested assessment', async () => {
    mocks.controlAssessmentFindFirst.mockResolvedValueOnce(null);
    const response = await PATCH(
      new NextRequest(
        `http://localhost/api/assessments/${assessmentId}/control-assessments/${controlAssessmentId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'compliant' }),
        },
      ),
      { params: Promise.resolve({ id: assessmentId, controlAssessmentId }) },
    );
    expect(response.status).toBe(404);
    expect(mocks.controlAssessmentUpdate).not.toHaveBeenCalled();
  });
});
