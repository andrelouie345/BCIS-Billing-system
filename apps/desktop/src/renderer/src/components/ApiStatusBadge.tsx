import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { HealthResponse } from '@bcis/shared';
import { Wifi, WifiOff, AlertCircle, RefreshCw } from 'lucide-react';

interface ApiStatusBadgeProps {
  apiBaseUrl: string;
  onOpenSettings: () => void;
}

export const ApiStatusBadge: React.FC<ApiStatusBadgeProps> = ({ apiBaseUrl, onOpenSettings }) => {
  const { data, isError, isLoading, refetch, isFetching } = useQuery<HealthResponse>({
    queryKey: ['health', apiBaseUrl],
    queryFn: async () => {
      const res = await fetch(`${apiBaseUrl}/health`);
      if (!res.ok) {
        throw new Error(`API returned HTTP ${res.status}`);
      }
      return res.json();
    },
    refetchInterval: 10000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-slate-100 text-slate-600 text-xs font-medium">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>Connecting to API...</span>
      </div>
    );
  }

  if (isError || !data || data.status === 'down') {
    return (
      <div className="flex items-center gap-2">
        <button
          onClick={onOpenSettings}
          className="flex items-center gap-2 px-3 py-1.5 rounded bg-red-50 border border-red-200 text-red-700 text-xs font-medium hover:bg-red-100 transition-colors"
        >
          <WifiOff className="w-3.5 h-3.5 text-red-600" />
          <span>API Disconnected ({apiBaseUrl})</span>
        </button>
        <button
          onClick={() => refetch()}
          title="Retry Connection"
          className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </div>
    );
  }

  const isDbDegraded = !data.database.connected;

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={onOpenSettings}
        className={`flex items-center gap-2 px-3 py-1.5 rounded border text-xs font-medium transition-colors ${
          isDbDegraded
            ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
        }`}
      >
        {isDbDegraded ? (
          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
        ) : (
          <Wifi className="w-3.5 h-3.5 text-emerald-600" />
        )}
        <span>
          LAN API: {apiBaseUrl} {isDbDegraded ? '(DB Down)' : `(${data.database.latencyMs ?? 0}ms)`}
        </span>
      </button>
    </div>
  );
};
