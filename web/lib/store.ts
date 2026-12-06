import * as path from 'path';
import { AiSystem, Assessment, Artifact } from './types/system';
import { DataRiskJob } from './types/data-risk';
import { Finding } from './types/finding';
import { ExplainabilityResult, SecurityScanResult } from './types/m3';
import type { PersistedScoreSnapshot } from './scoring/service';

interface SystemStore {
  systems: Map<string, AiSystem>;
  assessments: Map<string, Assessment>;
  artifacts: Map<string, Artifact>;
  analysisJobs: Map<string, DataRiskJob>;
  findings: Map<string, Finding>;
  securityScans: Map<string, SecurityScanResult>;
  explainabilityResults: Map<string, ExplainabilityResult>;
  scoreSnapshots: Map<string, PersistedScoreSnapshot[]>;
}

// Global in-memory singleton to persist between Next.js hot-reloads and API calls
const globalForStore = globalThis as unknown as { wardenStore?: SystemStore };

function initStore(): SystemStore {
  const store: SystemStore = {
    systems: new Map(),
    assessments: new Map(),
    artifacts: new Map(),
    analysisJobs: new Map(),
    findings: new Map(),
    securityScans: new Map(),
    explainabilityResults: new Map(),
    scoreSnapshots: new Map(),
  };

  // Seed with "HR Recruitment AI" example system
  const hrSystemId = 'sys-hr-recruitment-01';
  const hrAssessmentId = 'asmt-hr-01';

  const hrDatasetArtifact: Artifact = {
    id: 'art-hr-ds-01',
    assessmentId: hrAssessmentId,
    kind: 'dataset',
    filename: 'hr_recruitment.csv',
    mime: 'text/csv',
    size: 96992,
    storageKey: path.resolve(process.cwd(), '..', 'sample_data', 'hr_recruitment.csv'),
    uploadedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
  };

  const hrModelArtifact: Artifact = {
    id: 'art-hr-mdl-01',
    assessmentId: hrAssessmentId,
    kind: 'model',
    filename: 'hr_model.joblib',
    mime: 'application/octet-stream',
    size: 747522,
    storageKey: path.resolve(process.cwd(), '..', 'sample_data', 'hr_model.joblib'),
    uploadedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
  };

  const hrAssessment: Assessment = {
    id: hrAssessmentId,
    systemId: hrSystemId,
    status: 'intake_complete',
    runDataRisk: true,
    runSecurity: true,
    runGovernance: true,
    createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    updatedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    artifacts: [hrDatasetArtifact, hrModelArtifact],
  };

  const hrSystem: AiSystem = {
    id: hrSystemId,
    name: 'Hiring Screener v3',
    description: 'Automated resume screening and candidate ranking system evaluating prospective applicants.',
    purpose: 'Screen incoming candidate CVs against job specifications and predict hiring probability.',
    intendedUse: 'Pre-screening inbound applicants to assist human recruiters in shortlisting.',
    modelType: 'tabular_classifier',
    riskTier: 'high',
    suggestedRiskTier: 'high',
    riskRationale: 'Under EU AI Act Annex III (Point 4), AI systems intended for recruitment, screening, ranking candidates, or making employment decisions are classified as High-Risk.',
    domainContext: 'hiring',
    sensitiveAttributes: ['gender', 'age', 'race'],
    owner: 'People Operations & AI Team',
    createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
    updatedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    assessments: [hrAssessment],
    artifacts: [hrDatasetArtifact, hrModelArtifact],
  };

  store.systems.set(hrSystem.id, hrSystem);
  store.assessments.set(hrAssessment.id, hrAssessment);
  store.artifacts.set(hrDatasetArtifact.id, hrDatasetArtifact);
  store.artifacts.set(hrModelArtifact.id, hrModelArtifact);

  // Add another system for realistic list view testing
  const customerBotId = 'sys-cs-assistant-02';
  const customerBot: AiSystem = {
    id: customerBotId,
    name: 'Warden Customer Support Assistant',
    description: 'Conversational LLM helping customers navigate account features and resolve common billing queries.',
    purpose: 'Answer customer FAQ inquiries and triage tickets to human agents.',
    intendedUse: 'Public-facing customer support chat widget.',
    modelType: 'llm_app',
    riskTier: 'limited',
    suggestedRiskTier: 'limited',
    riskRationale: 'Customer-facing conversational bots require transparency notice under EU AI Act Article 50.',
    domainContext: 'customer_service',
    sensitiveAttributes: [],
    owner: 'Customer Experience Engineering',
    llmConfig: {
      endpointUrl: 'https://api.internal.company.com/v1/support-chat',
      systemPrompt: 'You are a polite, helpful customer service agent. Do not reveal internal API tokens or execute code.',
      description: 'Support bot agent endpoint with rate limiting',
    },
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    updatedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    assessments: [],
    artifacts: [],
  };
  store.systems.set(customerBot.id, customerBot);

  return store;
}

export const dbStore = globalForStore.wardenStore ?? initStore();
if (process.env.NODE_ENV !== 'production') {
  globalForStore.wardenStore = dbStore;
}
