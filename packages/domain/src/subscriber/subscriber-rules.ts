export function generateAccountNumber(prefix: string, sequence: number, padding = 6): string {
  return `${prefix}-${String(sequence).padStart(padding, '0')}`;
}

export function normalizeSearchTerm(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isAllowedSubscriberStatusTransition(
  from: string,
  to: string,
): boolean {
  const allowed = new Map<string, Set<string>>([
    ['ACTIVE', new Set(['INACTIVE', 'TERMINATED', 'ARCHIVED'])],
    ['INACTIVE', new Set(['ACTIVE', 'ARCHIVED'])],
    ['TERMINATED', new Set([])],
    ['ARCHIVED', new Set([])],
  ]);

  return Boolean(allowed.get(from)?.has(to) || (from === to));
}

export function buildPlanPriceChangeSummary(
  previousRateCentavos: number,
  newRateCentavos: number,
  effectiveDate: string,
): {
  previousRateCentavos: number;
  newRateCentavos: number;
  effectiveDate: string;
  affectsFutureBillingOnly: boolean;
} {
  return {
    previousRateCentavos,
    newRateCentavos,
    effectiveDate,
    affectsFutureBillingOnly: true,
  };
}
