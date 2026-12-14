import { FastifyInstance } from 'fastify';
import { and, asc, eq, sql } from 'drizzle-orm';
import { calculateAgingBuckets } from '@bcis/domain';
import { DatabaseInstance, invoices, serviceAccounts, subscribers } from '@bcis/database';
import { paginationQuerySchema, PERMISSIONS } from '@bcis/shared';
import { requirePermission } from '../plugins/auth.js';
import { deriveInvoiceStatus, getGracePeriodDays } from '../services/invoice-status.js';

export function registerReportRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/reports/receivables/export-data', { preHandler: [requirePermission(PERMISSIONS.REPORT_EXPORT)] }, async (_request, reply) => {
    const gracePeriodDays = await getGracePeriodDays(db);
    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        dueDate: invoices.dueDate,
        balanceCentavos: invoices.balanceCentavos,
        totalAmountCentavos: invoices.totalAmountCentavos,
        paidAmountCentavos: invoices.paidAmountCentavos,
        status: invoices.status,
        serviceAccountNumber: serviceAccounts.accountNumber,
        subscriberNumber: subscribers.accountNumber,
        firstName: subscribers.firstName,
        lastName: subscribers.lastName,
      })
      .from(invoices)
      .innerJoin(serviceAccounts, eq(invoices.serviceAccountId, serviceAccounts.id))
      .innerJoin(subscribers, eq(invoices.subscriberId, subscribers.id))
      .where(and(sql`${invoices.balanceCentavos} > 0`))
      .orderBy(asc(invoices.dueDate), asc(invoices.postedAt), asc(invoices.id))
      .limit(50000);
    if (rows.length === 50000) {
      return reply.status(413).send({ success: false, error: { message: 'Export is limited to 50,000 open invoices.' } });
    }

    const today = new Date();
    const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    const agingRows = rows.map((invoice) => {
      const dueDate = new Date(`${invoice.dueDate}T00:00:00.000Z`);
      const dueDateUtc = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate()) + gracePeriodDays * 86400000;
      return {
        ...invoice,
        ageDays: Math.max(0, Math.floor((todayUtc - dueDateUtc) / 86400000)),
        displayStatus: deriveInvoiceStatus(invoice, gracePeriodDays, today),
      };
    });
    const buckets = calculateAgingBuckets(agingRows.map((invoice) => ({
      id: invoice.id,
      balanceCentavos: BigInt(invoice.balanceCentavos),
      ageDays: invoice.ageDays,
    })));
    return reply.send({
      success: true,
      generatedAt: new Date().toISOString(),
      summary: {
        currentCentavos: buckets.current.toString(),
        days1to30Centavos: buckets.days1to30.toString(),
        days31to60Centavos: buckets.days31to60.toString(),
        days61to90Centavos: buckets.days61to90.toString(),
        ninetyPlusCentavos: buckets.ninetyPlus.toString(),
        totalOpenCentavos: Object.values(buckets).reduce((total, amount) => total + amount, 0n).toString(),
      },
      data: agingRows.map((invoice) => ({
        invoiceNumber: invoice.invoiceNumber,
        subscriberName: `${invoice.lastName}, ${invoice.firstName}`,
        subscriberNumber: invoice.subscriberNumber,
        serviceAccountNumber: invoice.serviceAccountNumber,
        dueDate: invoice.dueDate,
        ageDays: invoice.ageDays,
        status: invoice.displayStatus,
        balanceCentavos: String(invoice.balanceCentavos),
      })),
    });
  });

  app.get('/reports/receivables', { preHandler: [requirePermission(PERMISSIONS.REPORT_VIEW)] }, async (request, reply) => {
    const query = paginationQuerySchema.parse(request.query);
    const gracePeriodDays = await getGracePeriodDays(db);
    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        dueDate: invoices.dueDate,
        balanceCentavos: invoices.balanceCentavos,
        totalAmountCentavos: invoices.totalAmountCentavos,
        paidAmountCentavos: invoices.paidAmountCentavos,
        status: invoices.status,
        serviceAccountId: invoices.serviceAccountId,
        serviceAccountNumber: serviceAccounts.accountNumber,
        subscriberNumber: subscribers.accountNumber,
        firstName: subscribers.firstName,
        lastName: subscribers.lastName,
      })
      .from(invoices)
      .innerJoin(serviceAccounts, eq(invoices.serviceAccountId, serviceAccounts.id))
      .innerJoin(subscribers, eq(invoices.subscriberId, subscribers.id))
      .where(and(sql`${invoices.balanceCentavos} > 0`))
      .orderBy(asc(invoices.dueDate), asc(invoices.postedAt), asc(invoices.id));

    const today = new Date();
    const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    const agingRows = rows.map((invoice) => {
      const dueDate = new Date(`${invoice.dueDate}T00:00:00.000Z`);
      const dueDateUtc = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate()) + gracePeriodDays * 86400000;
      const ageDays = Math.floor((todayUtc - dueDateUtc) / 86400000);
      return { ...invoice, ageDays: Math.max(0, ageDays), displayStatus: deriveInvoiceStatus(invoice, gracePeriodDays, today) };
    });
    const buckets = calculateAgingBuckets(agingRows.map((invoice) => ({
      id: invoice.id,
      balanceCentavos: BigInt(invoice.balanceCentavos),
      ageDays: invoice.ageDays,
    })));
    const totalOpenCentavos = Object.values(buckets).reduce((total, amount) => total + amount, 0n);
    const offset = (query.page - 1) * query.limit;

    return reply.send({
      success: true,
      summary: {
        currentCentavos: buckets.current.toString(),
        days1to30Centavos: buckets.days1to30.toString(),
        days31to60Centavos: buckets.days31to60.toString(),
        days61to90Centavos: buckets.days61to90.toString(),
        ninetyPlusCentavos: buckets.ninetyPlus.toString(),
        totalOpenCentavos: totalOpenCentavos.toString(),
      },
      data: agingRows.slice(offset, offset + query.limit).map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        dueDate: invoice.dueDate,
        balanceCentavos: String(invoice.balanceCentavos),
        status: invoice.displayStatus,
        serviceAccountId: invoice.serviceAccountId,
        serviceAccountNumber: invoice.serviceAccountNumber,
        subscriberNumber: invoice.subscriberNumber,
        subscriberName: `${invoice.lastName}, ${invoice.firstName}`,
        ageDays: invoice.ageDays,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total: agingRows.length,
      },
    });
  });
}
