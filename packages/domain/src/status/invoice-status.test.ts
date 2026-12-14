import { describe, it, expect } from 'vitest';
import { computeInvoiceStatus, computePersistedInvoiceStatus } from './invoice-status.js';
import { INVOICE_STATUS } from '@bcis/shared';

describe('Invoice Status Engine', () => {
  const baseInput = {
    isDraft: false,
    isVoid: false,
    totalAmountCentavos: 100000n, // ₱1,000.00
    paidAmountCentavos: 0n,
    dueDate: '2026-08-15',
    gracePeriodDays: 3,
    currentDate: '2026-08-10',
  };

  it('returns DRAFT when isDraft is true', () => {
    expect(computeInvoiceStatus({ ...baseInput, isDraft: true })).toBe(INVOICE_STATUS.DRAFT);
  });

  it('returns VOID when isVoid is true', () => {
    expect(computeInvoiceStatus({ ...baseInput, isVoid: true })).toBe(INVOICE_STATUS.VOID);
  });

  it('returns UNPAID when not paid and within due date', () => {
    expect(computeInvoiceStatus({ ...baseInput, currentDate: '2026-08-10' })).toBe(INVOICE_STATUS.UNPAID);
  });

  it('returns PARTIALLY_PAID when paid less than total amount and within grace period', () => {
    expect(
      computeInvoiceStatus({
        ...baseInput,
        paidAmountCentavos: 50000n,
        currentDate: '2026-08-10',
      })
    ).toBe(INVOICE_STATUS.PARTIALLY_PAID);
  });

  it('returns PAID when fully paid', () => {
    expect(
      computeInvoiceStatus({
        ...baseInput,
        paidAmountCentavos: 100000n,
        currentDate: '2026-08-25',
      })
    ).toBe(INVOICE_STATUS.PAID);
  });

  it('returns OVERDUE when unpaid and past due date + grace period', () => {
    // Due Aug 15, Grace 3 days -> Overdue threshold Aug 18
    expect(
      computeInvoiceStatus({
        ...baseInput,
        currentDate: '2026-08-19',
      })
    ).toBe(INVOICE_STATUS.OVERDUE);
  });

  it('returns UNPAID (not overdue) if within grace period', () => {
    // Due Aug 15, Grace 3 days -> Aug 17 is still not overdue
    expect(
      computeInvoiceStatus({
        ...baseInput,
        currentDate: '2026-08-17',
      })
    ).toBe(INVOICE_STATUS.UNPAID);
  });

  it('derives overdue display status from persisted open invoice data and the configured grace period', () => {
    expect(computePersistedInvoiceStatus({
      persistedStatus: 'OPEN', totalAmountCentavos: 100000n, paidAmountCentavos: 0n,
      dueDate: '2026-08-15', gracePeriodDays: 3, currentDate: '2026-08-19',
    })).toBe(INVOICE_STATUS.OVERDUE);
  });

  it('preserves terminal forgiven and cancelled invoice states', () => {
    const input = { totalAmountCentavos: 100000n, paidAmountCentavos: 0n, dueDate: '2026-01-01', gracePeriodDays: 0, currentDate: '2026-08-19' };
    expect(computePersistedInvoiceStatus({ ...input, persistedStatus: 'FORGIVEN' })).toBe(INVOICE_STATUS.CREDITED);
    expect(computePersistedInvoiceStatus({ ...input, persistedStatus: 'CANCELLED' })).toBe(INVOICE_STATUS.VOID);
  });
});
