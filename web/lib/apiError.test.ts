import { describe, expect, it } from 'vitest';
import { extractApiErrorMessage } from './apiError';

describe('extractApiErrorMessage', () => {
  it('extracts M1 string error payloads', () => {
    expect(extractApiErrorMessage({ error: 'System not found' }, 'Fallback')).toBe(
      'System not found',
    );
  });

  it('extracts M2-M5 nested error.message payloads', () => {
    expect(
      extractApiErrorMessage({ error: { message: 'Assessment not found.' } }, 'Fallback'),
    ).toBe('Assessment not found.');
  });

  it('falls back cleanly for null or malformed payloads', () => {
    expect(extractApiErrorMessage(null, 'Fallback message')).toBe('Fallback message');
    expect(extractApiErrorMessage({ error: '' }, 'Fallback message')).toBe('Fallback message');
  });
});
