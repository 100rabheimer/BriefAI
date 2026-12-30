import React from 'react';

export default function SummarySkeleton() {
  return (
    <div className="space-y-5" role="status" aria-live="polite">
      <div className="space-y-2.5 border-b border-line pb-4">
        <div className="skeleton-block h-3 w-28" />
        <div className="skeleton-block h-7 w-3/4" />
      </div>

      <div className="grid grid-cols-3 gap-3 border-b border-line pb-4">
        <div className="space-y-1.5">
          <div className="skeleton-block h-3 w-14" />
          <div className="skeleton-block h-5 w-12" />
        </div>
        <div className="space-y-1.5">
          <div className="skeleton-block h-3 w-14" />
          <div className="skeleton-block h-5 w-16" />
        </div>
        <div className="space-y-1.5">
          <div className="skeleton-block h-3 w-16" />
          <div className="skeleton-block h-5 w-14" />
        </div>
      </div>

      <div className="space-y-2 border-l-2 border-line pl-3.5">
        <div className="skeleton-block h-3 w-20" />
        <div className="skeleton-block h-4 w-full" />
        <div className="skeleton-block h-4 w-5/6" />
      </div>

      <div className="space-y-2.5 pt-1">
        <div className="skeleton-block h-4 w-36" />
        <div className="skeleton-block h-4 w-full" />
        <div className="skeleton-block h-4 w-11/12" />
        <div className="skeleton-block h-4 w-4/5" />
      </div>

      <p className="text-sm text-muted">
        Generating your summary…
      </p>
    </div>
  );
}
