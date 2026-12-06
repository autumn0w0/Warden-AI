import { describe, expect, it } from 'vitest';
import {
  ALL_SCORING_DOMAINS,
  DOMAIN_CAPS,
  DOMAIN_WEIGHTS,
  SCORING_CONFIG_VERSION,
} from './config';
import {
  computeAssessmentScore,
  determineAssessedDomains,
  explainScore,
  getRiskBand,
  type ScoringFindingInput,
} from './engine';
import type { FindingDomain } from '@/lib/types/finding';

const ASSESSMENT_ID = 'asmt-test-01';
const ALL_DOMAINS = new Set<FindingDomain>(ALL_SCORING_DOMAINS);

function makeFinding(
  overrides: Partial<ScoringFindingInput> & { id: string },
): ScoringFindingInput {
  return {
    assessmentId: ASSESSMENT_ID,
    domain: 'fairness',
    checkId: 'CHK-001',
    title: 'Sample finding',
    severity: 'medium',
    status: 'open',
    ...overrides,
  };
}

describe('scoring engine', () => {
  it('sums domain weights to 100 and exposes config version', () => {
    const totalWeight = ALL_SCORING_DOMAINS.reduce(
      (sum, domain) => sum + DOMAIN_WEIGHTS[domain],
      0,
    );
    expect(totalWeight).toBe(100);
    expect(SCORING_CONFIG_VERSION).toBe('1.0.0');
  });

  it.each([
    { severity: 'low', expectedRaw: 1 },
    { severity: 'medium', expectedRaw: 3 },
    { severity: 'high', expectedRaw: 6 },
    { severity: 'critical', expectedRaw: 10 },
  ])('applies severity points for $severity', ({ severity, expectedRaw }) => {
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings: [makeFinding({ id: 'f1', domain: 'fairness', severity })],
      assessedDomains: new Set<FindingDomain>(['fairness']),
    });
    expect(result.domains.fairness.rawPoints).toBe(expectedRaw);
  });

  it.each([
    { status: 'open', expectedRaw: 10 },
    { status: 'in_progress', expectedRaw: 10 },
    { status: 'accepted_risk', expectedRaw: 5 },
    { status: 'resolved', expectedRaw: 0 },
  ])('applies status multiplier for $status', ({ status, expectedRaw }) => {
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings: [makeFinding({ id: 'f1', domain: 'fairness', severity: 'critical', status })],
      assessedDomains: new Set<FindingDomain>(['fairness']),
    });
    expect(result.domains.fairness.rawPoints).toBe(expectedRaw);
  });

  it('caps domain risk at 1 when raw points exceed domainCap', () => {
    const findings = [
      makeFinding({ id: 'f1', domain: 'explainability', severity: 'critical' }),
      makeFinding({ id: 'f2', domain: 'explainability', severity: 'critical' }),
    ];
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings,
      assessedDomains: new Set<FindingDomain>(['explainability']),
    });

    expect(DOMAIN_CAPS.explainability).toBe(15);
    expect(result.domains.explainability.rawPoints).toBe(20);
    expect(result.domains.explainability.risk).toBe(1);
    expect(result.domains.explainability.contribution).toBe(15);
  });

  it('rounds each domain contribution with Math.round before summing', () => {
    // security: cap 40, weight 25. raw=1 => 25 * (1/40) = 0.625 => rounds to 1
    // fairness: cap 20, weight 20. raw=1 => 20 * (1/20) = 1 => 1
    // data_quality: cap 20, weight 20. raw=3 => 20 * (3/20) = 3 => 3
    // explainability: cap 15, weight 15. raw=1 => 15 * (1/15) = 1 => 1
    // governance: cap 25, weight 20. raw=1 => 20 * (1/25) = 0.8 => rounds to 1
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings: [
        makeFinding({ id: 's1', domain: 'security', severity: 'low' }),
        makeFinding({ id: 'f1', domain: 'fairness', severity: 'low' }),
        makeFinding({ id: 'd1', domain: 'data_quality', severity: 'medium' }),
        makeFinding({ id: 'e1', domain: 'explainability', severity: 'low' }),
        makeFinding({ id: 'g1', domain: 'governance', severity: 'low' }),
      ],
      assessedDomains: ALL_DOMAINS,
    });

    expect(result.domains.security.contribution).toBe(1);
    expect(result.domains.governance.contribution).toBe(1);
    expect(result.overall).toBe(7);
  });

  it.each([
    { score: null, expected: 'not_assessed' },
    { score: 0, expected: 'low' },
    { score: 24, expected: 'low' },
    { score: 25, expected: 'medium' },
    { score: 49, expected: 'medium' },
    { score: 50, expected: 'high' },
    { score: 74, expected: 'high' },
    { score: 75, expected: 'critical' },
    { score: 100, expected: 'critical' },
  ])('maps score $score to band $expected', ({ score, expected }) => {
    expect(getRiskBand(score)).toBe(expected);
  });

  it('reproduces the Issue #15 golden example: Fairness 14, Security 18, Explainability 12, Governance 16, Data Quality 12 -> 72 High', () => {
    const findings: ScoringFindingInput[] = [
      // Fairness raw=14 -> 20 * (14/20) = 14
      makeFinding({ id: 'f1', domain: 'fairness', severity: 'critical' }),
      makeFinding({ id: 'f2', domain: 'fairness', severity: 'medium' }),
      makeFinding({ id: 'f3', domain: 'fairness', severity: 'low' }),
      // Security raw=29 -> 25 * (29/40) = 18.125 -> 18
      makeFinding({ id: 's1', domain: 'security', severity: 'critical' }),
      makeFinding({ id: 's2', domain: 'security', severity: 'critical' }),
      makeFinding({ id: 's3', domain: 'security', severity: 'high' }),
      makeFinding({ id: 's4', domain: 'security', severity: 'medium' }),
      // Explainability raw=12 -> 15 * (12/15) = 12
      makeFinding({ id: 'e1', domain: 'explainability', severity: 'high' }),
      makeFinding({ id: 'e2', domain: 'explainability', severity: 'high' }),
      // Governance raw=20 -> 20 * (20/25) = 16
      makeFinding({ id: 'g1', domain: 'governance', severity: 'critical' }),
      makeFinding({ id: 'g2', domain: 'governance', severity: 'critical' }),
      // Data Quality raw=12 -> 20 * (12/20) = 12
      makeFinding({ id: 'd1', domain: 'data_quality', severity: 'high' }),
      makeFinding({ id: 'd2', domain: 'data_quality', severity: 'high' }),
    ];

    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings,
      assessedDomains: ALL_DOMAINS,
    });

    expect(result.domains.fairness.contribution).toBe(14);
    expect(result.domains.security.contribution).toBe(18);
    expect(result.domains.explainability.contribution).toBe(12);
    expect(result.domains.governance.contribution).toBe(16);
    expect(result.domains.data_quality.contribution).toBe(12);
    expect(result.overall).toBe(72);
    expect(result.band).toBe('high');
    expect(result.coverage).toBe(1);
    expect(result.coveragePercent).toBe(100);
  });

  it('treats a successfully assessed domain with zero findings as assessed with 0 risk', () => {
    const assessed = determineAssessedDomains({
      hasCompletedDataQuality: true,
      hasCompletedFairness: false,
      hasCompletedSecurity: false,
      hasCompletedExplainability: false,
      hasCompletedGovernance: false,
    });
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings: [],
      assessedDomains: assessed,
    });

    expect(result.overall).toBe(0);
    expect(result.band).toBe('low');
    expect(result.coverage).toBe(0.2);
    expect(result.coveragePercent).toBe(20);
    expect(result.domains.data_quality.status).toBe('assessed');
    expect(result.domains.data_quality.contribution).toBe(0);
    expect(result.domains.fairness.status).toBe('not_assessed');
    expect(result.domains.fairness.contribution).toBeNull();
  });

  it('returns not_assessed and null overall score when zero domains are assessed', () => {
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings: [],
      assessedDomains: new Set<FindingDomain>(),
    });

    expect(result.overall).toBeNull();
    expect(result.band).toBe('not_assessed');
    expect(result.coverage).toBe(0);
    expect(result.coveragePercent).toBe(0);
    expect(result.assessedDomains).toHaveLength(0);
    expect(result.notAssessedDomains).toHaveLength(5);
  });

  it('does not renormalize assessed domains when only one domain is assessed', () => {
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings: [
        makeFinding({ id: 'f1', domain: 'fairness', severity: 'critical' }),
        makeFinding({ id: 'f2', domain: 'fairness', severity: 'critical' }),
      ],
      assessedDomains: new Set<FindingDomain>(['fairness']),
    });

    expect(result.overall).toBe(20);
    expect(result.band).toBe('low');
    expect(result.coverage).toBe(0.2);
    expect(result.notAssessedDomains).toEqual([
      'security',
      'data_quality',
      'governance',
      'explainability',
    ]);
  });

  it('deduplicates repeated finding IDs so findings are counted once', () => {
    const f = makeFinding({ id: 'dup-1', domain: 'fairness', severity: 'high' });
    const result = computeAssessmentScore({
      assessmentId: ASSESSMENT_ID,
      findings: [f, f],
      assessedDomains: new Set<FindingDomain>(['fairness']),
    });

    expect(result.domains.fairness.findingCount).toBe(1);
    expect(result.domains.fairness.rawPoints).toBe(6);
  });

  it('validates duplicate finding IDs before deduplication so conflicting invalid records fail', () => {
    const valid = makeFinding({ id: 'dup-conflict', domain: 'fairness', severity: 'high' });

    expect(() =>
      computeAssessmentScore({
        assessmentId: ASSESSMENT_ID,
        findings: [
          valid,
          makeFinding({ id: 'dup-conflict', assessmentId: 'other-asmt', domain: 'fairness' }),
        ],
        assessedDomains: ALL_DOMAINS,
      }),
    ).toThrow(/other-asmt/);

    expect(() =>
      computeAssessmentScore({
        assessmentId: ASSESSMENT_ID,
        findings: [valid, makeFinding({ id: 'dup-conflict', severity: 'bogus' })],
        assessedDomains: ALL_DOMAINS,
      }),
    ).toThrow(/Invalid finding severity/);

    expect(() =>
      explainScore(
        ASSESSMENT_ID,
        [valid, makeFinding({ id: 'dup-conflict', status: 'bogus' })],
        ALL_DOMAINS,
      ),
    ).toThrow(/Invalid finding status/);
  });

  it('rejects findings belonging to a different assessment', () => {
    expect(() =>
      computeAssessmentScore({
        assessmentId: ASSESSMENT_ID,
        findings: [
          makeFinding({ id: 'foreign', assessmentId: 'other-asmt', domain: 'fairness' }),
        ],
        assessedDomains: ALL_DOMAINS,
      }),
    ).toThrow(/other-asmt/);
  });

  it('rejects invalid severity or status values', () => {
    expect(() =>
      computeAssessmentScore({
        assessmentId: ASSESSMENT_ID,
        findings: [makeFinding({ id: 'bad-sev', severity: 'extreme' })],
        assessedDomains: ALL_DOMAINS,
      }),
    ).toThrow(/Invalid finding severity/);

    expect(() =>
      computeAssessmentScore({
        assessmentId: ASSESSMENT_ID,
        findings: [makeFinding({ id: 'bad-stat', status: 'ignored' })],
        assessedDomains: ALL_DOMAINS,
      }),
    ).toThrow(/Invalid finding status/);
  });

  it('returns top contributing active findings per domain in explainScore()', () => {
    const contributors = explainScore(
      ASSESSMENT_ID,
      [
        makeFinding({ id: '1', domain: 'security', checkId: 'S-1', severity: 'low', status: 'open' }),
        makeFinding({ id: '2', domain: 'security', checkId: 'S-2', severity: 'critical', status: 'open' }),
        makeFinding({ id: '3', domain: 'security', checkId: 'S-3', severity: 'high', status: 'resolved' }),
      ],
      ALL_DOMAINS,
    );

    expect(contributors.security.map((item) => item.findingId)).toEqual(['2', '1']);
    expect(contributors.security[0].points).toBe(10);
  });
});
