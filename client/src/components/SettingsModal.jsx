import React, { useState, useEffect } from 'react';
import { X, Settings2, ExternalLink, ShieldCheck } from 'lucide-react';

const PROVIDERS = [
  { id: 'auto', label: 'Auto (Recommended)', desc: 'Groq → Gemini → Offline fallback' },
  { id: 'groq', label: 'Groq (GPT-OSS 120B)', desc: 'Fast & generous free tier' },
  { id: 'gemini', label: 'Gemini 2.5', desc: 'Best for scanned image PDFs' },
  { id: 'extractive', label: 'Offline Mode', desc: 'Local extractive, no API needed' },
];

export default function SettingsModal({
  open,
  provider,
  groqKey,
  geminiKey,
  serverStatus,
  onSave,
  onClose,
}) {
  const [selectedProvider, setSelectedProvider] = useState(provider || 'auto');
  const [draftGroq, setDraftGroq] = useState(groqKey || '');
  const [draftGemini, setDraftGemini] = useState(geminiKey || '');

  useEffect(() => {
    if (open) {
      setSelectedProvider(provider || 'auto');
      setDraftGroq(groqKey || '');
      setDraftGemini(geminiKey || '');
    }
  }, [open, provider, groqKey, geminiKey]);

  if (!open) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({
      provider: selectedProvider,
      groqKey: draftGroq.trim(),
      geminiKey: draftGemini.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs animate-fade-in"
        onClick={onClose}
      />
      <div className="animate-slide-up relative z-10 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
              <Settings2 className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                AI Provider Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose your summarization engine or supply temporary session keys
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Engine
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PROVIDERS.map((opt) => {
                const active = selectedProvider === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedProvider(opt.id)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500 dark:border-indigo-500 dark:bg-indigo-950/60'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div
                      className={`text-xs font-semibold ${
                        active
                          ? 'text-indigo-900 dark:text-indigo-200'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </div>
                    <div
                      className={`mt-0.5 text-[11px] ${
                        active
                          ? 'text-indigo-700 dark:text-indigo-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {(serverStatus?.hasEnvGroqKey || serverStatus?.hasEnvGeminiKey) && (
            <div className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800 ring-1 ring-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800/60">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                Server <code className="font-mono font-semibold">.env</code> configured:{' '}
                <strong>
                  {[
                    serverStatus.hasEnvGroqKey ? 'Groq' : null,
                    serverStatus.hasEnvGeminiKey ? 'Gemini' : null,
                  ]
                    .filter(Boolean)
                    .join(' + ')}
                </strong>
                . Leave the fields below blank to use server keys.
              </span>
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="groq-key-input"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Groq API Key{' '}
                <span className="font-normal text-slate-400">(optional override)</span>
              </label>
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                Free key <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              id="groq-key-input"
              type="password"
              value={draftGroq}
              onChange={(e) => setDraftGroq(e.target.value)}
              placeholder="gsk_..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800 dark:focus:ring-indigo-950"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="gemini-key-input"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Gemini API Key{' '}
                <span className="font-normal text-slate-400">(optional override)</span>
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                AI Studio <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              id="gemini-key-input"
              type="password"
              value={draftGemini}
              onChange={(e) => setDraftGemini(e.target.value)}
              placeholder="AIza..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800 dark:focus:ring-indigo-950"
            />
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Session keys are stored only in this browser tab (
            <code className="font-mono text-slate-700 dark:text-slate-300">sessionStorage</code>)
            and never saved to localStorage.
          </p>

          <div className="flex items-center justify-end gap-2 pt-1">
            {(draftGroq || draftGemini) && (
              <button
                type="button"
                onClick={() => {
                  setDraftGroq('');
                  setDraftGemini('');
                }}
                className="mr-auto rounded-lg px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
              >
                Clear overrides
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
