export type FindingModule = 'M2' | 'M3' | 'M4';
export type FindingDomain =
  | 'data_quality'
  | 'fairness'
  | 'security'
  | 'explainability'
  | 'governance';
export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical';
export type FindingStatus = 'open' | 'in_progress' | 'resolved' | 'accepted_risk';

export interface FindingEvidence {
  metric: string;
  value: number;
  details: Record<string, unknown>;
}

export interface Finding {
  id: string;
  assessmentId: string;
  module: FindingModule;
  domain: FindingDomain;
  checkId: string;
  title: string;
  description: string;
  severity: FindingSeverity;
  evidence: FindingEvidence;
  recommendation: string;
  status: FindingStatus;
}
