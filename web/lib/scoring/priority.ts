import type { Finding, FindingDomain, FindingSeverity, FindingStatus } from '@/lib/types/finding';
import {
  ALL_SCORING_DOMAINS,
  DOMAIN_WEIGHTS,
  RISK_BANDS,
  SEVERITY_POINTS,
  STATUS_MULTIPLIERS,
  type RiskBand,
} from './config';
import type { PersistedScoreSnapshot } from './service';

export interface PrioritisedAction {
  id: string;
  checkId: string;
  title: string;
  description: string;
  severity: FindingSeverity;
  domain: FindingDomain;
  status: FindingStatus;
  recommendation: string;
  priorityScore: number;
  href: string;
}

export interface DomainChartRow {
  domain: FindingDomain;
  label: string;
  status: 'assessed' | 'not_assessed';
  contribution: number;
  weight: number;
  risk: number | null;
  rawPoints: number;
  findingCount: number;
}

export interface SeverityCountRow {
  severity: FindingSeverity;
  label: string;
  count: number;
}

export interface ModuleCountRow {
  module: 'M2' | 'M3' | 'M4';
  count: number;
}

export interface ScoreTrendPoint {
  id: string;
  label: string;
  overall: number | null;
  band: RiskBand;
  createdAt: string;
}

export const DOMAIN_LABELS: Record<FindingDomain, string> = {
  security: 'Security',
  fairness: 'Fairness',
  data_quality: 'Data Quality',
  governance: 'Governance',
  explainability: 'Explainability',
};

export const BAND_LABELS: Record<RiskBand, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
  not_assessed: 'Not assessed',
};

export function getBandBadgeClasses(band: RiskBand): string {
  switch (band) {
    case 'critical':
      return 'bg-[#2A0610] text-white border border-[#5C1A2B]';
    case 'high':
      return 'bg-[#5C1A2B] text-white border border-[#7A243B]';
    case 'medium':
      return 'bg-amber-100 text-amber-900 border border-amber-300';
    case 'low':
      return 'bg-emerald-100 text-emerald-900 border border-emerald-300';
    default:
      return 'bg-stone-200 text-stone-700 border border-stone-300';
  }
}

export function getBandLabel(band: RiskBand): string {
  if (band === 'not_assessed') return 'Not assessed';
  return RISK_BANDS.find((item) => item.band === band)?.label ?? 'Not assessed';
}

/**
 * Rank unresolved findings using M5-A severity points, status multipliers, and domain weights.
 * Resolved findings are excluded.
 */
export function prioritiseActions(findings: Finding[]): PrioritisedAction[] {
  return findings
    .filter((finding) => finding.status !== 'resolved')
    .map((finding) => {
      const sevPoints = SEVERITY_POINTS[finding.severity] ?? 0;
      const statusMult = STATUS_MULTIPLIERS[finding.status] ?? 0;
      const domainWeight = DOMAIN_WEIGHTS[finding.domain] ?? 0;
      const priorityScore = sevPoints * statusMult * domainWeight;

      return {
        id: finding.id,
        checkId: finding.checkId,
        title: finding.title,
        description: finding.description,
        severity: finding.severity,
        domain: finding.domain,
        status: finding.status,
        recommendation: finding.recommendation,
        priorityScore,
        href: `#finding-${finding.id}`,
      };
    })
    .filter((item) => item.priorityScore > 0)
    .sort((a, b) => b.priorityScore - a.priorityScore || a.checkId.localeCompare(b.checkId));
}

export function mapDomainChartData(snapshot: PersistedScoreSnapshot | null): DomainChartRow[] {
  return ALL_SCORING_DOMAINS.map((domain) => {
    const detail = snapshot?.domains?.[domain];
    const isAssessed =
      detail?.status === 'assessed' ||
      Boolean(snapshot?.assessedDomains.includes(domain));

    return {
      domain,
      label: DOMAIN_LABELS[domain],
      status: isAssessed ? 'assessed' : 'not_assessed',
      contribution: isAssessed ? (detail?.contribution ?? 0) : 0,
      weight: detail?.weight ?? DOMAIN_WEIGHTS[domain],
      risk: isAssessed ? (detail?.risk ?? 0) : null,
      rawPoints: isAssessed ? (detail?.rawPoints ?? 0) : 0,
      findingCount: detail?.findingCount ?? 0,
    };
  });
}

export function mapSeverityAndModuleData(findings: Finding[]): {
  bySeverity: SeverityCountRow[];
  byModule: ModuleCountRow[];
} {
  const severities: FindingSeverity[] = ['critical', 'high', 'medium', 'low'];
  const bySeverity = severities.map((severity) => ({
    severity,
    label: severity[0].toUpperCase() + severity.slice(1),
    count: findings.filter((f) => f.severity === severity).length,
  }));

  const modules: Array<'M2' | 'M3' | 'M4'> = ['M2', 'M3', 'M4'];
  const byModule = modules.map((mod) => ({
    module: mod,
    count: findings.filter((f) => f.module === mod).length,
  }));

  return { bySeverity, byModule };
}

export function mapScoreTrendData(history: PersistedScoreSnapshot[]): {
  points: ScoreTrendPoint[];
  delta: number | null;
} {
  if (history.length === 0) {
    return { points: [], delta: null };
  }

  const chronological = [...history].reverse();
  const points = chronological.map((snap, index) => ({
    id: snap.id,
    label: `Run ${index + 1}`,
    overall: snap.overall,
    band: snap.band,
    createdAt: snap.createdAt,
  }));

  const latest = history[0]?.overall ?? null;
  const previous = history[1]?.overall ?? null;
  const delta = latest !== null && previous !== null ? latest - previous : null;

  return { points, delta };
}
