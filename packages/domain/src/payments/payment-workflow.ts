export interface PaymentWorkflowSummary {
  appliedCentavos: bigint;
  creditCentavos: bigint;
  netCollectedCentavos: bigint;
  reversalCentavos: bigint;
}

export function summarizePayment(
  postedAmountCentavos: bigint,
  invoiceBalanceCentavos: bigint,
  existingSubscriberCreditCentavos: bigint,
): PaymentWorkflowSummary {
  if (postedAmountCentavos < 0n) {
    throw new Error('Payment amount cannot be negative.');
  }

  const appliedCentavos = postedAmountCentavos > invoiceBalanceCentavos ? invoiceBalanceCentavos : postedAmountCentavos;
  const creditCentavos = postedAmountCentavos > invoiceBalanceCentavos ? postedAmountCentavos - invoiceBalanceCentavos : 0n;
  const netCollectedCentavos = appliedCentavos + existingSubscriberCreditCentavos;

  return {
    appliedCentavos,
    creditCentavos: creditCentavos + existingSubscriberCreditCentavos,
    netCollectedCentavos,
    reversalCentavos: 0n,
  };
}

export function isDuplicateGcashReference(
  reference: string,
  verifiedReferences: string[],
  pendingReferences: string[] = [],
): { blocked: boolean; warning: boolean } {
  const normalized = reference.trim().toLowerCase();
  if (!normalized) {
    return { blocked: false, warning: false };
  }

  const blocked = verifiedReferences.some((item) => item.trim().toLowerCase() === normalized);
  const warning = !blocked && pendingReferences.some((item) => item.trim().toLowerCase() === normalized);

  return { blocked, warning };
}

export function buildReversalSummary(
  originalPaymentCentavos: bigint,
  reversalReason: string,
): { reversalCentavos: bigint; reason: string; requiresAudit: boolean } {
  if (!reversalReason.trim()) {
    throw new Error('A reversal reason is required.');
  }

  return {
    reversalCentavos: originalPaymentCentavos,
    reason: reversalReason.trim(),
    requiresAudit: true,
  };
}
