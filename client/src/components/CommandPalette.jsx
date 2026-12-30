import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, CornerDownLeft, X } from 'lucide-react';

export default function CommandPalette({ open, actions, onClose }) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const available = actions.filter((a) => !a.hidden);
    if (!q) return available;
    return available.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        (a.group && a.group.toLowerCase().includes(q)) ||
        (a.keywords && a.keywords.toLowerCase().includes(q))
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      const item = filtered[activeIndex];
      if (!item.disabled) {
        onClose();
        item.onSelect();
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
      <div
        className="fixed inset-0 bg-overlay"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search commands"
        onKeyDown={handleKeyDown}
        className="relative z-10 w-full max-w-lg overflow-hidden rounded-[6px] border border-line bg-page"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search commands…"
            aria-label="Search commands"
            className="h-[44px] flex-1 bg-transparent text-sm text-primary placeholder-[var(--muted)] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-muted hover:text-primary"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll max-h-80 overflow-y-auto p-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted">
              No matching commands.
            </div>
          ) : (
            <div className="divide-line">
              {filtered.map((item, idx) => {
                const Icon = item.icon;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      if (!item.disabled) {
                        onClose();
                        item.onSelect();
                      }
                    }}
                    className={`flex min-h-[44px] w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${
                      item.disabled
                        ? 'cursor-not-allowed opacity-40'
                        : isActive
                        ? 'bg-sidebar text-primary'
                        : 'text-primary hover:bg-sidebar'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {Icon && <Icon className="h-4 w-4 text-muted" />}
                      <div>
                        <div className="font-medium">{item.label}</div>
                        {item.group && (
                          <div className="text-xs text-muted">{item.group}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.shortcut && (
                        <span className="text-xs text-muted">{item.shortcut}</span>
                      )}
                      {isActive && !item.disabled && (
                        <CornerDownLeft className="h-3.5 w-3.5 text-muted" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-sidebar px-4 py-2 text-xs text-muted">
          <span>Up/down to navigate · Enter to select · Esc to close</span>
          <span>BriefAI</span>
        </div>
      </div>
    </div>
  );
}
