import type { Finding } from '@/lib/types/finding';
import type { RiskTier } from '@/lib/risk-tier';
import {
  mapFindingsToControls,
  type MappingControl,
  type MappingRule,
} from './rules';
import { deriveRemediationPriority, type RemediationPriority } from './priority';

export type ControlAssessmentStatus =
  | 'not_assessed'
  | 'compliant'
  | 'partially_compliant'
  | 'non_compliant'
  | 'not_applicable';

export interface ControlAssessmentPlan {
  controlId: string;
  linkedFindingIds: string[];
  status: ControlAssessmentStatus;
  remediationPriority: RemediationPriority;
}

export function deriveControlAssessmentStatus(findings: Finding[]): ControlAssessmentStatus {
  if (findings.length === 0) return 'not_assessed';

  const unresolvedCount = findings.filter(
    (finding) => finding.status === 'open' || finding.status === 'in_progress',
  ).length;
  const resolvedCount = findings.filter((finding) => finding.status === 'resolved').length;
  const acceptedCount = findings.filter(
    (finding) => finding.status === 'accepted_risk',
  ).length;

  if (unresolvedCount > 0) {
    return resolvedCount + acceptedCount > 0 ? 'partially_compliant' : 'non_compliant';
  }
  return acceptedCount > 0 ? 'partially_compliant' : 'compliant';
}

export function buildControlAssessmentPlans({
  findings,
  controls,
  riskTier,
  rules,
}: {
  findings: Finding[];
  controls: MappingControl[];
  riskTier: RiskTier | null;
  rules?: MappingRule[];
}): {
  plans: ControlAssessmentPlan[];
  unmappedFindings: Array<Pick<Finding, 'id' | 'checkId' | 'domain'>>;
} {
  const { byControlId, unmappedFindings } = mapFindingsToControls(findings, controls, rules);
  const plans = controls.map((control) => {
    const linkedFindings = byControlId.get(control.id) ?? [];
    return {
      controlId: control.id,
      linkedFindingIds: linkedFindings.map((finding) => finding.id),
      status: deriveControlAssessmentStatus(linkedFindings),
      remediationPriority: deriveRemediationPriority(
        linkedFindings.map((finding) => finding.severity),
        riskTier,
      ),
    };
  });

  return { plans, unmappedFindings };
}

export function calculateGovernanceRisk(
  assessments: Array<{
    status: ControlAssessmentStatus;
    remediationPriority: RemediationPriority;
  }>,
): number {
  const priorityWeight: Record<RemediationPriority, number> = {
    P1: 4,
    P2: 3,
    P3: 2,
    P4: 1,
  };
  let totalWeight = 0;
  let deficientWeight = 0;

  for (const assessment of assessments) {
    if (assessment.status === 'not_assessed' || assessment.status === 'not_applicable') {
      continue;
    }
    const weight = priorityWeight[assessment.remediationPriority];
    totalWeight += weight;
    if (
      assessment.status === 'non_compliant' ||
      assessment.status === 'partially_compliant'
    ) {
      deficientWeight += weight;
    }
  }

  return totalWeight === 0 ? 0 : deficientWeight / totalWeight;
}
