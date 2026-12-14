import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface ProofItem {
  id: string;
  serviceAccountId: string;
  amountCentavos: number;
  referenceNumber: string;
  contentType: string;
  status: 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED';
  submittedBy: string;
  submittedAt: string;
  serviceAccountNumber: string;
  subscriberNumber: string;
  subscriberFirstName: string;
  subscriberLastName: string;
}

interface GcashVerificationViewProps {
  apiBaseUrl: string;
}

export function GcashVerificationView({ apiBaseUrl }: GcashVerificationViewProps) {
  const { token, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [selectedProof, setSelectedProof] = useState<ProofItem | null>(null);
  const [evidenceUrl, setEvidenceUrl] = useState<string | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [submissionOpen, setSubmissionOpen] = useState(false);
  const [serviceAccountId, setServiceAccountId] = useState('');
  const [amountPesos, setAmountPesos] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);

  const accountsQuery = useQuery<{ data: Array<{ id: string; accountNumber: string; firstName: string; lastName: string; serviceAccounts: Array<{ id: string; accountNumber: string; planName: string | null }> }> }>({
    queryKey: ['subscribers', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/subscribers?limit=100`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token && submissionOpen,
  });

  const proofsQuery = useQuery<{ success: boolean; data: ProofItem[] }>({
    queryKey: ['gcash-proofs', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/payments/gcash/proofs?status=PENDING_VERIFICATION`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ proofId, decision, reason }: { proofId: string; decision: 'verify' | 'reject'; reason?: string }) => {
      const response = await fetch(`${apiBaseUrl}/payments/gcash/proofs/${proofId}/${decision}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        ...(reason ? { body: JSON.stringify({ reason }) } : {}),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: (_result, variables) => {
      setSelectedProof(null);
      setEvidenceUrl(null);
      setReviewReason('');
      setReviewError(null);
      queryClient.invalidateQueries({ queryKey: ['gcash-proofs', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['payments', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['invoices', apiBaseUrl] });
      queryClient.invalidateQueries({ queryKey: ['subscribers', apiBaseUrl] });
      if (variables.decision === 'verify') queryClient.invalidateQueries({ queryKey: ['receivables-report', apiBaseUrl] });
    },
    onError: (error: Error) => setReviewError(error.message),
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!proofFile) throw new Error('Select a proof file.');
      const form = new FormData();
      form.set('serviceAccountId', serviceAccountId);
      form.set('amountCentavos', String(Money.fromPesos(amountPesos).centavos));
      form.set('referenceNumber', referenceNumber.trim());
      form.set('proof', proofFile);
      const response = await fetch(`${apiBaseUrl}/payments/gcash/proofs`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => {
      setSubmissionOpen(false);
      setServiceAccountId('');
      setAmountPesos('');
      setReferenceNumber('');
      setProofFile(null);
      setReviewError(null);
      queryClient.invalidateQueries({ queryKey: ['gcash-proofs', apiBaseUrl] });
    },
    onError: (error: Error) => setReviewError(error.message),
  });

  useEffect(() => () => {
    if (evidenceUrl) URL.revokeObjectURL(evidenceUrl);
  }, [evidenceUrl]);

  const openReview = async (proof: ProofItem) => {
    setSelectedProof(proof);
    setEvidenceUrl(null);
    setReviewError(null);
    setEvidenceLoading(true);
    try {
      const response = await fetch(`${apiBaseUrl}/payments/gcash/proofs/${proof.id}/evidence`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('Could not load proof evidence.');
      setEvidenceUrl(URL.createObjectURL(await response.blob()));
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Could not load proof evidence.');
    } finally {
      setEvidenceLoading(false);
    }
  };

  const proofs = proofsQuery.data?.data ?? [];

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div><h2 className="text-base font-bold text-slate-900">GCash Verification</h2><p className="mt-1 text-xs text-slate-500">Review evidence before any GCash amount is posted</p></div>
        <div className="flex items-center gap-2"><button onClick={() => proofsQuery.refetch()} title="Refresh proof queue" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>{hasPermission(PERMISSIONS.PAYMENT_CREATE) && <button onClick={() => { setReviewError(null); setSubmissionOpen(true); }} className="inline-flex items-center gap-2 rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-4 w-4" /> Submit proof</button>}</div>
      </header>

      {proofsQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load proof queue. Check your payment-verification permission.</p>}
      <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto"><table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Submitted</th><th className="px-4 py-3">Subscriber / Service</th><th className="px-4 py-3">Reference</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3">Submitted by</th><th className="px-4 py-3 text-right">Review</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {proofsQuery.isLoading ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading proof queue...</td></tr> : proofs.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No GCash proofs are awaiting review.</td></tr> : proofs.map((proof) => <tr key={proof.id} className="hover:bg-slate-50"><td className="px-4 py-3 text-slate-600">{new Date(proof.submittedAt).toLocaleString()}</td><td className="px-4 py-3"><div className="font-medium text-slate-800">{proof.subscriberLastName}, {proof.subscriberFirstName}</div><div className="font-mono text-[11px] text-slate-500">{proof.subscriberNumber} · {proof.serviceAccountNumber}</div></td><td className="px-4 py-3 font-mono text-slate-700">{proof.referenceNumber}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(proof.amountCentavos).format()}</td><td className="px-4 py-3 text-slate-600">{proof.submittedBy}</td><td className="px-4 py-3 text-right"><button onClick={() => void openReview(proof)} className="rounded border border-blue-300 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-50">Review evidence</button></td></tr>)}
          </tbody>
        </table></div>
      </div>

      {selectedProof && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded border border-slate-200 bg-white shadow-xl">
        <header className="flex items-start justify-between border-b border-slate-200 p-4"><div><h3 className="text-sm font-bold text-slate-900">Review GCash evidence</h3><p className="mt-1 text-xs text-slate-600">{selectedProof.referenceNumber} · {Money.fromCentavos(selectedProof.amountCentavos).format()} · {selectedProof.subscriberNumber}</p></div><button onClick={() => setSelectedProof(null)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></header>
        {reviewError && <p role="alert" className="mx-4 mt-3 border border-red-200 bg-red-50 p-2 text-xs text-red-700">{reviewError}</p>}
        <div className="min-h-48 flex-1 overflow-auto bg-slate-100 p-3">{evidenceLoading ? <p className="p-8 text-center text-xs text-slate-500">Loading evidence...</p> : evidenceUrl && selectedProof.contentType === 'application/pdf' ? <iframe title="GCash payment proof" src={evidenceUrl} className="h-[55vh] w-full bg-white" /> : evidenceUrl ? <img src={evidenceUrl} alt="Submitted GCash payment proof" className="mx-auto max-h-[55vh] max-w-full object-contain" /> : <p className="p-8 text-center text-xs text-slate-500">Evidence could not be displayed.</p>}</div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-4"><label className="min-w-64 flex-1 text-xs font-medium text-slate-700">Rejection reason, if rejecting<input value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} maxLength={250} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label><div className="flex gap-2"><button onClick={() => reviewMutation.mutate({ proofId: selectedProof.id, decision: 'reject', reason: reviewReason })} disabled={reviewMutation.isPending || reviewReason.trim().length < 3} className="rounded border border-red-300 px-3 py-2 text-xs font-semibold text-red-800 disabled:opacity-40">Reject</button><button onClick={() => reviewMutation.mutate({ proofId: selectedProof.id, decision: 'verify' })} disabled={reviewMutation.isPending || evidenceLoading || !evidenceUrl} className="rounded bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">{reviewMutation.isPending ? 'Saving...' : 'Verify and post'}</button></div></footer>
      </div></div>}

      {submissionOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><form onSubmit={(event) => { event.preventDefault(); setReviewError(null); submitMutation.mutate(); }} className="w-full max-w-lg space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Submit GCash proof</h3><p className="mt-1 text-xs text-slate-500">This records evidence only. The payment posts after verification.</p></div><button type="button" onClick={() => setSubmissionOpen(false)} aria-label="Close" className="px-2 text-lg">×</button></div>
        {reviewError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{reviewError}</p>}
        <label className="block text-xs font-medium text-slate-700">Service account<select value={serviceAccountId} onChange={(event) => setServiceAccountId(event.target.value)} required className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">Select an account</option>{(accountsQuery.data?.data ?? []).map((subscriber) => <optgroup key={subscriber.id} label={`${subscriber.accountNumber} · ${subscriber.lastName}, ${subscriber.firstName}`}>{subscriber.serviceAccounts.map((service) => <option key={service.id} value={service.id}>{service.accountNumber} · {service.planName}</option>)}</optgroup>)}</select></label>
        <div className="grid grid-cols-2 gap-3"><label className="text-xs font-medium text-slate-700">Amount (PHP)<input value={amountPesos} onChange={(event) => setAmountPesos(event.target.value)} inputMode="decimal" required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono text-xs" /></label><label className="text-xs font-medium text-slate-700">GCash reference<input value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} maxLength={100} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-mono text-xs" /></label></div>
        <label className="block text-xs font-medium text-slate-700">Evidence file<input type="file" accept="image/png,image/jpeg,application/pdf" onChange={(event) => setProofFile(event.target.files?.[0] ?? null)} required className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1" /><span className="mt-1 block text-[11px] text-slate-500">PNG, JPEG, or PDF · 8 MiB maximum</span></label>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setSubmissionOpen(false)} className="rounded border border-slate-300 px-3 py-2 text-xs">Cancel</button><button type="submit" disabled={submitMutation.isPending || !serviceAccountId || !proofFile} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{submitMutation.isPending ? 'Submitting...' : 'Submit for review'}</button></div>
      </form></div>}
    </section>
  );
}