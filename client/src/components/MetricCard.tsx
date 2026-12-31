import React from 'react';
import { Unavailable } from './StatusPill';

interface Props {
  title: string;
  value: string | React.ReactNode;
  subtitle?: string;
  icon: React.ReactNode;
  tone?: 'default' | 'good' | 'warn' | 'bad' | 'info';
  footer?: React.ReactNode;
}

const tones = {
  default: 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300',
  good: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300',
  warn: 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-300',
  bad: 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300',
  info: 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300',
};

export default function MetricCard({ title, value, subtitle, icon, tone = 'default', footer }: Props) {
  const unavailable = value === 'Unavailable';
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{title}</p>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tracking-tight break-words">
            {unavailable ? <Unavailable /> : value}
          </div>
          {subtitle && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{subtitle}</p>}
        </div>
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${tones[tone]}`}>
          {icon}
        </div>
      </div>
      {footer && <div className="mt-4 pt-3 border-t border-slate-100 dark:border-navy-700/60 text-xs text-slate-500 dark:text-slate-400">{footer}</div>}
    </div>
  );
}
