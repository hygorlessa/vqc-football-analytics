import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, Film, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import type { SnapMaster } from '../../server/types/football';
import type { buildTacticalDossier } from '../../server/analytics/tacticalDossier';
import type { buildMultimodalReview } from '../../server/analytics/multimodalReview';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { Badge, Card, CardHeader, CardSkeletons, EmptyState, InfoTip, PageHeader } from '../components/ui';

type Dossier = ReturnType<typeof buildTacticalDossier>;
type Review = ReturnType<typeof buildMultimodalReview>;

const selectClass = 'min-h-11 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-cyan-400/60';

export const TacticalIntelligence: React.FC = () => {
  const { t: tr } = useLocale();
  const [snaps,setSnaps]=useState<SnapMaster[]>([]);
  const [opponent,setOpponent]=useState('');
  const [snapId,setSnapId]=useState('');
  const [dossier,setDossier]=useState<Dossier|null>(null);
  const [review,setReview]=useState<Review|null>(null);
  const [busy,setBusy]=useState(false);
  const [snapsLoaded,setSnapsLoaded]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{let live=true;
    api.getSnaps().then(all=>{if(!live)return;setSnaps(all);const first=[...new Set(all.map(s=>s.opponent).filter(Boolean))].sort()[0];if(first)setOpponent(first);})
      .catch(e=>{if(live)setError(String(e));});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{let live=true;setDossier(null);setReview(null);setSnapId('');
    if(!opponent)return;
    setBusy(true);api.getTacticalDossier(opponent).then(r=>{if(live)setDossier(r);})
      .catch(e=>{if(live)setError(String(e));}).finally(()=>{if(live)setBusy(false);});
    return ()=>{live=false;};
  },[opponent]);
  useEffect(()=>{let live=true;setReview(null);
    if(!snapId)return;
    setBusy(true);api.getMultimodalReview(snapId).then(r=>{if(live)setReview(r);})
      .catch(e=>{if(live)setError(String(e));}).finally(()=>{if(live)setBusy(false);});
    return ()=>{live=false;};
  },[snapId]);
  const opponents=[...new Set(snaps.map(s=>s.opponent).filter(Boolean))].sort();
  const availableSnaps=snaps.filter(s=>s.opponent===opponent).sort((a,b)=>a.snapId.localeCompare(b.snapId));
  const pct=(rate:number)=>`${(rate*100).toFixed(1)}%`;
  const currentProblems = review ? review.findings.filter(f=>f.lineage==='CURRENT_RUN' && f.verdict!=='SUPPORTED') : [];
  const historical = review ? review.findings.filter(f=>f.lineage==='HISTORICAL_OR_OTHER') : [];
  const ready = review?.status==='READY_FOR_COACH_REVIEW';

  return <div className="w-full min-w-0 space-y-5 overflow-visible bg-slate-950 p-3 text-slate-200 sm:p-5 lg:h-full lg:overflow-y-auto lg:p-6">
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        title={tr('Tactical Intelligence')}
        subtitle={tr('What the opponent does, counted from audited film only. Nothing here is guessed.')}
        actions={
          <label className="block text-xs font-medium text-slate-400">{tr('Opponent')}
            <select aria-label={tr('Select opponent')} value={opponent} onChange={e=>{setError('');setOpponent(e.target.value);}}
              className="mt-1 block w-full min-w-0 rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white sm:min-w-48">
              {!opponents.length && <option value="">{tr('No film available')}</option>}
              {opponents.map(o=><option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        }
      />

      {(!snapsLoaded || (busy && !dossier)) && <CardSkeletons label={tr('Validating current evidence...')} count={3} columns={3} />}
      {busy && dossier && <div role="status" className="flex items-center gap-2 text-sm text-cyan-200"><RefreshCw className="h-4 w-4 animate-spin"/> {tr('Validating current evidence...')}</div>}
      {error && <div role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-100 ring-1 ring-inset ring-rose-400/25">{error}</div>}
      {snapsLoaded && !opponents.length && <Card><EmptyState mascot="idle" icon={<Film className="h-10 w-10" />} title={tr('No opponents with film yet')} hint={tr('Import games and snaps first.')} /></Card>}

      {dossier && <section className="space-y-4">
        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"><div className="text-sm text-slate-400">{tr('Scoped snaps')}</div><div className="mt-1 text-2xl font-semibold text-white">{dossier.scoped}</div></div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"><div className="flex items-center gap-1 text-sm text-slate-400">{tr('Audited and eligible')}<InfoTip text={tr('Plays that passed the audit and count in the statistics below.')} /></div><div className="mt-1 text-2xl font-semibold text-emerald-300">{dossier.eligible}</div></div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"><div className="flex items-center gap-1 text-sm text-slate-400">{tr('Excluded from statistics')}<InfoTip text={tr('Plays left out because they are not audited, were excluded in QC, or lack the needed data.')} /></div><div className="mt-1 text-2xl font-semibold text-amber-300">{dossier.excluded}</div></div>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
          {dossier.dimensions.map(dim=><article key={dim.dimension} className="min-w-0 space-y-3 break-words rounded-2xl border border-white/10 bg-slate-900/70 p-4 sm:p-5">
            <h2 className="text-base font-semibold capitalize text-white">{dim.dimension.replace(/([A-Z])/g,' $1')}</h2>
            <div className="text-xs text-slate-400">{fill(tr('Known: {k} · Unknown: {u} · Minimum sample n={m}'),{k:dim.knownDenominator,u:dim.unknown,m:dim.minimumSample})}</div>
            {!dim.labels.length && <div className="text-sm text-slate-500">{tr('Insufficient classified examples')}</div>}
            {dim.labels.slice(0,8).map(label=><div key={label.value} className="space-y-1">
              <div className="flex justify-between gap-2 text-sm"><span>{label.value} <span className="text-slate-500">({label.count}/{label.denominator})</span></span><span className="font-semibold text-white">{pct(label.rate)}</span></div>
              <div className="h-1.5 overflow-hidden rounded bg-white/10"><div className="h-full bg-cyan-400" style={{width:pct(label.rate)}} /></div>
              <div className="text-xs text-slate-400">{label.status==='INSUFFICIENT_SAMPLE' ? tr('Exploratory only: sample too small') : fill(tr('Descriptive pattern · 95% range: {r}'),{r:label.interval95 ? `${pct(label.interval95[0])}–${pct(label.interval95[1])}`:'N/A'})}</div>
            </div>)}
          </article>)}
        </div>

        <Card>
          <CardHeader title={tr('Situational: down, distance and field zone')} />
          <div className="space-y-2">
            {dossier.situational.slice(0,12).map(s=><div key={s.key} className="flex flex-wrap justify-between gap-2 border-b border-white/10 pb-2 text-sm">
              <span>{s.key.replace(/\|/g,' · ')}</span>
              <span className="text-slate-300">{s.knownPlayTypes ? `${s.passCount}/${s.knownPlayTypes} PASS (${pct(s.passRate!)})`:tr('Unknown')} · {s.status==='DESCRIPTIVE_PATTERN'?tr('Descriptive'):tr('Not enough data')}</span>
            </div>)}
          </div>
        </Card>
      </section>}

      <Card>
        <CardHeader icon={<Film className="h-5 w-5" />} title={tr('Frame-by-frame evidence review')} subtitle={tr('Pick a play to see which observations and analyses the evidence supports.')} />
        <select aria-label={tr('Select snap for evidence review')} value={snapId} onChange={e=>{setError('');setSnapId(e.target.value);}}
          className={`${selectClass} w-full`}>
          <option value="">{tr('Select a snap')}</option>{availableSnaps.map(s=><option key={`${s.gameId}/${s.snapId}`} value={s.snapId}>{s.gameId} / {s.snapId} · {s.qcStatus}</option>)}
        </select>
        {review && <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {ready ? <ShieldCheck className="h-4 w-4 text-emerald-300"/> : <AlertTriangle className="h-4 w-4 text-amber-300"/>}
            <Badge tone={ready ? 'success' : 'warning'}>{ready ? tr('Ready for coach review') : review.status.replace(/_/g,' ').toLowerCase()}</Badge>
            <span className="text-slate-400">{fill(tr('{o} supported observations · {a} supported analyses'),{o:review.supportedObservations,a:review.supportedAnalyses})}</span>
          </div>
          <p className="break-all text-xs text-slate-400">{fill(tr('Evidence version {v} · Run {r} · {n} frame records'),{v:review.evidenceVersion,r:review.analysisRunId||tr('missing'),n:review.frameTimeline.length})}</p>
          <div className="flex flex-wrap gap-2 text-xs">{review.frameTimeline.map(f=><span key={f.index} className="rounded-lg border border-white/10 bg-slate-950/60 px-2 py-1">#{f.index} {f.phase} @ {f.relativeToSnapSeconds >=0?'+':''}{f.relativeToSnapSeconds}s</span>)}</div>
          {[...review.errors,...review.warnings].map((w,i)=><p key={i} className="text-sm text-amber-300">• {w}</p>)}
          <div className="text-sm font-semibold text-white">{fill(tr('Problems in the current run ({n})'),{n:currentProblems.length})}</div>
          {currentProblems.map(f=><div key={`${f.kind}/${f.id}`} className="rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm">
            <strong>{f.kind} {f.id}</strong> — {f.verdict}: {f.reasons.join('; ') || tr('Low confidence')}
          </div>)}
          <details className="rounded-xl border border-white/10 p-3 text-sm">
            <summary className="cursor-pointer text-slate-400">{fill(tr('Evidence history ({n}): not evidence of the current run'),{n:historical.length})}</summary>
            <div className="mt-2 space-y-1">{historical.map(f=><div key={`${f.kind}/${f.id}`} className="rounded-lg border border-white/10 bg-slate-950/50 p-2"><strong>{f.kind} {f.id}</strong> — {f.verdict}: {f.reasons.join('; ')}</div>)}</div>
          </details>
        </div>}
      </Card>

      <p className="text-xs text-slate-500">{tr('Numbers include only audited VQC plays, not external training examples. Camera-angle disagreement, sparse data and uncertain assignments require coach review.')}</p>
    </div>
  </div>;
};
