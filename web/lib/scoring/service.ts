import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import type { FindingDomain } from '@/lib/types/finding';
import {
  ALL_SCORING_DOMAINS,
  SCORING_OPTIONS,
  type RiskBand,
} from './config';
import {
  computeAssessmentScore,
  determineAssessedDomains,
  getRiskBand,
  type AssessmentScoreResult,
  type DomainScoreDetail,
  type ScoringFindingInput,
  type TopFindingContributor,
} from './engine';

export interface PersistedScoreSnapshot {
  id: string;
  assessmentId: string;
  overall: number | null;
  band: RiskBand;
  coverage: number;
  coveragePercent: number;
  assessedDomains: FindingDomain[];
  notAssessedDomains: FindingDomain[];
  domains: Record<string, DomainScoreDetail>;
  topContributors: Record<string, TopFindingContributor[]>;
  configVersion: string;
  createdAt: string;
}

type ScoreDbClient = Pick<
  typeof prisma,
  'assessment' | 'scoreSnapshot'
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toJsonObject(score: AssessmentScoreResult): Prisma.InputJsonObject {
  return JSON.parse(
    JSON.stringify({
      overall: score.overall,
      band: score.band,
      coverage: score.coverage,
      coveragePercent: score.coveragePercent,
      assessedDomains: score.assessedDomains,
      notAssessedDomains: score.notAssessedDomains,
      domains: score.domains,
      topContributors: score.topContributors,
      configVersion: score.configVersion,
    }),
  ) as Prisma.InputJsonObject;
}

export function serializeScoreSnapshot(row: {
  id: string;
  assessmentId: string;
  overall: number;
  domains: unknown;
  createdAt: Date | string;
}): PersistedScoreSnapshot {
  const meta = isRecord(row.domains) ? row.domains : {};
  const bandRaw = typeof meta.band === 'string' ? meta.band : undefined;
  const isNotAssessed = bandRaw === 'not_assessed' || meta.overall === null;
  const overall = isNotAssessed
    ? null
    : typeof meta.overall === 'number'
      ? meta.overall
      : row.overall;
  const band: RiskBand = isNotAssessed
    ? 'not_assessed'
    : (bandRaw as RiskBand | undefined) ?? getRiskBand(overall);

  const assessedDomains = Array.isArray(meta.assessedDomains)
    ? (meta.assessedDomains.filter((d): d is FindingDomain =>
        ALL_SCORING_DOMAINS.includes(d as FindingDomain),
      ))
    : [];
  const notAssessedDomains = Array.isArray(meta.notAssessedDomains)
    ? (meta.notAssessedDomains.filter((d): d is FindingDomain =>
        ALL_SCORING_DOMAINS.includes(d as FindingDomain),
      ))
    : ALL_SCORING_DOMAINS.filter((d) => !assessedDomains.includes(d));

  const coverage = typeof meta.coverage === 'number' ? meta.coverage : 0;
  const coveragePercent =
    typeof meta.coveragePercent === 'number'
      ? meta.coveragePercent
      : Math.round(coverage * 100);

  return {
    id: row.id,
    assessmentId: row.assessmentId,
    overall,
    band,
    coverage,
    coveragePercent,
    assessedDomains,
    notAssessedDomains,
    domains: isRecord(meta.domains)
      ? (meta.domains as Record<string, DomainScoreDetail>)
      : {},
    topContributors: isRecord(meta.topContributors)
      ? (meta.topContributors as Record<string, TopFindingContributor[]>)
      : {},
    configVersion:
      typeof meta.configVersion === 'string'
        ? meta.configVersion
        : SCORING_OPTIONS.configVersion,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

/**
 * Compute an assessment's score from real persisted DB completion evidence and findings.
 */
export async function computeScoreFromDb(
  client: Pick<ScoreDbClient, 'assessment'>,
  assessmentId: string,
): Promise<AssessmentScoreResult | null> {
  const assessment = await client.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      findings: {
        select: {
          id: true,
          assessmentId: true,
          domain: true,
          checkId: true,
          title: true,
          severity: true,
          status: true,
        },
      },
      analysisJobs: {
        where: { status: 'completed' },
        select: { id: true, dataQualityRisk: true, fairnessRisk: true },
      },
      securityScans: {
        where: { status: 'completed' },
        select: { id: true, domainRisk: true },
      },
      explainabilityResult: {
        select: { id: true },
      },
      controlAssessments: {
        select: { id: true },
        take: 1,
      },
    },
  });

  if (!assessment) return null;

  const assessedDomains = determineAssessedDomains({
    hasCompletedDataQuality: assessment.analysisJobs.some(
      (job) => job.dataQualityRisk !== null && job.dataQualityRisk !== undefined,
    ),
    hasCompletedFairness: assessment.analysisJobs.some(
      (job) => job.fairnessRisk !== null && job.fairnessRisk !== undefined,
    ),
    hasCompletedSecurity: assessment.securityScans.length > 0,
    hasCompletedExplainability: assessment.explainabilityResult !== null,
    hasCompletedGovernance: assessment.controlAssessments.length > 0,
  });

  return computeAssessmentScore({
    assessmentId: assessment.id,
    findings: assessment.findings,
    assessedDomains,
  });
}

/**
 * Persist a new ScoreSnapshot row without overwriting previous snapshots.
 */
export async function persistScoreSnapshot(
  client: Pick<ScoreDbClient, 'scoreSnapshot'>,
  score: AssessmentScoreResult,
): Promise<PersistedScoreSnapshot> {
  const row = await client.scoreSnapshot.create({
    data: {
      assessmentId: score.assessmentId,
      overall: score.overall ?? 0,
      domains: toJsonObject(score),
    },
  });

  return serializeScoreSnapshot(row);
}

/**
 * Compute and persist a new ScoreSnapshot in-memory when PostgreSQL is unavailable.
 */
export function computeAndPersistMemoryScore(
  assessmentId: string,
): PersistedScoreSnapshot | null {
  const assessment = dbStore.assessments.get(assessmentId);
  if (!assessment) return null;

  const jobs = Array.from(dbStore.analysisJobs.values()).filter(
    (job) => job.assessmentId === assessmentId && job.status === 'completed',
  );
  const scans = Array.from(dbStore.securityScans.values()).filter(
    (scan) => scan.assessmentId === assessmentId && scan.status === 'completed',
  );
  const explainability = dbStore.explainabilityResults.get(assessmentId);

  const assessedDomains = determineAssessedDomains({
    hasCompletedDataQuality: jobs.some(
      (job) => job.metrics?.dataQualityRisk !== null && job.metrics?.dataQualityRisk !== undefined,
    ),
    hasCompletedFairness: jobs.some(
      (job) => job.metrics?.fairnessRisk !== null && job.metrics?.fairnessRisk !== undefined,
    ),
    hasCompletedSecurity: scans.length > 0,
    hasCompletedExplainability: explainability !== undefined,
    hasCompletedGovernance: false,
  });

  const findings: ScoringFindingInput[] = Array.from(dbStore.findings.values()).filter(
    (finding) => finding.assessmentId === assessmentId,
  );

  const result = computeAssessmentScore({
    assessmentId,
    findings,
    assessedDomains,
  });

  const snapshot: PersistedScoreSnapshot = {
    id: randomUUID(),
    assessmentId,
    overall: result.overall,
    band: result.band,
    coverage: result.coverage,
    coveragePercent: result.coveragePercent,
    assessedDomains: result.assessedDomains,
    notAssessedDomains: result.notAssessedDomains,
    domains: result.domains,
    topContributors: result.topContributors,
    configVersion: result.configVersion,
    createdAt: new Date().toISOString(),
  };

  const existing = dbStore.scoreSnapshots.get(assessmentId) ?? [];
  dbStore.scoreSnapshots.set(assessmentId, [snapshot, ...existing]);
  if (result.overall !== null) {
    assessment.overallScore = result.overall;
  }
  return snapshot;
}

export function getMemoryScoreHistory(assessmentId: string): PersistedScoreSnapshot[] {
  return dbStore.scoreSnapshots.get(assessmentId) ?? [];
}
