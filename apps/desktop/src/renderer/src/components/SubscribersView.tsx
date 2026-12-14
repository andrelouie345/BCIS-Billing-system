import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface PlanOption {
  id: string;
  code: string;
  name: string;
  serviceType: 'INTERNET' | 'CABLE' | 'COMBO';
  installationFeeCentavos: number;
  isActive: boolean;
}

interface SubscriberService {
  id: string;
  accountNumber: string;
  status: string;
  billingDueDay: number;
  billingStartDate: string;
  planCode: string | null;
  planName: string | null;
}

interface SubscriberItem {
  id: string;
  accountNumber: string;
  firstName: string;
  lastName: string;
  primaryPhone: string | null;
  municipality: string;
  status: string;
  serviceAccounts: SubscriberService[];
}

interface SubscribersViewProps {
  apiBaseUrl: string;
}

export function SubscribersView({ apiBaseUrl }: SubscribersViewProps) {
  const { token, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [isCreating, setIsCreating] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [street, setStreet] = useState('');
  const [barangay, setBarangay] = useState('');
  const [municipality, setMunicipality] = useState('Malaybalay City');
  const [planCode, setPlanCode] = useState('');
  const [billingStartDate, setBillingStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDay, setDueDay] = useState('15');
  const [formError, setFormError] = useState<string | null>(null);

  const plansQuery = useQuery<{ success: boolean; data: PlanOption[] }>({
    queryKey: ['plans', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/plans`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const subscribersQuery = useQuery<{ success: boolean; data: SubscriberItem[] }>({
    queryKey: ['subscribers', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/subscribers?limit=100`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const activePlans = (plansQuery.data?.data ?? []).filter((plan) => plan.isActive);
  const selectedPlan = activePlans.find((plan) => plan.code === planCode);

  const createMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(`${apiBaseUrl}/subscribers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          primaryPhone: phone.trim() || undefined,
          street: street.trim() || undefined,
          barangay: barangay.trim() || undefined,
          municipality: municipality.trim() || undefined,
          status: 'ACTIVE',
          serviceAccounts: planCode ? [{
            planCode,
            billingDueDay: Number(dueDay),
            billingStartDate,
            serviceStreet: street.trim() || undefined,
            serviceBarangay: barangay.trim() || undefined,
            serviceMunicipality: municipality.trim() || undefined,
            activationRateCentavos: selectedPlan?.installationFeeCentavos ?? 0,
            status: 'PENDING_INSTALLATION',
          }] : [],
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscribers', apiBaseUrl] });
      setIsCreating(false);
      setFirstName('');
      setLastName('');
      setPhone('');
      setStreet('');
      setBarangay('');
      setPlanCode('');
      setFormError(null);
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const subscribers = subscribersQuery.data?.data ?? [];

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Subscribers &amp; Services</h2>
          <p className="mt-1 text-xs text-slate-500">Subscriber records and their service accounts</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => subscribersQuery.refetch()} title="Refresh subscribers" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>
          {hasPermission(PERMISSIONS.SUBSCRIBER_MANAGE) && <button onClick={() => setIsCreating(true)} className="inline-flex items-center gap-2 rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"><Plus className="h-4 w-4" /> Add subscriber</button>}
        </div>
      </header>

      {subscribersQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load subscribers. Check the API connection and your subscriber-view permission.</p>}

      <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Subscriber</th><th className="px-4 py-3">Account</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Location</th><th className="px-4 py-3">Services</th><th className="px-4 py-3">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {subscribersQuery.isLoading ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading subscribers...</td></tr> : subscribers.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No subscribers found.</td></tr> : subscribers.map((subscriber) => (
                <tr key={subscriber.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">{subscriber.lastName}, {subscriber.firstName}</td>
                  <td className="px-4 py-3 font-mono text-slate-700">{subscriber.accountNumber}</td>
                  <td className="px-4 py-3 text-slate-600">{subscriber.primaryPhone || '—'}</td>
                  <td className="px-4 py-3 text-slate-600">{subscriber.municipality}</td>
                  <td className="px-4 py-3"><div className="space-y-1">{subscriber.serviceAccounts.length ? subscriber.serviceAccounts.map((service) => <div key={service.id}><span className="font-medium text-slate-800">{service.planName ?? service.planCode ?? 'Service'}</span><span className="ml-2 font-mono text-[11px] text-slate-500">{service.accountNumber}</span><div className="text-[11px] text-slate-500">{service.status.replaceAll('_', ' ')} · due day {service.billingDueDay}</div></div>) : <span className="text-slate-400">No service accounts</span>}</div></td>
                  <td className="px-4 py-3"><span className={subscriber.status === 'ACTIVE' ? 'font-semibold text-emerald-700' : 'text-slate-500'}>{subscriber.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">Showing up to 100 most recently created subscriber records</div>
      </div>

      {isCreating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={(event) => { event.preventDefault(); setFormError(null); createMutation.mutate(); }} className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Add subscriber</h3><p className="mt-1 text-xs text-slate-500">Create the customer record and optionally its first service account.</p></div><button type="button" onClick={() => setIsCreating(false)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></div>
            {formError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</p>}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700">First name<input value={firstName} onChange={(event) => setFirstName(event.target.value)} required maxLength={100} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Last name<input value={lastName} onChange={(event) => setLastName(event.target.value)} required maxLength={100} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Phone<input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={20} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Municipality<input value={municipality} onChange={(event) => setMunicipality(event.target.value)} maxLength={150} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="col-span-2 text-xs font-medium text-slate-700">Street<input value={street} onChange={(event) => setStreet(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Barangay<input value={barangay} onChange={(event) => setBarangay(event.target.value)} maxLength={150} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <div className="col-span-2 border-t border-slate-100 pt-3"><h4 className="text-xs font-semibold text-slate-800">Initial service account</h4><p className="mt-1 text-[11px] text-slate-500">Choose no plan to save the subscriber without a service account.</p></div>
              <label className="text-xs font-medium text-slate-700">Service plan<select value={planCode} onChange={(event) => setPlanCode(event.target.value)} className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">No service account</option>{activePlans.map((plan) => <option key={plan.id} value={plan.code}>{plan.code} · {plan.name}</option>)}</select></label>
              <label className="text-xs font-medium text-slate-700">Billing start date<input type="date" value={billingStartDate} onChange={(event) => setBillingStartDate(event.target.value)} disabled={!planCode} required={!!planCode} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-100" /></label>
              <label className="text-xs font-medium text-slate-700">Monthly due day<input type="number" min="1" max="31" value={dueDay} onChange={(event) => setDueDay(event.target.value)} disabled={!planCode} required={!!planCode} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-100" /></label>
              {selectedPlan && <p className="self-end pb-2 text-xs text-slate-600">Installation rate: <span className="font-mono tabular-nums">{Money.fromCentavos(selectedPlan.installationFeeCentavos).format()}</span></p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setIsCreating(false)} className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button><button type="submit" disabled={createMutation.isPending || (planCode !== '' && !selectedPlan)} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{createMutation.isPending ? 'Saving...' : 'Save subscriber'}</button></div>
          </form>
        </div>
      )}
    </section>
  );
}