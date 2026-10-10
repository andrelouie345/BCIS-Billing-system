import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Lock, LogOut, KeyRound, AlertCircle, Loader2 } from 'lucide-react';

interface LockScreenProps {
  apiBaseUrl: string;
}

export const LockScreen: React.FC<LockScreenProps> = ({ apiBaseUrl }) => {
  const { user, token, unlockScreen, logout } = useAuth();
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;

    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`${apiBaseUrl}/auth/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ password }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error?.message || 'Invalid password. Please try again.');
      } else {
        unlockScreen();
      }
    } catch (err: unknown) {
      setErrorMsg('Network error while verifying password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0F2747]/95 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden border border-slate-200">
        <div className="p-6 text-center space-y-3">
          <div className="inline-flex p-3 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Workstation Locked</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Logged in as <strong className="text-slate-800">{user?.fullName}</strong> ({user?.username})
            </p>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-red-700 text-xs flex items-center justify-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleUnlock} className="space-y-3 pt-2">
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <KeyRound className="w-4 h-4" />
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password to unlock"
                autoFocus
                required
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              />
            </div>

            <button
              type="submit"
              disabled={loading || !password.trim()}
              className="w-full py-2 bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-xs rounded transition-colors flex items-center justify-center gap-2 shadow-xs disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Unlocking...</span>
                </>
              ) : (
                <span>Unlock Workstation</span>
              )}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={logout}
              className="text-xs text-slate-500 hover:text-red-600 font-medium flex items-center justify-center gap-1 mx-auto transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out completely</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
