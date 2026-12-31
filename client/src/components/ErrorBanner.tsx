import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export default function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="text-sm font-medium text-rose-800 dark:text-rose-200">Something went wrong</div>
          <div className="text-sm text-rose-700 dark:text-rose-300/90 mt-0.5 break-words">{message}</div>
        </div>
      </div>
      {onRetry && (
        <button onClick={onRetry} className="btn-secondary !bg-white dark:!bg-navy-800 self-start sm:self-auto">
          <RefreshCw className="w-4 h-4" /> Retry
        </button>
      )}
    </div>
  );
}
