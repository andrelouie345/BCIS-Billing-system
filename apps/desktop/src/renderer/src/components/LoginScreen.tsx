import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Building2, Lock, User, AlertCircle, Loader2 } from 'lucide-react';

interface LoginScreenProps {
  apiBaseUrl: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ apiBaseUrl }) => {
  const { login } = useAuth();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('Admin12345!');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) return;

    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`${apiBaseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error?.message || 'Login failed. Please check your credentials.');
      } else {
        login(data.token, data.user);
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? `Cannot reach API server at ${apiBaseUrl}. Ensure API is running.`
          : 'Network error occurred.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleQuickFill = (user: string, pass: string) => {
    setUsername(user);
    setPassword(pass);
    setErrorMsg(null);
  };

  return (
    <div className="min-h-screen bg-[#0F2747] flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200">
        {/* Header Branding */}
        <div className="bg-[#0F2747] p-6 text-white text-center border-b border-slate-800">
          <div className="inline-flex p-3 rounded-xl bg-[#2563EB] text-white shadow-md mb-3">
            <Building2 className="w-8 h-8" />
          </div>
          <h1 className="text-base font-bold tracking-wide">
            BUKIDNON CABLE & INTERNET SERVICES
          </h1>
          <p className="text-xs text-blue-200 mt-1">
            Subscription Billing & Collection System (BCIS)
          </p>
        </div>

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="text-center pb-1">
            <h2 className="text-sm font-bold text-slate-800">Sign in to your workstation</h2>
            <p className="text-xs text-slate-500">Connected to LAN API: {apiBaseUrl}</p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Username</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <User className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                required
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Password</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Lock className="w-4 h-4" />
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                required
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-xs rounded transition-colors flex items-center justify-center gap-2 shadow-xs disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Authenticating...</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>

          {/* Quick Demo Switcher */}
          <div className="pt-4 border-t border-slate-100">
            <p className="text-[11px] font-semibold text-slate-500 text-center mb-2">
              Quick Role Switcher (Demonstration & Testing)
            </p>
            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => handleQuickFill('admin', 'Admin12345!')}
                className="py-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-center font-medium"
              >
                Admin
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('cashier1', 'Cashier12345!')}
                className="py-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-center font-medium"
              >
                Cashier
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('supervisor1', 'Super12345!')}
                className="py-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-center font-medium"
              >
                Supervisor
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('auditor1', 'Audit12345!')}
                className="py-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-center font-medium"
              >
                Auditor
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('tech1', 'Tech12345!')}
                className="py-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-center font-medium"
              >
                Technician
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('viewer1', 'Viewer12345!')}
                className="py-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-center font-medium"
              >
                Viewer
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
