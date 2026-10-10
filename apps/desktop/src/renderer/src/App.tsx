import { useState, useEffect } from 'react';
import { ApiStatusBadge } from './components/ApiStatusBadge';
import { SettingsModal } from './components/SettingsModal';
import {
  Building2,
  ShieldCheck,
  CreditCard,
  FileSpreadsheet,
  Users,
  Receipt,
  Settings,
  Database,
  ArrowRight,
} from 'lucide-react';

export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = useState('http://localhost:3001');
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useEffect(() => {
    // Load config from Electron typed preload bridge
    if (window.bcisApi) {
      window.bcisApi.getApiBaseUrl().then((url) => {
        if (url) setApiBaseUrl(url);
      });
      window.bcisApi.getAppVersion().then((ver) => {
        if (ver) setAppVersion(ver);
      });
    }
  }, []);

  const handleSaveApiUrl = async (newUrl: string) => {
    setApiBaseUrl(newUrl);
    if (window.bcisApi) {
      await window.bcisApi.setApiBaseUrl(newUrl);
    }
  };

  return (
    <div className="flex flex-col h-screen bg-[#F6F8FB] text-[#0F172A]">
      {/* Top Header Bar */}
      <header className="bg-[#0F2747] text-white px-5 py-3 flex items-center justify-between shadow-md select-none">
        <div className="flex items-center gap-3">
          <div className="bg-[#2563EB] p-2 rounded flex items-center justify-center text-white">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-sm tracking-wide">BUKIDNON CABLE & INTERNET SERVICES</h1>
              <span className="text-[10px] uppercase font-semibold tracking-wider bg-blue-900/60 border border-blue-700/50 text-blue-200 px-1.5 py-0.5 rounded">
                v{appVersion}
              </span>
            </div>
            <p className="text-xs text-slate-300">Subscription Billing & Collection System (BCIS)</p>
          </div>
        </div>

        {/* Status Indicators & Action Controls */}
        <div className="flex items-center gap-3">
          <ApiStatusBadge
            apiBaseUrl={apiBaseUrl}
            onOpenSettings={() => setIsSettingsOpen(true)}
          />
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title="Connection Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 overflow-y-auto p-6 max-w-7xl mx-auto w-full space-y-6">
        {/* Phase 1 Status Banner */}
        <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-xs">
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
                  Phase 1 Complete
                </span>
                <span className="text-xs text-slate-500 font-medium">Architecture & Monorepo Foundation</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900 pt-1">
                System Core Initialized & Connected
              </h2>
              <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                The Fastify 5 API, Drizzle ORM PostgreSQL integration, strictly sandboxed Electron shell,
                and authoritative integer centavo math engine (<code className="font-mono bg-slate-100 px-1 py-0.5 rounded text-slate-800">@bcis/shared</code>) are ready for feature slice development.
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Target Topology</span>
              <p className="text-xs font-semibold text-slate-700">3 Office PCs $\to$ LAN $\to$ Fastify $\to$ Postgres</p>
            </div>
          </div>
        </div>

        {/* Feature Modules Overview Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="w-9 h-9 rounded bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">1. Authentication & RBAC</h3>
              <p className="text-xs text-slate-500 mt-1">
                Argon2id hashing, 7 system roles, granular permissions, session locks, and append-only audit logging.
              </p>
            </div>
            <div className="pt-2 text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <span>Phase 2</span>
              <ArrowRight className="w-3 h-3" />
            </div>
          </div>

          <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="w-9 h-9 rounded bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">2. Subscribers & Services</h3>
              <p className="text-xs text-slate-500 mt-1">
                Multi-service accounts (Internet, Cable, Combo), area routes, rate snapshots, and trigram search.
              </p>
            </div>
            <div className="pt-2 text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <span>Phase 3</span>
              <ArrowRight className="w-3 h-3" />
            </div>
          </div>

          <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="w-9 h-9 rounded bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-700">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">3. Billing & Ledger Engine</h3>
              <p className="text-xs text-slate-500 mt-1">
                Monthly generation, immutable finalized invoices, locked counters, and window-function running balances.
              </p>
            </div>
            <div className="pt-2 text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <span>Phase 4</span>
              <ArrowRight className="w-3 h-3" />
            </div>
          </div>

          <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="w-9 h-9 rounded bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-700">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">4. Payments & Allocation</h3>
              <p className="text-xs text-slate-500 mt-1">
                Oldest-first allocation, GCash duplicate hard-blocking, advance credit holding, and formal reversals.
              </p>
            </div>
            <div className="pt-2 text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <span>Phase 5</span>
              <ArrowRight className="w-3 h-3" />
            </div>
          </div>

          <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="w-9 h-9 rounded bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-700">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">5. Collector Accountability</h3>
              <p className="text-xs text-slate-500 mt-1">
                Batch assignments, printable route sheets, remittance reconciliation, and shortage/overage tracking.
              </p>
            </div>
            <div className="pt-2 text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <span>Phase 6</span>
              <ArrowRight className="w-3 h-3" />
            </div>
          </div>

          <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="w-9 h-9 rounded bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-700">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">6. Receivables & Reports</h3>
              <p className="text-xs text-slate-500 mt-1">
                AR aging buckets (Current, 1-30, 31-60, 61-90, 90+), suspension workflows, and ExcelJS/pdfmake exports.
              </p>
            </div>
            <div className="pt-2 text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <span>Phases 7–8</span>
              <ArrowRight className="w-3 h-3" />
            </div>
          </div>
        </div>
      </main>

      {/* Footer / System Status */}
      <footer className="bg-white border-t border-slate-200 px-5 py-2.5 text-xs text-slate-500 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <span>Bukidnon Cable and Internet Services</span>
          <span className="text-slate-300">|</span>
          <span className="text-emerald-700 font-medium">Authoritative Currency: Integer Centavos (PHP)</span>
        </div>
        <div>
          <span>Electron Sandbox: Active (Node Integration Disabled)</span>
        </div>
      </footer>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        currentUrl={apiBaseUrl}
        onSaveUrl={handleSaveApiUrl}
      />
    </div>
  );
}
