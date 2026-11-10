import React from 'react';
import { Badge, type Tone } from './ui';

/** Header of an agent tab: what it does and the one action that re-runs it. */
export const AgentHeader: React.FC<{ title: string; description: string; action?: React.ReactNode; icon?: React.ReactNode }> = ({ title, description, action, icon }) => (
  <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
    <div className="min-w-0 flex-1 basis-64">
      <h3 className="flex items-center gap-2 text-base font-semibold text-white">{icon}{title}</h3>
      <p className="mt-1 text-sm text-slate-400">{description}</p>
    </div>
    {action}
  </div>
);

/** A bordered block with an optional small title. */
export const Panel: React.FC<{ title?: string; tone?: 'neutral' | 'accent' | 'warning' | 'danger'; children: React.ReactNode }> = ({ title, tone = 'neutral', children }) => {
  const frame = {
    neutral: 'border-white/10 bg-slate-900/70',
    accent: 'border-cyan-400/25 bg-cyan-500/5',
    warning: 'border-amber-400/25 bg-amber-500/5',
    danger: 'border-rose-400/25 bg-rose-500/5'
  }[tone];
  const head = { neutral: 'text-slate-400', accent: 'text-cyan-300', warning: 'text-amber-300', danger: 'text-rose-300' }[tone];
  return (
    <div className={`space-y-2 rounded-2xl border p-4 ${frame}`}>
      {title && <div className={`text-xs font-medium uppercase tracking-wide ${head}`}>{title}</div>}
      {children}
    </div>
  );
};

/** One yes/clean check of the QC questionnaire. */
export const QcFlag: React.FC<{ label: string; raised: boolean; yes: string; clean: string; tone?: Tone }> = ({ label, raised, yes, clean, tone = 'warning' }) => (
  <div className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${raised ? 'border-amber-400/30 bg-amber-500/10 text-amber-100' : 'border-white/10 bg-slate-900/70 text-slate-300'}`}>
    <span>{label}</span>
    <Badge tone={raised ? tone : 'neutral'}>{raised ? yes : clean}</Badge>
  </div>
);

/** A win/loss tile for the scheme / execution / opponent-error row. */
export const WinTile: React.FC<{ label: string; on: boolean; yes: string; no: string; tone: Tone }> = ({ label, on, yes, no, tone }) => (
  <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-center text-sm">
    <div className="text-xs text-slate-400">{label}</div>
    <div className="mt-1"><Badge tone={on ? tone : 'neutral'}>{on ? yes : no}</Badge></div>
  </div>
);
