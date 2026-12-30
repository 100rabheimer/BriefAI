import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Loader2, Check, Trash2 } from 'lucide-react';
import { renderInlineCode } from '../utils/textFormat.jsx';

export default function TeachBackPanel({
  hasDocument,
  activeFileName,
  weakTopics = [],
  onEvaluate,
  onMarkMastered,
  onDeleteWeakTopic,
  onHighlightSpan,
}) {
  const [topic, setTopic] = useState('');
  const [explanation, setExplanation] = useState('');
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const recognitionRef = useRef(null);

  const SpeechRecognition =
    typeof window !== 'undefined' &&
    (window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const toggleVoice = () => {
    if (!SpeechRecognition) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) {
        setExplanation((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };

    recognition.onerror = () => {
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!hasDocument) {
      setError('Upload or paste a document first.');
      return;
    }
    if (explanation.trim().length < 15) {
      setError('Write at least a sentence or two explaining what you understood.');
      return;
    }
    setIsEvaluating(true);
    try {
      const res = await onEvaluate({
        topic: topic.trim(),
        explanation: explanation.trim(),
      });
      setFeedback(res);
    } catch (err) {
      setError(err.message || 'Could not check your explanation.');
    } finally {
      setIsEvaluating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Weak topics saved for revision */}
      {weakTopics.length > 0 && (
        <section className="border-b border-line pb-5">
          <div className="mb-2.5 flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-primary">
              Topics to revise ({weakTopics.length})
            </h3>
            <span className="text-xs text-muted">From your past checks</span>
          </div>
          <ul className="divide-line">
            {weakTopics.slice(0, 5).map((wt) => (
              <li key={wt.id} className="flex items-start justify-between gap-2 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setTopic(wt.topic);
                    setFeedback(null);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="text-xs font-semibold text-primary hover:underline">
                    {wt.topic}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted">
                    {wt.missedPoint}
                  </p>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onMarkMastered(wt.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-line bg-page text-muted hover:text-primary"
                    title="Mark revised"
                    aria-label="Mark revised"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteWeakTopic(wt.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-muted hover:text-primary"
                    title="Remove"
                    aria-label="Remove topic"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Teach-back form */}
      <form onSubmit={handleSubmit} className="space-y-3 border-b border-line pb-5">
        <div>
          <h3 className="font-doc text-lg font-semibold text-primary">
            Now you explain
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {hasDocument
              ? `Explain what you understood from "${activeFileName}" in your own words. BriefAI checks what is right and what was missed.`
              : 'Upload or paste a document first to test your understanding.'}
          </p>
        </div>

        <div>
          <label htmlFor="teach-topic" className="mb-1 block text-xs font-medium text-muted">
            Topic (optional)
          </label>
          <input
            id="teach-topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            disabled={!hasDocument || isEvaluating}
            placeholder="e.g., Unit 2 paging or termination clause"
            className="ui-input"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor="teach-explanation" className="text-xs font-medium text-muted">
              Your explanation
            </label>
            {SpeechRecognition && (
              <button
                type="button"
                onClick={toggleVoice}
                disabled={!hasDocument || isEvaluating}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                {listening ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    Stop mic
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    Speak
                  </>
                )}
              </button>
            )}
          </div>
          <textarea
            id="teach-explanation"
            rows={4}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            disabled={!hasDocument || isEvaluating}
            placeholder="Write what you remember without looking at the summary…"
            className="thin-scroll w-full rounded-[6px] border border-line bg-page p-3 font-doc text-sm leading-relaxed text-primary placeholder-[var(--muted)]"
          />
        </div>

        {error && (
          <p role="alert" className="ui-error-text text-xs">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!hasDocument || isEvaluating || explanation.trim().length < 15}
          className="ui-btn-primary w-full"
        >
          {isEvaluating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking your explanation…
            </>
          ) : (
            'Check my explanation'
          )}
        </button>
      </form>

      {/* Evaluation feedback */}
      {feedback && (
        <div className="space-y-4">
          <div className="flex items-baseline justify-between border-b border-line pb-3">
            <div>
              <p className="text-xs text-muted">{feedback.topic}</p>
              <p className="font-doc text-lg font-semibold text-primary">
                Score: {feedback.score}%
              </p>
            </div>
          </div>

          {feedback.verdict && (
            <p className="font-doc text-sm leading-relaxed text-primary">
              {feedback.verdict}
            </p>
          )}

          {feedback.correctPoints?.length > 0 && (
            <div className="border-t border-line pt-3">
              <p className="mb-2 text-xs font-semibold text-muted">
                What you got right
              </p>
              <ul className="space-y-1.5 text-sm text-primary">
                {feedback.correctPoints.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>{renderInlineCode(pt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {feedback.missedPoints?.length > 0 && (
            <div className="border-t border-line pt-3">
              <p className="mb-2 text-xs font-semibold text-muted">
                What was missed (saved to revise)
              </p>
              <ul className="space-y-3 text-sm text-primary">
                {feedback.missedPoints.map((m, idx) => {
                  const hasSpan = typeof m.start === 'number' && typeof m.end === 'number' && m.end > m.start;
                  return (
                    <li key={idx} className="border-l-2 border-[var(--button)] pl-3">
                      <p className="leading-relaxed">{renderInlineCode(m.point)}</p>
                      {m.proofQuote && (
                        <button
                          type="button"
                          onClick={() => {
                            if (hasSpan) {
                              onHighlightSpan?.({ start: m.start, end: m.end });
                            }
                          }}
                          className={`mt-1.5 block text-left font-doc text-xs leading-relaxed ${
                            hasSpan ? 'ui-highlight cursor-pointer' : 'text-muted'
                          }`}
                        >
                          &ldquo;{m.proofQuote}&rdquo;
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
