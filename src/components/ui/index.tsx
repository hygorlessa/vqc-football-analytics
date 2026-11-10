/**
 * Small design-system pieces shared by the redesigned screens. The team colour drives the "cyan" scale (see index.css), so `accent`
 * follows the team; success, warning, danger and info keep fixed colours so a red team never makes "all good" look like an error.
 */
import React from 'react';
import { Info } from 'lucide-react';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-slate-300',
  accent: 'text-cyan-300',
  success: 'text-emerald-300',
  warning: 'text-amber-300',
  danger: 'text-rose-300',
  info: 'text-sky-300'
};
const TONE_SOFT: Record<Tone, string> = {
  neutral: 'bg-slate-500/10 text-slate-300 ring-slate-400/20',
  accent: 'bg-cyan-500/10 text-cyan-200 ring-cyan-400/25',
  success: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25',
  warning: 'bg-amber-500/10 text-amber-300 ring-amber-400/25',
  danger: 'bg-rose-500/10 text-rose-300 ring-rose-400/25',
  info: 'bg-sky-500/10 text-sky-300 ring-sky-400/25'
};
const TONE_BAR: Record<Tone, string> = {
  neutral: 'bg-slate-400',
  accent: 'bg-cyan-400',
  success: 'bg-emerald-400',
  warning: 'bg-amber-400',
  danger: 'bg-rose-400',
  info: 'bg-sky-400'
};

export const PageHeader: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>
      {subtitle && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <section className={`rounded-2xl border border-white/10 bg-slate-900/70 p-5 shadow-sm shadow-black/20 ${className}`}>{children}</section>
);

export const CardHeader: React.FC<{ title: string; subtitle?: string; icon?: React.ReactNode; action?: React.ReactNode }> = ({ title, subtitle, icon, action }) => (
  <div className="mb-4 flex items-start justify-between gap-3">
    <div className="flex min-w-0 items-start gap-3">
      {icon && <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-cyan-300">{icon}</span>}
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-slate-400">{subtitle}</p>}
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const Badge: React.FC<{ tone?: Tone; children: React.ReactNode }> = ({ tone = 'neutral', children }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE_SOFT[tone]}`}>{children}</span>
);

export const ProgressBar: React.FC<{ value: number; tone?: Tone; label?: string }> = ({ value, tone = 'success', label }) => {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}>
      <div className={`h-full rounded-full transition-all ${TONE_BAR[tone]}`} style={{ width: `${pct}%` }} />
    </div>
  );
};

type ButtonVariant = 'primary' | 'secondary' | 'ghost';
const BUTTON: Record<ButtonVariant, string> = {
  primary: 'bg-cyan-600 text-white hover:bg-cyan-500 shadow-sm',
  secondary: 'border border-white/15 bg-white/5 text-slate-100 hover:bg-white/10',
  ghost: 'text-slate-300 hover:bg-white/5 hover:text-white'
};
export const Button: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; icon?: React.ReactNode }> = ({ variant = 'secondary', icon, children, className = '', type = 'button', ...rest }) => (
  <button type={type} className={`inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${BUTTON[variant]} ${className}`} {...rest}>
    {icon}
    {children}
  </button>
);

/** A hint for jargon: native tooltip plus an accessible name, reachable by keyboard. */
export const InfoTip: React.FC<{ text: string }> = ({ text }) => (
  <span tabIndex={0} role="img" aria-label={text} title={text} className="inline-flex cursor-help align-middle text-slate-500 hover:text-slate-300">
    <Info className="h-3.5 w-3.5" />
  </span>
);

export const StatCard: React.FC<{ label: string; value: React.ReactNode; hint?: string; icon: React.ReactNode; tone?: Tone; info?: string }> = ({ label, value, hint, icon, tone = 'neutral', info }) => (
  <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 shadow-sm shadow-black/20">
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-sm font-medium text-slate-400">{label}{info && <InfoTip text={info} />}</span>
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 ${TONE_TEXT[tone]}`}>{icon}</span>
    </div>
    <div className={`mt-3 text-3xl font-semibold tracking-tight ${tone === 'neutral' ? 'text-white' : TONE_TEXT[tone]}`}>{value}</div>
    {hint && <p className="mt-1 text-sm text-slate-400">{hint}</p>}
  </div>
);

export const EmptyState: React.FC<{ icon?: React.ReactNode; title: string; hint?: string; action?: React.ReactNode }> = ({ icon, title, hint, action }) => (
  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 px-4 py-8 text-center">
    {icon && <span className="text-slate-500">{icon}</span>}
    <p className="text-sm font-medium text-slate-200">{title}</p>
    {hint && <p className="max-w-sm text-sm text-slate-400">{hint}</p>}
    {action}
  </div>
);
