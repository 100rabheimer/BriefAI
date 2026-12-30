import React, { useState, useRef, useEffect } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  ChevronDown,
  Check,
} from 'lucide-react';
import BrandLogo from './BrandLogo.jsx';
import { THEMES } from './Header.jsx';
import { loginDemoUser, loginUser, registerUser } from '../api.js';

function mapServerErrorToField(message, mode) {
  const lower = String(message || '').toLowerCase();
  if (lower.includes('name')) return 'name';
  if (lower.includes('email') && !lower.includes('password')) return 'email';
  if (lower.includes('password') && !lower.includes('email')) return 'password';
  if (mode === 'register' && lower.includes('already exists')) return 'email';
  return 'general';
}

const STEPS = [
  {
    number: '1',
    title: 'Upload',
    description: 'PDF, Word, text or photo',
  },
  {
    number: '2',
    title: 'Read',
    description: 'Get a simple explanation',
  },
  {
    number: '3',
    title: 'Ask',
    description: 'Clear your doubts',
  },
];

export default function AuthPage({ onAuthSuccess, theme, onSelectTheme }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [themeOpen, setThemeOpen] = useState(false);
  const themeRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (themeRef.current && !themeRef.current.contains(e.target)) {
        setThemeOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const currentTheme = THEMES.find((t) => t.id === theme) || THEMES[0];

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field] && !prev.general) return prev;
      const next = { ...prev };
      delete next[field];
      delete next.general;
      return next;
    });
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setFieldErrors({});
  };

  const validateForm = () => {
    const errors = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (mode === 'register' && trimmedName.length < 2) {
      errors.name = 'Enter your full name (at least 2 characters).';
    }
    if (!trimmedEmail) {
      errors.email = 'Enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Enter your password.';
    } else if (password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }

    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);
    try {
      const data =
        mode === 'register'
          ? await registerUser({ name: name.trim(), email: email.trim(), password })
          : await loginUser({ email: email.trim(), password });
      onAuthSuccess(data);
    } catch (err) {
      const msg = err.message || 'Authentication failed.';
      const target = mapServerErrorToField(msg, mode);
      setFieldErrors({ [target]: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setFieldErrors({});
    setDemoLoading(true);
    try {
      const data = await loginDemoUser();
      onAuthSuccess(data);
    } catch (err) {
      setFieldErrors({
        general: err.message || 'Could not start demo session.',
      });
    } finally {
      setDemoLoading(false);
    }
  };

  const isBusy = loading || demoLoading;

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-2">
      {/* Left column: logo, sign in / create account form, Try the demo */}
      <div className="flex min-h-screen flex-col border-b border-line bg-page lg:border-b-0 lg:border-r">
        <header className="flex items-center justify-between px-5 py-5 sm:px-8 sm:py-6">
          <BrandLogo size="md" />
          {onSelectTheme && (
            <div ref={themeRef} className="relative">
              <button
                type="button"
                onClick={() => setThemeOpen((o) => !o)}
                className="ui-btn-secondary px-2.5 sm:px-3"
                aria-expanded={themeOpen}
                aria-haspopup="menu"
                aria-label="Choose theme"
              >
                <span
                  className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border"
                  style={{
                    backgroundColor: currentTheme.swatch,
                    borderColor: currentTheme.edge,
                  }}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{currentTheme.label}</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted" />
              </button>

              {themeOpen && (
                <div
                  role="menu"
                  aria-label="Themes"
                  className="absolute right-0 z-20 mt-1.5 w-44 rounded-[6px] border border-line bg-page p-1"
                >
                  {THEMES.map((t) => {
                    const active = t.id === theme;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onSelectTheme(t.id);
                          setThemeOpen(false);
                        }}
                        className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-[6px] px-2.5 text-left text-sm text-primary hover:bg-sidebar"
                      >
                        <span className="flex items-center gap-2.5">
                          <span
                            className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border"
                            style={{ backgroundColor: t.swatch, borderColor: t.edge }}
                            aria-hidden="true"
                          />
                          <span>{t.label}</span>
                        </span>
                        {active && <Check className="h-3.5 w-3.5 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </header>

        <div className="flex flex-1 items-center justify-center px-5 pb-12 pt-4 sm:px-8">
          <div className="w-full max-w-[360px]">
            <h1 className="font-doc text-3xl font-semibold leading-tight text-primary">
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </h1>
            <p className="mt-2 text-sm text-muted">
              {mode === 'login'
                ? 'Continue to your BriefAI workspace.'
                : 'Create an account to save your documents and summaries.'}
            </p>

            <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-4">
              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="mb-1.5 block text-sm font-medium text-primary"
                  >
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="Your full name"
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'auth-name-error' : undefined}
                    className="ui-input"
                  />
                  {fieldErrors.name && (
                    <p
                      id="auth-name-error"
                      role="alert"
                      className="ui-error-text mt-1.5 text-xs"
                    >
                      {fieldErrors.name}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-sm font-medium text-primary"
                >
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError('email');
                  }}
                  placeholder="you@example.com"
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                  className="ui-input"
                />
                {fieldErrors.email && (
                  <p
                    id="auth-email-error"
                    role="alert"
                    className="ui-error-text mt-1.5 text-xs"
                  >
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1.5 block text-sm font-medium text-primary"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
                    className="ui-input pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-0 top-0 inline-flex h-[44px] w-[44px] items-center justify-center text-muted hover:text-primary"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p
                    id="auth-password-error"
                    role="alert"
                    className="ui-error-text mt-1.5 text-xs"
                  >
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {fieldErrors.general && (
                <p role="alert" className="ui-error-text text-xs">
                  {fieldErrors.general}
                </p>
              )}

              <div className="space-y-3 pt-2">
                <button
                  type="submit"
                  disabled={isBusy}
                  className="ui-btn-primary w-full"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {mode === 'login' ? 'Signing in…' : 'Creating account…'}
                    </>
                  ) : mode === 'login' ? (
                    'Sign in'
                  ) : (
                    'Create account'
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDemoLogin}
                  disabled={isBusy}
                  className="ui-btn-secondary w-full"
                >
                  {demoLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Starting demo…
                    </>
                  ) : (
                    'Try the demo'
                  )}
                </button>
              </div>
            </form>

            <p className="mt-6 text-center text-sm text-muted">
              {mode === 'login' ? (
                <>
                  New to BriefAI?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-medium text-accent underline-offset-2 hover:underline"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-medium text-accent underline-offset-2 hover:underline"
                  >
                    Sign in
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Right column: heading and 3 numbered steps */}
      <aside className="flex items-center justify-center bg-canvas px-5 py-12 sm:px-10 lg:px-14">
        <div className="w-full max-w-md">
          <h2 className="font-doc text-3xl font-semibold leading-snug text-primary sm:text-[2.25rem]">
            Upload any document. Understand it.
          </h2>

          <ol className="mt-10 divide-line border-y border-line">
            {STEPS.map((step) => (
              <li key={step.number} className="flex items-baseline gap-4 py-5">
                <span className="w-6 shrink-0 font-ui text-sm font-semibold text-muted">
                  {step.number}.
                </span>
                <div>
                  <div className="font-doc text-xl font-semibold text-primary">
                    {step.title}
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {step.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </div>
  );
}
