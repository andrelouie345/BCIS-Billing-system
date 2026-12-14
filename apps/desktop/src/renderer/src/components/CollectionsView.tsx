import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface BatchItem {
  id: string;
  remittanceNumber: string;
  collectorId: string;
  collectionDate: string;
  expectedCentavos: number;
  actualCentavos: number | null;
  shortCentavos: number | null;
  overCentavos: number | null;
  status: string;
  notes: string | null;
}

interface BatchRow {
  batch: BatchItem;
  collectorName: string | null;
  collectorUsername: string | null;
}

interface CollectionsViewProps {
  apiBaseUrl: string;
}

const pageSize = 25;

function pesosToCentavos(value: string): number {
  const amount = Money.fromPesos(value).centavos;
  if (amount < 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Enter a valid non-negative amount.');
  }
  return Number(amount);
}

export function CollectionsView({ apiBaseUrl }: CollectionsViewProps) {
  const { token, user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [isCreating, setIsCreating] = useState(false);
  const [collectionDate, setCollectionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expectedAmount, setExpectedAmount] = useState('');
  const [actualAmount, setActualAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [createdMessage, setCreatedMessage] = useState<string | null>(null);

  const batchesQuery = useQuery<{ success: boolean; data: BatchRow[] }>({
    queryKey: ['collection-batches', apiBaseUrl, page],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/collections/batches?page=${page}&limit=${pageSize}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error('No signed-in collector is available.');
      const response = await fetch(`${apiBaseUrl}/collections/batches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          collectorId: user.id,
          collectionDate,
          expectedCentavos: pesosToCentavos(expectedAmount),
          actualCentavos: pesosToCentavos(actualAmount),
          notes: notes.trim() || undefined,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body as { data: BatchItem };
    },
    onSuccess: (result) => {
      setCreatedMessage(`Batch ${result.data.remittanceNumber} recorded as ${result.data.status}.`);
      setIsCreating(false);
      setExpectedAmount('');
      setActualAmount('');
      setNotes('');
      setFormError(null);
      setPage(1);
      queryClient.invalidateQueries({ queryKey: ['collection-batches', apiBaseUrl] });
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const batches = batchesQuery.data?.data ?? [];
  const canManage = hasPermission(PERMISSIONS.COLLECTION_MANAGE);

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Field Collections</h2>
          <p className="mt-1 text-xs text-slate-500">Collection remittances and recorded cash variances</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => batchesQuery.refetch()} title="Refresh batches" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>
          {canManage && <button onClick={() => { setFormError(null); setCreatedMessage(null); setIsCreating(true); }} className="inline-flex items-center gap-2 rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"><Plus className="h-4 w-4" /> Record remittance</button>}
        </div>
      </header>

      {createdMessage && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{createdMessage}</p>}
      {batchesQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load collections. Check your collection-view permission and API connection.</p>}

      <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Batch</th><th className="px-4 py-3">Collector</th><th className="px-4 py-3">Date</th><th className="px-4 py-3 text-right">Expected</th><th className="px-4 py-3 text-right">Actual</th><th className="px-4 py-3 text-right">Short</th><th className="px-4 py-3 text-right">Over</th><th className="px-4 py-3">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {batchesQuery.isLoading ? <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Loading collection records...</td></tr> : batches.length === 0 ? <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No collection records found.</td></tr> : batches.map(({ batch, collectorName, collectorUsername }) => (
                <tr key={batch.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">{batch.remittanceNumber}</td>
                  <td className="px-4 py-3 text-slate-700">{collectorName ?? collectorUsername ?? batch.collectorId}</td>
                  <td className="px-4 py-3 text-slate-600">{new Date(`${batch.collectionDate}T00:00:00`).toLocaleDateString()}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(batch.expectedCentavos).format()}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{batch.actualCentavos === null ? '—' : Money.fromCentavos(batch.actualCentavos).format()}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(batch.shortCentavos ?? 0).format()}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(batch.overCentavos ?? 0).format()}</td>
                  <td className="px-4 py-3"><span className={batch.status === 'DISCREPANCY' ? 'font-semibold text-red-700' : batch.status === 'VERIFIED' ? 'font-semibold text-emerald-700' : 'text-slate-600'}>{batch.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2"><span className="text-[11px] text-slate-500">Page {page} · {batches.length} shown</span><div className="flex gap-1"><button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} aria-label="Previous page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button disabled={batches.length < pageSize} onClick={() => setPage((current) => current + 1)} aria-label="Next page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></footer>
      </div>

      {isCreating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={(event) => { event.preventDefault(); setFormError(null); createMutation.mutate(); }} className="w-full max-w-md space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Record remittance</h3><p className="mt-1 text-xs text-slate-500">The difference is recorded as a shortage or overage.</p></div><button type="button" onClick={() => setIsCreating(false)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></div>
            {formError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</p>}
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">Collector: <span className="font-semibold">{user?.fullName ?? 'Signed-in user'}</span></div>
            <label className="block text-xs font-medium text-slate-700">Collection date<input type="date" value={collectionDate} onChange={(event) => setCollectionDate(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
            <div className="grid grid-cols-2 gap-3"><label className="text-xs font-medium text-slate-700">Expected (PHP)<input type="text" inputMode="decimal" value={expectedAmount} onChange={(event) => setExpectedAmount(event.target.value)} required placeholder="0.00" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono text-xs" /></label><label className="text-xs font-medium text-slate-700">Actual (PHP)<input type="text" inputMode="decimal" value={actualAmount} onChange={(event) => setActualAmount(event.target.value)} required placeholder="0.00" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono text-xs" /></label></div>
            <label className="block text-xs font-medium text-slate-700">Notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} rows={2} className="mt-1 w-full resize-y rounded border border-slate-300 px-3 py-2 text-xs" /></label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setIsCreating(false)} className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button><button type="submit" disabled={createMutation.isPending || !user?.id} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{createMutation.isPending ? 'Recording...' : 'Record batch'}</button></div>
          </form>
        </div>
      )}
    </section>
  );
}