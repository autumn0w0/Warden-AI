export interface GovernanceDocument {
  filename: string;
  text: string;
}

export interface DocumentationGap {
  checkId: string;
  title: string;
  description: string;
  recommendation: string;
  section: string;
}

const REQUIRED_SECTIONS: Array<{
  checkId: string;
  section: string;
  title: string;
  description: string;
  recommendation: string;
  keywords: RegExp;
}> = [
  {
    checkId: 'GOV-DOC-001',
    section: 'intended_use',
    title: 'Intended use is not documented',
    description: 'The available documentation does not clearly describe the AI system purpose and intended use.',
    recommendation: 'Document the system purpose, intended users, and conditions for appropriate use.',
    keywords: /\b(?:intended use|intended purpose|use case|system purpose|purpose and scope)\b/i,
  },
  {
    checkId: 'GOV-DOC-002',
    section: 'data_provenance',
    title: 'Data provenance is not documented',
    description: 'The available documentation does not explain where AI data comes from or how it was obtained.',
    recommendation: 'Record data sources, collection methods, and relevant provenance or lineage information.',
    keywords: /\b(?:data provenance|data source|data origin|data lineage|data collection)\b/i,
  },
  {
    checkId: 'GOV-DOC-003',
    section: 'limitations',
    title: 'System limitations are not documented',
    description: 'The available documentation does not clearly state known system limitations or conditions of failure.',
    recommendation: 'Document known limitations, failure modes, and contexts where outputs should not be relied on.',
    keywords: /\b(?:limitations?|known constraints|failure modes|out of scope|known weaknesses)\b/i,
  },
  {
    checkId: 'GOV-DOC-004',
    section: 'human_oversight',
    title: 'Human oversight is not documented',
    description: 'The available documentation does not describe human review or oversight responsibilities.',
    recommendation: 'Describe human review points, decision authority, and escalation responsibilities.',
    keywords: /\b(?:human oversight|human review|human-in-the-loop|human intervention|review by a person)\b/i,
  },
  {
    checkId: 'GOV-DOC-005',
    section: 'monitoring_plan',
    title: 'A monitoring plan is not documented',
    description: 'The available documentation does not describe monitoring after deployment.',
    recommendation: 'Define post-deployment monitoring, evaluation frequency, and conditions that trigger review.',
    keywords: /\b(?:monitoring plan|post-deployment monitoring|production monitoring|ongoing monitoring|monitoring and evaluation)\b/i,
  },
  {
    checkId: 'GOV-DOC-006',
    section: 'incident_process',
    title: 'An incident process is not documented',
    description: 'The available documentation does not describe how AI-related incidents are reported and handled.',
    recommendation: 'Document incident reporting, triage, response ownership, and follow-up steps.',
    keywords: /\b(?:incident response|incident process|report an incident|incident management|incident reporting)\b/i,
  },
];

export function analyzeGovernanceDocumentation(
  documents: GovernanceDocument[],
): DocumentationGap[] {
  const combinedText = documents.map((document) => document.text).join('\n');
  return REQUIRED_SECTIONS.filter((section) => !section.keywords.test(combinedText)).map(
    ({ checkId, section, title, description, recommendation }) => ({
      checkId,
      section,
      title,
      description,
      recommendation,
    }),
  );
}

export function getGovernanceDocumentationSections() {
  return REQUIRED_SECTIONS.map(({ checkId, section, title }) => ({
    checkId,
    section,
    title,
  }));
}
