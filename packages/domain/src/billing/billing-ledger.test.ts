import { describe, expect, it } from 'vitest';
import {
  applyLedgerEntry,
  buildInvoiceSnapshot,
  calculateAgingBuckets,
  reconcileLedgerTotals,
} from './billing-ledger.js';

describe('Phase 4 — billing and ledger engine', () => {
  it('applies debit and credit entries to the running balance correctly', () => {
    expect(applyLedgerEntry(10000n, 2500n, 1000n)).toBe(11500n);
    expect(applyLedgerEntry(0n, 0n, 2500n)).toBe(-2500n);
  });

  it('reconciles ledger totals against open invoice balances and unapplied credit', () => {
    const result = reconcileLedgerTotals(
      [
        { debitCentavos: 5000n, creditCentavos: 1000n },
      ],
      5000n,
      1000n,
    );

    expect(result.isBalanced).toBe(true);
    expect(result.totalLedgerCentavos).toBe(4000n);
    expect(result.expectedOpenBalanceCentavos).toBe(4000n);
    expect(result.varianceCentavos).toBe(0n);
  });

  it('classifies aging buckets using explicit age days', () => {
    const buckets = calculateAgingBuckets([
      { id: 'a', balanceCentavos: 1000n, ageDays: 0 },
      { id: 'b', balanceCentavos: 2000n, ageDays: 10 },
      { id: 'c', balanceCentavos: 3000n, ageDays: 40 },
      { id: 'd', balanceCentavos: 4000n, ageDays: 75 },
      { id: 'e', balanceCentavos: 5000n, ageDays: 120 },
    ]);

    expect(buckets.current).toBe(1000n);
    expect(buckets.days1to30).toBe(2000n);
    expect(buckets.days31to60).toBe(3000n);
    expect(buckets.days61to90).toBe(4000n);
    expect(buckets.ninetyPlus).toBe(5000n);
  });

  it('builds the invoice snapshot with correct totals and remaining balances', () => {
    const snapshot = buildInvoiceSnapshot(100000n, 15000n, 4000n, 70000n);
    expect(snapshot.totalCentavos).toBe(111000n);
    expect(snapshot.paidCentavos).toBe(70000n);
    expect(snapshot.remainingBalanceCentavos).toBe(41000n);
  });
});
