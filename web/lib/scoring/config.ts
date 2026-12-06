import type { FindingDomain, FindingSeverity, FindingStatus } from '@/lib/types/finding';

export const SCORING_CONFIG_VERSION = '1.0.0';

export const ALL_SCORING_DOMAINS: readonly FindingDomain[] = [
  'security',
  'fairness',
  'data_quality',
  'governance',
  'explainability',
] as const;

export const SEVERITY_POINTS: Record<FindingSeverity, number> = {
  low: 1,
  medium: 3,
  high: 6,
  critical: 10,
};

export const STATUS_MULTIPLIERS: Record<FindingStatus, number> = {
  open: 1,
  in_progress: 1,
  accepted_risk: 0.5,
  resolved: 0,
};

export const DOMAIN_WEIGHTS: Record<FindingDomain, number> = {
  security: 25,
  fairness: 20,
  data_quality: 20,
  governance: 20,
  explainability: 15,
};

export const DOMAIN_CAPS: Record<FindingDomain, number> = {
  data_quality: 20,
  fairness: 20,
  security: 40,
  explainability: 15,
  governance: 25,
};

export type RiskBand = 'low' | 'medium' | 'high' | 'critical' | 'not_assessed';

export interface BandThreshold {
  band: Exclude<RiskBand, 'not_assessed'>;
  min: number;
  max: number;
  label: string;
}

export const RISK_BANDS: readonly BandThreshold[] = [
  { band: 'low', min: 0, max: 24, label: 'Low' },
  { band: 'medium', min: 25, max: 49, label: 'Medium' },
  { band: 'high', min: 50, max: 74, label: 'High' },
  { band: 'critical', min: 75, max: 100, label: 'Critical' },
] as const;

export const SCORING_OPTIONS = {
  configVersion: SCORING_CONFIG_VERSION,
  applyTierModifier: false,
  topContributorsPerDomain: 5,
} as const;
