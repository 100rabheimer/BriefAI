import React from 'react';
import { X } from 'lucide-react';

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-start gap-2.5 rounded-[6px] border px-3.5 py-3 text-sm ${
            toast.type === 'error'
              ? 'ui-error'
              : 'border-line bg-page text-primary'
          }`}
        >
          <div className="min-w-0 flex-1 leading-snug">{toast.message}</div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] text-muted hover:text-primary"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
