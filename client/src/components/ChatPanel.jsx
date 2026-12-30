import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Send,
  Loader2,
  Trash2,
  Copy,
  Check,
} from 'lucide-react';
import { normalizePdfBullets, renderInlineCode } from '../utils/textFormat.jsx';

export default function ChatPanel({
  messages,
  suggestedQuestions,
  quickActions = [],
  isAsking,
  onSend,
  onClear,
  hasDocument,
  ragScope = 'document',
  onRagScopeChange,
  onSelectCitationSpan,
  kbCount = 0,
}) {
  const [draft, setDraft] = useState('');
  const [copiedIdx, setCopiedIdx] = useState(null);
  const [expandedCitation, setExpandedCitation] = useState(null);
  const endRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isAsking]);

  const canQuery = ragScope === 'kb' ? kbCount > 0 : hasDocument;

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    const q = draft.trim();
    if (!q || isAsking || !canQuery) return;
    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = '44px';
    }
    onSend(q);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleCopyMessage = async (text, idx) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="flex h-full min-h-[380px] flex-col">
      {/* Scope bar */}
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex gap-4">
          <button
            type="button"
            onClick={() => onRagScopeChange?.('document')}
            className={`border-b-2 pb-1 text-xs font-medium transition-colors ${
              ragScope === 'document'
                ? 'border-[var(--button)] text-primary'
                : 'border-transparent text-muted hover:text-primary'
            }`}
          >
            This file
          </button>
          <button
            type="button"
            onClick={() => onRagScopeChange?.('kb')}
            className={`border-b-2 pb-1 text-xs font-medium transition-colors ${
              ragScope === 'kb'
                ? 'border-[var(--button)] text-primary'
                : 'border-transparent text-muted hover:text-primary'
            }`}
          >
            All files ({kbCount})
          </button>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-primary"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      {/* Scrollable messages */}
      <div className="thin-scroll min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <div className="py-8">
            <h3 className="font-doc text-lg font-semibold text-primary">
              {ragScope === 'kb'
                ? 'Ask across your saved files'
                : 'Ask a question about this document'}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              {ragScope === 'kb'
                ? kbCount > 0
                  ? `Search across ${kbCount} saved ${kbCount === 1 ? 'file' : 'files'} to get an answer with sources.`
                  : 'Open the My files tab and save a document first to ask across all your files.'
                : hasDocument
                ? 'Type a question below to get an answer based on this document.'
                : 'Upload a document or paste text first, then ask your question here.'}
            </p>

            {quickActions.length > 0 && ragScope === 'document' && (
              <div className="mt-4 flex flex-wrap gap-2">
                {quickActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onSend(act.prompt)}
                    disabled={!canQuery || isAsking}
                    className="ui-btn-secondary h-auto min-h-[36px] px-3 py-1.5 text-xs"
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            )}

            {suggestedQuestions?.length > 0 && ragScope === 'document' && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="mb-2 text-xs font-medium text-muted">Try asking</p>
                <div className="divide-line">
                  {suggestedQuestions.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onSend(q)}
                      disabled={!canQuery || isAsking}
                      className="block w-full py-2 text-left text-sm font-medium text-accent hover:underline disabled:opacity-45"
                    >
                      {normalizePdfBullets(q)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isUser = msg.role === 'user';
            const citations = msg.citations || [];
            return (
              <div
                key={idx}
                className="border-b border-line pb-4 last:border-b-0"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted">
                    {isUser ? 'You' : 'BriefAI'}
                  </span>
                  {!isUser && (
                    <button
                      type="button"
                      onClick={() => handleCopyMessage(msg.content, idx)}
                      className="inline-flex items-center gap-1 text-xs text-muted hover:text-primary"
                    >
                      {copiedIdx === idx ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>

                {isUser ? (
                  <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-primary">
                    {renderInlineCode(msg.content)}
                  </p>
                ) : (
                  <>
                    <div className="prose-summary prose-chat">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {normalizePdfBullets(msg.content)}
                      </ReactMarkdown>
                    </div>

                    {citations.length > 0 && (
                      <div className="mt-3 pt-2">
                        <p className="mb-1.5 text-xs font-medium text-muted">
                          Sources
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {citations.map((cit, cIdx) => {
                            const key = `${idx}-${cIdx}`;
                            const isOpen = expandedCitation === key;
                            const hasPosition =
                              typeof cit.start === 'number' &&
                              typeof cit.end === 'number' &&
                              cit.end > cit.start;
                            return (
                              <button
                                key={cIdx}
                                type="button"
                                onClick={() => {
                                  setExpandedCitation(isOpen ? null : key);
                                  if (hasPosition) {
                                    onSelectCitationSpan?.({ start: cit.start, end: cit.end });
                                  } else {
                                    onSelectCitationSpan?.(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-sidebar px-2 py-1 text-xs text-primary hover:border-[var(--text)]"
                              >
                                <span className={hasPosition ? 'ui-highlight font-semibold' : 'font-semibold text-primary'}>
                                  [{cit.index || cIdx + 1}]
                                </span>
                                <span className="max-w-[140px] truncate">{cit.fileName}</span>
                                <span className="text-muted">
                                  part {cit.chunkIndex + 1} · {cit.scorePercent}%
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {citations.map((cit, cIdx) => {
                          const key = `${idx}-${cIdx}`;
                          if (expandedCitation !== key) return null;
                          const hasPosition =
                            typeof cit.start === 'number' &&
                            typeof cit.end === 'number' &&
                            cit.end > cit.start;
                          return (
                            <div
                              key={`excerpt-${cIdx}`}
                              className="mt-2.5 border-l-2 border-[var(--button)] pl-3 text-sm"
                            >
                              <p className="mb-1 text-xs font-medium text-muted">
                                Source [{cit.index || cIdx + 1}] — {cit.fileName} (part {cit.chunkIndex + 1})
                              </p>
                              <p className="font-doc leading-relaxed text-primary">
                                {hasPosition ? (
                                  <mark className="ui-highlight whitespace-pre-wrap">
                                    {renderInlineCode(cit.excerpt)}
                                  </mark>
                                ) : (
                                  <span className="whitespace-pre-wrap">
                                    {renderInlineCode(cit.excerpt)}
                                  </span>
                                )}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })
        )}

        {isAsking && (
          <div className="flex items-center gap-2 py-2 text-sm text-muted" role="status">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Finding the answer…
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Fixed bottom input */}
      <form
        onSubmit={handleSubmit}
        className="mt-3 flex shrink-0 items-end gap-2 border-t border-line pt-3"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            e.target.style.height = '44px';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
          }}
          onKeyDown={handleKeyDown}
          disabled={!canQuery || isAsking}
          style={{ height: '44px' }}
          placeholder={
            canQuery
              ? ragScope === 'kb'
                ? 'Ask across your saved files…'
                : 'Ask a question…'
              : ragScope === 'kb'
              ? 'Save a file in My files first…'
              : 'Upload a document first…'
          }
          className="ui-input thin-scroll max-h-30 flex-1 resize-none py-2.5 leading-snug"
        />
        <button
          type="submit"
          disabled={!draft.trim() || !canQuery || isAsking}
          className="ui-btn-primary shrink-0 px-3"
          title="Send question"
          aria-label="Send question"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Ask</span>
        </button>
      </form>
    </div>
  );
}
