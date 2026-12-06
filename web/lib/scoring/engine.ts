import type { FindingDomain, FindingSeverity, FindingStatus } from '@/lib/types/finding';
import {
  ALL_SCORING_DOMAINS,
  DOMAIN_CAPS,
  DOMAIN_WEIGHTS,
  RISK_BANDS,
  SCORING_OPTIONS,
  SEVERITY_POINTS,
  STATUS_MULTIPLIERS,
  type RiskBand,
} from './config';

export interface ScoringFindingInput {
  id: string;
  assessmentId: string;
  domain: string;
  checkId: string;
  title: string;
  severity: string;
  status: string;
}

export interface AssessedDomainEvidence {
  hasCompletedDataQuality: boolean;
  hasCompletedFairness: boolean;
  hasCompletedSecurity: boolean;
  hasCompletedExplainability: boolean;
  hasCompletedGovernance: boolean;
}

export interface DomainScoreDetail {
  domain: FindingDomain;
  status: 'assessed' | 'not_assessed';
  weight: number;
  cap: number;
  rawPoints: number;
  risk: number | null;
  contribution: number | null;
  findingCount: number;
  activeFindingCount: number;
}

export interface TopFindingContributor {
  findingId: string;
  checkId: string;
  title: string;
  severity: FindingSeverity;
  status: FindingStatus;
  points: number;
}

export interface AssessmentScoreResult {
  assessmentId: string;
  overall: number | null;
  band: RiskBand;
  coverage: number;
  coveragePercent: number;
  assessedDomains: FindingDomain[];
  notAssessedDomains: FindingDomain[];
  domains: Record<FindingDomain, DomainScoreDetail>;
  topContributors: Record<FindingDomain, TopFindingContributor[]>;
  configVersion: string;
}

const VALID_DOMAINS = new Set<string>(ALL_SCORING_DOMAINS);
const VALID_SEVERITIES = new Set<string>(Object.keys(SEVERITY_POINTS));
const VALID_STATUSES = new Set<string>(Object.keys(STATUS_MULTIPLIERS));

/**
 * Derive which scoring domains have completed execution evidence.
 * A domain is assessed only when its corresponding analysis/module has completed,
 * never inferred from whether findings exist or from Assessment scope flags alone.
 */
export function determineAssessedDomains(
  evidence: AssessedDomainEvidence,
): Set<FindingDomain> {
  const assessed = new Set<FindingDomain>();
  if (evidence.hasCompletedDataQuality) assessed.add('data_quality');
  if (evidence.hasCompletedFairness) assessed.add('fairness');
  if (evidence.hasCompletedSecurity) assessed.add('security');
  if (evidence.hasCompletedExplainability) assessed.add('explainability');
  if (evidence.hasCompletedGovernance) assessed.add('governance');
  return assessed;
}

/**
 * Map an overall numeric score (0-100) to its deterministic risk band.
 * Returns 'not_assessed' when no domains were assessed.
 */
export function getRiskBand(overall: number | null): RiskBand {
  if (overall === null) return 'not_assessed';
  const clamped = Math.max(0, Math.min(100, Math.round(overall)));
  for (const entry of RISK_BANDS) {
    if (clamped >= entry.min && clamped <= entry.max) {
      return entry.band;
    }
  }
  return 'critical';
}

function assertValidFinding(
  finding: ScoringFindingInput,
  expectedAssessmentId: string,
): {
  id: string;
  domain: FindingDomain;
  checkId: string;
  title: string;
  severity: FindingSeverity;
  status: FindingStatus;
} {
  if (finding.assessmentId !== expectedAssessmentId) {
    throw new Error(
      `Finding "${finding.id}" belongs to assessment "${finding.assessmentId}", expected "${expectedAssessmentId}".`,
    );
  }
  if (!VALID_DOMAINS.has(finding.domain)) {
    throw new Error(`Invalid finding domain "${finding.domain}" on finding "${finding.id}".`);
  }
  if (!VALID_SEVERITIES.has(finding.severity)) {
    throw new Error(`Invalid finding severity "${finding.severity}" on finding "${finding.id}".`);
  }
  if (!VALID_STATUSES.has(finding.status)) {
    throw new Error(`Invalid finding status "${finding.status}" on finding "${finding.id}".`);
  }

  return {
    id: finding.id,
    domain: finding.domain as FindingDomain,
    checkId: finding.checkId,
    title: finding.title,
    severity: finding.severity as FindingSeverity,
    status: finding.status as FindingStatus,
  };
}

/**
 * Return the top contributing findings per domain sorted by effective points descending.
 */
export function explainScore(
  assessmentId: string,
  findings: ScoringFindingInput[],
  assessedDomains: Set<FindingDomain>,
  limit = SCORING_OPTIONS.topContributorsPerDomain,
): Record<FindingDomain, TopFindingContributor[]> {
  const seenIds = new Set<string>();
  const byDomain: Record<FindingDomain, TopFindingContributor[]> = {
    security: [],
    fairness: [],
    data_quality: [],
    governance: [],
    explainability: [],
  };

  for (const rawFinding of findings) {
    const finding = assertValidFinding(rawFinding, assessmentId);
    if (seenIds.has(finding.id)) continue;
    seenIds.add(finding.id);

    if (!assessedDomains.has(finding.domain)) continue;

    const points = SEVERITY_POINTS[finding.severity] * STATUS_MULTIPLIERS[finding.status];
    if (points <= 0) continue;

    byDomain[finding.domain].push({
      findingId: finding.id,
      checkId: finding.checkId,
      title: finding.title,
      severity: finding.severity,
      status: finding.status,
      points,
    });
  }

  for (const domain of ALL_SCORING_DOMAINS) {
    byDomain[domain] = byDomain[domain]
      .sort((a, b) => b.points - a.points || a.checkId.localeCompare(b.checkId))
      .slice(0, limit);
  }

  return byDomain;
}

/**
 * Compute deterministic domain-wise and overall AI risk score for an assessment.
 */
export function computeAssessmentScore(params: {
  assessmentId: string;
  findings: ScoringFindingInput[];
  assessedDomains: Set<FindingDomain>;
}): AssessmentScoreResult {
  const { assessmentId, findings, assessedDomains } = params;
  const seenIds = new Set<string>();

  const rawByDomain: Record<FindingDomain, number> = {
    security: 0,
    fairness: 0,
    data_quality: 0,
    governance: 0,
    explainability: 0,
  };
  const countByDomain: Record<FindingDomain, number> = {
    security: 0,
    fairness: 0,
    data_quality: 0,
    governance: 0,
    explainability: 0,
  };
  const activeCountByDomain: Record<FindingDomain, number> = {
    security: 0,
    fairness: 0,
    data_quality: 0,
    governance: 0,
    explainability: 0,
  };

  for (const rawFinding of findings) {
    const finding = assertValidFinding(rawFinding, assessmentId);
    if (seenIds.has(finding.id)) continue;
    seenIds.add(finding.id);

    countByDomain[finding.domain] += 1;

    const multiplier = STATUS_MULTIPLIERS[finding.status];
    const points = SEVERITY_POINTS[finding.severity] * multiplier;
    if (points > 0) {
      activeCountByDomain[finding.domain] += 1;
    }
    rawByDomain[finding.domain] += points;
  }

  const domainDetails = {} as Record<FindingDomain, DomainScoreDetail>;
  const assessedList: FindingDomain[] = [];
  const notAssessedList: FindingDomain[] = [];
  let assessedWeightSum = 0;
  let overallSum = 0;

  for (const domain of ALL_SCORING_DOMAINS) {
    const weight = DOMAIN_WEIGHTS[domain];
    const cap = DOMAIN_CAPS[domain];
    const isAssessed = assessedDomains.has(domain);

    if (!isAssessed) {
      notAssessedList.push(domain);
      domainDetails[domain] = {
        domain,
        status: 'not_assessed',
        weight,
        cap,
        rawPoints: 0,
        risk: null,
        contribution: null,
        findingCount: countByDomain[domain],
        activeFindingCount: activeCountByDomain[domain],
      };
      continue;
    }

    assessedList.push(domain);
    assessedWeightSum += weight;
    const rawPoints = rawByDomain[domain];
    const risk = Math.min(1, rawPoints / cap);
    const contribution = Math.round(weight * risk);
    overallSum += contribution;

    domainDetails[domain] = {
      domain,
      status: 'assessed',
      weight,
      cap,
      rawPoints,
      risk,
      contribution,
      findingCount: countByDomain[domain],
      activeFindingCount: activeCountByDomain[domain],
    };
  }

  const overall = assessedList.length === 0 ? null : overallSum;
  const coverage = assessedWeightSum / 100;

  return {
    assessmentId,
    overall,
    band: getRiskBand(overall),
    coverage,
    coveragePercent: Math.round(coverage * 100),
    assessedDomains: assessedList,
    notAssessedDomains: notAssessedList,
    domains: domainDetails,
    topContributors: explainScore(assessmentId, findings, assessedDomains),
    configVersion: SCORING_OPTIONS.configVersion,
  };
}
