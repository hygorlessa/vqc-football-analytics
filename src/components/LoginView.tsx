import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, User as UserIcon, AlertCircle, RefreshCw } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import {LanguageSelector,useLocale} from '../i18n/LocaleContext';
import { APP_VERSION } from '../../server/types/football';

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

  return (
    <div className="min-h-[100dvh] w-full overflow-y-auto bg-[#060D1F] p-3 pb-[env(safe-area-inset-bottom)] font-mono text-slate-100 flex items-center justify-center sm:p-4">
      <div className="max-w-md w-full bg-[#0B132B] border border-slate-800 rounded-xl p-4 sm:p-6 space-y-6 shadow-2xl">
        <div className="flex justify-end"><LanguageSelector compact /></div>
        {/* Brand Header */}
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <div className="w-10 h-10 rounded bg-gradient-to-br from-cyan-500 to-emerald-600 flex items-center justify-center shadow-lg shadow-cyan-900/30">
            <span className="font-mono font-black text-white text-lg tracking-tighter">VQC</span>
          </div>
          <div>
            <h1 className="text-base font-black tracking-wider text-white uppercase">
              VQC v{APP_VERSION} — Command Center
            </h1>
            <p className="text-[11px] text-cyan-400">
              Virtual Quality Control & Advance Scout
            </p>
          </div>
        </div>

        {!isConfigured ? (
          <div className="p-4 rounded-lg bg-amber-950/60 border border-amber-800 space-y-3 text-xs text-amber-200">
            <div className="flex items-center gap-2 font-bold text-amber-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{t('Firebase Authentication Not Configured')}</span>
            </div>
            <p className="text-[11px] text-amber-300/90 leading-relaxed">
              Production VQC requires Firebase Authentication. Simulated fallback identities (such as{' '}
              <code>coach_vqc_default</code>) are disabled.
            </p>
            <div className="bg-slate-950 p-2.5 rounded border border-slate-800 text-[10px] space-y-1">
              <span className="text-slate-400 block font-bold">{t('Missing Environment Variables:')}</span>
              {missingVars.map((v) => (
                <div key={v} className="text-cyan-400">• {v}</div>
              ))}
            </div>
            <p className="text-[10px] text-slate-400">
              Configure these variables in <code>.env</code> and restart the server.
            </p>
          </div>
        ) : (
          <>
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setLocalError(null);
                }}
                className={`py-2 rounded font-bold transition ${
                  mode === 'signin'
                    ? 'bg-cyan-950 text-cyan-300 border border-cyan-800'
                    : 'text-slate-400 hover:text-white'
                }`}
              >{t('Coach Sign In')}</button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setLocalError(null);
                }}
                className={`py-2 rounded font-bold transition ${
                  mode === 'signup'
                    ? 'bg-cyan-950 text-cyan-300 border border-cyan-800'
                    : 'text-slate-400 hover:text-white'
                }`}
              >{t('Register Staff Account')}</button>
            </div>

            {localError && (
              <div className="p-3 rounded bg-rose-950/80 border border-rose-800 text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{localError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              {mode === 'signup' && (
                <div>
                  <label className="block text-slate-400 mb-1">{t('Coach Name / Role:')}</label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Coach Smith (Defensive QC)"
                      className="w-full bg-slate-950 border border-slate-700 rounded pl-9 pr-3 py-2 text-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-slate-400 mb-1">{t('Staff Email:')}</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="coach@program.edu"
                    className="w-full bg-slate-950 border border-slate-700 rounded pl-9 pr-3 py-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">{t('Password:')}</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-950 border border-slate-700 rounded pl-9 pr-3 py-2 text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white rounded font-bold text-xs flex items-center justify-center gap-2 shadow disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{t('Authenticating...')}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>{mode === 'signin' ? t('Enter VQC Command Center') : t('Create Coaching Account')}</span>
                  </>
                )}
              </button>
            </form>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-slate-800"></div>
              <span className="flex-shrink mx-3 text-[10px] text-slate-500 uppercase">Or</span>
              <div className="flex-grow border-t border-slate-800"></div>
            </div>

            <button
              type="button"
              onClick={handleGoogle}
              disabled={submitting}
              className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 rounded font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              <span>Continue with Google Workspace</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
