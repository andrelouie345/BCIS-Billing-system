import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { Printer, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface ServiceItem {
  id: string;
  accountNumber: string;
  planName: string | null;
}

interface SubscriberItem {
  accountNumber: string;
  firstName: string;
  lastName: string;
  serviceAccounts: ServiceItem[];
}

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
}

interface BatchRow {
  batch: BatchItem;
  collectorName: string | null;
  collectorUsername: string | null;
}

interface RouteEntry {
  routePosition: number;
  serviceAccountNumber: string;
  subscriberName: string;
  subscriberNumber: string;
  planName: string;
  phone: string | null;
  invoiceNumber: string | null;
  balanceCentavos: string;
}

interface CollectionWorkflowViewProps {
  apiBaseUrl: string;
}

function pesosToCentavos(value: string): number {
  const centavos = Money.fromPesos(value || '0').centavos;
  if (centavos < 0n || centavos > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Enter a valid amount.');
  return Number(centavos);
}

export function CollectionWorkflowView({ apiBaseUrl }: CollectionWorkflowViewProps) {
  const { token, user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [collectionDate, setCollectionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [collectorId, setCollectorId] = useState(user?.id ?? '');
  const [expectedAmount, setExpectedAmount] = useState('');
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [batchAction, setBatchAction] = useState<{ batch: BatchItem; action: 'dispatch' | 'submit' | 'remit' | 'reconcile' | 'close' } | null>(null);
  const [actualAmount, setActualAmount] = useState('');
  const [closureReason, setClosureReason] = useState('');
  const [routeSheet, setRouteSheet] = useState<{ batch: BatchItem; route: RouteEntry[]; collectedCentavos: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [areaCode, setAreaCode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [assignmentUserId, setAssignmentUserId] = useState('');
  const [assignmentAreaId, setAssignmentAreaId] = useState('');

  const batchesQuery = useQuery<{ data: BatchRow[] }>({
    queryKey: ['collection-batches', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/collections/batches?page=1&limit=100`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const subscribersQuery = useQuery<{ data: SubscriberItem[] }>({
    queryKey: ['subscribers', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/subscribers?limit=100`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && createOpen,
  });

  const collectorsQuery = useQuery<{ data: Array<{ id: string; username: string; fullName: string }> }>({
    queryKey: ['collection-collectors', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/collections/collectors`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && createOpen,
  });

  const areaQuery = useQuery<{ data: Array<{ id: string; code: string; name: string }> }>({
    queryKey: ['collection-areas', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/collections/areas`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && hasPermission(PERMISSIONS.COLLECTION_VIEW),
  });

  const eligibleCollectorsQuery = useQuery<{ data: Array<{ id: string; username: string; fullName: string }> }>({
    queryKey: ['eligible-collectors', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/collections/eligible-collectors`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && hasPermission(PERMISSIONS.COLLECTION_MANAGE),
  });

  const assignmentsQuery = useQuery<{ data: Array<{ id: string; username: string; fullName: string; areaCode: string; areaName: string; isActive: boolean }> }>({
    queryKey: ['collector-area-assignments', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/collections/collector-assignments`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && hasPermission(PERMISSIONS.COLLECTION_MANAGE),
  });

  const adminMutation = useMutation({
    mutationFn: async ({ url, method, payload }: { url: string; method: 'POST' | 'DELETE'; payload?: unknown }) => {
      const response = await fetch(`${apiBaseUrl}${url}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => {
      setErrorMessage('Collection area assignments updated.');
      void queryClient.invalidateQueries({ queryKey: ['collection-areas', apiBaseUrl] });
      void queryClient.invalidateQueries({ queryKey: ['collector-area-assignments', apiBaseUrl] });
      void queryClient.invalidateQueries({ queryKey: ['collection-collectors', apiBaseUrl] });
    },
    onError: (error: Error) => setErrorMessage(error.message),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['collection-batches', apiBaseUrl] });

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!collectorId) throw new Error('Choose an active collector.');
      const response = await fetch(`${apiBaseUrl}/collections/batches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          collectorId,
          collectionDate,
          expectedCentavos: pesosToCentavos(expectedAmount),
          serviceAccountIds: selectedAccounts,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body.data as BatchItem;
    },
    onSuccess: (batch) => {
      setCreateOpen(false);
      setExpectedAmount('');
      setSelectedAccounts([]);
      setErrorMessage(`Batch ${batch.remittanceNumber} created.`);
      void refresh();
    },
    onError: (error: Error) => setErrorMessage(error.message),
  });

  const transitionMutation = useMutation({
    mutationFn: async () => {
      if (!batchAction) throw new Error('Select a batch action.');
      const body = batchAction.action === 'submit'
        ? { actualCentavos: pesosToCentavos(actualAmount) }
        : batchAction.action === 'close' && closureReason.trim()
          ? { reason: closureReason.trim() }
          : undefined;
      const response = await fetch(`${apiBaseUrl}/collections/batches/${batchAction.batch.id}/${batchAction.action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || `HTTP ${response.status}`);
      return result;
    },
    onSuccess: () => {
      setBatchAction(null);
      setActualAmount('');
      setClosureReason('');
      setErrorMessage(null);
      void refresh();
    },
    onError: (error: Error) => setErrorMessage(error.message),
  });

  const openRoute = async (batch: BatchItem) => {
    const response = await fetch(`${apiBaseUrl}/collections/batches/${batch.id}/route`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) {
      setErrorMessage(body.error?.message || `HTTP ${response.status}`);
      return;
    }
    setRouteSheet(body.data);
  };

  const canManage = hasPermission(PERMISSIONS.COLLECTION_MANAGE);
  const canReconcile = hasPermission(PERMISSIONS.COLLECTION_RECONCILE);
  const canClose = hasPermission(PERMISSIONS.COLLECTION_CLOSE);
  const subscribers = subscribersQuery.data?.data ?? [];
  const batches = batchesQuery.data?.data ?? [];

  const availableAction = (batch: BatchItem) => {
    if (batch.status === 'OPEN' && canManage) return 'dispatch' as const;
    if (batch.status === 'IN_PROGRESS' && canReconcile) return 'submit' as const;
    if (batch.status === 'SUBMITTED' && canReconcile) return 'remit' as const;
    if (batch.status === 'REMITTED' && canReconcile) return 'reconcile' as const;
    if (batch.status === 'RECONCILED' && canClose) return 'close' as const;
    return null;
  };

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div><h2 className="text-base font-bold text-slate-900">Field Collections</h2><p className="mt-1 text-xs text-slate-500">Route dispatch, collector remittance, variance and closure</p></div>
        <div className="flex gap-2"><button onClick={() => void batchesQuery.refetch()} title="Refresh batches" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>{canManage && <button onClick={() => { setErrorMessage(null); setCreateOpen(true); }} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white">Create batch</button>}</div>
      </header>

      {errorMessage && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">{errorMessage}</p>}
      {batchesQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load collection batches.</p>}

      {canManage && <section className="space-y-3 rounded border border-slate-200 bg-white p-4">
        <div><h3 className="text-sm font-bold text-slate-900">Collection areas and collectors</h3><p className="mt-1 text-xs text-slate-500">Create route areas and assign active staff before dispatch.</p></div>
        <div className="grid gap-3 md:grid-cols-2">
          <form onSubmit={(event) => { event.preventDefault(); adminMutation.mutate({ url: '/collections/areas', method: 'POST', payload: { code: areaCode, name: areaName } }); setAreaCode(''); setAreaName(''); }} className="flex flex-wrap items-end gap-2">
            <label className="min-w-24 flex-1 text-[11px] font-medium">Area code<input value={areaCode} onChange={(event) => setAreaCode(event.target.value)} required minLength={2} maxLength={20} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
            <label className="min-w-36 flex-1 text-[11px] font-medium">Area name<input value={areaName} onChange={(event) => setAreaName(event.target.value)} required minLength={2} maxLength={150} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" /></label>
            <button type="submit" disabled={adminMutation.isPending} className="rounded bg-slate-700 px-3 py-2 text-[11px] font-semibold text-white">Add area</button>
          </form>
          <form onSubmit={(event) => { event.preventDefault(); adminMutation.mutate({ url: '/collections/collector-assignments', method: 'POST', payload: { userId: assignmentUserId, collectionAreaId: assignmentAreaId } }); }} className="flex flex-wrap items-end gap-2">
            <label className="min-w-36 flex-1 text-[11px] font-medium">Collector<select value={assignmentUserId} onChange={(event) => setAssignmentUserId(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5">{eligibleCollectorsQuery.data?.data.map((collector) => <option key={collector.id} value={collector.id}>{collector.fullName} · {collector.username}</option>)}</select></label>
            <label className="min-w-36 flex-1 text-[11px] font-medium">Area<select value={assignmentAreaId} onChange={(event) => setAssignmentAreaId(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5">{areaQuery.data?.data.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select></label>
            <button type="submit" disabled={adminMutation.isPending || !eligibleCollectorsQuery.data?.data.length || !areaQuery.data?.data.length} className="rounded bg-blue-700 px-3 py-2 text-[11px] font-semibold text-white">Assign</button>
          </form>
        </div>
        <div className="flex flex-wrap gap-2">{assignmentsQuery.data?.data.map((assignment) => <span key={assignment.id} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px]">{assignment.fullName} → {assignment.areaName}{assignment.isActive && <button onClick={() => adminMutation.mutate({ url: `/collections/collector-assignments/${assignment.id}`, method: 'DELETE' })} className="font-semibold text-red-700">Remove</button>}</span>)}</div>
      </section>}

      <div className="overflow-x-auto rounded border border-slate-200 bg-white"><table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Batch</th><th className="px-4 py-3">Collector</th><th className="px-4 py-3">Collection date</th><th className="px-4 py-3 text-right">Expected</th><th className="px-4 py-3 text-right">Actual</th><th className="px-4 py-3 text-right">Short</th><th className="px-4 py-3 text-right">Over</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {batchesQuery.isLoading ? <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">Loading batches...</td></tr> : batches.length === 0 ? <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">No collection batches.</td></tr> : batches.map(({ batch, collectorName, collectorUsername }) => {
            const action = availableAction(batch);
            return <tr key={batch.id} className="hover:bg-slate-50"><td className="px-4 py-3 font-mono font-semibold">{batch.remittanceNumber}</td><td className="px-4 py-3">{collectorName ?? collectorUsername ?? batch.collectorId}</td><td className="px-4 py-3">{new Date(`${batch.collectionDate}T00:00:00`).toLocaleDateString()}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(batch.expectedCentavos).format()}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{batch.actualCentavos === null ? '—' : Money.fromCentavos(batch.actualCentavos).format()}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(batch.shortCentavos ?? 0).format()}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(batch.overCentavos ?? 0).format()}</td><td className="px-4 py-3 font-semibold">{batch.status}</td><td className="px-4 py-3 text-right"><div className="flex justify-end gap-1"><button onClick={() => void openRoute(batch)} className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold">Route</button>{action && <button onClick={() => { setBatchAction({ batch, action }); setErrorMessage(null); }} className="rounded border border-blue-300 px-2 py-1 text-[10px] font-semibold text-blue-800">{action === 'dispatch' ? 'Dispatch' : action === 'submit' ? 'Submit' : action === 'remit' ? 'Remit' : action === 'reconcile' ? 'Reconcile' : 'Close'}</button>}</div></td></tr>;
          })}
        </tbody>
      </table></div>

      {createOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><form onSubmit={(event) => { event.preventDefault(); setErrorMessage(null); createMutation.mutate(); }} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Create collection batch</h3><p className="mt-1 text-xs text-slate-500">Assign service accounts for the collector's route.</p></div><button type="button" onClick={() => setCreateOpen(false)} aria-label="Close" className="px-2 text-lg">×</button></div>
        <label className="block text-xs font-medium">Collector<select value={collectorId} onChange={(event) => setCollectorId(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2">{collectorsQuery.data?.data.map((collector) => <option key={collector.id} value={collector.id}>{collector.fullName} · {collector.username}</option>)}</select></label>
        <label className="block text-xs font-medium">Collection date<input type="date" value={collectionDate} onChange={(event) => setCollectionDate(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2" /></label>
        <label className="block text-xs font-medium">Expected route cash (PHP)<input value={expectedAmount} onChange={(event) => setExpectedAmount(event.target.value)} inputMode="decimal" required placeholder="0.00" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono" /></label>
        <fieldset className="max-h-56 space-y-1 overflow-y-auto rounded border border-slate-200 p-3"><legend className="px-1 text-xs font-semibold">Assigned accounts</legend>{subscribers.flatMap((subscriber) => subscriber.serviceAccounts.map((service) => ({ subscriber, service }))).map(({ subscriber, service }) => <label key={service.id} className="flex items-center gap-2 py-1 text-[11px]"><input type="checkbox" checked={selectedAccounts.includes(service.id)} onChange={(event) => setSelectedAccounts((current) => event.target.checked ? [...current, service.id] : current.filter((id) => id !== service.id))} className="accent-blue-700" />{subscriber.accountNumber} · {subscriber.lastName}, {subscriber.firstName} · {service.accountNumber} · {service.planName}</label>)}</fieldset>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setCreateOpen(false)} className="rounded border border-slate-300 px-3 py-2 text-xs">Cancel</button><button type="submit" disabled={createMutation.isPending || collectorsQuery.isLoading || !collectorId} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white">Create OPEN batch</button></div>
      </form></div>}

      {batchAction && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><form onSubmit={(event) => { event.preventDefault(); setErrorMessage(null); transitionMutation.mutate(); }} className="w-full max-w-md space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl"><div><h3 className="text-sm font-bold text-slate-900">{batchAction.action === 'submit' ? 'Submit actual remittance' : `${batchAction.action[0]?.toUpperCase()}${batchAction.action.slice(1)} batch`}</h3><p className="mt-1 text-xs text-slate-500">{batchAction.batch.remittanceNumber} · {batchAction.batch.status}</p></div>{batchAction.action === 'submit' && <label className="block text-xs font-medium">Actual received (PHP)<input value={actualAmount} onChange={(event) => setActualAmount(event.target.value)} inputMode="decimal" required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono" /></label>}{batchAction.action === 'close' && <label className="block text-xs font-medium">Reason for closing<input value={closureReason} onChange={(event) => setClosureReason(event.target.value)} maxLength={250} className="mt-1 w-full rounded border border-slate-300 px-3 py-2" /></label>}<div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setBatchAction(null)} className="rounded border border-slate-300 px-3 py-2 text-xs">Cancel</button><button type="submit" disabled={transitionMutation.isPending} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white">Confirm</button></div></form></div>}

      {routeSheet && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><div className="route-sheet-print max-h-[85vh] w-full max-w-4xl overflow-hidden rounded border border-slate-200 bg-white"><header className="flex items-center justify-between border-b p-4"><div><h3 className="text-sm font-bold">Route sheet · {routeSheet.batch.remittanceNumber}</h3><p className="text-xs text-slate-500">{routeSheet.route.length} assigned accounts</p></div><div className="flex gap-2"><button onClick={() => { if (window.bcisApi) void window.bcisApi.print(); }} title="Print route sheet" className="rounded border border-slate-300 p-2"><Printer className="h-4 w-4" /></button><button onClick={() => setRouteSheet(null)} aria-label="Close" className="px-2 text-lg">×</button></div></header><div className="overflow-auto"><table className="w-full text-left text-xs"><thead className="bg-slate-50"><tr><th className="p-3">#</th><th className="p-3">Subscriber</th><th className="p-3">Service</th><th className="p-3">Phone</th><th className="p-3">Oldest invoice</th><th className="p-3 text-right">Balance</th></tr></thead><tbody className="divide-y">{routeSheet.route.map((entry) => <tr key={entry.serviceAccountNumber}><td className="p-3">{entry.routePosition}</td><td className="p-3">{entry.subscriberName}<div className="font-mono text-[10px] text-slate-500">{entry.subscriberNumber}</div></td><td className="p-3">{entry.planName}<div className="font-mono text-[10px]">{entry.serviceAccountNumber}</div></td><td className="p-3">{entry.phone ?? '—'}</td><td className="p-3 font-mono">{entry.invoiceNumber ?? '—'}</td><td className="p-3 text-right font-mono">{Money.fromCentavos(entry.balanceCentavos).format()}</td></tr>)}</tbody></table></div><footer className="border-t p-3 text-xs">Posted receipts: {Money.fromCentavos(routeSheet.collectedCentavos).format()}</footer></div></div>}
    </section>
  );
}
