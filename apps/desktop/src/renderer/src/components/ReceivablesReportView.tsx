import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Money, PERMISSIONS } from '@bcis/shared';
import { ChevronLeft, ChevronRight, Download, RefreshCw } from 'lucide-react';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useAuth } from '../context/AuthContext';

interface ReceivableItem {
  id: string;
  invoiceNumber: string;
  dueDate: string;
  balanceCentavos: string;
  status: string;
  serviceAccountNumber: string;
  subscriberNumber: string;
  subscriberName: string;
  ageDays: number;
}

interface ReceivablesResponse {
  success: boolean;
  summary: {
    currentCentavos: string;
    days1to30Centavos: string;
    days31to60Centavos: string;
    days61to90Centavos: string;
    ninetyPlusCentavos: string;
    totalOpenCentavos: string;
  };
  data: ReceivableItem[];
  pagination: { page: number; limit: number; total: number };
}

interface ReceivablesReportViewProps {
  apiBaseUrl: string;
  mode: 'receivables' | 'reports';
}

const pageSize = 25;
const bucketRows = [
  { key: 'currentCentavos', label: 'Current' },
  { key: 'days1to30Centavos', label: '1–30 days' },
  { key: 'days31to60Centavos', label: '31–60 days' },
  { key: 'days61to90Centavos', label: '61–90 days' },
  { key: 'ninetyPlusCentavos', label: '91+ days' },
] as const;

export function ReceivablesReportView({ apiBaseUrl, mode }: ReceivablesReportViewProps) {
  const { token, hasPermission } = useAuth();
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const reportQuery = useQuery<ReceivablesResponse>({
    queryKey: ['receivables-report', apiBaseUrl, page],
    queryFn: async () => {
      const response = await fetch(`${apiBaseUrl}/reports/receivables?page=${page}&limit=${pageSize}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      return body;
    },
    enabled: !!token,
  });

  const report = reportQuery.data;
  const title = mode === 'receivables' ? 'Receivables & Aging' : 'Reports & Exports';
  const canExport = hasPermission(PERMISSIONS.REPORT_EXPORT);

  const exportSummary = () => {
    if (!report) return;
    const rows = [
      ['Bucket', 'AmountCentavos', 'AmountPHP'],
      ...bucketRows.map(({ key, label }) => [
        label,
        report.summary[key],
        Money.fromCentavos(report.summary[key]).format(),
      ]),
      ['Total Open', report.summary.totalOpenCentavos, Money.fromCentavos(report.summary.totalOpenCentavos).format()],
    ];
    const csv = rows.map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'bcis-receivables-aging.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportCompleteReport = async (format: 'xlsx' | 'pdf') => {
    setExporting(format);
    setExportError(null);
    try {
      const response = await fetch(`${apiBaseUrl}/reports/receivables/export-data`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || `HTTP ${response.status}`);
      const completeReport = body as ReceivablesResponse & { generatedAt: string };
      const fileDate = new Date().toISOString().slice(0, 10);

      if (format === 'xlsx') {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'BCIS Billing System';
        const summarySheet = workbook.addWorksheet('Aging Summary');
        summarySheet.columns = [
          { header: 'Bucket', key: 'bucket', width: 24 },
          { header: 'Amount (centavos)', key: 'centavos', width: 22 },
          { header: 'Amount (PHP)', key: 'pesos', width: 20 },
        ];
        for (const { key, label } of bucketRows) {
          summarySheet.addRow({ bucket: label, centavos: completeReport.summary[key], pesos: Money.fromCentavos(completeReport.summary[key]).format() });
        }
        summarySheet.addRow({ bucket: 'Total Open', centavos: completeReport.summary.totalOpenCentavos, pesos: Money.fromCentavos(completeReport.summary.totalOpenCentavos).format() });
        summarySheet.getRow(1).font = { bold: true };

        const detailSheet = workbook.addWorksheet('Open Invoices');
        detailSheet.columns = [
          { header: 'Invoice', key: 'invoiceNumber', width: 28 },
          { header: 'Subscriber', key: 'subscriberName', width: 28 },
          { header: 'Subscriber No.', key: 'subscriberNumber', width: 20 },
          { header: 'Service Account', key: 'serviceAccountNumber', width: 22 },
          { header: 'Due Date', key: 'dueDate', width: 16 },
          { header: 'Days Overdue', key: 'ageDays', width: 16 },
          { header: 'Status', key: 'status', width: 16 },
          { header: 'Balance (centavos)', key: 'balanceCentavos', width: 22 },
          { header: 'Balance (PHP)', key: 'balancePesos', width: 20 },
        ];
        for (const invoice of completeReport.data) {
          detailSheet.addRow({ ...invoice, balancePesos: Money.fromCentavos(invoice.balanceCentavos).format() });
        }
        detailSheet.getRow(1).font = { bold: true };
        detailSheet.views = [{ state: 'frozen', ySplit: 1 }];
        const buffer = await workbook.xlsx.writeBuffer();
        downloadBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `bcis-receivables-${fileDate}.xlsx`);
      } else {
        const pdf = new jsPDF({ orientation: 'landscape' });
        pdf.setFontSize(15);
        pdf.text('BCIS Receivables Aging', 14, 15);
        pdf.setFontSize(9);
        pdf.text(`Generated ${new Date(completeReport.generatedAt).toLocaleString()} · ${completeReport.data.length} open invoices`, 14, 21);
        autoTable(pdf, {
          startY: 26,
          head: [['Bucket', 'Current', '1-30 days', '31-60 days', '61-90 days', '91+ days', 'Total open']],
          body: [[
            'Open balance',
            ...bucketRows.map(({ key }) => Money.fromCentavos(completeReport.summary[key]).format()),
            Money.fromCentavos(completeReport.summary.totalOpenCentavos).format(),
          ]],
          styles: { fontSize: 8 },
          headStyles: { fillColor: [15, 39, 71] },
        });
        autoTable(pdf, {
          startY: 48,
          head: [['Invoice', 'Subscriber', 'Account', 'Due', 'Days', 'Status', 'Balance']],
          body: completeReport.data.map((invoice) => [
            invoice.invoiceNumber,
            `${invoice.subscriberName} (${invoice.subscriberNumber})`,
            invoice.serviceAccountNumber,
            invoice.dueDate,
            String(invoice.ageDays),
            invoice.status,
            Money.fromCentavos(invoice.balanceCentavos).format(),
          ]),
          styles: { fontSize: 7 },
          headStyles: { fillColor: [15, 39, 71] },
          horizontalPageBreak: true,
        });
        downloadBlob(pdf.output('blob'), `bcis-receivables-${fileDate}.pdf`);
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div><h2 className="text-base font-bold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">Open invoice balances grouped by days past due</p></div>
        <div className="flex items-center gap-2">
          <button onClick={() => reportQuery.refetch()} title="Refresh report" className="rounded border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"><RefreshCw className="h-4 w-4" /></button>
          {mode === 'reports' ? canExport ? <>
            <button onClick={() => void exportCompleteReport('xlsx')} disabled={!!exporting} className="inline-flex items-center gap-2 rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"><Download className="h-4 w-4" />{exporting === 'xlsx' ? 'Building XLSX...' : 'Export XLSX'}</button>
            <button onClick={() => void exportCompleteReport('pdf')} disabled={!!exporting} className="inline-flex items-center gap-2 rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"><Download className="h-4 w-4" />{exporting === 'pdf' ? 'Building PDF...' : 'Export PDF'}</button>
          </> : null : <button onClick={exportSummary} disabled={!report} className="inline-flex items-center gap-2 rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"><Download className="h-4 w-4" /> Export aging CSV</button>}
        </div>
      </header>

      {reportQuery.isError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">Could not load receivables. Check your report-view permission and API connection.</p>}
      {exportError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">{exportError}</p>}

      <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 border border-slate-200 bg-white sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
        {bucketRows.map(({ key, label }) => <div key={key} className="p-4"><div className="text-[11px] font-semibold uppercase text-slate-500">{label}</div><div className="mt-2 font-mono text-sm font-semibold tabular-nums text-slate-900">{report ? Money.fromCentavos(report.summary[key]).format() : '—'}</div></div>)}
        <div className="bg-slate-50 p-4"><div className="text-[11px] font-semibold uppercase text-slate-500">Total open</div><div className="mt-2 font-mono text-sm font-bold tabular-nums text-slate-900">{report ? Money.fromCentavos(report.summary.totalOpenCentavos).format() : '—'}</div></div>
      </div>

      {mode === 'receivables' && <div className="overflow-hidden rounded border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">Subscriber</th><th className="px-4 py-3">Service account</th><th className="px-4 py-3">Due</th><th className="px-4 py-3 text-right">Days overdue</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Balance</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {reportQuery.isLoading ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading receivables...</td></tr> : !report?.data.length ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No open invoice balances.</td></tr> : report.data.map((invoice) => <tr key={invoice.id} className="hover:bg-slate-50"><td className="px-4 py-3 font-mono font-semibold text-slate-900">{invoice.invoiceNumber}</td><td className="px-4 py-3"><div className="font-medium text-slate-800">{invoice.subscriberName}</div><div className="font-mono text-[11px] text-slate-500">{invoice.subscriberNumber}</div></td><td className="px-4 py-3 font-mono text-slate-700">{invoice.serviceAccountNumber}</td><td className="px-4 py-3 text-slate-600">{new Date(`${invoice.dueDate}T00:00:00`).toLocaleDateString()}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{invoice.ageDays}</td><td className="px-4 py-3 text-slate-700">{invoice.status}</td><td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{Money.fromCentavos(invoice.balanceCentavos).format()}</td></tr>)}
            </tbody>
          </table>
        </div>
        {report && <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2"><span className="text-[11px] text-slate-500">{report.pagination.total} open invoices · Page {page}</span><div className="flex gap-1"><button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} aria-label="Previous page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button disabled={page * pageSize >= report.pagination.total} onClick={() => setPage((current) => current + 1)} aria-label="Next page" className="rounded border border-slate-300 p-1.5 text-slate-600 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></footer>}
      </div>}
    </section>
  );
}