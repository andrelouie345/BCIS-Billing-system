export const COLLECTION_BATCH_STATE = {
  OPEN: 'OPEN',
  IN_PROGRESS: 'IN_PROGRESS',
  SUBMITTED: 'SUBMITTED',
  REMITTED: 'REMITTED',
  RECONCILED: 'RECONCILED',
  CLOSED: 'CLOSED',
} as const;

export type CollectionBatchState = (typeof COLLECTION_BATCH_STATE)[keyof typeof COLLECTION_BATCH_STATE];

export function isAllowedBatchTransition(from: string, to: string): boolean {
  const allowed: Record<string, string[]> = {
    OPEN: ['IN_PROGRESS'],
    IN_PROGRESS: ['SUBMITTED'],
    SUBMITTED: ['REMITTED'],
    REMITTED: ['RECONCILED'],
    RECONCILED: ['CLOSED'],
    CLOSED: [],
  };

  return (allowed[from] ?? []).includes(to);
}

export function calculateRemittanceVariance(
  expectedCashCentavos: bigint,
  remittedCashCentavos: bigint,
): { differenceCentavos: bigint; isBalanced: boolean } {
  const differenceCentavos = remittedCashCentavos - expectedCashCentavos;

  return {
    differenceCentavos,
    isBalanced: differenceCentavos === 0n,
  };
}
