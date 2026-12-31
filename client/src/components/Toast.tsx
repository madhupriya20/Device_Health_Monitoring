import React from 'react';
import { X, CheckCircle2, AlertCircle, Info, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';

const styles = {
  success: { wrap: 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/70 dark:border-emerald-800 dark:text-emerald-200', icon: CheckCircle2 },
  error: { wrap: 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/70 dark:border-rose-800 dark:text-rose-200', icon: AlertCircle },
  info: { wrap: 'bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-950/70 dark:border-blue-800 dark:text-blue-200', icon: Info },
  warning: { wrap: 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/70 dark:border-amber-800 dark:text-amber-200', icon: AlertTriangle },
} as const;

export default function ToastHost() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 w-[min(92vw,380px)] pointer-events-none">
      {toasts.map((t) => {
        const s = styles[t.type];
        const Icon = s.icon;
        return (
          <div key={t.id} className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-lg ${s.wrap}`}>
            <Icon className="w-4.5 h-4.5 mt-0.5 flex-shrink-0" />
            <div className="text-sm flex-1 leading-snug">{t.message}</div>
            <button onClick={() => dismissToast(t.id)} className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 flex-shrink-0" aria-label="Dismiss">
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
