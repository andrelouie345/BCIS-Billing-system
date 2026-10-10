export interface OpenInvoiceForAllocation {
  id: string;
  invoiceNumber: string;
  dueDate: Date | string;
  invoiceDate: Date | string;
  totalAmountCentavos: bigint;
  paidAmountCentavos: bigint;
  remainingBalanceCentavos: bigint;
}

export interface InvoiceAllocationResult {
  invoiceId: string;
  invoiceNumber: string;
  allocatedCentavos: bigint;
  newPaidAmountCentavos: bigint;
  newRemainingBalanceCentavos: bigint;
  isFullyPaid: boolean;
}

export interface PaymentAllocationPlan {
  totalPaymentCentavos: bigint;
  totalAllocatedCentavos: bigint;
  unappliedCreditCentavos: bigint;
  allocations: InvoiceAllocationResult[];
}

/**
 * Pure domain function to allocate payment to open invoices using Oldest-First policy.
 * Deterministic and free of side-effects.
 */
export function allocatePaymentOldestFirst(
  paymentAmountCentavos: bigint,
  openInvoices: OpenInvoiceForAllocation[]
): PaymentAllocationPlan {
  if (paymentAmountCentavos <= 0n) {
    throw new Error('Payment amount must be strictly greater than zero centavos.');
  }

  // Sort invoices: oldest due date -> oldest invoice date -> id
  const sorted = [...openInvoices].sort((a, b) => {
    const dueA = new Date(a.dueDate).getTime();
    const dueB = new Date(b.dueDate).getTime();
    if (dueA !== dueB) return dueA - dueB;

    const invA = new Date(a.invoiceDate).getTime();
    const invB = new Date(b.invoiceDate).getTime();
    if (invA !== invB) return invA - invB;

    return a.id.localeCompare(b.id);
  });

  let remainingToAllocate = paymentAmountCentavos;
  let totalAllocated = 0n;
  const allocations: InvoiceAllocationResult[] = [];

  for (const invoice of sorted) {
    if (remainingToAllocate <= 0n) {
      break;
    }

    if (invoice.remainingBalanceCentavos <= 0n) {
      continue;
    }

    const allocateToThisInvoice =
      remainingToAllocate >= invoice.remainingBalanceCentavos
        ? invoice.remainingBalanceCentavos
        : remainingToAllocate;

    const newPaidAmount = invoice.paidAmountCentavos + allocateToThisInvoice;
    const newRemaining = invoice.remainingBalanceCentavos - allocateToThisInvoice;

    allocations.push({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      allocatedCentavos: allocateToThisInvoice,
      newPaidAmountCentavos: newPaidAmount,
      newRemainingBalanceCentavos: newRemaining,
      isFullyPaid: newRemaining === 0n,
    });

    remainingToAllocate -= allocateToThisInvoice;
    totalAllocated += allocateToThisInvoice;
  }

  return {
    totalPaymentCentavos: paymentAmountCentavos,
    totalAllocatedCentavos: totalAllocated,
    unappliedCreditCentavos: remainingToAllocate, // Any remaining amount is subscriber credit (policy #3)
    allocations,
  };
}
