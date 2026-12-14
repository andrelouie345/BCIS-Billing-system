import { describe, expect, it } from 'vitest';
import {
  buildPlanPriceChangeSummary,
  generateAccountNumber,
  isAllowedSubscriberStatusTransition,
  normalizeSearchTerm,
} from './subscriber-rules.js';

describe('Phase 3 — subscriber and plan core rules', () => {
  it('generates zero-padded account numbers for unique identifiers', () => {
    expect(generateAccountNumber('SUB', 0, 6)).toBe('SUB-000000');
    expect(generateAccountNumber('SUB', 42, 6)).toBe('SUB-000042');
    expect(generateAccountNumber('SRV', 987, 6)).toBe('SRV-000987');
  });

  it('normalizes customer search terms for global search and matching', () => {
    expect(normalizeSearchTerm('  Juan Dela Cruz  ')).toBe('juan dela cruz');
    expect(normalizeSearchTerm('0917-123-4567')).toBe('0917-123-4567');
  });

  it('allows only valid subscriber status transitions', () => {
    expect(isAllowedSubscriberStatusTransition('ACTIVE', 'INACTIVE')).toBe(true);
    expect(isAllowedSubscriberStatusTransition('INACTIVE', 'ACTIVE')).toBe(true);
    expect(isAllowedSubscriberStatusTransition('ACTIVE', 'TERMINATED')).toBe(true);
    expect(isAllowedSubscriberStatusTransition('TERMINATED', 'ACTIVE')).toBe(false);
    expect(isAllowedSubscriberStatusTransition('ACTIVE', 'ARCHIVED')).toBe(true);
  });

  it('marks price changes as future-only when they affect new billing periods', () => {
    expect(buildPlanPriceChangeSummary(150000, 180000, '2026-02-01')).toEqual({
      previousRateCentavos: 150000,
      newRateCentavos: 180000,
      effectiveDate: '2026-02-01',
      affectsFutureBillingOnly: true,
    });
  });
});
