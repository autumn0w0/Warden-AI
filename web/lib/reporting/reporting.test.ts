import { describe, expect, it } from 'vitest';
import { ALL_SCORING_DOMAINS } from '@/lib/scoring/config';
import { computeAssessmentScore } from '@/lib/scoring/engine';
import type { FindingDomain } from '@/lib/types/finding';
import { buildAuditReport, REPORT_DISCLAIMER } from './buildReport';
import { compareAssessments } from './compareAssessments';

describe('buildAuditReport & compareAssessments', () => {
  it('builds a complete audit report with all required sections and excludes resolved findings from actions', async () => {
    const findings = [
      {
        id: 'f-1',
        assessmentId: 'asmt-hr-01',
        module: 'M2',
        domain: 'fairness',
        checkId: 'FAIR-001',
        title: 'Gender disparate impact',
        description: 'Disparate impact ratio 0.55',
        severity: 'critical',
        recommendation: 'Reweigh training samples',
        status: 'open',
        evidence: { metric: 'disparate_impact', value: 0.55, details: {} },
      },
      {
        id: 'f-2',
        assessmentId: 'asmt-hr-01',
        module: 'M2',
        domain: 'data_quality',
        checkId: 'DQ-001',
        title: 'Missing referral values',
        description: '8.5% missing',
        severity: 'medium',
        recommendation: 'Add explicit category',
        status: 'resolved',
        evidence: { metric: 'missing_pct', value: 8.5, details: {} },
      },
    ];

    const score = computeAssessmentScore({
      assessmentId: 'asmt-hr-01',
      findings,
      assessedDomains: new Set<FindingDomain>(['fairness', 'data_quality']),
    });

    const report = await buildAuditReport({
      id: 'asmt-hr-01',
      status: 'completed',
      runDataRisk: true,
      runSecurity: false,
      runGovernance: true,
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
      aiSystem: {
        id: 'sys-hr-01',
        name: 'Hiring Screener v3',
        purpose: 'Screen candidate CVs',
        intendedUse: 'Assist recruiters',
        domainContext: 'hiring',
        modelType: 'tabular_classifier',
        riskTier: 'high',
        owner: 'People Ops',
      },
      findings,
      scores: [
        {
          id: 'snap-1',
          assessmentId: 'asmt-hr-01',
          overall: score.overall ?? 0,
          domains: score,
          createdAt: '2026-12-02T10:00:00Z',
        },
      ],
      controlAssessments: [
        {
          status: 'non_compliant',
          remediationPriority: 'P1',
          linkedFindingIds: ['f-1'],
          owner: 'Garima',
          control: {
            framework: 'NIST AI RMF',
            controlId: 'MEASURE 2.11',
            title: 'Fairness & bias evaluation',
          },
        },
      ],
      analysisJobs: [{ status: 'completed', dataQualityRisk: 0.15, fairnessRisk: 0.5 }],
      securityScans: [],
      explainabilityResult: null,
    });

    expect(report.scoreSummary.overall).toBe(10);
    expect(report.scoreSummary.coveragePercent).toBe(40);
    expect(report.executiveSummary).toContain('Hiring Screener v3');
    expect(report.executiveSummary).toContain('10/100');
    expect(report.domainBreakdown).toHaveLength(ALL_SCORING_DOMAINS.length);
    expect(report.domainBreakdown.find((d) => d.domain === 'security')?.status).toBe('not_assessed');
    expect(report.prioritisedActions).toHaveLength(1);
    expect(report.prioritisedActions[0].id).toBe('f-1');
    expect(report.findingsBySeverity.critical).toHaveLength(1);
    expect(report.findingsByStatus.resolved).toHaveLength(1);
    expect(report.controlMappings).toHaveLength(1);
    expect(report.moduleResults.m4Governance.assessed).toBe(true);
    expect(report.disclaimer).toBe(REPORT_DISCLAIMER);
  });

  it('handles empty findings and unassessed domains honestly without fabricating zero risk', async () => {
    const report = await buildAuditReport({
      id: 'asmt-empty',
      status: 'completed',
      runDataRisk: false,
      runSecurity: false,
      runGovernance: false,
      createdAt: '2026-12-02T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
      aiSystem: {
        name: 'Unassessed Bot',
        domainContext: 'support',
        modelType: 'llm_app',
        riskTier: null,
      },
      findings: [],
      scores: [],
    });

    expect(report.scoreSummary.overall).toBeNull();
    expect(report.scoreSummary.band).toBe('not_assessed');
    expect(report.scoreSummary.coveragePercent).toBe(0);
    expect(report.domainBreakdown.every((d) => d.status === 'not_assessed')).toBe(true);
    expect(report.executiveSummary).toContain('Not assessed');
  });

  it('compares two assessment runs and classifies resolved, new, and persisting findings', () => {
    const result = compareAssessments(
      {
        id: 'run-1',
        aiSystemId: 'sys-1',
        createdAt: '2026-12-01T00:00:00Z',
        status: 'completed',
        overallScore: 72,
        band: 'high',
        findings: [
          { id: '1', checkId: 'FAIR-001', domain: 'fairness', title: 'Gender bias', severity: 'critical', status: 'open' },
          { id: '2', checkId: 'DQ-001', domain: 'data_quality', title: 'Missing values', severity: 'medium', status: 'open' },
        ],
      },
      {
        id: 'run-2',
        aiSystemId: 'sys-1',
        createdAt: '2026-12-02T00:00:00Z',
        status: 'completed',
        overallScore: 30,
        band: 'medium',
        findings: [
          { id: '1b', checkId: 'FAIR-001', domain: 'fairness', title: 'Gender bias', severity: 'critical', status: 'resolved' },
          { id: '2b', checkId: 'DQ-001', domain: 'data_quality', title: 'Missing values', severity: 'medium', status: 'open' },
          { id: '3b', checkId: 'SEC-001', domain: 'security', title: 'Prompt injection', severity: 'high', status: 'open' },
        ],
      },
    );

    expect(result.scoreDelta).toBe(-42);
    expect(result.resolvedFindings.map((f) => f.checkId)).toEqual(['FAIR-001']);
    expect(result.persistingFindings.map((f) => f.checkId)).toEqual(['DQ-001']);
    expect(result.newFindings.map((f) => f.checkId)).toEqual(['SEC-001']);
  });

  it('rejects comparing assessments from different systems', () => {
    expect(() =>
      compareAssessments(
        {
          id: 'run-1',
          aiSystemId: 'sys-1',
          createdAt: '2026-12-01T00:00:00Z',
          status: 'completed',
          overallScore: 50,
          band: 'high',
          findings: [],
        },
        {
          id: 'run-2',
          aiSystemId: 'sys-2',
          createdAt: '2026-12-02T00:00:00Z',
          status: 'completed',
          overallScore: 20,
          band: 'low',
          findings: [],
        },
      ),
    ).toThrow(/different AI systems/);
  });
});
