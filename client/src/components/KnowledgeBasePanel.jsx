import React from 'react';
import {
  Plus,
  Trash2,
  FileText,
  Loader2,
} from 'lucide-react';

export default function KnowledgeBasePanel({
  documents,
  hasActiveText,
  activeFileName,
  isIndexing,
  onIndexActive,
  onDeleteDoc,
  onAskKnowledgeBase,
}) {
  const totalChunks = documents.reduce((sum, d) => sum + (d.chunkCount || 0), 0);
  const totalWords = documents.reduce((sum, d) => sum + (d.wordCount || 0), 0);

  return (
    <div className="flex h-full min-h-[380px] flex-col">
      <div className="flex flex-col gap-3 border-b border-line pb-4">
        <div>
          <h3 className="font-doc text-lg font-semibold text-primary">
            My files
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Save documents here so you can ask questions across all of them at once.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onIndexActive}
            disabled={!hasActiveText || isIndexing}
            className="ui-btn-primary w-full"
          >
            {isIndexing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                <span className="truncate">
                  {hasActiveText ? `Save "${activeFileName}"` : 'Save active document'}
                </span>
              </>
            )}
          </button>
          {documents.length > 0 && (
            <button
              type="button"
              onClick={onAskKnowledgeBase}
              className="ui-btn-secondary w-full"
            >
              Ask across my files
            </button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2 border-b border-line py-3.5">
        <div>
          <dt className="text-xs text-muted">Files</dt>
          <dd className="mt-0.5 text-base font-semibold text-primary">{documents.length}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Parts</dt>
          <dd className="mt-0.5 text-base font-semibold text-primary">
            {totalChunks.toLocaleString()}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Words</dt>
          <dd className="mt-0.5 text-base font-semibold text-primary">
            {totalWords.toLocaleString()}
          </dd>
        </div>
      </dl>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pt-1">
        {documents.length === 0 ? (
          <div className="py-10">
            <p className="font-doc text-base font-semibold text-primary">
              No saved files yet
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              Upload a document or paste text, then select Save active document above.
            </p>
          </div>
        ) : (
          <ul className="divide-line">
            {documents.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between gap-2 py-3"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-primary">
                      {doc.fileName}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {doc.fileType || 'Text'} · {doc.chunkCount} parts ·{' '}
                      {(doc.wordCount || 0).toLocaleString()} words
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteDoc(doc.id)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-muted hover:text-primary"
                  title="Remove file"
                  aria-label={`Remove ${doc.fileName}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
