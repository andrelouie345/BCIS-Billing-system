export type ServiceLifecycleStatus =
  | 'PENDING_INSTALLATION'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'DISCONNECTED'
  | 'TERMINATED';

export interface SuspensionDecision {
  eligible: boolean;
  reason: string;
}

export function shouldSuspendService(input: {
  overdueDays: number;
  gracePeriodDays: number;
  balanceCentavos: bigint;
  thresholdCentavos: bigint;
}): SuspensionDecision {
  const overGrace = input.overdueDays > input.gracePeriodDays;
  const overThreshold = input.balanceCentavos >= input.thresholdCentavos;

  if (overGrace && overThreshold) {
    return {
      eligible: true,
      reason: 'overdue and balance exceeds threshold',
    };
  }

  if (!overGrace) {
    return {
      eligible: false,
      reason: 'within grace period',
    };
  }

  return {
    eligible: false,
    reason: 'below threshold',
  };
}

export function canTransitionServiceState(from: ServiceLifecycleStatus, to: ServiceLifecycleStatus): boolean {
  const allowed: Record<ServiceLifecycleStatus, ServiceLifecycleStatus[]> = {
    PENDING_INSTALLATION: ['ACTIVE'],
    ACTIVE: ['SUSPENDED', 'DISCONNECTED', 'TERMINATED'],
    SUSPENDED: ['ACTIVE', 'DISCONNECTED', 'TERMINATED'],
    DISCONNECTED: ['ACTIVE', 'TERMINATED'],
    TERMINATED: [],
  };

  return (allowed[from] ?? []).includes(to);
}

export function buildSequenceNumber(prefix: string, currentValue: bigint, padding = 6): string {
  const valueText = currentValue.toString().padStart(padding, '0');
  return `${prefix}-${valueText}`;
}
