import { describe, expect, it } from 'vitest';
import { analyzeGovernanceDocumentation } from './documentation';

describe('governance documentation gap analysis', () => {
  it('reports absent sections and recognizes equivalent section wording', () => {
    const gaps = analyzeGovernanceDocumentation([
      {
        filename: 'model-card.md',
        text: [
          'Intended use: applicant screening support.',
          'Data provenance: internal applicant records.',
          'Known limitations include small samples.',
          'Human oversight: recruiters review every recommendation.',
          'Post-deployment monitoring is performed monthly.',
        ].join('\n'),
      },
    ]);

    expect(gaps.map((gap) => gap.section)).toEqual(['incident_process']);
    expect(gaps[0].checkId).toBe('GOV-DOC-006');
  });

  it('reports every required section when no document text is available', () => {
    expect(analyzeGovernanceDocumentation([]).map((gap) => gap.section)).toEqual([
      'intended_use',
      'data_provenance',
      'limitations',
      'human_oversight',
      'monitoring_plan',
      'incident_process',
    ]);
  });
});
