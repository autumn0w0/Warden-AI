import type { Finding, FindingSeverity } from '@/lib/types/finding';

export type M3JobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type M3TargetType = 'mock_vulnerable' | 'mock_hardened' | 'http';

export interface SecurityTestResult {
  testId: string;
  category: string;
  owaspRef: string;
  mitreAtlasRef: string;
  title: string;
  passed: boolean;
  severity: FindingSeverity;
  evidence: Record<string, unknown>;
  findingId: string | null;
}

export interface SecurityScanResult {
  id: string;
  assessmentId: string;
  status: M3JobStatus;
  authorizedBy: string;
  authorizedAt: string;
  targetType: M3TargetType;
  error: string | null;
  domainRisk: number | null;
  summary: Record<string, unknown> | null;
  testResults: SecurityTestResult[];
  findings: Finding[];
  createdAt: string;
  updatedAt: string;
}

export interface FeatureImportanceItem {
  feature: string;
  importance: number;
  rank: number;
  percentage: number;
  is_sensitive: boolean;
}

export interface FeatureContributionItem {
  feature: string;
  value: unknown;
  contribution: number;
  is_positive: boolean;
}

export interface LocalExplanation {
  assessmentId: string;
  rowIndex: number;
  prediction: unknown;
  predictionProbability: number | null;
  baseValue: number;
  contributions: FeatureContributionItem[];
  topPositive: FeatureContributionItem[];
  topNegative: FeatureContributionItem[];
  summary: Record<string, unknown>;
}

export interface ExplainabilityResult {
  assessmentId: string;
  domainRisk: number;
  featureImportances: FeatureImportanceItem[];
  explainerType: string;
  stabilityScore: number;
  summary: Record<string, unknown>;
  localExplanation: LocalExplanation | null;
  findings: Finding[];
  updatedAt: string;
}
