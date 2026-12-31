import React from 'react';

export function StatusPill({ status }: { status: 'Active' | 'Resolved' | string }) {
  const active = status === 'Active';
  return (
    <span className={`badge ${active ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-rose-500' : 'bg-emerald-500'}`} />
      {status}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: 'Low' | 'Medium' | 'High' | string }) {
  const map: Record<string, string> = {
    High: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
    Medium: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    Low: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  };
  return <span className={`badge ${map[severity] || 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300'}`}>{severity}</span>;
}

export function RiskBadge({ level }: { level: 'Low' | 'Medium' | 'High' | string }) {
  const map: Record<string, { cls: string; dot: string; label: string }> = {
    High: { cls: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800/60', dot: 'bg-rose-500', label: 'High Risk' },
    Medium: { cls: 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60', dot: 'bg-amber-500', label: 'Medium Risk' },
    Low: { cls: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60', dot: 'bg-emerald-500', label: 'Low Risk' },
  };
  const s = map[level] || { cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-navy-700 dark:text-slate-300 dark:border-navy-600', dot: 'bg-slate-400', label: String(level) };
  return (
    <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold border ${s.cls}`}>
      <span className={`w-2 h-2 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

export function Unavailable({ reason }: { reason?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-slate-400 dark:text-slate-500" title={reason || 'Sensor unavailable on this device'}>
      <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
      Unavailable
    </span>
  );
}
