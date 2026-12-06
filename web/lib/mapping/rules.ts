import type { Finding } from '@/lib/types/finding';

export interface MappingControl {
  id: string;
  framework: string;
  controlId: string;
  tags: string[];
}

export interface MappingRule {
  id: string;
  when: {
    checkIds?: string[];
    checkIdPrefixes?: string[];
    domains?: string[];
    tags?: string[];
  };
  targets: {
    framework?: string;
    controlIds?: string[];
    controlTags?: string[];
  };
}

export const CONTROL_MAPPING_RULES: MappingRule[] = [
  {
    id: 'm2-gender-fairness',
    when: { checkIds: ['FAIR-001'] },
    targets: {
      framework: 'NIST AI RMF',
      controlIds: ['MEASURE 2', 'MANAGE 1'],
    },
  },
  {
    id: 'm2-fairness',
    when: { domains: ['fairness'], tags: ['fairness', 'bias'] },
    targets: {
      controlTags: ['fairness', 'bias'],
    },
  },
  {
    id: 'm2-data-quality',
    when: { domains: ['data_quality'] },
    targets: {
      controlTags: ['data_quality'],
    },
  },
  {
    id: 'm3-prompt-injection',
    when: { checkIdPrefixes: ['SEC-PI-'] },
    targets: {
      controlIds: ['LLM01', 'AML.T0051'],
    },
  },
  {
    id: 'm3-sensitive-information',
    when: { checkIdPrefixes: ['SEC-LEAK-'] },
    targets: {
      controlIds: ['LLM06', 'AML.T0054'],
    },
  },
  {
    id: 'm3-insecure-output',
    when: { checkIdPrefixes: ['SEC-OUT-'] },
    targets: {
      controlIds: ['LLM02', 'AML.T0055'],
    },
  },
  {
    id: 'm3-security',
    when: { domains: ['security'], tags: ['security'] },
    targets: {
      controlTags: ['security'],
    },
  },
  {
    id: 'm3-explainability',
    when: { domains: ['explainability'] },
    targets: {
      controlTags: ['explainability', 'transparency'],
    },
  },
  {
    id: 'm4-documentation-gaps',
    when: { checkIdPrefixes: ['GOV-DOC-'] },
    targets: {
      controlTags: ['documentation', 'governance'],
    },
  },
];

function findingTags(finding: Finding): Set<string> {
  const tags = new Set<string>([finding.domain.toLowerCase()]);
  const explicitTags = finding.evidence.details.tags;
  if (Array.isArray(explicitTags)) {
    explicitTags.forEach((tag) => {
      if (typeof tag === 'string') tags.add(tag.toLowerCase());
    });
  }

  const searchableText = [
    finding.checkId,
    finding.title,
    finding.description,
    finding.recommendation,
    finding.evidence.metric,
  ]
    .join(' ')
    .toLowerCase();

  const keywordTags: Record<string, RegExp> = {
    bias: /\b(?:bias|disparit|demographic parity)\b/,
    fairness: /\b(?:fairness|disparate impact|gender|race|ethnic)\b/,
    prompt_injection: /\bprompt[- ]injection\b/,
    security: /\b(?:security|injection|vulnerab|attack|leak)\b/,
    explainability: /\b(?:explainab|interpretab|feature importance|shap)\b/,
    data_quality: /\b(?:data quality|missing value|data provenance)\b/,
    governance: /\b(?:governance|documentation|oversight)\b/,
  };

  Object.entries(keywordTags).forEach(([tag, expression]) => {
    if (expression.test(searchableText)) tags.add(tag);
  });
  return tags;
}

function ruleMatches(rule: MappingRule, finding: Finding, tags: Set<string>): boolean {
  const { checkIds, checkIdPrefixes, domains, tags: requiredTags } = rule.when;
  const idMatches =
    checkIds?.includes(finding.checkId) ||
    checkIdPrefixes?.some((prefix) => finding.checkId.startsWith(prefix)) ||
    false;
  const domainMatches = domains?.includes(finding.domain) ?? false;
  const tagsMatch = requiredTags?.some((tag) => tags.has(tag)) ?? false;

  if (checkIds || checkIdPrefixes) {
    return idMatches || (domainMatches && (!requiredTags || tagsMatch));
  }
  if (domains) return domainMatches && (!requiredTags || tagsMatch);
  return Boolean(requiredTags && tagsMatch);
}

export function mapFindingToControls(
  finding: Finding,
  controls: MappingControl[],
  rules: MappingRule[] = CONTROL_MAPPING_RULES,
): MappingControl[] {
  const tags = findingTags(finding);
  const matchedIds = new Set<string>();

  for (const rule of rules) {
    if (!ruleMatches(rule, finding, tags)) continue;
    for (const control of controls) {
      if (rule.targets.framework && control.framework !== rule.targets.framework) continue;

      const idMatches = rule.targets.controlIds?.includes(control.controlId) ?? false;
      const controlTagMatches =
        rule.targets.controlTags?.some((tag) => control.tags.includes(tag)) ?? false;
      if (idMatches || controlTagMatches) matchedIds.add(control.id);
    }
  }

  return controls.filter((control) => matchedIds.has(control.id));
}

export function mapFindingsToControls(
  findings: Finding[],
  controls: MappingControl[],
  rules: MappingRule[] = CONTROL_MAPPING_RULES,
): {
  byControlId: Map<string, Finding[]>;
  unmappedFindings: Array<Pick<Finding, 'id' | 'checkId' | 'domain'>>;
} {
  const byControlId = new Map<string, Finding[]>();
  const unmappedFindings: Array<Pick<Finding, 'id' | 'checkId' | 'domain'>> = [];

  for (const finding of findings) {
    const mappedControls = mapFindingToControls(finding, controls, rules);
    if (mappedControls.length === 0) {
      unmappedFindings.push({
        id: finding.id,
        checkId: finding.checkId,
        domain: finding.domain,
      });
    }
    for (const control of mappedControls) {
      const current = byControlId.get(control.id) ?? [];
      current.push(finding);
      byControlId.set(control.id, current);
    }
  }

  return { byControlId, unmappedFindings };
}
