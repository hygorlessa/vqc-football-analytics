import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, Film, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import type { SnapMaster } from '../../server/types/football';
import type { buildTacticalDossier } from '../../server/analytics/tacticalDossier';
import type { buildMultimodalReview } from '../../server/analytics/multimodalReview';

type Dossier = ReturnType<typeof buildTacticalDossier>;
type Review = ReturnType<typeof buildMultimodalReview>;
export const TacticalIntelligence: React.FC = () => {
  const [snaps,setSnaps]=useState<SnapMaster[]>([]);
  const [opponent,setOpponent]=useState('');
  const [snapId,setSnapId]=useState('');
  const [dossier,setDossier]=useState<Dossier|null>(null);
  const [review,setReview]=useState<Review|null>(null);
  const [busy,setBusy]=useState(false);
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
  return <div className="w-full min-w-0 space-y-5 overflow-visible bg-slate-950 p-3 text-slate-200 sm:p-5 lg:h-full lg:overflow-y-auto lg:p-6">
    <header className="flex flex-wrap justify-between items-start gap-3">
      <div><h1 className="text-xl font-extrabold tracking-wide text-white">Tactical Intelligence <span className="text-cyan-400">7.3.0</span></h1>
        <p className="text-xs text-slate-400 mt-1">Evidence-grounded scouting and multimodal frame review — no invented tendencies</p></div>
      <label className="text-xs text-slate-300">Opponent
        <select aria-label="Select opponent" value={opponent} onChange={e=>{setError('');setOpponent(e.target.value);}}
          className="mt-1 block w-full min-w-0 rounded border border-slate-700 bg-slate-900 p-2 sm:min-w-48">
          {!opponents.length && <option value="">No film available</option>}
          {opponents.map(o=><option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    </header>
    {busy && <div role="status" className="text-xs text-cyan-300 flex items-center gap-2"><RefreshCw className="w-4 h-4 animate-spin"/> Validating current evidence...</div>}
    {error && <div role="alert" className="border border-rose-800 bg-rose-950/40 rounded p-3 text-xs text-rose-200">{error}</div>}
    {!opponents.length && <div className="text-slate-400 text-sm border border-slate-800 p-4 rounded">No opponents with film yet. Import games and snaps first.</div>}
    {dossier && <section className="space-y-3">
      <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded border border-slate-800 p-4 bg-slate-900"><div className="text-xs text-slate-400">Scoped snaps</div><div className="text-2xl font-bold">{dossier.scoped}</div></div>
        <div className="rounded border border-slate-800 p-4 bg-slate-900"><div className="text-xs text-slate-400">Audited and eligible</div><div className="text-2xl font-bold text-emerald-300">{dossier.eligible}</div></div>
        <div className="rounded border border-slate-800 p-4 bg-slate-900"><div className="text-xs text-slate-400">Excluded from statistics</div><div className="text-2xl font-bold text-amber-300">{dossier.excluded}</div></div>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
        {dossier.dimensions.map(dim=><article key={dim.dimension} className="min-w-0 space-y-3 break-words rounded border border-slate-800 bg-slate-900 p-3 sm:p-4">
          <h2 className="text-sm font-bold text-cyan-300 capitalize">{dim.dimension.replace(/([A-Z])/g,' $1')}</h2>
          <div className="text-[11px] text-slate-400">Known: {dim.knownDenominator} • Unknown: {dim.unknown} • Minimum n={dim.minimumSample}</div>
          {!dim.labels.length && <div className="text-xs text-slate-500">Insufficient classified examples</div>}
          {dim.labels.slice(0,8).map(label=><div key={label.value} className="space-y-1">
            <div className="flex justify-between text-xs gap-2"><span>{label.value} <span className="text-slate-500">({label.count}/{label.denominator})</span></span><span className="font-mono">{pct(label.rate)}</span></div>
            <div className="bg-slate-800 h-1.5 rounded overflow-hidden"><div className="bg-cyan-500 h-full" style={{width:pct(label.rate)}} /></div>
            <div className="text-[10px] text-slate-400">{label.status==='INSUFFICIENT_SAMPLE' ? 'Exploratory only — insufficient sample' : `Descriptive pattern • 95% Wilson CI: ${label.interval95 ? `${pct(label.interval95[0])}–${pct(label.interval95[1])}`:'N/A'}`}</div>
          </div>)}
        </article>)}
      </div>
      <article className="border border-slate-800 rounded p-4 bg-slate-900 space-y-2">
        <h2 className="font-semibold text-cyan-300 text-sm">Situational — down / distance / field zone</h2>
        {dossier.situational.slice(0,12).map(s=><div key={s.key} className="flex flex-wrap justify-between gap-2 border-b border-slate-800 pb-2 text-xs">
          <span>{s.key.replace(/\|/g,' • ')}</span>
          <span>{s.knownPlayTypes ? `${s.passCount}/${s.knownPlayTypes} PASS (${pct(s.passRate!)})`:'Unknown'} • {s.status==='DESCRIPTIVE_PATTERN'?'Descriptive':'Not enough data'}</span>
        </div>)}
      </article>
    </section>}
    <section className="border border-slate-800 rounded bg-slate-900 p-4 space-y-3">
      <h2 className="font-bold text-sm flex gap-2 items-center"><Film className="w-4 h-4 text-cyan-300"/> Multimodal evidence review per snap</h2>
      <select aria-label="Select snap for evidence review" value={snapId} onChange={e=>{setError('');setSnapId(e.target.value);}}
        className="w-full bg-slate-950 rounded border border-slate-700 p-2 text-xs">
        <option value="">Select a snap</option>{availableSnaps.map(s=><option key={`${s.gameId}/${s.snapId}`} value={s.snapId}>{s.gameId} / {s.snapId} • {s.qcStatus}</option>)}
      </select>
      {review && <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">{review.status==='READY_FOR_COACH_REVIEW'?<ShieldCheck className="text-emerald-300 w-4 h-4"/>:<AlertTriangle className="text-amber-300 w-4 h-4"/>}
          <span>{review.status.replace(/_/g,' ')}</span><span className="text-slate-400">{review.supportedObservations} supported observations • {review.supportedAnalyses} supported analyses</span>
        </div>
        <p className="text-xs text-slate-400">Evidence version {review.evidenceVersion} • Run {review.analysisRunId||'missing'} • {review.frameTimeline.length} frame metadata records</p>
        <div className="flex flex-wrap gap-2 text-xs">{review.frameTimeline.map(f=><span key={f.index} className="bg-slate-950 border border-slate-700 px-2 py-1 rounded">#{f.index} {f.phase} @ {f.relativeToSnapSeconds >=0?'+':''}{f.relativeToSnapSeconds}s</span>)}</div>
        {[...review.errors,...review.warnings].map((w,i)=><p key={i} className="text-xs text-amber-300">• {w}</p>)}
        <div className="text-xs font-semibold text-cyan-300">Problemas da execução atual ({review.findings.filter(f=>f.lineage==='CURRENT_RUN' && f.verdict!=='SUPPORTED').length})</div>
        {review.findings.filter(f=>f.lineage==='CURRENT_RUN' && f.verdict!=='SUPPORTED').map(f=><div key={`${f.kind}/${f.id}`} className="rounded p-2 bg-slate-950 text-xs border border-slate-800">
          <strong>{f.kind} {f.id}</strong> — {f.verdict}: {f.reasons.join('; ') || 'Low confidence'}
        </div>)}
        <details className="rounded border border-slate-800 p-2 text-xs">
          <summary className="cursor-pointer text-slate-400">Histórico de evidências ({review.findings.filter(f=>f.lineage==='HISTORICAL_OR_OTHER').length}) — não é evidência da execução atual</summary>
          <div className="mt-2 space-y-1">{review.findings.filter(f=>f.lineage==='HISTORICAL_OR_OTHER').map(f=><div key={`${f.kind}/${f.id}`} className="rounded bg-slate-950 border border-slate-800 p-2"><strong>{f.kind} {f.id}</strong> — {f.verdict}: {f.reasons.join('; ')}</div>)}</div>
        </details>
      </div>}
    </section>
    <p className="text-[11px] text-slate-500">Numbers include only audited VQC plays, not external training examples. Camera-angle disagreement, sparse data and uncertain assignments require coach review.</p>
  </div>;
};
