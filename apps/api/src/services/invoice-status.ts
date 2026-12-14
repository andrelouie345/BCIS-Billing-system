import { eq } from 'drizzle-orm';
import { computePersistedInvoiceStatus } from '@bcis/domain';
import { applicationSettings, DatabaseInstance } from '@bcis/database';

export async function getGracePeriodDays(db: DatabaseInstance): Promise<number> {
  const storedValue = (await db.select({ value: applicationSettings.value })
    .from(applicationSettings)
    .where(eq(applicationSettings.key, 'grace_period_days'))
    .limit(1))[0]?.value;
  const gracePeriodDays = Number(storedValue ?? '3');
  if (!Number.isInteger(gracePeriodDays) || gracePeriodDays < 0 || gracePeriodDays > 30) {
    throw new Error('Grace period setting must be a whole number from 0 to 30 days.');
  }
  return gracePeriodDays;
}

export function deriveInvoiceStatus(
  invoice: {
    status: 'OPEN' | 'PARTIAL' | 'PAID' | 'FORGIVEN' | 'CANCELLED';
    totalAmountCentavos: number;
    paidAmountCentavos: number;
    dueDate: string;
  },
  gracePeriodDays: number,
  currentDate = new Date(),
) {
  return computePersistedInvoiceStatus({
    persistedStatus: invoice.status,
    totalAmountCentavos: BigInt(invoice.totalAmountCentavos),
    paidAmountCentavos: BigInt(invoice.paidAmountCentavos),
    dueDate: invoice.dueDate,
    gracePeriodDays,
    currentDate,
  });
}
