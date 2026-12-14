import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginScreen } from './components/LoginScreen';
import { LockScreen } from './components/LockScreen';
import { SidebarNav } from './components/SidebarNav';
import { UserManagementView } from './components/UserManagementView';
import { AuditLogView } from './components/AuditLogView';
import { ApiStatusBadge } from './components/ApiStatusBadge';
import { SettingsModal } from './components/SettingsModal';
import { PlanManagementView } from './components/PlanManagementView';
import { SubscribersView } from './components/SubscribersView';
import { BillingView } from './components/BillingView';
import { PaymentView } from './components/PaymentView';
import { CollectionWorkflowView } from './components/CollectionWorkflowView';
import { ReceivablesReportView } from './components/ReceivablesReportView';
import { ServiceOperationsView } from './components/ServiceOperationsView';
import { GcashVerificationView } from './components/GcashVerificationView';
import { SystemSettingsView } from './components/SystemSettingsView';
import {
  Building2,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  CreditCard,
  FileSpreadsheet,
  Users,
  Receipt,
  Database,
} from 'lucide-react';

function MainLayout({
  apiBaseUrl,
  appVersion,
  onOpenSettings,
}: {
  apiBaseUrl: string;
  appVersion: string;
  onOpenSettings: () => void;
}) {
  const { user, isAuthenticated, isLocked, lockScreen, logout } = useAuth();
  const [currentTab, setCurrentTab] = useState('dashboard');

  if (!isAuthenticated) {
    return <LoginScreen apiBaseUrl={apiBaseUrl} />;
  }

  return (
    <div className="flex flex-col h-screen bg-[#F6F8FB] text-[#0F172A] select-none">
      {/* Top Header Bar */}
      <header className="bg-[#0F2747] text-white px-5 py-2.5 flex items-center justify-between shadow-md shrink-0">
        <div className="flex items-center gap-3">
          <div className="bg-[#2563EB] p-2 rounded flex items-center justify-center text-white">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-xs tracking-wide">BUKIDNON CABLE & INTERNET SERVICES</h1>
              <span className="text-[10px] uppercase font-semibold tracking-wider bg-blue-900/60 border border-blue-700/50 text-blue-200 px-1.5 py-0.2 rounded">
                v{appVersion}
              </span>
            </div>
            <p className="text-[11px] text-slate-300">Subscription Billing & Collection System</p>
          </div>
        </div>

        {/* User Info & Quick Controls */}
        <div className="flex items-center gap-3">
          <ApiStatusBadge apiBaseUrl={apiBaseUrl} onOpenSettings={onOpenSettings} />

          <div className="h-6 w-px bg-slate-700 mx-1" />

          {/* Active Operator Badge */}
          <div className="flex items-center gap-2 px-2.5 py-1 bg-slate-800/80 rounded border border-slate-700 text-xs">
            <div className="w-2 h-2 rounded-full bg-emerald-400" />
            <div className="text-left">
              <div className="font-semibold text-slate-100 leading-tight">{user?.fullName}</div>
              <div className="text-[10px] text-slate-400">
                {user?.roles.join(', ')} ({user?.username})
              </div>
            </div>
          </div>

          {/* Lock Screen Button */}
          <button
            onClick={lockScreen}
            className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title="Lock Workstation"
          >
            <Lock className="w-4 h-4" />
          </button>

          {/* Connection Settings */}
          <button
            onClick={onOpenSettings}
            className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title="Connection Settings"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* Logout Button */}
          <button
            onClick={logout}
            className="p-1.5 rounded text-red-300 hover:text-red-100 hover:bg-red-900/40 transition-colors"
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Workspace Area: Sidebar + Content */}
      <div className="flex flex-1 overflow-hidden">
        <SidebarNav currentTab={currentTab} onSelectTab={setCurrentTab} />

        <main className="flex-1 overflow-y-auto p-6">
          {currentTab === 'dashboard' && (
            <div className="max-w-7xl mx-auto space-y-6">
              <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-xs">
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                        BCIS Workstation Ready
                      </span>
                      <span className="text-xs text-slate-500 font-medium">
                        Server-Enforced Granular Permissions
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 pt-1">
                      Welcome, {user?.fullName}
                    </h2>
                    <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                      You are logged in with the <strong className="text-slate-800">{user?.roles.join(', ')}</strong> role.
                      Your session is authorized on the LAN API server. All access is governed by server-side Fastify preHandlers.
                    </p>
                  </div>
                </div>
              </div>

              {/* Modules Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
                  <div className="w-9 h-9 rounded bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">1. Security & RBAC</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Argon2id hashing, 7 system roles, granular permissions, session locks, and immutable audit logs.
                    </p>
                  </div>
                  <div className="pt-2 text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                    <span>Active & Verified</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
                  <div className="w-9 h-9 rounded bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">2. Subscribers & Services</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Subscriber records, Internet/Cable/Combo plans, and service accounts with sequenced account numbers.
                    </p>
                  </div>
                  <div className="pt-2 text-[11px] font-bold text-emerald-600">
                    Core workflow available
                  </div>
                </div>

                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
                  <div className="w-9 h-9 rounded bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-700">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">3. Billing & Ledger Engine</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Idempotent monthly invoices, sequenced invoice numbers, account balances, and one-time installation charges.
                    </p>
                  </div>
                  <div className="pt-2 text-[11px] font-bold text-emerald-600">
                    Core workflow available
                  </div>
                </div>

                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
                  <div className="w-9 h-9 rounded bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-700">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">4. Payments & Allocation</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Cash and reviewed GCash posting, oldest-first allocation, advance credit, and linked receipt reversals.
                    </p>
                  </div>
                  <div className="pt-2 text-[11px] font-bold text-emerald-600">
                    Core workflow available
                  </div>
                </div>

                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
                  <div className="w-9 h-9 rounded bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-700">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">5. Collector Accountability</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Assigned routes, staged dispatch and reconciliation, sequential batches, and shortage/overage records.
                    </p>
                  </div>
                  <div className="pt-2 text-[11px] font-bold text-emerald-600">
                    Core workflow available
                  </div>
                </div>

                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-3">
                  <div className="w-9 h-9 rounded bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-700">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">6. Receivables & Reports</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Full-data aging totals and invoice detail with XLSX/PDF exports and an aging summary CSV.
                    </p>
                  </div>
                  <div className="pt-2 text-[11px] font-bold text-emerald-600">
                    Core workflow available
                  </div>
                </div>
              </div>
            </div>
          )}

          {currentTab === 'admin_users' && <UserManagementView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'audit_logs' && <AuditLogView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'plans' && <PlanManagementView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'subscribers' && <SubscribersView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'billing' && <BillingView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'receive_payment' && <PaymentView apiBaseUrl={apiBaseUrl} mode="receive" />}

          {currentTab === 'payment_history' && <PaymentView apiBaseUrl={apiBaseUrl} mode="history" />}

          {currentTab === 'collections' && <CollectionWorkflowView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'receivables' && <ReceivablesReportView apiBaseUrl={apiBaseUrl} mode="receivables" />}

          {currentTab === 'reports' && <ReceivablesReportView apiBaseUrl={apiBaseUrl} mode="reports" />}

          {currentTab === 'service_operations' && <ServiceOperationsView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'gcash_verification' && <GcashVerificationView apiBaseUrl={apiBaseUrl} />}

          {currentTab === 'settings' && <SystemSettingsView apiBaseUrl={apiBaseUrl} />}

        </main>
      </div>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 px-5 py-2 text-xs text-slate-500 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <span>Bukidnon Cable and Internet Services</span>
          <span className="text-slate-300">|</span>
          <span className="text-emerald-700 font-medium">Authoritative Currency: Integer Centavos (PHP)</span>
        </div>
        <div>
          <span>Electron Sandbox: Active (Node Integration Disabled)</span>
        </div>
      </footer>

      {isLocked && <LockScreen apiBaseUrl={apiBaseUrl} />}
    </div>
  );
}

export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = useState('http://localhost:3001');
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useEffect(() => {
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
    <AuthProvider apiBaseUrl={apiBaseUrl}>
      <MainLayout
        apiBaseUrl={apiBaseUrl}
        appVersion={appVersion}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        currentUrl={apiBaseUrl}
        onSaveUrl={handleSaveApiUrl}
      />
    </AuthProvider>
  );
}
