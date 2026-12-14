import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface ServiceItem {
  id: string;
  accountNumber: string;
  status: 'PENDING_INSTALLATION' | 'ACTIVE' | 'SUSPENDED' | 'DISCONNECTED' | 'TERMINATED';
  planName: string | null;
  billingDueDay: number;
}

interface SubscriberItem {
  id: string;
  accountNumber: string;
  firstName: string;
  lastName: string;
  serviceAccounts: ServiceItem[];
}

interface SuspensionCandidate {
  serviceAccountId: string;
  accountNumber: string;
  subscriberNumber: string;
  subscriberName: string;
  planName: string;
  oldestUnpaidDueDate: string;
  delinquentInvoiceCount: number;
  outstandingCentavos: string;
}

interface ServiceOperationsViewProps {
  apiBaseUrl: string;
}

export function ServiceOperationsView({ apiBaseUrl }: ServiceOperationsViewProps) {
  const { token, user, hasPermission, hasRole } = useAuth();
  const queryClient = useQueryClient();
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [action, setAction] = useState<'suspend' | 'request_reconnect'>('suspend');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [technicianId, setTechnicianId] = useState('');
  const [completionTarget, setCompletionTarget] = useState<string | null>(null);
  const [completionNotes, setCompletionNotes] = useState('');

  const subscribersQuery = useQuery<{ success: boolean; data: SubscriberItem[] }>({
    queryKey: ['subscribers', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/subscribers?limit=100`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const candidatesQuery = useQuery<{ success: boolean; data: SuspensionCandidate[]; thresholdMonths: number; cutoffDate: string }>({
    queryKey: ['suspension-candidates', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/operations/suspension-candidates`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && hasPermission(PERMISSIONS.SERVICE_SUSPEND),
  });

  const requestsQuery = useQuery<{ success: boolean; data: Array<{ request: { id: string; serviceAccountId: string; status: 'REQUESTED' | 'ASSIGNED' | 'COMPLETED'; requestReason: string; qualifyingPaymentId: string; qualifyingReceiptNumber: string; assignedTechnicianId: string | null; completionNotes: string | null; requestedAt: string }; accountNumber: string; subscriberNumber: string; subscriberName: string; qualifyingReceiptNumber: string; technicianName: string | null }> }>({
    queryKey: ['reconnection-requests', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/operations/reconnection-requests`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && hasPermission(PERMISSIONS.SERVICE_RECONNECT),
  });
  const techniciansQuery = useQuery<{ success: boolean; data: Array<{ id: string; username: string; fullName: string }> }>({
    queryKey: ['reconnection-technicians', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/operations/technicians`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && (hasRole('SUPER_ADMIN') || hasRole('ADMINISTRATOR')),
  });

  const actionMutation = useMutation({
    mutationFn: async () => {
      if (!selectedService) throw new Error('Select a service account.');
      const endpoint = action === 'suspend' ? '/operations/suspend' : '/operations/reconnection-requests';
      const payload = action === 'suspend'
        ? { serviceAccountId: selectedService.id, reason: reason.trim(), notes: notes.trim() || undefined }
        : { serviceAccountId: selectedService.id, reason: reason.trim() };
      const response = await fetch(`${apiBaseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => {
      setSuccessMessage(action === 'suspend' ? `${selectedService?.accountNumber} suspended.` : `Reconnection request submitted for ${selectedService?.accountNumber}.`);
      setSelectedService(null);
      setReason('');
      setNotes('');
      setFormError(null);
      queryClient.invalidateQueries({ queryKey: ['subscribers', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['suspension-candidates', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['reconnection-requests', apiBaseUrl] });
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const assignMutation = useMutation({
    mutationFn: async (requestId: string) => {
      const response = await fetch(`${apiBaseUrl}/operations/reconnection-requests/${requestId}/assign`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ technicianId }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => { setMessage('Technician assigned.'); void queryClient.invalidateQueries({ queryKey: ['reconnection-requests', apiBaseUrl] }); },
    onError: (error: Error) => setMessage(error.message),
  });
  const [message, setMessage] = useState('');
  const completeMutation = useMutation({
    mutationFn: async () => {
      if (!completionTarget) throw new Error('Select an assigned reconnection request.');
      const response = await fetch(`${apiBaseUrl}/operations/reconnection-requests/${completionTarget}/complete`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ completionNotes: completionNotes.trim() }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => {
      setMessage('Reconnection completed and service restored.'); setCompletionTarget(null); setCompletionNotes('');
      void queryClient.invalidateQueries({ queryKey: ['reconnection-requests', apiBaseUrl] });
      void queryClient.invalidateQueries({ queryKey: ['subscribers', apiBaseUrl] });
    },
    onError: (error: Error) => setMessage(error.message),
  });

  const canAssignTechnician = hasRole('SUPER_ADMIN') || hasRole('ADMINISTRATOR');

  const rows = (subscribersQuery.data?.data ?? []).flatMap((subscriber) =>
    subscriber.serviceAccounts.map((service) => ({
      ...service,
      subscriberName: `${subscriber.lastName}, ${subscriber.firstName}`,
      subscriberNumber: subscriber.accountNumber,
    })),
  );
  const canSuspend = hasPermission(PERMISSIONS.SERVICE_SUSPEND);
  const canReconnect = hasPermission(PERMISSIONS.SERVICE_RECONNECT);

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div><h2 className="text-base font-bold text-slate-900">Service Operations</h2><p className="mt-1 text-xs text-slate-500">Audited suspension and reconnection actions</p></div>
        <button onClick={() => subscribersQuery.refetch()} title="Refresh service accounts" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>
      </header>

      {successMessage && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{successMessage}</p>}
      {message && <p role="status" className="border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">{message}</p>}
      {subscribersQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load service accounts. Check your subscriber-view permission and API connection.</p>}
      {canSuspend && <div className="overflow-hidden rounded border border-amber-200 bg-white">
        <div className="border-b border-amber-100 bg-amber-50 px-4 py-3"><h3 className="text-xs font-bold text-amber-950">Suspension review queue</h3><p className="mt-1 text-[11px] text-amber-800">Active accounts with unpaid invoices at least {candidatesQuery.data?.thresholdMonths ?? 2} months past due. Review each account before recording a suspension.</p></div>
        {candidatesQuery.isError ? <p role="alert" className="p-4 text-xs text-red-700">Could not calculate suspension candidates.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="border-b bg-slate-50 text-slate-600"><tr><th className="px-4 py-2">Subscriber / Service</th><th className="px-4 py-2">Oldest qualifying due date</th><th className="px-4 py-2 text-right">Delinquent invoices</th><th className="px-4 py-2 text-right">Open balance</th><th className="px-4 py-2 text-right">Review</th></tr></thead><tbody className="divide-y divide-slate-100">{candidatesQuery.isLoading ? <tr><td colSpan={5} className="p-4 text-center text-slate-400">Calculating candidates…</td></tr> : candidatesQuery.data?.data.length ? candidatesQuery.data.data.map((candidate) => <tr key={candidate.serviceAccountId}><td className="px-4 py-3"><span className="font-medium">{candidate.subscriberName}</span><span className="ml-2 font-mono text-slate-500">{candidate.subscriberNumber}</span><div className="mt-1 font-mono text-[11px] text-slate-600">{candidate.accountNumber} · {candidate.planName}</div></td><td className="px-4 py-3">{candidate.oldestUnpaidDueDate}</td><td className="px-4 py-3 text-right tabular-nums">{candidate.delinquentInvoiceCount}</td><td className="px-4 py-3 text-right font-mono">{Money.fromCentavos(BigInt(candidate.outstandingCentavos)).format()}</td><td className="px-4 py-3 text-right"><button onClick={() => { setAction('suspend'); setSelectedService({ id: candidate.serviceAccountId, accountNumber: candidate.accountNumber, status: 'ACTIVE', planName: candidate.planName, billingDueDay: 0 }); setFormError(null); }} className="rounded border border-amber-300 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-50">Review & suspend</button></td></tr>) : <tr><td colSpan={5} className="p-4 text-center text-slate-500">No accounts currently meet the suspension threshold.</td></tr>}</tbody></table></div>}
        <footer className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">Threshold cutoff: {candidatesQuery.data?.cutoffDate ?? '—'}. This list is advisory; suspension still requires an operator reason and confirmation.</footer>
      </div>}
      {canReconnect && <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3"><h3 className="text-xs font-bold text-slate-900">Reconnection workflow</h3><p className="mt-1 text-[11px] text-slate-500">Requests require a cleared account balance and a valid posted payment, then administrator assignment and technician completion.</p></div>
        {requestsQuery.isError ? <p role="alert" className="p-4 text-xs text-red-700">Could not load reconnection requests.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="border-b bg-slate-50 text-slate-600"><tr><th className="px-4 py-2">Subscriber / Service</th><th className="px-4 py-2">Qualifying receipt</th><th className="px-4 py-2">Request</th><th className="px-4 py-2">Technician / Status</th><th className="px-4 py-2 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{requestsQuery.isLoading ? <tr><td colSpan={5} className="p-4 text-center text-slate-400">Loading reconnection requests…</td></tr> : requestsQuery.data?.data.length ? requestsQuery.data.data.map((row) => <tr key={row.request.id}><td className="px-4 py-3"><span className="font-medium">{row.subscriberName}</span><span className="ml-2 font-mono text-slate-500">{row.subscriberNumber}</span><div className="mt-1 font-mono text-[11px]">{row.accountNumber}</div></td><td className="px-4 py-3 font-mono">{row.qualifyingReceiptNumber}</td><td className="px-4 py-3"><span>{row.request.requestReason}</span><div className="mt-1 text-[10px] text-slate-500">{new Date(row.request.requestedAt).toLocaleString()}</div>{row.request.completionNotes && <div className="mt-1 text-[10px] text-slate-600">Completion: {row.request.completionNotes}</div>}</td><td className="px-4 py-3"><span className={row.request.status === 'COMPLETED' ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>{row.request.status}</span>{row.technicianName && <div className="mt-1">{row.technicianName}</div>}</td><td className="px-4 py-3 text-right">{row.request.status === 'REQUESTED' && canAssignTechnician ? <div className="flex justify-end gap-1"><select aria-label={`Technician for ${row.accountNumber}`} value={technicianId} onChange={(event) => setTechnicianId(event.target.value)} className="max-w-36 rounded border border-slate-300 px-2 py-1">{!technicianId && <option value="">Choose tech</option>}{(techniciansQuery.data?.data ?? []).map((technician) => <option key={technician.id} value={technician.id}>{technician.fullName}</option>)}</select><button disabled={!technicianId || assignMutation.isPending} onClick={() => assignMutation.mutate(row.request.id)} className="rounded border border-blue-300 px-2 py-1 font-semibold text-blue-800 disabled:opacity-50">Assign</button></div> : row.request.status === 'ASSIGNED' && (row.request.assignedTechnicianId === user?.id || canAssignTechnician) ? <button onClick={() => { setCompletionTarget(row.request.id); setCompletionNotes(''); setMessage(''); }} className="rounded border border-emerald-300 px-2 py-1 font-semibold text-emerald-800">Complete</button> : <span className="text-slate-400">—</span>}</td></tr>) : <tr><td colSpan={5} className="p-4 text-center text-slate-500">No reconnection requests.</td></tr>}</tbody></table></div>}
        {techniciansQuery.isError && canAssignTechnician && <p role="alert" className="border-t border-red-100 p-3 text-[11px] text-red-700">Could not load active technicians.</p>}
      </div>}
      <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto"><table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Subscriber</th><th className="px-4 py-3">Account</th><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Due day</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {subscribersQuery.isLoading ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading service accounts...</td></tr> : rows.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No service accounts found.</td></tr> : rows.map((service) => <tr key={service.id} className="hover:bg-slate-50"><td className="px-4 py-3"><div className="font-medium text-slate-800">{service.subscriberName}</div><div className="font-mono text-[11px] text-slate-500">{service.subscriberNumber}</div></td><td className="px-4 py-3 font-mono text-slate-700">{service.accountNumber}</td><td className="px-4 py-3 text-slate-700">{service.planName ?? '—'}</td><td className="px-4 py-3"><span className={service.status === 'SUSPENDED' ? 'font-semibold text-amber-700' : service.status === 'ACTIVE' ? 'font-semibold text-emerald-700' : 'text-slate-600'}>{service.status.replaceAll('_', ' ')}</span></td><td className="px-4 py-3 text-right font-mono">{service.billingDueDay}</td><td className="px-4 py-3 text-right">{service.status === 'ACTIVE' && canSuspend ? <button onClick={() => { setAction('suspend'); setSelectedService(service); setFormError(null); }} className="rounded border border-amber-300 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-50">Suspend</button> : (service.status === 'SUSPENDED' || service.status === 'DISCONNECTED') && canReconnect ? <button onClick={() => { setAction('request_reconnect'); setSelectedService(service); setFormError(null); }} className="rounded border border-emerald-300 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50">Request reconnection</button> : <span className="text-slate-400">—</span>}</td></tr>)}
          </tbody>
        </table></div>
        <footer className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">Actions require server-side permission and a recorded reason.</footer>
      </div>

      {selectedService && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><form onSubmit={(event) => { event.preventDefault(); setFormError(null); actionMutation.mutate(); }} className="w-full max-w-md space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">{action === 'suspend' ? 'Suspend service' : 'Request reconnection'}</h3><p className="mt-1 text-xs text-slate-500">{selectedService.accountNumber} · {selectedService.planName ?? 'Service account'}</p></div><button type="button" onClick={() => setSelectedService(null)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></div>
        <div className="flex gap-2 border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><ShieldAlert className="h-4 w-4 shrink-0" /><span>{action === 'suspend' ? 'This action is recorded in the service and audit history. Confirm the reason before proceeding.' : 'A posted, non-reversed payment and zero outstanding balance are required. An administrator must assign a technician before service is restored.'}</span></div>
        {formError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</p>}
        <label className="block text-xs font-medium text-slate-700">Reason<input value={reason} onChange={(event) => setReason(event.target.value)} required minLength={3} maxLength={250} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
        {action === 'suspend' && <label className="block text-xs font-medium text-slate-700">Notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} rows={2} className="mt-1 w-full resize-y rounded border border-slate-300 px-3 py-2 text-xs" /></label>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setSelectedService(null)} className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button><button type="submit" disabled={actionMutation.isPending} className={`rounded px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 ${action === 'suspend' ? 'bg-amber-700 hover:bg-amber-800' : 'bg-emerald-700 hover:bg-emerald-800'}`}>{actionMutation.isPending ? 'Saving...' : action === 'suspend' ? 'Confirm suspension' : 'Submit request'}</button></div>
      </form></div>}
      {completionTarget && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><form onSubmit={(event) => { event.preventDefault(); completeMutation.mutate(); }} className="w-full max-w-md space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl"><h3 className="text-sm font-bold text-slate-900">Complete reconnection</h3><p className="text-xs text-slate-600">Confirm the field work and provide completion notes. The API will recheck account eligibility before restoring service.</p>{message && <p role="alert" className="text-xs text-red-700">{message}</p>}<label className="block text-xs font-medium text-slate-700">Completion notes<textarea value={completionNotes} onChange={(event) => setCompletionNotes(event.target.value)} required minLength={3} maxLength={500} rows={3} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label><div className="flex justify-end gap-2"><button type="button" onClick={() => setCompletionTarget(null)} className="rounded border border-slate-300 px-3 py-2 text-xs">Cancel</button><button type="submit" disabled={completeMutation.isPending} className="rounded bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{completeMutation.isPending ? 'Completing…' : 'Confirm completion'}</button></div></form></div>}
    </section>
  );
}
