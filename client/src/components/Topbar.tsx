import React from 'react';
import { Bell, Menu, Moon, Sun, Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { api } from '../api';
import type { MonitorStatus } from '../types';

const titles: Record<string, { title: string; subtitle: string }> = {
  '/': { title: 'Dashboard', subtitle: 'Real-time device health overview and current condition summary.' },
  '/monitoring': { title: 'Live Monitoring', subtitle: 'Detailed live sensor readings, process activity, and monitoring controls.' },
  '/faults': { title: 'Fault Diagnosis', subtitle: 'Rule-based detected faults with causes, thresholds, and recommendations.' },
  '/predictions': { title: 'Predictive Analysis', subtitle: 'ML anomaly detection and risk classification based on real collected data.' },
  '/alerts': { title: 'Alerts & Notifications', subtitle: 'Threshold, anomaly, and risk alerts with read/unread tracking.' },
  '/history': { title: 'Historical Performance', subtitle: 'Trends, comparisons, and recurring abnormal patterns over time.' },
  '/reports': { title: 'Reports & Settings', subtitle: 'Generate PDF reports and configure monitoring thresholds and preferences.' },
};

export default function Topbar({ onMenu }: { onMenu: () => void }) {
  const { theme, toggleTheme, user, triggerRefresh, pushToast } = useApp();
  const location = useLocation();
  const meta = titles[location.pathname] || { title: 'PulseGuard', subtitle: 'Device health monitoring.' };
  const [monitoring, setMonitoring] = React.useState<MonitorStatus | null>(null);
  const [apiOk, setApiOk] = React.useState<boolean | null>(null);
  const [busy, setBusy] = React.useState(false);

  const loadStatus = React.useCallback(async () => {
    try {
      const res = await api.healthCheck();
      setMonitoring(res.monitoring);
      setApiOk(true);
    } catch {
      setApiOk(false);
    }
  }, []);

  React.useEffect(() => {
    void loadStatus();
    const t = window.setInterval(() => void loadStatus(), 15000);
    return () => window.clearInterval(t);
  }, [loadStatus]);

  const handleRefresh = async () => {
    setBusy(true);
    triggerRefresh();
    await loadStatus();
    setTimeout(() => setBusy(false), 500);
  };

  const pill = monitoring?.running && !monitoring.paused
    ? { label: 'Monitoring active', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300', dot: 'bg-emerald-500' }
    : monitoring?.paused
      ? { label: 'Monitoring paused', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300', dot: 'bg-amber-500' }
      : { label: 'Monitoring stopped', cls: 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300', dot: 'bg-slate-400' };

  return (
    <header className="sticky top-0 z-30 bg-white/90 dark:bg-navy-900/90 backdrop-blur border-b border-slate-200 dark:border-navy-700/60">
      <div className="h-16 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button className="lg:hidden p-2 -ml-2 rounded-lg hover:bg-slate-100 dark:hover:bg-navy-800 text-slate-600 dark:text-slate-300" onClick={onMenu} aria-label="Open menu">
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white truncate">{meta.title}</h1>
              <span className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${pill.cls}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${pill.dot} ${monitoring?.running && !monitoring.paused ? 'animate-pulse' : ''}`} />
                {pill.label}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden md:block">{meta.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mr-1" title={apiOk ? 'API reachable' : 'API unreachable'}>
            {apiOk === false ? <WifiOff className="w-4 h-4 text-rose-500" /> : <Wifi className="w-4 h-4 text-emerald-500" />}
            <span className="hidden lg:inline">{apiOk === false ? 'API offline' : 'API connected'}</span>
          </div>

          <button onClick={handleRefresh} className="btn-ghost !px-2.5" title="Refresh data" aria-label="Refresh data">
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
          </button>

          <button onClick={toggleTheme} className="btn-ghost !px-2.5" title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="hidden sm:flex items-center gap-2 pl-2 ml-1 border-l border-slate-200 dark:border-navy-700/60">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center text-xs font-bold">
              {(user?.displayName || user?.username || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="hidden xl:block leading-tight">
              <div className="text-sm font-medium text-slate-800 dark:text-slate-100">{user?.displayName || user?.username}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Signed in</div>
            </div>
          </div>
        </div>
      </div>
      <div className="sm:hidden px-4 pb-2 -mt-1">
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${pill.cls}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} />
          {pill.label}
        </span>
      </div>
    </header>
  );
}
