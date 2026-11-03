import React,{useEffect,useState} from 'react';
import type { SnapMaster } from '../../server/types/football';
import type { CoachFormationInput,CoachFormationReference } from '../../server/analytics/coachFormationReference';
import type { FormationCoachComparison } from '../../server/analytics/formationCoachComparison';
import {api} from '../api/client';
import {SingleFrameBenchmarkPanel} from './SingleFrameBenchmarkPanel';
import {FormationOntologyReviewPanel} from './FormationOntologyReviewPanel';
export const CoachFormationReferencePanel:React.FC<{snap:SnapMaster}>=({snap})=>{
 const [refs,setRefs]=useState<CoachFormationReference[]>([]);
 const [comparison,setComparison]=useState<FormationCoachComparison|null>(null);
 const [formation,setFormation]=useState<CoachFormationInput['formation']>('TRIPS LEFT');
 const [note,setNote]=useState('Formação conferida visualmente no T=0. Personnel e TE attached não avaliados.');
 const [benchmarkPartition,setBenchmarkPartition]=useState<'DEVELOPMENT'|'HOLDOUT'>('DEVELOPMENT');
 // A development-only editor must not mount or fetch data in production.
 // This UI switch does not grant writes: the server remains fail-closed.
 const showOntologyEditor=import.meta.env.VITE_VQC_ENVIRONMENT==='staging' &&
   import.meta.env.VITE_P7G104_ENABLE_EDITOR==='true';
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false);
 useEffect(()=>{let live=true;setRefs([]);setComparison(null);setError('');setNotice('');setFormation('TRIPS LEFT');
  Promise.all([api.getCoachFormationReferences(snap.snapId),api.getCoachFormationComparison(snap.snapId)])
    .then(([a,c])=>{if(live){setRefs(a);setComparison(c)}})
    .catch(e=>{if(live)setError(e?.message||'Falha ao carregar registros')});
  return ()=>{live=false};
 },[snap.snapId,snap.evidenceVersion,snap.currentAnalysisRunId,snap.snapMomentSeconds]);
 const save=async()=>{setSaving(true);setError('');setNotice('');
  try{const r=await api.createCoachFormationReference(snap.snapId,{
   formation,expectedEvidenceVersion:snap.evidenceVersion??1,expectedSnapMomentSeconds:snap.snapMomentSeconds,note,benchmarkPartition
  });setRefs(a=>[r,...a]);const c=await api.getCoachFormationComparison(snap.snapId);
    setComparison(c);setNotice('Referência registrada; QC e peso estatístico preservados.');}
  catch(e:any){setError(e?.body?.error||e?.message||'Falha ao registrar');}
  finally{setSaving(false)}
 };
 return <section className="rounded border border-cyan-900 bg-slate-900 p-3 space-y-3 text-xs font-mono">
  <strong className="text-cyan-300">REFERÊNCIA HUMANA — FORMAÇÃO NO T=0</strong>
  <p className="text-slate-400">Registre a formação após rever o vídeo. Isso não valida o QC, não substitui a IA e não entra automaticamente nas estatísticas.</p>
  <div className="flex flex-wrap items-end gap-3">
   <label className="text-slate-300">Formação
    <select aria-label="Formação confirmada pelo treinador" className="block bg-slate-950 border border-slate-700 rounded p-2" value={formation} onChange={e=>setFormation(e.target.value as CoachFormationInput['formation'])}>
     {(['TRIPS LEFT','TRIPS RIGHT','TRIPS LEFT 3X0','TRIPS RIGHT 0X3','DOUBLES 2X2','UNKNOWN'] as const).map(v=><option key={v} value={v}>{v}</option>)}
    </select>
   </label>
   <button type="button" onClick={()=>void save()} disabled={saving||snap.segmentationStatus!=='COACH_CONFIRMED'} className="rounded border border-emerald-700 bg-emerald-900 px-3 py-2 disabled:opacity-40">
    {saving?'Salvando...':'Salvar referência do treinador'}
   </button>
  </div>
  <label className="block text-slate-400">Uso no benchmark
    <select aria-label="Conjunto de avaliação" value={benchmarkPartition} onChange={e=>setBenchmarkPartition(e.target.value as 'DEVELOPMENT'|'HOLDOUT')} className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2 text-slate-200">
      <option value="DEVELOPMENT">Desenvolvimento (exemplo já conhecido ou usado para ajustar agentes)</option>
      <option value="HOLDOUT">Teste cego / holdout (não usado para ajustar prompts)</option>
    </select>
  </label>
  <p className="text-amber-300">A seleção DEVELOPMENT/HOLDOUT deste formulário legado é declarativa, não certifica particionamento cego. Um HOLDOUT oficial exige admissão independente e não pode ser usado para ajustar os agentes.</p>
  <label className="block text-slate-400">Observação / Limitação de visibilidade
   <textarea aria-label="Observação de formação" value={note} maxLength={600} rows={2} onChange={e=>setNote(e.target.value)} className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2 text-slate-200"/>
  </label>
  {snap.segmentationStatus!=='COACH_CONFIRMED'&&<p className="text-amber-300">Confirme T=0 para habilitar o registro.</p>}
  {error&&<p role="alert" className="text-rose-300">{error}</p>}
  {notice&&<p role="status" className="text-emerald-300">{notice}</p>}
  <strong className="text-slate-300">Referências registradas ({refs.length})</strong>
  {refs.length===0&&<p className="text-slate-500">Nenhuma referência registrada até agora.</p>}
  {comparison && <div className="space-y-2 rounded border border-slate-700 bg-slate-950 p-3">
    <div className="font-bold text-cyan-300">COMPARADOR IA × TREINADOR (somente leitura)</div>
    <div className="text-slate-400">Run {comparison.analysisRunId||'N/A'} • Referência: {comparison.coachFormation||'nenhuma atual'} • QC {comparison.qcStatus} • Peso {comparison.analyticsWeight}</div>
    {comparison.status==='CONFLICTING_COACH_REFERENCES'&&<p className="text-amber-300">Referências humanas divergentes nesta versão — comparação suspensa até revisão.</p>}
    {comparison.status==='NO_CURRENT_REFERENCE'&&<p className="text-amber-300">Não existe referência humana válida para a versão e T=0 atuais.</p>}
    {comparison.agents.map(agent=><div key={agent.agent} className="rounded border border-slate-800 p-2 space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>{agent.agent.replaceAll('_',' ')}</strong>
       <strong className={agent.verdict==='MATCH'?'text-emerald-300':agent.verdict==='MISMATCH'?'text-rose-300':'text-amber-300'}>{agent.verdict}</strong></div>
      <p className="text-slate-400">Geometria informada: {agent.claimedDistribution} • Lado: {agent.claimedTripsSide} • Frames citados: {agent.evidenceFrameIndices.length}</p>
      <p className="text-slate-400">{agent.reason}</p>
    </div>)}
    <p className="text-slate-500">Comparação diagnóstica de saídas originais da execução ativa. A referência humana ainda não possui citação individual de frame; não é certificação estatística de precisão, não atualiza a IA e não valida o QC.</p>
  </div>}
  <SingleFrameBenchmarkPanel snap={snap} references={refs}/>
  {showOntologyEditor&&<FormationOntologyReviewPanel snap={snap}/>} 
  {refs.map(r=><div key={r.referenceId} className="border border-slate-800 bg-slate-950 rounded p-2">
   <strong className="text-emerald-300">{r.formation} • {r.atSnapDistribution} • {r.benchmarkPartition||'DEVELOPMENT'}</strong>
   <span className="text-slate-400"> • {r.evidenceVersion===(snap.evidenceVersion??1)?'evidência atual':'evidência histórica — revalidar'}</span>
   <p className="text-slate-500">Run {r.analysisRunId||'N/A'} • T=0 {r.snapMomentSeconds.toFixed(2)}s • {new Date(r.createdAt).toLocaleString()}</p>
   {r.note&&<p className="text-slate-300">{r.note}</p>}
  </div>)}
 </section>;
};
