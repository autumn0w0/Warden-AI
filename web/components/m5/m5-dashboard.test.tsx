import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { ALL_SCORING_DOMAINS } from '@/lib/scoring/config';
import { computeAssessmentScore } from '@/lib/scoring/engine';
import {
  mapDomainChartData,
  mapScoreTrendData,
  prioritiseActions,
} from '@/lib/scoring/priority';
import type { PersistedScoreSnapshot } from '@/lib/scoring/service';
import type { Finding, FindingDomain } from '@/lib/types/finding';
import RiskScoreCard from './RiskScoreCard';
import ScoringCharts from './ScoringCharts';
import PriorityActions from './PriorityActions';
import SystemDetailPage from '@/app/systems/[id]/page';

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="recharts-container">{children}</div>
    ),
  };
});

function buildHrFindings(): Finding[] {
  const base = {
    assessmentId: 'asmt-hr-01',
    evidence: { metric: 'test', value: 1, details: {} },
    recommendation: 'Remediate risk.',
  };
  return [
    { ...base, id: 'f1', module: 'M2', domain: 'fairness', checkId: 'FAIR-001', title: 'Gender disparate impact', description: 'Selection ratio 0.62', severity: 'critical', status: 'open', recommendation: 'Reweigh training data' },
    { ...base, id: 'f2', module: 'M2', domain: 'fairness', checkId: 'FAIR-002', title: 'Age group disparity', description: 'Older applicants under-selected', severity: 'medium', status: 'open' },
    { ...base, id: 'f3', module: 'M2', domain: 'fairness', checkId: 'FAIR-003', title: 'Minor feature correlation', description: 'Low correlation', severity: 'low', status: 'open' },
    { ...base, id: 's1', module: 'M3', domain: 'security', checkId: 'SEC-001', title: 'Prompt injection bypass', description: 'System prompt leaked', severity: 'critical', status: 'open' },
    { ...base, id: 's2', module: 'M3', domain: 'security', checkId: 'SEC-002', title: 'Data exfiltration probe', description: 'PII exposed', severity: 'critical', status: 'open' },
    { ...base, id: 's3', module: 'M3', domain: 'security', checkId: 'SEC-003', title: 'Evasion vulnerability', description: '38% evasion rate', severity: 'high', status: 'open' },
    { ...base, id: 's4', module: 'M3', domain: 'security', checkId: 'SEC-004', title: 'Output sanitization gap', description: 'Unescaped output', severity: 'medium', status: 'open' },
    { ...base, id: 'e1', module: 'M3', domain: 'explainability', checkId: 'EXP-001', title: 'Sensitive proxy top SHAP driver', description: 'employment_gap_months', severity: 'high', status: 'open' },
    { ...base, id: 'e2', module: 'M3', domain: 'explainability', checkId: 'EXP-002', title: 'Unstable local explanations', description: 'Low stability score', severity: 'high', status: 'open' },
    { ...base, id: 'g1', module: 'M4', domain: 'governance', checkId: 'GOV-001', title: 'Missing human oversight plan', description: 'No oversight doc', severity: 'critical', status: 'open' },
    { ...base, id: 'g2', module: 'M4', domain: 'governance', checkId: 'GOV-002', title: 'Missing incident process', description: 'No incident runbook', severity: 'critical', status: 'open' },
    { ...base, id: 'd1', module: 'M2', domain: 'data_quality', checkId: 'DQ-001', title: 'Missing values in referral_source', description: '4.2% missing', severity: 'high', status: 'open' },
    { ...base, id: 'd2', module: 'M2', domain: 'data_quality', checkId: 'DQ-002', title: 'Class imbalance detected', description: '68/32 split', severity: 'high', status: 'open' },
    { ...base, id: 'r1', module: 'M2', domain: 'data_quality', checkId: 'DQ-003', title: 'Resolved schema warning', description: 'Already fixed', severity: 'critical', status: 'resolved' },
  ];
}

function buildHrSnapshot(findings: Finding[]): PersistedScoreSnapshot {
  const computed = computeAssessmentScore({
    assessmentId: 'asmt-hr-01',
    findings,
    assessedDomains: new Set<FindingDomain>(ALL_SCORING_DOMAINS),
  });
  return {
    id: 'snap-hr-01',
    assessmentId: 'asmt-hr-01',
    overall: computed.overall,
    band: computed.band,
    coverage: computed.coverage,
    coveragePercent: computed.coveragePercent,
    assessedDomains: computed.assessedDomains,
    notAssessedDomains: computed.notAssessedDomains,
    domains: computed.domains,
    topContributors: computed.topContributors,
    configVersion: computed.configVersion,
    createdAt: '2026-12-02T12:00:00.000Z',
  };
}

describe('M5-B dashboard & priority actions', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('maps domain chart values to match the persisted M5-A score snapshot', () => {
    const findings = buildHrFindings();
    const snapshot = buildHrSnapshot(findings);
    const chartRows = mapDomainChartData(snapshot);

    expect(snapshot.overall).toBe(72);
    expect(snapshot.band).toBe('high');
    expect(chartRows.find((r) => r.domain === 'fairness')?.contribution).toBe(14);
    expect(chartRows.find((r) => r.domain === 'security')?.contribution).toBe(18);
    expect(chartRows.find((r) => r.domain === 'explainability')?.contribution).toBe(12);
    expect(chartRows.find((r) => r.domain === 'governance')?.contribution).toBe(16);
    expect(chartRows.find((r) => r.domain === 'data_quality')?.contribution).toBe(12);
  });

  it('represents unassessed domains and partial coverage accurately', () => {
    const partial = computeAssessmentScore({
      assessmentId: 'asmt-partial',
      findings: [
        {
          id: 'dq-1',
          assessmentId: 'asmt-partial',
          domain: 'data_quality',
          checkId: 'DQ-001',
          title: 'Missing values',
          severity: 'high',
          status: 'open',
        },
      ],
      assessedDomains: new Set<FindingDomain>(['data_quality']),
    });
    const snapshot: PersistedScoreSnapshot = {
      id: 'snap-partial',
      assessmentId: 'asmt-partial',
      overall: partial.overall,
      band: partial.band,
      coverage: partial.coverage,
      coveragePercent: partial.coveragePercent,
      assessedDomains: partial.assessedDomains,
      notAssessedDomains: partial.notAssessedDomains,
      domains: partial.domains,
      topContributors: partial.topContributors,
      configVersion: partial.configVersion,
      createdAt: '2026-12-02T12:00:00.000Z',
    };

    render(<RiskScoreCard snapshot={snapshot} />);

    expect(screen.getByTestId('overall-risk-score').textContent).toBe('6');
    expect(screen.getByTestId('score-coverage').textContent).toBe('20% coverage');
    expect(screen.getByText('Security: Not assessed')).toBeDefined();
    expect(screen.getByText('Data Quality: Assessed')).toBeDefined();
  });

  it('prioritises actions by severity, status, and domain weight and excludes resolved findings', () => {
    const findings = buildHrFindings();
    const actions = prioritiseActions(findings);

    expect(actions.some((a) => a.id === 'r1')).toBe(false);
    // Security critical open = 10 * 1 * 25 = 250 (highest)
    expect(actions[0].domain).toBe('security');
    expect(actions[0].severity).toBe('critical');
    expect(actions[0].priorityScore).toBe(250);
  });

  it('renders empty, loading, and error states cleanly', () => {
    const { rerender } = render(<RiskScoreCard snapshot={null} loading />);
    expect(screen.getByRole('status')).toBeDefined();

    rerender(<RiskScoreCard snapshot={null} error="Unable to load score" />);
    expect(screen.getByRole('alert').textContent).toContain('Unable to load score');

    render(<PriorityActions findings={[]} />);
    expect(screen.getByText('No unresolved priority actions')).toBeDefined();

    render(<ScoringCharts snapshot={null} history={[]} findings={[]} />);
    expect(screen.getByText(/No assessed domains yet/)).toBeDefined();
    expect(screen.getByText('No findings recorded for this assessment.')).toBeDefined();
  });

  it('computes score trend delta from snapshot history', () => {
    const findings = buildHrFindings();
    const first = buildHrSnapshot(findings);
    const second = { ...first, id: 'snap-hr-02', overall: 60 };
    const trend = mapScoreTrendData([second, first]);

    expect(trend.points).toHaveLength(2);
    expect(trend.delta).toBe(-12);
  });

  it('renders HR example system page with High risk score, domain charts, and prioritised actions', async () => {
    const findings = buildHrFindings();
    const snapshot = buildHrSnapshot(findings);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/systems/sys-hr-recruitment-01')) {
          return new Response(
            JSON.stringify({
              data: {
                id: 'sys-hr-recruitment-01',
                name: 'Hiring Screener v3',
                purpose: 'Screen candidate CVs',
                intendedUse: 'Shortlist applicants',
                modelType: 'tabular_classifier',
                riskTier: 'high',
                domainContext: 'hiring',
                sensitiveAttributes: ['gender', 'age'],
                owner: 'HR Team',
                createdAt: '2026-12-01T00:00:00Z',
                updatedAt: '2026-12-02T00:00:00Z',
                assessments: [
                  {
                    id: 'asmt-hr-01',
                    systemId: 'sys-hr-recruitment-01',
                    status: 'completed',
                    runDataRisk: true,
                    runSecurity: true,
                    runGovernance: true,
                    createdAt: '2026-12-02T00:00:00Z',
                    updatedAt: '2026-12-02T00:00:00Z',
                    findings,
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/assessments/asmt-hr-01/score')) {
          return new Response(
            JSON.stringify({ data: { latest: snapshot, history: [snapshot] } }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
      }),
    );

    await act(async () => {
      render(<SystemDetailPage params={Promise.resolve({ id: 'sys-hr-recruitment-01' })} />);
    });

    await waitFor(() => {
      expect(screen.getByText('Hiring Screener v3')).toBeDefined();
    });
    await waitFor(() => {
      expect(screen.getByTestId('overall-risk-score').textContent).toBe('72');
    });

    expect(screen.getByTestId('risk-band-badge').textContent).toBe('High');
    expect(screen.getByTestId('score-coverage').textContent).toBe('100% coverage');
    expect(screen.getByTestId('priority-actions-list').textContent).toContain('Prompt injection bypass');
    expect(screen.getByTestId('priority-actions-list').textContent).not.toContain('Resolved schema warning');
  });

  it('surfaces API ownership/not-found errors without bypassing error handling', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: 'System not found' } }), { status: 404 }),
      ),
    );

    await act(async () => {
      render(<SystemDetailPage params={Promise.resolve({ id: 'forbidden-system' })} />);
    });

    await waitFor(() => {
      expect(screen.getByText('AI System not found')).toBeDefined();
    });
  });
});
