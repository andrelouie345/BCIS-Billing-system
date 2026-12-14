import { describe, expect, it } from 'vitest';
import { calculateRemittanceVariance, isAllowedBatchTransition, COLLECTION_BATCH_STATE } from './collection-batches.js';

describe('Phase 6 — collection batches', () => {
  it('enforces valid forward-only batch state transitions', () => {
    expect(isAllowedBatchTransition(COLLECTION_BATCH_STATE.OPEN, COLLECTION_BATCH_STATE.IN_PROGRESS)).toBe(true);
    expect(isAllowedBatchTransition(COLLECTION_BATCH_STATE.REMITTED, COLLECTION_BATCH_STATE.CLOSED)).toBe(false);
    expect(isAllowedBatchTransition(COLLECTION_BATCH_STATE.REMITTED, COLLECTION_BATCH_STATE.RECONCILED)).toBe(true);
  });

  it('flags shortages and overages distinctly from expected remittance value', () => {
    const shortage = calculateRemittanceVariance(200000n, 190000n);
    expect(shortage.differenceCentavos).toBe(-10000n);
    expect(shortage.isBalanced).toBe(false);

    const overage = calculateRemittanceVariance(200000n, 210000n);
    expect(overage.differenceCentavos).toBe(10000n);
    expect(overage.isBalanced).toBe(false);

    const exact = calculateRemittanceVariance(200000n, 200000n);
    expect(exact.isBalanced).toBe(true);
  });
});
