import React, { useState } from 'react';
import { Lock, Mail, User as UserIcon, AlertCircle, RefreshCw, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import {LanguageSelector,useLocale} from '../i18n/LocaleContext';
import { ThemeToggle } from './ThemeToggle';
import { APP_VERSION } from '../../server/types/football';

const FIELD_WRAP = 'relative';
const FIELD_ICON = 'pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500';
const FIELD = 'w-full rounded-2xl border border-white/10 bg-white/5 py-3.5 pl-11 pr-4 text-sm text-white placeholder:text-slate-500 outline-none transition focus:border-white/30 focus:bg-white/10';

const GoogleMark: React.FC = () => (
  <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
    <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
  </svg>
);

export const LoginView: React.FC = () => {
  const {t}=useLocale();
  const {
    isConfigured,
    missingVars,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [displayName, setDisplayName] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(email, password, displayName);
      }
    } catch (err: any) {
      setLocalError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setLocalError(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setLocalError(err.message || 'Google Sign-In failed');
    } finally {
      setSubmitting(false);
    }
  };

  const modeButton = (value: 'signin' | 'signup', label: string) => (
    <button
      type="button"
      aria-pressed={mode === value}
      onClick={() => {
        setMode(value);
        setLocalError(null);
      }}
      className={`min-h-10 rounded-full px-2 text-xs font-semibold leading-tight transition-colors sm:text-[13px] ${
        mode === value ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
      }`}
    >{label}</button>
  );

  return (
    <div className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-y-auto bg-slate-950 p-4 pb-[env(safe-area-inset-bottom)] text-slate-100">
      {/* Soft rings behind the card, the same quiet detail as the reference. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-1/2 h-[46rem] w-[46rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/5" />
        <div className="absolute left-1/2 top-1/2 h-[64rem] w-[64rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/5" />
      </div>

      <div className="absolute right-4 top-4 flex items-center gap-2">
        <ThemeToggle />
        <LanguageSelector compact />
      </div>

      <div className="relative w-full max-w-md space-y-6 rounded-3xl border border-white/10 bg-slate-900/70 p-6 shadow-2xl backdrop-blur sm:p-8">
        <div className="space-y-3 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/10 shadow-lg">
            <span className="text-base font-black tracking-tighter text-white">VQC</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            VQC v{APP_VERSION}
          </h1>
          <p className="text-sm text-slate-400">
            Virtual Quality Control & Advance Scout
          </p>
        </div>

        {!isConfigured ? (
          <div className="space-y-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            <div className="flex items-center gap-2 font-semibold text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{t('Firebase Authentication Not Configured')}</span>
            </div>
            <p className="leading-relaxed">
              Production VQC requires Firebase Authentication. Simulated fallback identities (such as{' '}
              <code>coach_vqc_default</code>) are disabled.
            </p>
            <div className="space-y-1 rounded-xl border border-white/10 bg-black/30 p-2.5 text-[11px]">
              <span className="block font-semibold text-slate-300">{t('Missing Environment Variables:')}</span>
              {missingVars.map((v) => (
                <div key={v} className="text-slate-400">• {v}</div>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">
              Configure these variables in <code>.env</code> and restart the server.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-white/5 p-1">
              {modeButton('signin', t('Coach Sign In'))}
              {modeButton('signup', t('Register Staff Account'))}
            </div>

            {localError && (
              <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{localError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'signup' && (
                <div className={FIELD_WRAP}>
                  <UserIcon className={FIELD_ICON} aria-hidden="true" />
                  <input
                    type="text"
                    aria-label={t('Coach Name / Role:')}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Coach Smith (Defensive QC)"
                    className={FIELD}
                  />
                </div>
              )}

              <div className={FIELD_WRAP}>
                <Mail className={FIELD_ICON} aria-hidden="true" />
                <input
                  type="email"
                  required
                  aria-label={t('Staff Email:')}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="coach@program.edu"
                  className={FIELD}
                />
              </div>

              <div className={FIELD_WRAP}>
                <Lock className={FIELD_ICON} aria-hidden="true" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  aria-label={t('Password:')}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`${FIELD} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? t('Hide password') : t('Show password')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-500 transition-colors hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-sm font-semibold text-slate-950 shadow transition hover:bg-slate-200 disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>{t('Authenticating...')}</span>
                  </>
                ) : (
                  <span>{mode === 'signin' ? t('Enter VQC Command Center') : t('Create Coaching Account')}</span>
                )}
              </button>
            </form>

            <div className="flex items-center gap-3 text-[11px] uppercase tracking-wide text-slate-500">
              <div className="flex-grow border-t border-dashed border-white/10" />
              <span>Or</span>
              <div className="flex-grow border-t border-dashed border-white/10" />
            </div>

            <button
              type="button"
              onClick={handleGoogle}
              disabled={submitting}
              className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-white/5 text-sm font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
            >
              <GoogleMark />
              <span>Continue with Google Workspace</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
