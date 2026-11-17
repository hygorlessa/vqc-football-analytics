import React, { useEffect, useState } from 'react';
import { Lock, Mail, User as UserIcon, AlertCircle, RefreshCw, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import {LanguageSelector,useLocale} from '../i18n/LocaleContext';
import { ThemeToggle } from './ThemeToggle';
import { PixelFootballMascot, type MascotMood } from './copilot/PixelFootballMascot';
import { MOOD_MIN_HOLD_MS, useHeldMood } from './copilot/heldMood';

const FIELD_ICON = 'pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500';
const FIELD = 'w-full rounded-2xl border border-transparent bg-white/[0.06] py-4 pl-12 pr-4 text-[15px] text-white placeholder:text-slate-500 outline-none transition focus:border-white/25 focus:bg-white/10';
const PRIMARY = 'flex min-h-[3.25rem] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-white to-slate-200 text-[15px] font-semibold text-slate-950 shadow-lg ring-1 ring-black/10 transition hover:brightness-95 disabled:opacity-50';
/** Same cool, quiet tint as the reference, kept faint so the neutral black-and-white base stays the identity. */
const GLOW = 'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(120,170,225,0.20), transparent 70%)';

const GoogleMark: React.FC = () => (
  <svg viewBox="0 0 48 48" className="h-[18px] w-[18px]" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
    <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
  </svg>
);

type View = 'signin' | 'signup' | 'reset';

export const LoginView: React.FC = () => {
  const {t}=useLocale();
  const {
    isConfigured,
    missingVars,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    sendPasswordReset
  } = useAuth();

  const [view, setView] = useState<View>('signin');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [displayName, setDisplayName] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState<boolean>(false);

  // Coach Pigskin follows what the person is doing. Reactions (confused, celebrating) are short-lived on their own;
  // useHeldMood also keeps every pose on screen long enough to be seen.
  const [focusKind, setFocusKind] = useState<'text' | 'password' | null>(null);
  const [reaction, setReaction] = useState<'puzzled' | 'celebrating' | null>(null);
  useEffect(() => {
    if (!reaction) return;
    const id = setTimeout(() => setReaction(null), MOOD_MIN_HOLD_MS[reaction]);
    return () => clearTimeout(id);
  }, [reaction]);
  const desiredMood: MascotMood =
    reaction ??
    (submitting ? 'thinking'
      : focusKind === 'password' ? (showPassword ? 'peeking' : 'hiding')
      : focusKind === 'text' ? 'writing'
      : view === 'reset' ? 'key'
      : 'idle');
  const mood = useHeldMood(desiredMood);

  const onFormFocus = (e: React.FocusEvent<HTMLFormElement>) => {
    const el = e.target as HTMLElement;
    if (el.closest('[data-secret]')) setFocusKind('password');
    else setFocusKind(el.tagName === 'INPUT' ? 'text' : null);
  };
  const onFormBlur = (e: React.FocusEvent<HTMLFormElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusKind(null);
  };

  const goTo = (next: View) => {
    setView(next);
    setLocalError(null);
    setResetSent(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSubmitting(true);
    try {
      if (view === 'reset') {
        await sendPasswordReset(email);
        setResetSent(true);
        setReaction('celebrating');
      } else if (view === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(email, password, displayName);
      }
    } catch (err: any) {
      setLocalError(err.message || 'Authentication failed');
      setReaction('puzzled');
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
      setReaction('puzzled');
    } finally {
      setSubmitting(false);
    }
  };

  const modeButton = (value: 'signin' | 'signup', label: string) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => goTo(value)}
      className={`min-h-10 rounded-full px-2 text-xs font-semibold leading-tight transition-colors sm:text-[13px] ${
        view === value ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
      }`}
    >{label}</button>
  );

  const title = view === 'reset' ? t('Reset your password') : view === 'signup' ? t('Create Coaching Account') : t('Welcome back');
  const subtitle = view === 'reset'
    ? t('Enter your email and we will send a link to create a new password.')
    : 'Virtual Quality Control & Advance Scout';

  return (
    <div className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-y-auto bg-slate-950 p-4 pb-[env(safe-area-inset-bottom)] text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden" style={{ backgroundImage: GLOW }}>
        <div className="absolute left-1/2 top-1/2 h-[46rem] w-[46rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/5" />
        <div className="absolute left-1/2 top-1/2 h-[64rem] w-[64rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/5" />
      </div>

      <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
        <ThemeToggle />
        <LanguageSelector compact />
      </div>

      <div className="relative w-full max-w-[26rem] space-y-6 overflow-hidden rounded-[2rem] border border-white/10 bg-slate-900/80 p-6 shadow-2xl backdrop-blur sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-48" style={{ backgroundImage: GLOW }} />

        <div className="relative space-y-3 text-center">
          <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-[1.75rem] border border-white/10 bg-white/10 shadow-xl">
            <PixelFootballMascot mood={mood} size="lg" />
          </div>
          <h1 className="pt-1 text-2xl font-bold tracking-tight text-white">{title}</h1>
          <p className="mx-auto max-w-xs text-sm leading-relaxed text-slate-400">{subtitle}</p>
        </div>

        {!isConfigured ? (
          <div className="relative space-y-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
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
            {view !== 'reset' && (
              <div className="relative grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-white/5 p-1">
                {modeButton('signin', t('Coach Sign In'))}
                {modeButton('signup', t('Register Staff Account'))}
              </div>
            )}

            {localError && (
              <div role="alert" className="relative flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{localError}</span>
              </div>
            )}

            {view === 'reset' && resetSent ? (
              <div className="relative space-y-4">
                <div role="status" className="flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t('If an account exists for this email, a reset link is on its way. Check your inbox and spam folder.')}</span>
                </div>
                <button type="button" onClick={() => goTo('signin')} className={PRIMARY}>{t('Back to sign in')}</button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} onFocus={onFormFocus} onBlur={onFormBlur} className="relative space-y-3">
                {view === 'signup' && (
                  <div className="relative">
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

                <div className="relative">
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

                {view !== 'reset' && (
                  <div className="relative" data-secret="true">
                    <Lock className={FIELD_ICON} aria-hidden="true" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      aria-label={t('Password:')}
                      autoComplete={view === 'signin' ? 'current-password' : 'new-password'}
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
                      {showPassword ? <EyeOff className="h-[18px] w-[18px]" aria-hidden="true" /> : <Eye className="h-[18px] w-[18px]" aria-hidden="true" />}
                    </button>
                  </div>
                )}

                {view === 'signin' && (
                  <div className="flex justify-end">
                    <button type="button" onClick={() => goTo('reset')} className="rounded-full px-1 py-1 text-[13px] font-semibold text-slate-300 transition-colors hover:text-white">
                      {t('Forgot password?')}
                    </button>
                  </div>
                )}

                <button type="submit" disabled={submitting} className={PRIMARY}>
                  {submitting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>{t('Authenticating...')}</span>
                    </>
                  ) : (
                    <span>{view === 'reset' ? t('Send reset link') : view === 'signin' ? t('Sign in') : t('Create Coaching Account')}</span>
                  )}
                </button>

                {view === 'reset' && (
                  <button type="button" onClick={() => goTo('signin')} className="w-full rounded-full py-2 text-[13px] font-semibold text-slate-400 transition-colors hover:text-white">
                    {t('Back to sign in')}
                  </button>
                )}
              </form>
            )}

            {view !== 'reset' && (
              <>
                <div className="relative flex items-center gap-3 text-xs text-slate-500">
                  <div className="flex-grow border-t border-dotted border-white/20" />
                  <span>{t('Or sign in with')}</span>
                  <div className="flex-grow border-t border-dotted border-white/20" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={submitting}
                  className="relative flex min-h-[3.25rem] w-full items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.06] text-sm font-medium text-slate-200 shadow-sm transition hover:bg-white/10 disabled:opacity-50"
                >
                  <GoogleMark />
                  <span>Google Workspace</span>
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
