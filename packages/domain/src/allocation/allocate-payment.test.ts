import { allocatePaymentManually, allocatePaymentOldestFirst } from './allocate-payment.js';
import { describe, it, expect } from 'vitest';
import type { OpenInvoiceForAllocation } from './allocate-payment.js';
import { Money } from '@bcis/shared';

describe('Payment Allocation Domain Engine', () => {
  // AT-01: Exact payment: invoice ₱999, pay ₱999 -> remaining ₱0, PAID, receipt created.
  it('AT-01: Allocates exact payment to single invoice', () => {
    const invoices: OpenInvoiceForAllocation[] = [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-2026-0001',
        dueDate: '2026-08-15',
        invoiceDate: '2026-08-01',
        totalAmountCentavos: Money.fromPesos('999.00').centavos,
        paidAmountCentavos: 0n,
        remainingBalanceCentavos: Money.fromPesos('999.00').centavos,
      },
    ];

    const result = allocatePaymentOldestFirst(Money.fromPesos('999.00').centavos, invoices);
    expect(result.totalAllocatedCentavos).toBe(99900n);
    expect(result.unappliedCreditCentavos).toBe(0n);
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0]?.allocatedCentavos).toBe(99900n);
    expect(result.allocations[0]?.newRemainingBalanceCentavos).toBe(0n);
    expect(result.allocations[0]?.isFullyPaid).toBe(true);
  });

  // AT-02: Partial: ₱999, pay ₱500 -> remaining ₱499, PARTIALLY_PAID.
  it('AT-02: Allocates partial payment properly', () => {
    const invoices: OpenInvoiceForAllocation[] = [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-2026-0001',
        dueDate: '2026-08-15',
        invoiceDate: '2026-08-01',
        totalAmountCentavos: Money.fromPesos('999.00').centavos,
        paidAmountCentavos: 0n,
        remainingBalanceCentavos: Money.fromPesos('999.00').centavos,
      },
    ];

    const result = allocatePaymentOldestFirst(Money.fromPesos('500.00').centavos, invoices);
    expect(result.totalAllocatedCentavos).toBe(50000n);
    expect(result.unappliedCreditCentavos).toBe(0n);
    expect(result.allocations[0]?.allocatedCentavos).toBe(50000n);
    expect(result.allocations[0]?.newRemainingBalanceCentavos).toBe(49900n);
    expect(result.allocations[0]?.isFullyPaid).toBe(false);
  });

  // AT-03: Advance: monthly ₱1,000, pay ₱3,000 -> allocation ₱1,000, unapplied credit ₱2,000
  it('AT-03: Holds excess as unapplied credit for advance payments', () => {
    const invoices: OpenInvoiceForAllocation[] = [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-2026-0001',
        dueDate: '2026-08-15',
        invoiceDate: '2026-08-01',
        totalAmountCentavos: Money.fromPesos('1000.00').centavos,
        paidAmountCentavos: 0n,
        remainingBalanceCentavos: Money.fromPesos('1000.00').centavos,
      },
    ];

    const result = allocatePaymentOldestFirst(Money.fromPesos('3000.00').centavos, invoices);
    expect(result.totalAllocatedCentavos).toBe(100000n);
    expect(result.unappliedCreditCentavos).toBe(200000n); // ₱2,000 unapplied credit
    expect(result.allocations[0]?.allocatedCentavos).toBe(100000n);
    expect(result.allocations[0]?.isFullyPaid).toBe(true);
  });

  // AT-04: Oldest-first: Aug ₱999 + Sep ₱999, pay ₱1,200 -> Aug ₱0, Sep ₱798 remaining.
  it('AT-04: Allocates strictly oldest-first across multiple invoices', () => {
    const invoices: OpenInvoiceForAllocation[] = [
      {
        id: 'inv-sep',
        invoiceNumber: 'INV-2026-0002',
        dueDate: '2026-09-15',
        invoiceDate: '2026-09-01',
        totalAmountCentavos: Money.fromPesos('999.00').centavos,
        paidAmountCentavos: 0n,
        remainingBalanceCentavos: Money.fromPesos('999.00').centavos,
      },
      {
        id: 'inv-aug',
        invoiceNumber: 'INV-2026-0001',
        dueDate: '2026-08-15',
        invoiceDate: '2026-08-01',
        totalAmountCentavos: Money.fromPesos('999.00').centavos,
        paidAmountCentavos: 0n,
        remainingBalanceCentavos: Money.fromPesos('999.00').centavos,
      },
    ];

    const result = allocatePaymentOldestFirst(Money.fromPesos('1200.00').centavos, invoices);
    expect(result.totalAllocatedCentavos).toBe(120000n);
    expect(result.unappliedCreditCentavos).toBe(0n);
    expect(result.allocations).toHaveLength(2);

    // First allocation should be August (oldest)
    const augAlloc = result.allocations.find((a) => a.invoiceId === 'inv-aug');
    expect(augAlloc?.allocatedCentavos).toBe(99900n);
    expect(augAlloc?.newRemainingBalanceCentavos).toBe(0n);
    expect(augAlloc?.isFullyPaid).toBe(true);

    // Second allocation should be September
    const sepAlloc = result.allocations.find((a) => a.invoiceId === 'inv-sep');
    expect(sepAlloc?.allocatedCentavos).toBe(20100n); // 1200 - 999 = 201
    expect(sepAlloc?.newRemainingBalanceCentavos).toBe(79800n); // 999 - 201 = 798 (₱798.00 remaining)
    expect(sepAlloc?.isFullyPaid).toBe(false);
  });

  it('applies manual allocations to selected invoices and retains unallocated value as credit', () => {
    const invoices: OpenInvoiceForAllocation[] = [
      {
        id: 'inv-a', invoiceNumber: 'INV-A', dueDate: '2026-08-15', invoiceDate: '2026-08-01',
        totalAmountCentavos: 80000n, paidAmountCentavos: 0n, remainingBalanceCentavos: 80000n,
      },
      {
        id: 'inv-b', invoiceNumber: 'INV-B', dueDate: '2026-09-15', invoiceDate: '2026-09-01',
        totalAmountCentavos: 50000n, paidAmountCentavos: 0n, remainingBalanceCentavos: 50000n,
      },
    ];
    const result = allocatePaymentManually(100000n, invoices, [
      { invoiceId: 'inv-b', allocatedCentavos: 40000n },
      { invoiceId: 'inv-a', allocatedCentavos: 50000n },
    ]);

    expect(result.totalAllocatedCentavos).toBe(90000n);
    expect(result.unappliedCreditCentavos).toBe(10000n);
    expect(result.allocations.map((allocation) => allocation.invoiceId)).toEqual(['inv-b', 'inv-a']);
  });

  it('rejects duplicate invoices, allocations above balance, and sums above payment', () => {
    const invoices: OpenInvoiceForAllocation[] = [{
      id: 'inv-a', invoiceNumber: 'INV-A', dueDate: '2026-08-15', invoiceDate: '2026-08-01',
      totalAmountCentavos: 50000n, paidAmountCentavos: 0n, remainingBalanceCentavos: 50000n,
    }];
    expect(() => allocatePaymentManually(100000n, invoices, [
      { invoiceId: 'inv-a', allocatedCentavos: 10000n },
      { invoiceId: 'inv-a', allocatedCentavos: 10000n },
    ])).toThrow(/more than once/);
    expect(() => allocatePaymentManually(100000n, invoices, [
      { invoiceId: 'inv-a', allocatedCentavos: 50001n },
    ])).toThrow(/exceeds the remaining balance/);
    expect(() => allocatePaymentManually(40000n, invoices, [
      { invoiceId: 'inv-a', allocatedCentavos: 50000n },
    ])).toThrow(/exceed the payment amount/);
  });
});
