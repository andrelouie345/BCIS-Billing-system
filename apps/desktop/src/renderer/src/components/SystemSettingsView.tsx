import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PERMISSIONS } from '@bcis/shared';
import { useAuth } from '../context/AuthContext';

interface SettingRow { key: string; value: string; description: string }
interface SettingsPayload { success: boolean; data: SettingRow[] }

export function SystemSettingsView({ apiBaseUrl }: { apiBaseUrl: string }) {
  const { token, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const settingsQuery = useQuery<SettingsPayload>({
    queryKey: ['system-settings', apiBaseUrl],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/admin/settings`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });
  useEffect(() => {
    if (settingsQuery.data) setValues(Object.fromEntries(settingsQuery.data.data.map(({ key, value }) => [key, value])));
  }, [settingsQuery.data]);
  const saveMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(`${apiBaseUrl}/admin/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          grace_period_days: Number(values.grace_period_days),
          suspension_threshold_months: Number(values.suspension_threshold_months),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body as SettingsPayload;
    },
    onSuccess: (body) => {
      setValues(Object.fromEntries(body.data.map(({ key, value }) => [key, value])));
      setMessage('Settings saved and recorded in the audit trail.');
      void queryClient.invalidateQueries({ queryKey: ['system-settings', apiBaseUrl] });
      void queryClient.invalidateQueries({ queryKey: ['suspension-candidates', apiBaseUrl] });
    },
    onError: (error: Error) => setMessage(error.message),
  });
  const canManage = hasPermission(PERMISSIONS.SETTINGS_MANAGE);
  const update = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));

  return <section className="mx-auto max-w-3xl space-y-4">
    <header className="border-b border-slate-200 pb-4"><h2 className="text-base font-bold text-slate-900">System Settings</h2><p className="mt-1 text-xs text-slate-500">Configure invoice grace and service suspension review thresholds. Updates are audited.</p></header>
    {settingsQuery.isLoading && <p className="rounded border border-slate-200 bg-white p-4 text-xs text-slate-500">Loading settings…</p>}
    {settingsQuery.isError && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-xs text-red-700">{settingsQuery.error.message}</p>}
    {message && <p role="status" className="rounded border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">{message}</p>}
    {!settingsQuery.isLoading && !settingsQuery.isError && <form onSubmit={(event) => { event.preventDefault(); setMessage(''); saveMutation.mutate(); }} className="space-y-4 rounded border border-slate-200 bg-white p-5">
      <label className="block text-xs font-semibold text-slate-700">Invoice grace period (days)<input disabled={!canManage} type="number" min={0} max={30} step={1} value={values.grace_period_days ?? ''} onChange={(event) => update('grace_period_days', event.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-50" /><span className="mt-1 block font-normal text-slate-500">Unpaid invoices become overdue after this many full days past their due date.</span></label>
      <label className="block text-xs font-semibold text-slate-700">Suspension review threshold (months past due)<input disabled={!canManage} type="number" min={1} max={24} step={1} value={values.suspension_threshold_months ?? ''} onChange={(event) => update('suspension_threshold_months', event.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-50" /><span className="mt-1 block font-normal text-slate-500">This flags accounts for review; it does not suspend them automatically.</span></label>
      {canManage && <div className="flex justify-end border-t border-slate-100 pt-3"><button type="submit" disabled={saveMutation.isPending} className="rounded bg-blue-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{saveMutation.isPending ? 'Saving…' : 'Save settings'}</button></div>}
    </form>}
  </section>;
}
