import React from 'react';
import { useAuth } from '../context/AuthContext';
import { PERMISSIONS } from '@bcis/shared';
import {
  LayoutDashboard,
  Users,
  Package,
  FileSpreadsheet,
  CreditCard,
  History,
  QrCode,
  Truck,
  TrendingUp,
  Activity,
  FileText,
  UserCog,
  ShieldAlert,
  Settings,
} from 'lucide-react';

interface SidebarNavProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({ currentTab, onSelectTab }) => {
  const { hasPermission } = useAuth();

  const navItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      show: true,
    },
    {
      id: 'subscribers',
      label: 'Subscribers',
      icon: Users,
      show: hasPermission(PERMISSIONS.SUBSCRIBER_VIEW),
    },
    {
      id: 'plans',
      label: 'Plans & Services',
      icon: Package,
      show: hasPermission(PERMISSIONS.PLAN_VIEW),
    },
    {
      id: 'billing',
      label: 'Billing & Invoices',
      icon: FileSpreadsheet,
      show: hasPermission(PERMISSIONS.BILLING_VIEW) || hasPermission(PERMISSIONS.INVOICE_VIEW),
    },
    {
      id: 'receive_payment',
      label: 'Receive Payment',
      icon: CreditCard,
      show: hasPermission(PERMISSIONS.PAYMENT_CREATE),
    },
    {
      id: 'payment_history',
      label: 'Payment History',
      icon: History,
      show: hasPermission(PERMISSIONS.PAYMENT_VIEW),
    },
    {
      id: 'gcash_verification',
      label: 'GCash Verification',
      icon: QrCode,
      show: hasPermission(PERMISSIONS.PAYMENT_VERIFY),
    },
    {
      id: 'collections',
      label: 'Field Collections',
      icon: Truck,
      show: hasPermission(PERMISSIONS.COLLECTION_VIEW),
    },
    {
      id: 'receivables',
      label: 'Receivables & Aging',
      icon: TrendingUp,
      show: hasPermission(PERMISSIONS.REPORT_VIEW) || hasPermission(PERMISSIONS.INVOICE_VIEW),
    },
    {
      id: 'service_operations',
      label: 'Service Operations',
      icon: Activity,
      show: hasPermission(PERMISSIONS.SERVICE_SUSPEND) || hasPermission(PERMISSIONS.SERVICE_RECONNECT),
    },
    {
      id: 'reports',
      label: 'Reports & Exports',
      icon: FileText,
      show: hasPermission(PERMISSIONS.REPORT_VIEW),
    },
    {
      id: 'admin_users',
      label: 'User Management',
      icon: UserCog,
      show: hasPermission(PERMISSIONS.USER_VIEW) || hasPermission(PERMISSIONS.USER_MANAGE),
    },
    {
      id: 'audit_logs',
      label: 'Audit Trail',
      icon: ShieldAlert,
      show: hasPermission(PERMISSIONS.AUDIT_VIEW),
    },
    {
      id: 'settings',
      label: 'System Settings',
      icon: Settings,
      show: hasPermission(PERMISSIONS.SETTINGS_VIEW) || hasPermission(PERMISSIONS.SETTINGS_MANAGE),
    },
  ];

  const visibleItems = navItems.filter((item) => item.show);

  return (
    <aside className="w-60 bg-white border-r border-slate-200 flex flex-col shrink-0 select-none">
      <div className="p-3 text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100">
        Workstation Modules
      </div>
      <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-semibold transition-colors text-left ${
                isActive
                  ? 'bg-blue-50 text-[#2563EB] font-bold border-l-2 border-[#2563EB]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#2563EB]' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
};
