/**
 * Small design-system pieces shared by the redesigned screens. The team colour drives the "cyan" scale (see index.css), so `accent`
 * follows the team; success, warning, danger and info keep fixed colours so a red team never makes "all good" look like an error.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Info, MoreHorizontal } from 'lucide-react';
import { PixelFootballMascot, type MascotMood } from '../copilot/PixelFootballMascot';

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
  <button type={type} className={`inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 sm:min-h-10 text-sm font-medium transition-colors disabled:opacity-50 ${BUTTON[variant]} ${className}`} {...rest}>
    {icon}
    {children}
  </button>
);

/** A grey block that stands in for content while it loads (the layout stays put instead of jumping). */
export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`animate-pulse rounded-xl bg-white/10 ${className}`} />
);

/** Grey cards that stand in for a list of cards while it loads. The label is what a screen reader announces. */
export const CardSkeletons: React.FC<{ label: string; count?: number; columns?: 1 | 2 | 3 }> = ({ label, count = 3, columns = 1 }) => (
  <div role="status" aria-label={label} className={`grid gap-4 ${columns === 3 ? 'md:grid-cols-2 xl:grid-cols-3' : columns === 2 ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
    {Array.from({ length: count }, (_, i) => (
      <div key={i} aria-hidden="true" className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/70 p-5">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
        <Skeleton className="h-20 w-full" />
      </div>
    ))}
  </div>
);

/** The shape of a screen while its data loads: a title, then the kind of content the screen shows. */
export const PageSkeleton: React.FC<{ label: string; variant?: 'cards' | 'list' | 'form' | 'detail' | 'film' }> = ({ label, variant = 'cards' }) => (
  <div role="status" aria-label={label} className="min-w-0 flex-1 overflow-y-auto bg-slate-950">
    <div aria-hidden="true" className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
      {variant === 'film' ? (
        <>
          <Skeleton className="h-12 w-full" />
          <div className="flex gap-2 overflow-hidden">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14 w-24 shrink-0" />)}</div>
          <Skeleton className="aspect-video w-full max-w-3xl" />
          <Skeleton className="h-12 w-full" />
        </>
      ) : (
        <>
          <div className="space-y-2"><Skeleton className="h-9 w-56" /><Skeleton className="h-4 w-80 max-w-full" /></div>
          {variant === 'cards' && <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44" />)}</div>}
          {variant === 'list' && <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>}
          {variant === 'form' && <div className="grid gap-6 xl:grid-cols-2"><Skeleton className="h-80" /><Skeleton className="h-80" /></div>}
          {variant === 'detail' && (
            <>
              <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
              <Skeleton className="h-72 w-full" />
            </>
          )}
        </>
      )}
    </div>
  </div>
);

/** A hint for jargon: native tooltip plus an accessible name, reachable by keyboard. */
export const InfoTip: React.FC<{ text: string }> = ({ text }) => (
  <span tabIndex={0} role="img" aria-label={text} title={text} className="-m-1.5 inline-flex cursor-help p-1.5 align-middle text-slate-500 hover:text-slate-300">
    <Info className="h-3.5 w-3.5" />
  </span>
);

export const StatCard: React.FC<{ label: string; value: React.ReactNode; hint?: string; icon: React.ReactNode; tone?: Tone; info?: string }> = ({ label, value, hint, icon, tone = 'neutral', info }) => (
  <div className="min-w-0 rounded-2xl border border-white/10 bg-slate-900/70 p-4 shadow-sm shadow-black/20 sm:p-5">
    <div className="flex items-start justify-between gap-2">
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm font-medium text-slate-400">{label}{info && <InfoTip text={info} />}</span>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/5 sm:h-9 sm:w-9 ${TONE_TEXT[tone]}`}>{icon}</span>
    </div>
    <div className={`mt-2 text-2xl font-semibold tracking-tight sm:mt-3 sm:text-3xl ${tone === 'neutral' ? 'text-white' : TONE_TEXT[tone]}`}>{value}</div>
    {hint && <p className="mt-1 text-xs text-slate-400 sm:text-sm">{hint}</p>}
  </div>
);

/** With `mascot`, Coach Pigskin stands in for the icon: used where an empty screen is the coach's first step, not an error. */
export const EmptyState: React.FC<{ icon?: React.ReactNode; title: string; hint?: string; action?: React.ReactNode; mascot?: MascotMood }> = ({ icon, title, hint, action, mascot }) => (
  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 px-4 py-8 text-center">
    {mascot ? <PixelFootballMascot size="md" mood={mascot} /> : icon && <span className="text-slate-500">{icon}</span>}
    <p className="text-sm font-medium text-slate-200">{title}</p>
    {hint && <p className="max-w-sm text-sm text-slate-400">{hint}</p>}
    {action}
  </div>
);

export interface ActionMenuItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'danger';
  title?: string;
}

/** "More actions" popover: keeps rare or risky actions one click away without crowding the card. Closes on outside click and Escape. */
export const ActionMenu: React.FC<{ label: string; items: ActionMenuItem[] }> = ({ label, items }) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  if (items.length === 0) return null;
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white sm:h-10 sm:w-10"
      >
        <MoreHorizontal className="h-5 w-5" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-white/10 bg-slate-900 p-1 shadow-2xl shadow-black/40">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              title={item.title}
              onClick={() => { setOpen(false); item.onClick(); }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                item.tone === 'danger' ? 'text-rose-300 hover:bg-rose-500/10' : 'text-slate-200 hover:bg-white/5'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};