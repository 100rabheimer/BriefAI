import React, { useRef, useState } from 'react';
import {
  Upload,
  FileText,
  Loader2,
  X,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from 'lucide-react';

const STYLES = [
  { id: 'executive', label: 'Executive' },
  { id: 'bullet', label: 'Bullet points' },
  { id: 'detailed', label: 'Detailed' },
];

const LENGTHS = [
  { id: 'short', label: 'Short' },
  { id: 'medium', label: 'Medium' },
  { id: 'long', label: 'Long' },
];

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function UploadPanel({
  documentData,
  pastedText,
  onPastedTextChange,
  inputMode,
  onInputModeChange,
  onFileSelected,
  onClearDocument,
  onLoadSample,
  style,
  onStyleChange,
  length,
  onLengthChange,
  focus,
  onFocusChange,
  onSummarize,
  isExtracting,
  isSummarizing,
}) {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) onFileSelected(file);
    e.target.value = '';
  };

  const activeWordCount =
    inputMode === 'paste'
      ? pastedText.trim()
        ? pastedText.trim().split(/\s+/).length
        : 0
      : documentData?.wordCount || 0;

  const canSummarize =
    !isExtracting &&
    !isSummarizing &&
    ((inputMode === 'paste' && pastedText.trim().length >= 20) ||
      (inputMode === 'upload' && Boolean(documentData)));

  return (
    <div className="flex flex-col">
      {/* Document input section */}
      <div className="border-b border-line pb-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex border-b border-line">
            <button
              type="button"
              onClick={() => onInputModeChange('upload')}
              className={`border-b-2 pb-2 pr-3 text-sm font-medium transition-colors ${
                inputMode === 'upload'
                  ? 'border-[var(--color-ink)] text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              Upload file
            </button>
            <button
              type="button"
              onClick={() => onInputModeChange('paste')}
              className={`border-b-2 px-3 pb-2 text-sm font-medium transition-colors ${
                inputMode === 'paste'
                  ? 'border-[var(--color-ink)] text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              Paste text
            </button>
          </div>

          <button
            type="button"
            onClick={onLoadSample}
            className="text-sm font-medium text-link underline-offset-2 hover:underline"
          >
            Load sample
          </button>
        </div>

        {inputMode === 'upload' ? (
          !documentData ? (
            <button
              type="button"
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex w-full cursor-pointer flex-col items-center justify-center rounded-[6px] border border-dashed px-4 py-10 text-center transition-colors ${
                isDragging
                  ? 'border-[var(--color-link)] surface-white'
                  : 'border-[var(--color-input-border)] surface-white hover:border-[var(--color-ink)]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp"
                onChange={handleFileChange}
                className="hidden"
              />
              {isExtracting ? (
                <>
                  <Loader2 className="mb-3 h-6 w-6 animate-spin text-ink" />
                  <p className="text-sm font-medium text-ink">Reading document…</p>
                  <p className="mt-1 text-xs text-muted">Extracting text and metadata</p>
                </>
              ) : (
                <>
                  <Upload className="mb-3 h-5 w-5 text-muted" />
                  <p className="text-sm font-medium text-ink">
                    Drop a file here, or <span className="text-link underline underline-offset-2">browse</span>
                  </p>
                  <p className="mt-1.5 text-xs text-muted">
                    PDF, DOCX, TXT, Markdown, PNG, JPG, or WEBP
                  </p>
                </>
              )}
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">
                      {documentData.fileName}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {[
                        documentData.fileType,
                        documentData.fileSize ? formatBytes(documentData.fileSize) : null,
                        documentData.pageCount
                          ? `${documentData.pageCount} ${documentData.pageCount === 1 ? 'page' : 'pages'}`
                          : null,
                        documentData.wordCount > 0
                          ? `${documentData.wordCount.toLocaleString()} words`
                          : null,
                        documentData.readingMinutes > 0
                          ? `~${documentData.readingMinutes} min read`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearDocument}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-muted hover:text-ink"
                  title="Remove document"
                  aria-label="Remove document"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {documentData.isImage && documentData.imageBase64 && (
                <div className="border-t border-line pt-3">
                  <img
                    src={`data:${documentData.imageMimeType || 'image/jpeg'};base64,${documentData.imageBase64}`}
                    alt={documentData.fileName}
                    className="mx-auto max-h-44 rounded-[6px] border border-line object-contain"
                  />
                </div>
              )}

              {documentData.isScannedPdf && (
                <div className="flex items-start gap-2 border-l-2 border-[var(--color-ink)] pl-3 text-xs text-muted">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" />
                  <span>
                    Scanned or image-based PDF detected. Pages will be analyzed directly with vision.
                  </span>
                </div>
              )}

              {documentData.truncated && (
                <div className="flex items-start gap-2 border-l-2 border-[var(--color-ink)] pl-3 text-xs text-muted">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" />
                  <span>
                    Document trimmed to the first 300,000 characters for processing.
                  </span>
                </div>
              )}

              {documentData.text && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowPreview((p) => !p)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline"
                  >
                    {showPreview ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    {showPreview ? 'Hide text preview' : 'Preview extracted text'}
                  </button>
                  {showPreview && (
                    <pre className="thin-scroll mt-2 max-h-44 overflow-y-auto whitespace-pre-wrap border-l-2 border-line pl-3 font-doc text-xs leading-relaxed text-muted">
                      {documentData.text.slice(0, 3500)}
                      {documentData.text.length > 3500 ? '\n\n… [preview truncated]' : ''}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )
        ) : (
          <div>
            <textarea
              value={pastedText}
              onChange={(e) => onPastedTextChange(e.target.value)}
              placeholder="Paste an article, lecture notes, report excerpt, or meeting transcript…"
              rows={8}
              className="ui-textarea thin-scroll resize-y"
            />
            <div className="mt-2 flex items-center justify-between text-xs text-muted">
              <span>{activeWordCount.toLocaleString()} words</span>
              {pastedText && (
                <button
                  type="button"
                  onClick={() => onPastedTextChange('')}
                  className="font-medium text-link hover:underline"
                >
                  Clear text
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Summary settings section */}
      <div className="space-y-5 pt-6">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-ink">Summary settings</h3>
          <span className="text-xs text-muted">Ctrl+Enter to run</span>
        </div>

        {/* Style */}
        <div>
          <label className="mb-2 block text-sm font-medium text-ink">Style</label>
          <div className="grid grid-cols-3 gap-2">
            {STYLES.map((opt) => {
              const active = style === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onStyleChange(opt.id)}
                  className={
                    active
                      ? 'ui-btn-primary px-2 text-xs sm:text-sm'
                      : 'ui-btn-secondary px-2 text-xs sm:text-sm'
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Length */}
        <div>
          <label className="mb-2 block text-sm font-medium text-ink">Length</label>
          <div className="grid grid-cols-3 gap-2">
            {LENGTHS.map((opt) => {
              const active = length === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onLengthChange(opt.id)}
                  className={active ? 'ui-btn-primary px-2' : 'ui-btn-secondary px-2'}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Focus area */}
        <div>
          <label htmlFor="focus-input" className="mb-2 block text-sm font-medium text-ink">
            Focus area <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="focus-input"
            type="text"
            value={focus}
            onChange={(e) => onFocusChange(e.target.value)}
            placeholder="e.g., key risks, dates, or definitions"
            className="ui-input"
          />
        </div>

        <div>
          <button
            type="button"
            onClick={onSummarize}
            disabled={!canSummarize}
            className="ui-btn-primary w-full"
          >
            {isSummarizing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Summarizing…
              </>
            ) : (
              'Summarize document'
            )}
          </button>
          {inputMode === 'paste' && pastedText.trim().length > 0 && pastedText.trim().length < 20 && (
            <p className="mt-2 text-xs text-muted">
              Paste at least 20 characters to generate a summary.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
