import React from 'react';
import { SeverityBadge } from './StatusPill';
import { timeAgo } from '../api';
import type { Alert } from '../types';
import { Bell, Check, AlertTriangle, Activity, ShieldAlert } from 'lucide-react';

const sourceMeta = {
  threshold: { label: 'Threshold', icon: AlertTriangle, cls: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20' },
  anomaly: { label: 'Anomaly', icon: Activity, cls: 'text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/20' },
  risk: { label: 'Risk', icon: ShieldAlert, cls: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/20' },
} as const;

export default function AlertItem({ alert, onMarkRead, compact = false }: { alert: Alert; onMarkRead?: (id: number) => void; compact?: boolean }) {
  const meta = sourceMeta[alert.source] || sourceMeta.threshold;
  const Icon = meta.icon;
  return (
    <div className={`flex items-start gap-3 ${compact ? 'py-3' : 'p-4 rounded-lg border border-slate-100 dark:border-navy-700/50 bg-white dark:bg-navy-800/40'} ${!alert.read ? '' : 'opacity-90'}`}>
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${meta.cls}`}>
        <Icon className="w-4.5 h-4.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {!alert.read && <span className="w-2 h-2 rounded-full bg-brand-500 flex-shrink-0" title="Unread" />}
              <p className={`text-sm ${alert.read ? 'text-slate-600 dark:text-slate-300' : 'text-slate-800 dark:text-slate-100 font-medium'} leading-snug`}>{alert.message}</p>
            </div>
            <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-navy-700 text-slate-600 dark:text-slate-300 font-medium">{meta.label}</span>
              <SeverityBadge severity={alert.severity} />
              <span>{new Date(alert.timestamp).toLocaleString()}</span>
              <span className="text-slate-400 dark:text-slate-500">({timeAgo(alert.timestamp)})</span>
              {alert.resolved && <span className="text-emerald-600 dark:text-emerald-400 font-medium">Resolved</span>}
            </div>
          </div>
          {onMarkRead && !alert.read && (
            <button onClick={() => onMarkRead(alert.alert_id)} className="btn-ghost !px-2 !py-1.5 text-xs flex-shrink-0" title="Mark as read">
              <Check className="w-4 h-4" /> <span className="hidden sm:inline">Mark read</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
