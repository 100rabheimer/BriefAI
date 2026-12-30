import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Copy,
  Download,
  ChevronDown,
  AlertTriangle,
} from 'lucide-react';
import {
  buildPlainTextReport,
  exportAsMarkdown,
  exportAsPdf,
  exportAsText,
} from '../utils/exportUtils.js';
import { normalizePdfBullets, renderInlineCode } from '../utils/textFormat.jsx';

export default function SummaryPanel({ result, onAskQuestion, onNotify }) {
  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainTextReport(result));
      setCopied(true);
      onNotify?.('Summary copied to clipboard.', 'success');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify?.('Could not copy. Select the text and copy manually.', 'error');
    }
  };

  const handleExport = (type) => {
    setExportOpen(false);
    if (type === 'pdf') {
      exportAsPdf(result);
      onNotify?.('Downloaded PDF file.', 'success');
    } else if (type === 'md') {
      exportAsMarkdown(result);
      onNotify?.('Downloaded Markdown file.', 'success');
    } else {
      exportAsText(result);
      onNotify?.('Downloaded text file.', 'success');
    }
  };

  const meta = result.meta || {};
  const compression = Math.min(100, Math.max(0, meta.compressionPercent ?? 0));
  const styleLabel = meta.style
    ? meta.style.charAt(0).toUpperCase() + meta.style.slice(1)
    : 'Executive';
  const lengthLabel = meta.length
    ? meta.length.charAt(0).toUpperCase() + meta.length.slice(1)
    : 'Medium';

  return (
    <article className="space-y-5">
      {meta.fallbackNotice && (
        <div className="flex items-start gap-2.5 border-l-2 border-line pl-3 text-sm text-muted">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>{meta.fallbackNotice}</span>
        </div>
      )}

      {/* Heading & export actions */}
      <div className="flex flex-col gap-3 border-b border-line pb-4">
        <div className="min-w-0">
          <p className="mb-1 text-xs text-muted">
            {styleLabel} summary · {lengthLabel}
            {meta.cached ? ' · Cached' : ''}
          </p>
          <h2 className="font-doc text-xl font-semibold leading-snug text-primary">
            {normalizePdfBullets(result.title || meta.fileName || 'Document summary')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="ui-btn-secondary"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 text-muted" />
                Copy
              </>
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportOpen((o) => !o)}
              className="ui-btn-primary"
              aria-expanded={exportOpen}
              aria-haspopup="menu"
            >
              <Download className="h-4 w-4" />
              Export
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {exportOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setExportOpen(false)} />
                <div
                  role="menu"
                  className="absolute left-0 z-20 mt-1.5 w-48 rounded-[6px] border border-line bg-page p-1 sm:left-auto sm:right-0"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExport('pdf')}
                    className="ui-btn-secondary w-full justify-start border-transparent px-3"
                  >
                    Download PDF (.pdf)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExport('md')}
                    className="ui-btn-secondary w-full justify-start border-transparent px-3"
                  >
                    Markdown (.md)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExport('txt')}
                    className="ui-btn-secondary w-full justify-start border-transparent px-3"
                  >
                    Plain text (.txt)
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Metrics */}
      {meta.originalWords > 0 && (
        <dl className="grid grid-cols-3 gap-3 border-b border-line pb-4">
          <div>
            <dt className="text-xs text-muted">Shorter by</dt>
            <dd className="mt-0.5 text-base font-semibold text-primary">{compression}%</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Words</dt>
            <dd className="mt-0.5 text-base font-semibold text-primary">
              {meta.summaryWords?.toLocaleString() || 0}{' '}
              <span className="text-xs font-normal text-muted">
                / {meta.originalWords.toLocaleString()}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Time saved</dt>
            <dd className="mt-0.5 text-base font-semibold text-primary">
              {meta.timeSavedMinutes > 0 ? `~${meta.timeSavedMinutes} min` : '< 1 min'}
            </dd>
          </div>
        </dl>
      )}

      {/* Brief overview */}
      {result.tldr && (
        <div className="border-l-2 border-[var(--button)] pl-3.5">
          <p className="mb-1 text-xs font-semibold text-muted">In short</p>
          <p className="font-doc text-base font-medium leading-relaxed text-primary">
            {renderInlineCode(result.tldr)}
          </p>
        </div>
      )}

      {/* Main summary */}
      <div className="border-t border-line pt-5">
        <div className="prose-summary max-w-[70ch]">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {normalizePdfBullets(result.summary || '')}
          </ReactMarkdown>
        </div>
      </div>

      {/* Key points */}
      {result.keyTakeaways?.length > 0 && (
        <section className="border-t border-line pt-5">
          <h3 className="mb-3 font-doc text-lg font-semibold text-primary">
            Key points
          </h3>
          <ol className="space-y-2.5 font-doc text-[0.97rem] leading-relaxed text-primary">
            {result.keyTakeaways.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <span className="mt-0.5 w-5 shrink-0 font-ui text-xs font-semibold text-muted">
                  {idx + 1}.
                </span>
                <span>{renderInlineCode(item)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Compact keyword chips */}
      {result.keywords?.length > 0 && (
        <section className="border-t border-line pt-5">
          <p className="mb-2.5 text-xs font-medium text-muted">
            Keywords (select one to ask about it)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {result.keywords.map((kw, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  onAskQuestion?.(`Explain the role and key details of "${kw}" in this document.`)
                }
                className="rounded-[6px] border border-line bg-sidebar px-2.5 py-1 text-xs font-medium text-primary hover:border-[var(--text)]"
              >
                {normalizePdfBullets(kw)}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Follow-up questions */}
      {result.suggestedQuestions?.length > 0 && (
        <section className="border-t border-line pt-5">
          <p className="mb-2 text-xs font-medium text-muted">
            Suggested questions
          </p>
          <div className="divide-line">
            {result.suggestedQuestions.map((q, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onAskQuestion(q)}
                className="block w-full py-2 text-left text-sm font-medium text-accent hover:underline"
              >
                {normalizePdfBullets(q)}
              </button>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
