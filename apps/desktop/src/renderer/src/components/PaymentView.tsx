import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CHECK' | 'PAYMAYA' | 'OTHER';

interface ServiceOption {
  id: string;
  accountNumber: string;
  status: string;
  planName: string | null;
}

interface SubscriberOption {
  id: string;
  accountNumber: string;
  firstName: string;
  lastName: string;
  serviceAccounts: ServiceOption[];
}

interface PaymentItem {
  id: string;
  orNumber: string;
  serviceAccountId: string;
  paymentMethod: string;
  amountCentavos: number;
  advanceCentavos: number;
  referenceNumber: string | null;
  paymentDate: string;
  receivedBy: string;
  voidedAt: string | null;
}

interface OpenInvoiceOption {
  id: string;
  invoiceNumber: string;
  dueDate: string;
  balanceCentavos: number;
}

interface PaymentViewProps {
  apiBaseUrl: string;
  mode: 'receive' | 'history';
}

const pageSize = 25;

function pesosToCentavos(value: string): number {
  const amount = Money.fromPesos(value).centavos;
  if (amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Enter a valid positive amount.');
  }
  return Number(amount);
}

export function PaymentView({ apiBaseUrl, mode }: PaymentViewProps) {
  const { token, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [isCreating, setIsCreating] = useState(false);
  const [serviceAccountId, setServiceAccountId] = useState('');
  const [amountPesos, setAmountPesos] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualAllocationEnabled, setManualAllocationEnabled] = useState(false);
  const [manualAllocationValues, setManualAllocationValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [receiptMessage, setReceiptMessage] = useState<string | null>(null);
  const [reversalPayment, setReversalPayment] = useState<PaymentItem | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalError, setReversalError] = useState<string | null>(null);

  const paymentsQuery = useQuery<{ success: boolean; data: PaymentItem[] }>({
    queryKey: ['payments', apiBaseUrl, page],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/payments?page=${page}&limit=${pageSize}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const subscribersQuery = useQuery<{ success: boolean; data: SubscriberOption[] }>({
    queryKey: ['subscribers', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/subscribers?limit=100`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && mode === 'receive',
  });

  const invoicesQuery = useQuery<{ success: boolean; data: OpenInvoiceOption[] }>({
    queryKey: ['manual-allocation-invoices', apiBaseUrl, serviceAccountId],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/billing/invoices?page=1&limit=100&serviceAccountId=${serviceAccountId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return { ...body, data: body.data.filter((invoice: OpenInvoiceOption) => invoice.balanceCentavos > 0) };
    },
    enabled: !!token && isCreating && manualAllocationEnabled && !!serviceAccountId,
  });

  const serviceOptions = (subscribersQuery.data?.data ?? []).flatMap((subscriber) =>
    subscriber.serviceAccounts.map((service) => ({
      ...service,
      subscriberName: `${subscriber.lastName}, ${subscriber.firstName}`,
      subscriberNumber: subscriber.accountNumber,
    })),
  );
  const serviceById = new Map(serviceOptions.map((service) => [service.id, service]));

  const createMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(`${apiBaseUrl}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          serviceAccountId,
          amountCentavos: pesosToCentavos(amountPesos),
          paymentMethod,
          referenceNumber: referenceNumber.trim() || undefined,
          paymentDate,
          ...(manualAllocationEnabled ? {
            manualAllocations: Object.entries(manualAllocationValues)
              .filter(([, value]) => value.trim() !== '')
              .map(([invoiceId, value]) => ({ invoiceId, allocatedCentavos: pesosToCentavos(value) })),
          } : {}),
          notes: notes.trim() || undefined,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body as { data: PaymentItem };
    },
    onSuccess: (result) => {
      setReceiptMessage(`Receipt ${result.data.orNumber} posted.`);
      setIsCreating(false);
      setServiceAccountId('');
      setAmountPesos('');
      setManualAllocationEnabled(false);
      setManualAllocationValues({});
      setReferenceNumber('');
      setNotes('');
      setFormError(null);
      queryClient.invalidateQueries({ queryKey: ['payments', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['invoices', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['subscribers', apiBaseUrl] });
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const reverseMutation = useMutation({
    mutationFn: async () => {
      if (!reversalPayment) throw new Error('Select a payment to reverse.');
      const response = await fetch(`${apiBaseUrl}/payments/${reversalPayment.id}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: reversalReason.trim() }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => {
      setReversalPayment(null);
      setReversalReason('');
      setReversalError(null);
      queryClient.invalidateQueries({ queryKey: ['payments', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['invoices', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['receivables-report', apiBaseUrl] });
    },
    onError: (error: Error) => setReversalError(error.message),
  });

  const payments = paymentsQuery.data?.data ?? [];
  const canCreate = hasPermission(PERMISSIONS.PAYMENT_CREATE);
  const heading = mode === 'receive' ? 'Receive Payment' : 'Payment History';

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">{heading}</h2>
          <p className="mt-1 text-xs text-slate-500">Posted receipts and unapplied account credits</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => paymentsQuery.refetch()} title="Refresh payments" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>
          {mode === 'receive' && canCreate && <button onClick={() => { setFormError(null); setReceiptMessage(null); setIsCreating(true); }} className="inline-flex items-center gap-2 rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"><Plus className="h-4 w-4" /> Record payment</button>}
        </div>
      </header>

      {receiptMessage && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{receiptMessage}</p>}
      {paymentsQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load payments. Check your payment-view permission and API connection.</p>}

      <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Receipt</th><th className="px-4 py-3">Subscriber / Service</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Method</th><th className="px-4 py-3">Reference</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3 text-right">Credit</th><th className="px-4 py-3">Received by</th>{mode === 'history' && hasPermission(PERMISSIONS.PAYMENT_REVERSE) && <th className="px-4 py-3 text-right">Action</th>}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {paymentsQuery.isLoading ? <tr><td colSpan={mode === 'history' && hasPermission(PERMISSIONS.PAYMENT_REVERSE) ? 9 : 8} className="px-4 py-8 text-center text-slate-400">Loading payments...</td></tr> : payments.length === 0 ? <tr><td colSpan={mode === 'history' && hasPermission(PERMISSIONS.PAYMENT_REVERSE) ? 9 : 8} className="px-4 py-8 text-center text-slate-400">No posted payments found.</td></tr> : payments.map((payment) => {
                const service = serviceById.get(payment.serviceAccountId);
                return <tr key={payment.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3"><div className="font-mono font-semibold text-slate-900">{payment.orNumber}</div>{payment.voidedAt && <div className="text-[11px] font-semibold text-red-700">VOID</div>}</td>
                  <td className="px-4 py-3"><div className="font-medium text-slate-800">{service?.subscriberName ?? 'Subscriber'}</div><div className="mt-0.5 font-mono text-[11px] text-slate-500">{service?.subscriberNumber ?? '—'} · {service?.accountNumber ?? payment.serviceAccountId}</div></td>
                  <td className="px-4 py-3 text-slate-600">{new Date(`${payment.paymentDate}T00:00:00`).toLocaleDateString()}</td>
                  <td className="px-4 py-3 text-slate-700">{payment.paymentMethod.replaceAll('_', ' ')}</td>
                  <td className="px-4 py-3 font-mono text-slate-600">{payment.referenceNumber || '—'}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(payment.amountCentavos).format()}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(payment.advanceCentavos).format()}</td>
                  <td className="px-4 py-3 text-slate-600">{payment.receivedBy}</td>
                  {mode === 'history' && hasPermission(PERMISSIONS.PAYMENT_REVERSE) && <td className="px-4 py-3 text-right">{payment.voidedAt ? <span className="text-[11px] text-slate-400">Reversed</span> : <button onClick={() => { setReversalPayment(payment); setReversalError(null); }} className="rounded border border-red-300 px-2.5 py-1.5 text-[11px] font-semibold text-red-800 hover:bg-red-50">Reverse</button>}</td>}
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2">
          <span className="text-[11px] text-slate-500">Page {page} · {payments.length} shown</span>
          <div className="flex gap-1"><button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} aria-label="Previous page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button disabled={payments.length < pageSize} onClick={() => setPage((current) => current + 1)} aria-label="Next page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div>
        </footer>
      </div>

      {mode === 'receive' && <p className="text-[11px] text-amber-800">Submit GCash evidence from GCash Verification; only reviewed proofs post a receipt.</p>}

      {isCreating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={(event) => { event.preventDefault(); setFormError(null); createMutation.mutate(); }} className="w-full max-w-lg space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Record payment</h3><p className="mt-1 text-xs text-slate-500">{manualAllocationEnabled ? 'Allocate only to the selected open invoices.' : 'Posted to the oldest open invoice first.'} Any unallocated amount remains as account credit.</p></div><button type="button" onClick={() => setIsCreating(false)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></div>
            {formError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</p>}
            {subscribersQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">Could not load service accounts. Verify subscriber-view permission.</p>}
            <label className="block text-xs font-medium text-slate-700">Service account<select value={serviceAccountId} onChange={(event) => { setServiceAccountId(event.target.value); setManualAllocationValues({}); }} required className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">Select an account</option>{(subscribersQuery.data?.data ?? []).map((subscriber) => <optgroup key={subscriber.id} label={`${subscriber.accountNumber} · ${subscriber.lastName}, ${subscriber.firstName}`}>{subscriber.serviceAccounts.map((service) => <option key={service.id} value={service.id}>{service.accountNumber} · {service.planName ?? 'Service'} · {service.status}</option>)}</optgroup>)}</select></label>
            {hasPermission(PERMISSIONS.PAYMENT_ALLOCATE_MANUAL) && <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={manualAllocationEnabled} onChange={(event) => { setManualAllocationEnabled(event.target.checked); setManualAllocationValues({}); }} className="h-4 w-4 accent-blue-700" /> Allocate to selected invoices</label>}
            {manualAllocationEnabled && <div className="max-h-52 overflow-y-auto rounded border border-slate-200">
              {invoicesQuery.isLoading ? <p className="p-4 text-center text-xs text-slate-500">Loading open invoices...</p> : invoicesQuery.isError ? <p role="alert" className="p-3 text-xs text-red-700">Could not load account invoices.</p> : invoicesQuery.data?.data.length ? invoicesQuery.data.data.map((invoice) => <label key={invoice.id} className="grid grid-cols-[1fr_8rem_8rem] items-center gap-3 border-b border-slate-100 px-3 py-2 text-[11px] last:border-b-0"><span><span className="font-mono font-semibold">{invoice.invoiceNumber}</span><span className="ml-2 text-slate-500">Due {new Date(`${invoice.dueDate}T00:00:00`).toLocaleDateString()}</span></span><span className="text-right font-mono tabular-nums">{Money.fromCentavos(invoice.balanceCentavos).format()}</span><input type="text" inputMode="decimal" aria-label={`Allocation for ${invoice.invoiceNumber} in PHP`} placeholder="0.00" value={manualAllocationValues[invoice.id] ?? ''} onChange={(event) => setManualAllocationValues((current) => ({ ...current, [invoice.id]: event.target.value }))} className="w-full rounded border border-slate-300 px-2 py-1.5 text-right font-mono" /></label>) : <p className="p-4 text-center text-xs text-slate-500">No open invoices for this account.</p>}
            </div>}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700">Amount (PHP)<input type="text" inputMode="decimal" value={amountPesos} onChange={(event) => setAmountPesos(event.target.value)} required placeholder="1250.00" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)} className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 text-xs"><option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CHECK">Check</option><option value="PAYMAYA">PayMaya</option><option value="OTHER">Other</option><option disabled>GCash · proof submission required</option></select></label>
              <label className="text-xs font-medium text-slate-700">Payment date<input type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Reference number<input value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} maxLength={100} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-mono text-xs" /></label>
              <label className="col-span-2 text-xs font-medium text-slate-700">Notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} rows={2} className="mt-1 w-full resize-y rounded border border-slate-300 px-3 py-2 text-xs" /></label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setIsCreating(false)} className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button><button type="submit" disabled={createMutation.isPending || !serviceAccountId} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{createMutation.isPending ? 'Posting...' : 'Post payment'}</button></div>
          </form>
        </div>
      )}

      {reversalPayment && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><form onSubmit={(event) => { event.preventDefault(); setReversalError(null); reverseMutation.mutate(); }} className="w-full max-w-md space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Reverse payment</h3><p className="mt-1 text-xs text-slate-500">Receipt {reversalPayment.orNumber} will remain visible and be marked void.</p></div><button type="button" onClick={() => setReversalPayment(null)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></div>
        {reversalError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{reversalError}</p>}
        <label className="block text-xs font-medium text-slate-700">Reason<input value={reversalReason} onChange={(event) => setReversalReason(event.target.value)} required minLength={3} maxLength={250} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setReversalPayment(null)} className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button><button type="submit" disabled={reverseMutation.isPending} className="rounded bg-red-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{reverseMutation.isPending ? 'Reversing...' : 'Confirm reversal'}</button></div>
      </form></div>}
    </section>
  );
}