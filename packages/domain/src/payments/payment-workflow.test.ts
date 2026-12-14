import { describe, expect, it } from 'vitest';
import { buildReversalSummary, isDuplicateGcashReference, summarizePayment } from './payment-workflow.js';

describe('Phase 5 — payment workflows', () => {
  it('allocates an exact payment and stores leftover as subscriber credit', () => {
    const result = summarizePayment(300000n, 100000n, 0n);
    expect(result.appliedCentavos).toBe(100000n);
    expect(result.creditCentavos).toBe(200000n);
    expect(result.netCollectedCentavos).toBe(100000n);
  });

  it('blocks duplicate verified GCash references and warns on pending ones', () => {
    expect(isDuplicateGcashReference('ref-123', ['REF-123'])).toEqual({ blocked: true, warning: false });
    expect(isDuplicateGcashReference('ref-456', [], ['REF-456'])).toEqual({ blocked: false, warning: true });
    expect(isDuplicateGcashReference('ref-789', ['REF-999'], ['REF-777'])).toEqual({ blocked: false, warning: false });
  });

  it('requires a reason for payment reversals and records the exact reversal amount', () => {
    const result = buildReversalSummary(50000n, 'Duplicate receipt issued');
    expect(result.reversalCentavos).toBe(50000n);
    expect(result.requiresAudit).toBe(true);
    expect(result.reason).toBe('Duplicate receipt issued');
  });
});
