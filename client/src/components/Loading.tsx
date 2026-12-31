import React from 'react';

export default function Loading({ label = 'Loading...', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 ${compact ? 'py-6' : 'py-16'}`}>
      <div className="relative w-10 h-10">
        <div className="absolute inset-0 rounded-full border-2 border-slate-200 dark:border-navy-700" />
        <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-brand-600 animate-spin" />
      </div>
      <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
    </div>
  );
}
