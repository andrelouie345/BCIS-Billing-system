import { Money } from '@bcis/shared';

export interface LedgerEntryLike {
  debitCentavos: bigint;
  creditCentavos: bigint;
}

export interface OpenInvoiceBalance {
  id: string;
  balanceCentavos: bigint;
  ageDays?: number;
}

export interface AgingBucketSummary {
  current: bigint;
  days1to30: bigint;
  days31to60: bigint;
  days61to90: bigint;
  ninetyPlus: bigint;
}

export function applyLedgerEntry(
  currentBalanceCentavos: bigint,
  debitCentavos: bigint,
  creditCentavos: bigint,
): bigint {
  if (debitCentavos < 0n || creditCentavos < 0n) {
    throw new Error('Ledger debit and credit values must be non-negative centavos.');
  }

  return currentBalanceCentavos + debitCentavos - creditCentavos;
}

export function reconcileLedgerTotals(
  ledgerEntries: LedgerEntryLike[],
  openInvoiceBalancesCentavos: bigint,
  unappliedCreditCentavos: bigint,
): {
  totalLedgerCentavos: bigint;
  expectedOpenBalanceCentavos: bigint;
  varianceCentavos: bigint;
  isBalanced: boolean;
} {
  const totalLedgerCentavos = ledgerEntries.reduce((sum, entry) => {
    return sum + entry.debitCentavos - entry.creditCentavos;
  }, 0n);

  const expectedOpenBalanceCentavos = openInvoiceBalancesCentavos - unappliedCreditCentavos;
  const varianceCentavos = totalLedgerCentavos - expectedOpenBalanceCentavos;

  return {
    totalLedgerCentavos,
    expectedOpenBalanceCentavos,
    varianceCentavos,
    isBalanced: varianceCentavos === 0n,
  };
}

export function calculateAgingBuckets(
  invoices: OpenInvoiceBalance[],
  _currentDate: Date = new Date(),
): AgingBucketSummary {
  const buckets: AgingBucketSummary = {
    current: 0n,
    days1to30: 0n,
    days31to60: 0n,
    days61to90: 0n,
    ninetyPlus: 0n,
  };

  for (const invoice of invoices) {
    if (invoice.balanceCentavos <= 0n) {
      continue;
    }

    const ageDays = Math.max(0, invoice.ageDays ?? 0);
    const ageBucket =
      ageDays === 0
        ? 'current'
        : ageDays <= 30
          ? 'days1to30'
          : ageDays <= 60
            ? 'days31to60'
            : ageDays <= 90
              ? 'days61to90'
              : 'ninetyPlus';

    switch (ageBucket) {
      case 'current':
        buckets.current += invoice.balanceCentavos;
        break;
      case 'days1to30':
        buckets.days1to30 += invoice.balanceCentavos;
        break;
      case 'days31to60':
        buckets.days31to60 += invoice.balanceCentavos;
        break;
      case 'days61to90':
        buckets.days61to90 += invoice.balanceCentavos;
        break;
      case 'ninetyPlus':
        buckets.ninetyPlus += invoice.balanceCentavos;
        break;
    }
  }

  return buckets;
}

export function buildInvoiceSnapshot(
  principalCentavos: bigint,
  penaltiesCentavos: bigint,
  discountCentavos: bigint,
  creditedCentavos: bigint,
): {
  totalCentavos: bigint;
  remainingBalanceCentavos: bigint;
  paidCentavos: bigint;
} {
  const totalCentavos = principalCentavos + penaltiesCentavos - discountCentavos;
  const paidCentavos = totalCentavos > creditedCentavos ? creditedCentavos : totalCentavos;

  return {
    totalCentavos,
    remainingBalanceCentavos: totalCentavos - paidCentavos,
    paidCentavos,
  };
}

export function calculateAdvanceApplication(
  paymentAmountCentavos: bigint,
  openInvoiceBalanceCentavos: bigint,
): {
  appliedCentavos: bigint;
  remainingCreditCentavos: bigint;
  overpaymentCentavos: bigint;
} {
  const appliedCentavos = paymentAmountCentavos > openInvoiceBalanceCentavos ? openInvoiceBalanceCentavos : paymentAmountCentavos;
  const remainingCreditCentavos = paymentAmountCentavos > openInvoiceBalanceCentavos ? paymentAmountCentavos - openInvoiceBalanceCentavos : 0n;

  return {
    appliedCentavos,
    remainingCreditCentavos,
    overpaymentCentavos: remainingCreditCentavos,
  };
}

export function formatMoneyCentavos(centavos: bigint): string {
  return Money.fromCentavos(centavos).format();
}
