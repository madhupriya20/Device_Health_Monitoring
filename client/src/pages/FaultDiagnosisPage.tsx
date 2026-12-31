import React from 'react';
import { AlertTriangle, Filter, CheckCircle2, XCircle, Info } from 'lucide-react';
import { api } from '../api';
import type { Fault } from '../types';
import { useApp } from '../context/AppContext';
import Loading from '../components/Loading';
import ErrorBanner from '../components/ErrorBanner';
import FaultCard from '../components/FaultCard';
import { SeverityBadge, StatusPill } from '../components/StatusPill';

export default function FaultDiagnosisPage() {
  const { refreshKey } = useApp();
  const [faults, setFaults] = React.useState<Fault[]>([]);
  const [status, setStatus] = React.useState<'all' | 'active' | 'resolved'>('all');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [view, setView] = React.useState<'table' | 'cards'>('table');

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.faults(status);
      setFaults(res.faults || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load faults.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  React.useEffect(() => { void load(); }, [load, refreshKey]);

  const activeCount = faults.filter((f) => f.status === 'Active').length;
  const resolvedCount = faults.filter((f) => f.status === 'Resolved').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="page-title">Fault Diagnosis</h2>
          <p className="page-subtitle">Rule-based fault detection from real system readings. Each fault includes the trigger reading, threshold, cause, and recommended action.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-navy-800 p-1">
            {(['all', 'active', 'resolved'] as const).map((s) => (
              <button key={s} onClick={() => setStatus(s)} className={`px-3 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${status === s ? 'bg-white dark:bg-navy-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}>
                {s}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-navy-800 p-1">
            {(['table', 'cards'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={`px-3 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${view === v ? 'bg-white dark:bg-navy-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}>{v}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SummaryCard label="Total faults (current filter)" value={String(faults.length)} icon={<AlertTriangle className="w-5 h-5" />} tone="default" />
        <SummaryCard label="Active" value={String(status === 'all' ? activeCount : status === 'active' ? faults.length : 0)} icon={<XCircle className="w-5 h-5" />} tone="bad" />
        <SummaryCard label="Resolved" value={String(status === 'all' ? resolvedCount : status === 'resolved' ? faults.length : 0)} icon={<CheckCircle2 className="w-5 h-5" />} tone="good" />
      </div>

      <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/20 p-4 flex gap-3">
        <Info className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
        <div className="text-sm text-blue-800 dark:text-blue-200 leading-relaxed">
          <span className="font-semibold">Plain-language explanation:</span> A fault is recorded when a real monitored value crosses a configured threshold (for example, high CPU, low storage, high temperature). "Active" means the condition is still present in recent readings; "Resolved" means later readings returned to a safe range. This page does not predict future hardware failure.
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? <Loading label="Loading faults..." /> : faults.length === 0 ? (
        <div className="card p-10 text-center">
          <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-4"><CheckCircle2 className="w-6 h-6" /></div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">No faults found</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 max-w-md mx-auto">
            {status === 'active' ? 'There are no active faults for the current filter. If monitoring is running and values are healthy, this is expected.' : 'No fault records match this filter yet.'}
          </p>
        </div>
      ) : view === 'cards' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {faults.map((f) => <FaultCard key={f.fault_id} fault={f} />)}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Fault ID</th>
                  <th>Fault</th>
                  <th>Component</th>
                  <th>Current reading</th>
                  <th>Threshold</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Detected</th>
                  <th>Cause / Solution</th>
                </tr>
              </thead>
              <tbody>
                {faults.map((f) => (
                  <tr key={f.fault_id}>
                    <td className="font-mono text-xs text-slate-500">#{f.fault_id}</td>
                    <td>
                      <div className="font-medium text-slate-800 dark:text-slate-100">{f.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{f.type}</div>
                    </td>
                    <td>{f.affected_component}</td>
                    <td className="font-medium">{f.current_reading}</td>
                    <td className="text-slate-600 dark:text-slate-300">{f.threshold}</td>
                    <td><SeverityBadge severity={f.severity} /></td>
                    <td><StatusPill status={f.status} /></td>
                    <td className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{new Date(f.detected_at).toLocaleString()}</td>
                    <td className="min-w-[280px]">
                      <div className="text-xs text-slate-600 dark:text-slate-300"><span className="font-medium">Cause:</span> {f.possible_cause}</div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 mt-1"><span className="font-medium">Fix:</span> {f.recommendation}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value, icon, tone }: { label: string; value: string; icon: React.ReactNode; tone: 'default' | 'good' | 'bad' }) {
  const tones = {
    default: 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300',
    good: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300',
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
