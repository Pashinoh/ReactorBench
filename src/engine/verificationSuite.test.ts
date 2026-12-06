import { describe, expect, it } from 'vitest';
import { runInBrowserVerification } from './verificationSuite';

describe('in-browser verification suite', () => {
  it('passes all deterministic physics, surrogate OOD, and grounding checks', () => {
    const report = runInBrowserVerification();
    expect(report.checks).toHaveLength(4);
    for (const check of report.checks) {
      expect(check.passed, `${check.id}: ${check.detail}`).toBe(true);
    }
    expect(report.allPassed).toBe(true);
  });
});
