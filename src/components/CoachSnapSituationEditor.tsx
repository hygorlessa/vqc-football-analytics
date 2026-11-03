import React,{useEffect,useState} from 'react';
import type {SnapMaster} from '../../server/types/football';
import {api} from '../api/client';

/** Situation is optional metadata, not a prerequisite for media or AI stages. */
export const CoachSnapSituationEditor:React.FC<{
  snap:SnapMaster;
  onSaved:(updated:SnapMaster)=>void;
}>=({snap,onSaved})=>{
  const [down,setDown]=useState<string>(snap.down===null||snap.down===undefined?'':String(snap.down));
  const [distance,setDistance]=useState<string>(snap.distance===null||snap.distance===undefined?'':String(snap.distance));
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{
    setDown(snap.down===null||snap.down===undefined?'':String(snap.down));
    setDistance(snap.distance===null||snap.distance===undefined?'':String(snap.distance));
    setMessage('');setError('');
  },[snap.snapId,snap.situationRevision]);
  const save=async(d:number|null,yards:number|null)=>{
    setSaving(true);setMessage('');setError('');
    try{
      const updated=await api.updateOptionalSnapSituation(snap.snapId,{
        down:d,distance:yards,
        expectedSituationRevision:snap.situationRevision??0
      });
      onSaved(updated);
      setMessage('Situação salva. A análise de IA permanece disponível.');
    }catch(err:any){
      setError(err?.body?.errorCode==='STALE_SITUATION_REVISION'
        ?'Outro coach atualizou estes dados. Recarregue o snap antes de salvar.'
        :'Não foi possível salvar a situação. Tente novamente.');
    }finally{setSaving(false);}
  };
  const submit=(event:React.FormEvent)=>{
    event.preventDefault();
    const rawDistance=distance.trim();
    if(rawDistance!==''&&!/^(0|[1-9][0-9]?)$/.test(rawDistance)){
      setError('Informe uma distância inteira de 0 a 99 jardas ou deixe em branco.');
      return;
    }
    void save(down===''?null:Number(down),rawDistance===''?null:Number(rawDistance));
  };
  return (
    <form onSubmit={submit}
      className="mx-2 mb-3 min-w-0 space-y-3 rounded border border-cyan-900/70 bg-slate-950/80 p-3 sm:mx-3"
      aria-label="Down e distância opcionais do snap">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-bold uppercase tracking-wide text-cyan-300">
          Down &amp; Distance <span className="text-slate-400 font-normal normal-case">(opcional)</span>
        </div>
        <span className="text-[10px] text-slate-500">Contexto informado pelo coach</span>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-[11px] text-slate-300 space-y-1">
          <span className="block">Down</span>
          <select value={down} onChange={e=>setDown(e.target.value)} disabled={saving}
            aria-label="Down do snap (opcional)"
            className="min-h-11 w-full min-w-0 rounded border border-slate-700 bg-slate-900 p-2 text-base text-white sm:text-xs">
            <option value="">Não informado</option>
            <option value="1">1st down</option><option value="2">2nd down</option>
            <option value="3">3rd down</option><option value="4">4th down</option>
          </select>
        </label>
        <label className="text-[11px] text-slate-300 space-y-1">
          <span className="block">Distância (jardas)</span>
          <input type="number" inputMode="numeric" min="0" max="99" step="1"
            value={distance} onChange={e=>setDistance(e.target.value)}
            disabled={saving} placeholder="Ex.: 7" aria-label="Jardas para conquistar (opcional)"
            className="min-h-11 w-full min-w-0 rounded border border-slate-700 bg-slate-900 p-2 text-base text-white sm:text-xs"/>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving}
          className="min-h-11 rounded border border-cyan-700 bg-cyan-950 px-3 py-2 text-xs text-cyan-200 disabled:opacity-50">
          {saving?'Salvando...':'Salvar situação'}
        </button>
        <button type="button" disabled={saving} onClick={()=>void save(null,null)}
          className="min-h-11 rounded border border-slate-700 px-3 py-2 text-xs text-slate-300 disabled:opacity-50">
          Limpar ambos
        </button>
        <span className="text-[10px] text-slate-500">Sem preencher, a IA analisa normalmente.</span>
      </div>
      {message&&<p role="status" className="text-emerald-300 text-[11px]">{message}</p>}
      {error&&<p role="alert" className="text-rose-300 text-[11px]">{error}</p>}
    </form>
  );
};
