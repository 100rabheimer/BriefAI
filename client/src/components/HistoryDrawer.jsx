import React, { useMemo, useState } from 'react';
import { X, Trash2 } from 'lucide-react';

const STYLE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'executive', label: 'Executive' },
  { id: 'bullet', label: 'Bullet points' },
  { id: 'detailed', label: 'Detailed' },
];

function formatRelativeTime(iso) {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return new Date(iso).toLocaleDateString();
  } catch {
    return '';
  }
}

export default function HistoryDrawer({ open, items, onClose, onSelect, onDelete, onClearAll }) {
  const [search, setSearch] = useState('');
  const [styleFilter, setStyleFilter] = useState('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const itemStyle = (item.result?.meta?.style || 'executive').toLowerCase();
      if (styleFilter !== 'all' && itemStyle !== styleFilter) return false;
      if (!q) return true;
      const title = (item.result?.title || item.fileName || '').toLowerCase();
      const tldr = (item.result?.tldr || '').toLowerCase();
      return title.includes(q) || tldr.includes(q);
    });
  }, [items, search, styleFilter]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-overlay"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="History"
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-line bg-page"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="font-doc text-xl font-semibold text-primary">History</h2>
            <p className="mt-0.5 text-xs text-muted">
              {items.length} saved {items.length === 1 ? 'summary' : 'summaries'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {items.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="text-xs font-medium text-accent hover:underline"
              >
                Clear all
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="ui-btn-icon"
              aria-label="Close history"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="space-y-3 border-b border-line bg-sidebar px-5 py-4">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title or summary…"
              aria-label="Search history"
              className="ui-input"
            />
            <div className="flex flex-wrap gap-3">
              {STYLE_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStyleFilter(f.id)}
                  className={`border-b-2 pb-1 text-xs font-medium transition-colors ${
                    styleFilter === f.id
                      ? 'border-[var(--button)] text-primary'
                      : 'border-transparent text-muted hover:text-primary'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="thin-scroll flex-1 overflow-y-auto px-5">
          {items.length === 0 ? (
            <div className="py-12">
              <p className="font-doc text-base font-semibold text-primary">No summaries yet</p>
              <p className="mt-1 text-sm text-muted">
                Upload a document and select Summarize to see it saved here.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12">
              <p className="text-sm text-muted">
                No summaries match &ldquo;{search}&rdquo;. Try a different word.
              </p>
            </div>
          ) : (
            <ul className="divide-line">
              {filtered.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-2 py-4"
                >
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <h3 className="line-clamp-1 font-doc text-base font-semibold text-primary hover:underline">
                      {item.result?.title || item.result?.meta?.fileName || 'Document summary'}
                    </h3>
                    {item.result?.tldr && (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">
                        {item.result.tldr}
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-muted">
                      {(item.result?.meta?.style || 'executive').replace(/^./, (c) => c.toUpperCase())}
                      {item.result?.meta?.originalWords > 0
                        ? ` · ${item.result.meta.originalWords.toLocaleString()} words`
                        : ''}
                      {` · ${formatRelativeTime(item.createdAt)}`}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-muted hover:text-primary"
                    title="Delete summary"
                    aria-label="Delete summary"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
