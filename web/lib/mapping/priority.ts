import type { FindingSeverity } from '@/lib/types/finding';
import type { RiskTier } from '@/lib/risk-tier';

export type RemediationPriority = 'P1' | 'P2' | 'P3' | 'P4';

const severityPoints: Record<FindingSeverity, number> = {
  low: 1,
  medium: 3,
  high: 6,
  critical: 10,
};

const riskTierWeight: Record<RiskTier, number> = {
  minimal: 0,
  limited: 1,
  high: 2,
  unacceptable: 3,
};

export function deriveRemediationPriority(
  severities: FindingSeverity[],
  riskTier: RiskTier | null,
): RemediationPriority {
  if (severities.length === 0) return 'P4';

  const maxSeverity = Math.max(...severities.map((severity) => severityPoints[severity]));
  const score = maxSeverity + riskTierWeight[riskTier ?? 'minimal'];

  if (score >= 8) return 'P1';
  if (score >= 5) return 'P2';
  if (score >= 3) return 'P3';
  return 'P4';
}
