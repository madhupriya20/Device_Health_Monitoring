import React from 'react';
import { SeverityBadge, StatusPill } from './StatusPill';
import type { Fault } from '../types';
import { Wrench, Clock, Cpu } from 'lucide-react';

export default function FaultCard({ fault }: { fault: Fault }) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-mono text-slate-400 dark:text-slate-500">#{fault.fault_id}</span>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{fault.name}</h3>
            <StatusPill status={fault.status} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{fault.type} · {fault.affected_component}</p>
        </div>
        <SeverityBadge severity={fault.severity} />
      </div>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div className="bg-slate-50 dark:bg-navy-900/40 rounded-lg p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">Current reading</div>
          <div className="mt-1 font-medium text-slate-800 dark:text-slate-100">{fault.current_reading}</div>
        </div>
        <div className="bg-slate-50 dark:bg-navy-900/40 rounded-lg p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">Threshold</div>
          <div className="mt-1 font-medium text-slate-800 dark:text-slate-100">{fault.threshold}</div>
        </div>
      </div>
      <div className="mt-4 space-y-2 text-sm">
        <p className="text-slate-600 dark:text-slate-300"><span className="font-medium text-slate-700 dark:text-slate-200">Possible cause:</span> {fault.possible_cause}</p>
        <p className="text-slate-600 dark:text-slate-300 flex gap-2"><Wrench className="w-4 h-4 text-brand-500 flex-shrink-0 mt-0.5" /><span><span className="font-medium text-slate-700 dark:text-slate-200">Recommended:</span> {fault.recommendation}</span></p>
      </div>
      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-navy-700/60 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <Clock className="w-3.5 h-3.5" />
        <span>Detected {new Date(fault.detected_at).toLocaleString()}</span>
        {fault.resolved_at && <span className="ml-auto text-emerald-600 dark:text-emerald-400">Resolved {new Date(fault.resolved_at).toLocaleString()}</span>}
      </div>
    </div>
  );
}
