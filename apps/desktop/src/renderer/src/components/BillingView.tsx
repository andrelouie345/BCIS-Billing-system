import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  dueDate: string;
  totalAmountCentavos: number;
  paidAmountCentavos: number;
  balanceCentavos: number;
  status: string;
  postedAt: string;
  serviceAccountId: string;
  serviceAccountNumber: string;
  subscriberNumber: string;
  subscriberFirstName: string;
  subscriberLastName: string;
}

interface BillingViewProps {
  apiBaseUrl: string;
}

const pageSize = 25;

export function BillingView({ apiBaseUrl }: BillingViewProps) {
  const { token, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [isGenerating, setIsGenerating] = useState(false);
  const [billingPeriod, setBillingPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [dueDay, setDueDay] = useState('15');
  const [includeSuspended, setIncludeSuspended] = useState(false);
  const [generationMessage, setGenerationMessage] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);

  const invoicesQuery = useQuery<{ success: boolean; data: InvoiceItem[]; pagination: { page: number; limit: number } }>({
    queryKey: ['invoices', apiBaseUrl, page],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/billing/invoices?page=${page}&limit=${pageSize}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(`${apiBaseUrl}/billing/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ billingPeriod, dueDay: Number(dueDay), includeSuspended }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body as { data: { period: string; count: number } };
    },
    onSuccess: (result) => {
      setGenerationMessage(`${result.data.count} invoice${result.data.count === 1 ? '' : 's'} generated for ${result.data.period}.`);
      setGenerationError(null);
      setIsGenerating(false);
      setPage(1);
      queryClient.invalidateQueries({ queryKey: ['invoices', apiBaseUrl] });
    },
    onError: (error: Error) => {
      setGenerationError(error.message);
      setGenerationMessage(null);
    },
  });

  const invoicesList = invoicesQuery.data?.data ?? [];
  const canGenerate = hasPermission(PERMISSIONS.BILLING_GENERATE);

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Billing &amp; Invoices</h2>
          <p className="mt-1 text-xs text-slate-500">Posted invoices, balances, and monthly billing runs</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => invoicesQuery.refetch()} title="Refresh invoices" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>
          {canGenerate && <button onClick={() => { setGenerationError(null); setIsGenerating(true); }} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800">Generate billing</button>}
        </div>
      </header>

      {generationMessage && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{generationMessage}</p>}
      {invoicesQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load invoices. Check your invoice-view permission and API connection.</p>}

      <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">Subscriber / Service</th><th className="px-4 py-3">Due date</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3 text-right">Paid</th><th className="px-4 py-3 text-right">Balance</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {invoicesQuery.isLoading ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading invoices...</td></tr> : invoicesList.length === 0 ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No invoices found.</td></tr> : invoicesList.map((invoice) => (
                <tr key={invoice.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3"><div className="font-mono font-semibold text-slate-900">{invoice.invoiceNumber}</div><div className="mt-0.5 text-[11px] text-slate-500">Posted {new Date(invoice.postedAt).toLocaleDateString()}</div></td>
                  <td className="px-4 py-3"><div className="font-medium text-slate-800">{invoice.subscriberLastName}, {invoice.subscriberFirstName}</div><div className="mt-0.5 font-mono text-[11px] text-slate-500">{invoice.subscriberNumber} · {invoice.serviceAccountNumber}</div></td>
                  <td className="px-4 py-3 text-slate-700">{new Date(`${invoice.dueDate}T00:00:00`).toLocaleDateString()}</td>
                  <td className="px-4 py-3"><span className={invoice.status === 'PAID' ? 'font-semibold text-emerald-700' : invoice.balanceCentavos > 0 ? 'font-semibold text-amber-700' : 'text-slate-600'}>{invoice.status}</span></td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(invoice.totalAmountCentavos).format()}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(invoice.paidAmountCentavos).format()}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{Money.fromCentavos(invoice.balanceCentavos).format()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2">
          <span className="text-[11px] text-slate-500">Page {page} · {invoicesList.length} shown</span>
          <div className="flex gap-1"><button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} aria-label="Previous page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button disabled={invoicesList.length < pageSize} onClick={() => setPage((current) => current + 1)} aria-label="Next page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div>
        </footer>
      </div>

      {isGenerating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={(event) => { event.preventDefault(); setGenerationError(null); generateMutation.mutate(); }} className="w-full max-w-md space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Generate monthly invoices</h3><p className="mt-1 text-xs text-slate-500">Existing invoices for the period are skipped.</p></div><button type="button" onClick={() => setIsGenerating(false)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></div>
            {generationError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{generationError}</p>}
            <label className="block text-xs font-medium text-slate-700">Billing period<input type="month" value={billingPeriod} onChange={(event) => setBillingPeriod(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs font-medium text-slate-700">Due day<input type="number" min="1" max="31" value={dueDay} onChange={(event) => setDueDay(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="flex items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-700"><input type="checkbox" checked={includeSuspended} onChange={(event) => setIncludeSuspended(event.target.checked)} className="h-4 w-4 accent-blue-700" /> Include suspended accounts</label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setIsGenerating(false)} className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button><button type="submit" disabled={generateMutation.isPending} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{generateMutation.isPending ? 'Generating...' : 'Generate invoices'}</button></div>
          </form>
        </div>
      )}
    </section>
  );
}