import React from 'react';
import { RiskBadge } from './StatusPill';

export default function HealthGauge({ score, classification, size = 220 }: { score: number | null | undefined; classification?: string; size?: number }) {
  const safeScore = typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : null;
  const radius = (size / 2) - 14;
  const circumference = 2 * Math.PI * radius;
  const progress = safeScore == null ? 0 : (safeScore / 100) * circumference;
  const color = safeScore == null ? '#64748b' : safeScore >= 70 ? '#10b981' : safeScore >= 40 ? '#f59e0b' : '#f43f5e';
  const track = 'currentColor';

  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="transform -rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={14} className="text-slate-200 dark:text-navy-700" stroke={track} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={14}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference - progress}
            style={{ transition: 'stroke-dashoffset 600ms ease, stroke 300ms ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">{safeScore == null ? '—' : Math.round(safeScore)}</div>
          <div className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400 mt-1">Health Score</div>
          <div className="mt-2 text-sm font-semibold" style={{ color }}>{classification || (safeScore == null ? 'Unavailable' : safeScore >= 70 ? 'Good' : safeScore >= 40 ? 'Moderate' : 'Poor')}</div>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" />Good 70-100</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" />Moderate 40-69</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500" />Poor 0-39</span>
      </div>
    </div>
  );
}
