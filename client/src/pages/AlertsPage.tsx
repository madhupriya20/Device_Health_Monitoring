import React from 'react';
import { Bell, CheckCheck, Filter, Inbox, RefreshCw } from 'lucide-react';
import { api } from '../api';
import type { Alert } from '../types';
import { useApp } from '../context/AppContext';
import Loading from '../components/Loading';
import ErrorBanner from '../components/ErrorBanner';
import AlertItem from '../components/AlertItem';

export default function AlertsPage() {
  const { refreshKey, pushToast } = useApp();
  const [alerts, setAlerts] = React.useState<Alert[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [filter, setFilter] = React.useState<'all' | 'unread'>('all');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.alerts({ unread_only: filter === 'unread', limit: 200 });
      setAlerts(res.alerts || []);
      setUnreadCount(res.unread_count ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load alerts.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  React.useEffect(() => { void load(); }, [load, refreshKey]);

  const markRead = async (id: number) => {
    try {
      await api.markAlertRead(id);
      setAlerts((prev) => prev.map((a) => a.alert_id === id ? { ...a, read: true } : a));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to mark alert as read.');
    }
  };

  const markAll = async () => {
    setBusy(true);
    try {
      const res = await api.markAllAlertsRead();
      setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
      setUnreadCount(0);
      pushToast('success', `Marked ${res.updated ?? 'all'} alerts as read.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to mark all as read.');
    } finally {
      setBusy(false);
    }
  };

  const counts = {
    total: alerts.length,
    high: alerts.filter((a) => a.severity === 'High').length,
    active: alerts.filter((a) => !a.resolved).length,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="page-title">Alerts & Notifications</h2>
          <p className="page-subtitle">Current and historical alerts from threshold rules, anomaly detection, and risk changes.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-navy-800 p-1">
            {(['all', 'unread'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${filter === f ? 'bg-white dark:bg-navy-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}>
                {f === 'all' ? 'All alerts' : `Unread${unreadCount ? ` (${unreadCount})` : ''}`}
              </button>
            ))}
          </div>
          <button className="btn-secondary" onClick={() => void load()} disabled={loading}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
          <button className="btn-primary" onClick={markAll} disabled={busy || unreadCount === 0}><CheckCheck className="w-4 h-4" />Mark all read</button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard icon={<Bell className="w-5 h-5" />} label="Alerts in view" value={counts.total} tone="default" />
        <StatCard icon={<Inbox className="w-5 h-5" />} label="Unread (global)" value={unreadCount} tone="info" />
        <StatCard icon={<Filter className="w-5 h-5" />} label="High severity in view" value={counts.high} tone="bad" />
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? <Loading label="Loading alerts..." /> : alerts.length === 0 ? (
        <div className="card p-10 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-navy-700 text-slate-400 flex items-center justify-center mx-auto mb-4"><Bell className="w-6 h-6" /></div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{filter === 'unread' ? 'No unread alerts' : 'No alerts yet'}</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 max-w-md mx-auto">
            {filter === 'unread' ? 'You are all caught up. Switch to "All alerts" to see history.' : 'Alerts will appear when threshold faults, anomalies, or risk conditions are detected by the monitoring system.'}
          </p>
        </div>
      ) : (
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">{filter === 'unread' ? 'Unread alerts' : 'Alert history'}</h3>
              <p className="card-subtitle">Showing {alerts.length} alert(s). Unread alerts are highlighted.</p>
            </div>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-navy-700/60">
            {alerts.map((a) => (
              <div key={a.alert_id} className={`px-5 ${!a.read ? 'bg-blue-50/40 dark:bg-blue-950/10' : ''}`}>
                <AlertItem alert={a} onMarkRead={markRead} compact />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number; tone: 'default' | 'info' | 'bad' }) {
  const tones = {
    default: 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300',
    info: 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300',
    bad: 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300',
  };
  return (
    <div className="card p-5 flex items-center gap-4">
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${tones[tone]}`}>{icon}</div>
      <div>
        <div className="text-2xl font-bold text-slate-900 dark:text-white">{value}</div>
        <div className="text-sm text-slate-500 dark:text-slate-400">{label}</div>
      </div>
    </div>
  );
}
