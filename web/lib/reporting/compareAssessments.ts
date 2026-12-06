import type { FindingDomain, FindingSeverity, FindingStatus } from '@/lib/types/finding';
import type { RiskBand } from '@/lib/scoring/config';

export interface ComparisonFindingItem {
  id: string;
  checkId: string;
  domain: string;
  title: string;
  severity: FindingSeverity | string;
  status: FindingStatus | string;
}

export interface AssessmentComparisonInput {
  id: string;
  aiSystemId: string;
  createdAt: string;
  status: string;
  overallScore: number | null;
  band: RiskBand;
  findings: ComparisonFindingItem[];
}

export interface AssessmentComparisonResult {
  baseline: {
    id: string;
    createdAt: string;
    overallScore: number | null;
    band: RiskBand;
    totalFindings: number;
  };
  target: {
    id: string;
    createdAt: string;
    overallScore: number | null;
    band: RiskBand;
    totalFindings: number;
  };
  scoreDelta: number | null;
  resolvedFindings: ComparisonFindingItem[];
  newFindings: ComparisonFindingItem[];
  persistingFindings: ComparisonFindingItem[];
}

function findingSignature(finding: ComparisonFindingItem): string {
  return `${finding.domain}::${finding.checkId}::${finding.title.toLowerCase().trim()}`;
}

function isUnresolved(status: string): boolean {
  return status !== 'resolved';
}

/**
 * Compare two assessment runs for the same AI system and classify findings into
 * resolved, newly identified, and persisting.
 */
export function compareAssessments(
  baseline: AssessmentComparisonInput,
  target: AssessmentComparisonInput,
): AssessmentComparisonResult {
  if (baseline.aiSystemId !== target.aiSystemId) {
    throw new Error('Cannot compare assessments belonging to different AI systems.');
  }

  const baseActiveByKey = new Map<string, ComparisonFindingItem>();
  for (const finding of baseline.findings) {
    if (isUnresolved(finding.status)) {
      baseActiveByKey.set(findingSignature(finding), finding);
    }
  }

  const targetActiveByKey = new Map<string, ComparisonFindingItem>();
  const targetResolvedByKey = new Map<string, ComparisonFindingItem>();
  for (const finding of target.findings) {
    const key = findingSignature(finding);
    if (isUnresolved(finding.status)) {
      targetActiveByKey.set(key, finding);
    } else {
      targetResolvedByKey.set(key, finding);
    }
  }

  const resolvedFindings: ComparisonFindingItem[] = [];
  const persistingFindings: ComparisonFindingItem[] = [];
  const newFindings: ComparisonFindingItem[] = [];

  for (const [key, baseFinding] of baseActiveByKey.entries()) {
    const stillActive = targetActiveByKey.get(key);
    if (stillActive) {
      persistingFindings.push(stillActive);
    } else {
      resolvedFindings.push(targetResolvedByKey.get(key) ?? baseFinding);
    }
  }

  for (const [key, targetFinding] of targetActiveByKey.entries()) {
    if (!baseActiveByKey.has(key)) {
      newFindings.push(targetFinding);
    }
  }

  const scoreDelta =
    baseline.overallScore !== null && target.overallScore !== null
      ? target.overallScore - baseline.overallScore
      : null;

  return {
    baseline: {
      id: baseline.id,
      createdAt: baseline.createdAt,
      overallScore: baseline.overallScore,
      band: baseline.band,
      totalFindings: baseline.findings.length,
    },
    target: {
      id: target.id,
      createdAt: target.createdAt,
      overallScore: target.overallScore,
      band: target.band,
      totalFindings: target.findings.length,
    },
    scoreDelta,
    resolvedFindings,
    newFindings,
    persistingFindings,
  };
}

export type { FindingDomain };
