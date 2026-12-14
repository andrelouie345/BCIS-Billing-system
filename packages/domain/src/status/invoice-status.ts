import { INVOICE_STATUS, InvoiceStatus } from '@bcis/shared';

export interface InvoiceStatusComputationInput {
  isDraft: boolean;
  isVoid: boolean;
  totalAmountCentavos: bigint;
  paidAmountCentavos: bigint;
  creditedAmountCentavos?: bigint;
  dueDate: Date | string;
  gracePeriodDays: number;
  currentDate?: Date | string;
}

export interface PersistedInvoiceStatusInput {
  persistedStatus: 'OPEN' | 'PARTIAL' | 'PAID' | 'FORGIVEN' | 'CANCELLED';
  totalAmountCentavos: bigint;
  paidAmountCentavos: bigint;
  dueDate: Date | string;
  gracePeriodDays: number;
  currentDate?: Date | string;
}

export function computePersistedInvoiceStatus(input: PersistedInvoiceStatusInput): InvoiceStatus {
  if (input.persistedStatus === 'FORGIVEN') return INVOICE_STATUS.CREDITED;
  if (input.persistedStatus === 'CANCELLED') return INVOICE_STATUS.VOID;
  return computeInvoiceStatus({
    isDraft: false,
    isVoid: false,
    totalAmountCentavos: input.totalAmountCentavos,
    paidAmountCentavos: input.paidAmountCentavos,
    dueDate: input.dueDate,
    gracePeriodDays: input.gracePeriodDays,
    currentDate: input.currentDate,
  });
}

/**
 * Pure function computing invoice status deterministically.
 */
export function computeInvoiceStatus(input: InvoiceStatusComputationInput): InvoiceStatus {
  if (input.isVoid) {
    return INVOICE_STATUS.VOID;
  }

  if (input.isDraft) {
    return INVOICE_STATUS.DRAFT;
  }

  const credited = input.creditedAmountCentavos ?? 0n;
  if (credited > 0n && credited >= input.totalAmountCentavos) {
    return INVOICE_STATUS.CREDITED;
  }

  const totalEffectivePaid = input.paidAmountCentavos + credited;

  if (totalEffectivePaid >= input.totalAmountCentavos && input.totalAmountCentavos > 0n) {
    return INVOICE_STATUS.PAID;
  }

  const now = input.currentDate ? new Date(input.currentDate) : new Date();
  const due = new Date(input.dueDate);
  const gracePeriodMs = input.gracePeriodDays * 24 * 60 * 60 * 1000;
  const overdueThreshold = new Date(due.getTime() + gracePeriodMs);

  const isOverdue = now.getTime() > overdueThreshold.getTime();

  if (isOverdue) {
    return INVOICE_STATUS.OVERDUE;
  }

  if (totalEffectivePaid > 0n) {
    return INVOICE_STATUS.PARTIALLY_PAID;
  }

  return INVOICE_STATUS.UNPAID;
}
