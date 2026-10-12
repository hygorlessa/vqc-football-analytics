import React,{useEffect,useState} from 'react';
import type { SnapMaster } from '../../server/types/football';
import type { CoachFormationInput,CoachFormationReference } from '../../server/analytics/coachFormationReference';
import {api} from '../api/client';
export const CoachFormationReferencePanel:React.FC<{snap:SnapMaster}>=({snap})=>{
 const [refs,setRefs]=useState<CoachFormationReference[]>([]);
 const [formation,setFormation]=useState<CoachFormationInput['formation']>('TRIPS LEFT');
 const [note,setNote]=useState('A formação foi identificada como Trips Left. Personnel e TE attached não confirmados.');
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false);
 useEffect(()=>{let live=true;setRefs([]);setError('');setNotice('');setFormation('TRIPS LEFT');
  api.getCoachFormationReferences(snap.snapId).then(a=>{if(live)setRefs(a)}).catch(e=>{if(live)setError(e?.message||'Falha ao carregar registros')});
  return ()=>{live=false};
 },[snap.snapId]);
 const save=async()=>{setSaving(true);setError('');setNotice('');
  try{const r=await api.createCoachFormationReference(snap.snapId,{
   formation,expectedEvidenceVersion:snap.evidenceVersion??1,expectedSnapMomentSeconds:snap.snapMomentSeconds,note
  });setRefs(a=>[r,...a]);setNotice('Referência registrada; QC e peso estatístico preservados.');}
  catch(e:any){setError(e?.body?.error||e?.message||'Falha ao registrar');}
  finally{setSaving(false)}
 };
 return <section className="rounded border border-cyan-900 bg-slate-900 p-3 space-y-3 text-xs font-mono">
  <strong className="text-cyan-300">REFERÊNCIA HUMANA — FORMAÇÃO NO T=0</strong>
  <p className="text-slate-400">Registre a formação após rever o vídeo. Isso não valida o QC, não substitui a IA e não entra automaticamente nas estatísticas.</p>
  <div className="flex flex-wrap items-end gap-3">
   <label className="text-slate-300">Formação
    <select aria-label="Formação confirmada pelo treinador" className="block bg-slate-950 border border-slate-700 rounded p-2" value={formation} onChange={e=>setFormation(e.target.value as CoachFormationInput['formation'])}>
     {(['TRIPS LEFT','TRIPS RIGHT','DOUBLES 2X2','UNKNOWN'] as const).map(v=><option key={v} value={v}>{v}</option>)}
    </select>
   </label>
   <button type="button" onClick={()=>void save()} disabled={saving||snap.segmentationStatus!=='COACH_CONFIRMED'} className="rounded border border-emerald-700 bg-emerald-900 px-3 py-2 disabled:opacity-40">
    {saving?'Salvando...':'Salvar referência do treinador'}
   </button>
  </div>
  <label className="block text-slate-400">Observação / Limitação de visibilidade
   <textarea aria-label="Observação de formação" value={note} maxLength={600} rows={2} onChange={e=>setNote(e.target.value)} className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2 text-slate-200"/>
  </label>
  {snap.segmentationStatus!=='COACH_CONFIRMED'&&<p className="text-amber-300">Confirme T=0 para habilitar o registro.</p>}
  {error&&<p role="alert" className="text-rose-300">{error}</p>}
  {notice&&<p role="status" className="text-emerald-300">{notice}</p>}
  <strong className="text-slate-300">Referências registradas ({refs.length})</strong>
  {refs.length===0&&<p className="text-slate-500">Nenhuma referência registrada até agora.</p>}
  {refs.map(r=><div key={r.referenceId} className="border border-slate-800 bg-slate-950 rounded p-2">
   <strong className="text-emerald-300">{r.formation} • {r.atSnapDistribution}</strong>
   <span className="text-slate-400"> • {r.evidenceVersion===(snap.evidenceVersion??1)?'evidência atual':'evidência histórica — revalidar'}</span>
   <p className="text-slate-500">Run {r.analysisRunId||'N/A'} • T=0 {r.snapMomentSeconds.toFixed(2)}s • {new Date(r.createdAt).toLocaleString()}</p>
   {r.note&&<p className="text-slate-300">{r.note}</p>}
  </div>)}
 </section>;
};
