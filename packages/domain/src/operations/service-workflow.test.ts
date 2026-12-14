import { describe, expect, it } from 'vitest';
import {
  buildSequenceNumber,
  canTransitionServiceState,
  shouldSuspendService,
} from './service-workflow.js';

describe('Phase 7 — service lifecycle and counters', () => {
  it('flags delinquent accounts for suspension once arrears exceed the grace threshold', () => {
    const decision = shouldSuspendService({
      overdueDays: 18,
      gracePeriodDays: 7,
      balanceCentavos: 450000n,
      thresholdCentavos: 300000n,
    });

    expect(decision.eligible).toBe(true);
    expect(decision.reason).toBe('overdue and balance exceeds threshold');
  });

  it('only allows valid service status transitions', () => {
    expect(canTransitionServiceState('ACTIVE', 'SUSPENDED')).toBe(true);
    expect(canTransitionServiceState('SUSPENDED', 'ACTIVE')).toBe(true);
    expect(canTransitionServiceState('TERMINATED', 'ACTIVE')).toBe(false);
  });

  it('generates a padded sequence value using the configured prefix and width', () => {
    expect(buildSequenceNumber('INV', 12n, 6)).toBe('INV-000012');
    expect(buildSequenceNumber('SRV', 999n, 4)).toBe('SRV-0999');
  });
});
