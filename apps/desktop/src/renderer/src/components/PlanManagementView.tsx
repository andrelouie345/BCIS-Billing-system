import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface PlanItem {
  id: string;
  code: string;
  name: string;
  serviceType: 'INTERNET' | 'CABLE' | 'COMBO';
  monthlyRateCentavos: number;
  installationFeeCentavos: number;
  isActive: boolean;
  speedMbps: number | null;
  channelCount: number | null;
}

interface PlanManagementViewProps {
  apiBaseUrl: string;
}

function pesosToCentavos(value: string): number {
  const amount = Money.fromPesos(value || '0').centavos;
  if (amount < 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Enter a valid non-negative amount.');
  }
  return Number(amount);
}

export function PlanManagementView({ apiBaseUrl }: PlanManagementViewProps) {
  const { token, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [isCreating, setIsCreating] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [serviceType, setServiceType] = useState<PlanItem['serviceType']>('INTERNET');
  const [monthlyRate, setMonthlyRate] = useState('');
  const [installationFee, setInstallationFee] = useState('0.00');
  const [speedMbps, setSpeedMbps] = useState('');
  const [channelCount, setChannelCount] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: PlanItem[] }>({
    queryKey: ['plans', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/plans`, {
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
      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        serviceType,
        monthlyRateCentavos: pesosToCentavos(monthlyRate),
        installationFeeCentavos: pesosToCentavos(installationFee),
        ...(speedMbps ? { speedMbps: Number(speedMbps) } : {}),
        ...(channelCount ? { channelCount: Number(channelCount) } : {}),
      };
      const response = await fetch(`${apiBaseUrl}/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plans', apiBaseUrl] });
      setIsCreating(false);
      setCode('');
      setName('');
      setMonthlyRate('');
      setInstallationFee('0.00');
      setSpeedMbps('');
      setChannelCount('');
      setFormError(null);
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const plans = data?.data ?? [];

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Plans &amp; Services</h2>
          <p className="mt-1 text-xs text-slate-500">Service catalog and current monthly rates</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => refetch()} title="Refresh plans" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100">
            <RefreshCw className="h-4 w-4" />
          </button>
          {hasPermission(PERMISSIONS.PLAN_MANAGE) && (
            <button onClick={() => setIsCreating(true)} className="inline-flex items-center gap-2 rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800">
              <Plus className="h-4 w-4" /> Add plan
            </button>
          )}
        </div>
      </header>

      {isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load plans. Check the API connection and your plan-view permission.</p>}

      <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Type</th><th className="px-4 py-3 text-right">Monthly rate</th><th className="px-4 py-3 text-right">Installation</th><th className="px-4 py-3">Details</th><th className="px-4 py-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading plans...</td></tr> : plans.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No plans have been added.</td></tr> : plans.map((plan) => (
                <tr key={plan.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3"><div className="font-semibold text-slate-900">{plan.name}</div><div className="mt-0.5 font-mono text-[11px] text-slate-500">{plan.code}</div></td>
                  <td className="px-4 py-3 text-slate-700">{plan.serviceType}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(plan.monthlyRateCentavos).format()}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{Money.fromCentavos(plan.installationFeeCentavos).format()}</td>
                  <td className="px-4 py-3 text-slate-600">{plan.speedMbps ? `${plan.speedMbps} Mbps` : plan.channelCount ? `${plan.channelCount} channels` : '—'}</td>
                  <td className="px-4 py-3"><span className={plan.isActive ? 'font-semibold text-emerald-700' : 'text-slate-500'}>{plan.isActive ? 'Active' : 'Inactive'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {isCreating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={(event) => { event.preventDefault(); setFormError(null); createMutation.mutate(); }} className="w-full max-w-xl space-y-4 rounded border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between"><div><h3 className="text-sm font-bold text-slate-900">Add service plan</h3><p className="mt-1 text-xs text-slate-500">Amounts are entered in Philippine pesos.</p></div><button type="button" onClick={() => setIsCreating(false)} aria-label="Close" className="px-2 text-lg leading-none text-slate-500 hover:text-slate-900">×</button></div>
            {formError && <p role="alert" className="border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</p>}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700">Plan code<input value={code} onChange={(event) => setCode(event.target.value)} required maxLength={30} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-mono text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Service type<select value={serviceType} onChange={(event) => setServiceType(event.target.value as PlanItem['serviceType'])} className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 text-xs"><option value="INTERNET">Internet</option><option value="CABLE">Cable</option><option value="COMBO">Combo</option></select></label>
              <label className="col-span-2 text-xs font-medium text-slate-700">Plan name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={150} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Monthly rate (PHP)<input type="text" inputMode="decimal" value={monthlyRate} onChange={(event) => setMonthlyRate(event.target.value)} required placeholder="1500.00" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Installation fee (PHP)<input type="text" inputMode="decimal" value={installationFee} onChange={(event) => setInstallationFee(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-right font-mono text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Speed (Mbps)<input type="number" min="1" step="1" value={speedMbps} onChange={(event) => setSpeedMbps(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
              <label className="text-xs font-medium text-slate-700">Channel count<input type="number" min="1" step="1" value={channelCount} onChange={(event) => setChannelCount(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs" /></label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setIsCreating(false)} className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button><button type="submit" disabled={createMutation.isPending} className="rounded bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{createMutation.isPending ? 'Saving...' : 'Save plan'}</button></div>
          </form>
        </div>
      )}
    </section>
  );
}