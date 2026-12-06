import { describe, expect, it } from 'vitest';
import type { Finding } from '@/lib/types/finding';
import { buildControlAssessmentPlans, calculateGovernanceRisk } from './engine';
import { mapFindingToControls } from './rules';
import { deriveRemediationPriority } from './priority';

const controls = [
  {
    id: 'nist-measure',
    framework: 'NIST AI RMF',
    controlId: 'MEASURE 2',
    tags: ['fairness', 'bias', 'security'],
  },
  {
    id: 'nist-manage',
    framework: 'NIST AI RMF',
    controlId: 'MANAGE 1',
    tags: ['fairness', 'bias'],
  },
  {
    id: 'owasp-prompt',
    framework: 'OWASP LLM Top 10',
    controlId: 'LLM01',
    tags: ['security', 'prompt_injection'],
  },
  {
    id: 'atlas-prompt',
    framework: 'MITRE ATLAS',
    controlId: 'AML.T0051',
    tags: ['security', 'prompt_injection'],
  },
];

function finding(overrides: Partial<Finding>): Finding {
  return {
    id: 'finding-1',
    assessmentId: 'assessment-1',
    module: 'M2',
    domain: 'fairness',
    checkId: 'FAIR-001',
    title: 'Gender fairness disparity',
    description: 'The model has a gender fairness disparity.',
    severity: 'high',
    evidence: { metric: 'demographic_parity_ratio', value: 0.6, details: {} },
    recommendation: 'Review the model for fairness.',
    status: 'open',
    ...overrides,
  };
}

describe('governance mapping engine', () => {
  it('maps gender fairness to NIST MEASURE and MANAGE controls', () => {
    const mapped = mapFindingToControls(finding({}), controls);
    expect(mapped.map((control) => control.controlId)).toEqual(['MEASURE 2', 'MANAGE 1']);
  });

  it('maps prompt-injection findings to OWASP LLM01 and ATLAS AML.T0051', () => {
    const mapped = mapFindingToControls(
      finding({
        module: 'M3',
        domain: 'security',
        checkId: 'SEC-PI-001',
        title: 'Prompt injection was successful',
      }),
      controls,
    );
    expect(mapped.map((control) => control.controlId)).toEqual(
      expect.arrayContaining(['LLM01', 'AML.T0051']),
    );
  });

  it('supports new declarative tag rules without changing mapping logic', () => {
    const customRules = [
      {
        id: 'custom-fairness-rule',
        when: { domains: ['fairness'], tags: ['fairness'] },
        targets: { framework: 'NIST AI RMF', controlTags: ['bias'] },
      },
    ];

    expect(mapFindingToControls(finding({}), controls, customRules).map((item) => item.id))
      .toEqual(['nist-measure', 'nist-manage']);
  });

  it('returns unmapped findings and derives statuses and risk from mapped findings', () => {
    const result = buildControlAssessmentPlans({
      findings: [
        finding({}),
        finding({
          id: 'unknown-finding',
          domain: 'governance',
          checkId: 'CUSTOM-001',
          title: 'Unmapped check',
          description: 'No matching mapping rule exists.',
        }),
      ],
      controls,
      riskTier: 'high',
    });

    expect(result.unmappedFindings).toEqual([
      { id: 'unknown-finding', checkId: 'CUSTOM-001', domain: 'governance' },
    ]);
    expect(result.plans.find((plan) => plan.controlId === 'nist-measure')).toMatchObject({
      status: 'non_compliant',
      remediationPriority: 'P1',
      linkedFindingIds: ['finding-1'],
    });
    expect(result.plans.find((plan) => plan.controlId === 'owasp-prompt')).toMatchObject({
      status: 'not_assessed',
      remediationPriority: 'P4',
    });
  });

  it('treats resolved risks as compliant and accepted risks as partial', () => {
    expect(
      buildControlAssessmentPlans({
        findings: [finding({ status: 'resolved' })],
        controls: controls.slice(0, 1),
        riskTier: 'minimal',
      }).plans[0].status,
    ).toBe('compliant');
    expect(
      buildControlAssessmentPlans({
        findings: [finding({ status: 'accepted_risk' })],
        controls: controls.slice(0, 1),
        riskTier: 'minimal',
      }).plans[0].status,
    ).toBe('partially_compliant');
  });

  it('weights severity with system risk tier and excludes unassessed controls from domain risk', () => {
    expect(deriveRemediationPriority(['high'], 'high')).toBe('P1');
    expect(deriveRemediationPriority(['medium'], 'high')).toBe('P2');
    expect(
      calculateGovernanceRisk([
        { status: 'non_compliant', remediationPriority: 'P1' },
        { status: 'compliant', remediationPriority: 'P4' },
        { status: 'not_assessed', remediationPriority: 'P1' },
      ]),
    ).toBe(0.8);
  });
});
