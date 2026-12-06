import { Finding } from './finding';

export type DataRiskJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface GroupSelectionRate {
  group: string;
  selectionRate: number;
}

export interface MissingValueSummary {
  column: string;
  percentage: number;
}

export interface ClassCount {
  label: string;
  count: number;
}

export interface DataRiskMetrics {
  dataQualityRisk: number;
  fairnessRisk: number;
  totalRows: number;
  totalColumns: number;
  targetColumn: string | null;
  groupRateAttribute: string | null;
  groupRates: GroupSelectionRate[];
  selectionRateThreshold: number | null;
  missingValues: MissingValueSummary[];
  classDistribution: ClassCount[];
  fairnessNotice: string | null;
  modelWarning: string | null;
}

export interface DataRiskJob {
  id: string;
  assessmentId: string;
  status: DataRiskJobStatus;
  targetColumn: string | null;
  error: string | null;
  metrics: DataRiskMetrics | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataRiskResult {
  job: DataRiskJob;
  findings: Finding[];
}
