import React,{useEffect,useState} from 'react';
import type {SnapMaster} from '../../server/types/football';
import type {CoachFormationReference} from '../../server/analytics/coachFormationReference';
import type {SingleFrameBenchmarkRecord} from '../../server/analytics/singleFrameBenchmark';
import {api} from '../api/client';
type Props={snap:SnapMaster;references:CoachFormationReference[]};
export const SingleFrameBenchmarkPanel:React.FC<Props>=({snap,references})=>{
 const eligibleFrames=(snap.extractedFrames||[]).filter(f=>
  (f.phase==='PRE-SNAP'||f.phase==='SNAP')&&f.offsetFromSnapSeconds>=-0.30&&
  f.offsetFromSnapSeconds<=0.125&&f.gcsUri.startsWith('gs://'));
 const currentRefs=references.filter(r=>r.evidenceVersion===(snap.evidenceVersion??1)&&
  Math.abs(r.snapMomentSeconds-snap.snapMomentSeconds)<=0.01);
 const conflict=new Set(currentRefs.map(r=>r.formation)).size>1;
 const [frameIndex,setFrameIndex]=useState(0);
 const [referenceId,setReferenceId]=useState('');
 const [model,setModel]=useState('');
 const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false);
 const [rows,setRows]=useState<SingleFrameBenchmarkRecord[]>([]);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{
  let live=true;
  setConsent(false);setRows([]);setError('');setNotice('');
  setFrameIndex((snap.extractedFrames||[]).find(f=>f.phase==='SNAP')?.index??0);
  setReferenceId('');
  Promise.all([api.getEngineConfig(),api.getSingleFrameBenchmarks(snap.snapId)])
   .then(([config,history])=>{if(live){setModel(config.geminiDeepModel);setRows(history)}})
   .catch(e=>{if(live)setError(e?.body?.error||e?.message||'Não foi possível carregar a configuração de teste')});
  return()=>{live=false};
 },[snap.snapId,snap.evidenceVersion,snap.snapMomentSeconds]);
 useEffect(()=>{
  if(currentRefs.length && !currentRefs.some(r=>r.referenceId===referenceId)){
    setReferenceId(currentRefs[0].referenceId);
  }
 },[references,snap.snapId,snap.evidenceVersion,snap.snapMomentSeconds,referenceId]);
 const run=async()=>{
  if(!consent||busy||!model||!referenceId||conflict)return;
  setBusy(true);setConsent(false);setError('');setNotice('');
  try{
   const result=await api.runSingleFrameBenchmark(snap.snapId,{
     frameIndex,referenceId,expectedEvidenceVersion:snap.evidenceVersion??1,
     expectedSnapMomentSeconds:snap.snapMomentSeconds,expectedModel:model,acknowledgeCost:true
   });
   setRows(r=>[result,...r]);
   setNotice('Teste de imagem concluído. Comparação salva separadamente; QC e estatísticas permanecem inalterados.');
  }catch(e:any){
   setError(e?.body?.error||e?.message||'A leitura multimodal falhou. A chamada pode ter consumido créditos.');
  }finally{setBusy(false)}
 };
 const selected=eligibleFrames.find(f=>f.index===frameIndex);
 return <section className="rounded border border-cyan-900/80 bg-slate-950 p-3 space-y-3">
   <h3 className="text-cyan-300 font-bold">BENCHMARK VISUAL — FRAME ÚNICO (GEMINI 3.1 PRO)</h3>
   <p className="text-slate-400">Compara uma leitura cega de uma imagem pré-snap/T=0 com a referência já registrada. O modelo NÃO recebe a formação do treinador. Este teste não executa os 4 agentes e não valida o QC.</p>
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
    <label className="text-slate-300">Frame extraído
      <select value={frameIndex} onChange={e=>{setFrameIndex(Number(e.target.value));setConsent(false)}}
       className="block w-full mt-1 rounded border border-slate-700 bg-slate-900 p-2">
       {eligibleFrames.map(frame=><option key={frame.index} value={frame.index}>
        #{frame.index} {frame.phase} {frame.offsetFromSnapSeconds}s
       </option>)}
      </select>
    </label>
    <label className="text-slate-300">Referência humana
      <select value={referenceId} onChange={e=>{setReferenceId(e.target.value);setConsent(false)}}
       className="block w-full mt-1 rounded border border-slate-700 bg-slate-900 p-2">
       {currentRefs.length===0&&<option value="">Sem referência atual</option>}
       {currentRefs.map(ref=><option key={ref.referenceId} value={ref.referenceId}>
        {ref.formation} • {ref.benchmarkPartition||'DEVELOPMENT'}
       </option>)}
      </select>
    </label>
   </div>
   {selected&&<div className="max-w-sm">
     <img src={`/api/snaps/${encodeURIComponent(snap.snapId)}/frames/${selected.index}?evidenceVersion=${snap.evidenceVersion??1}`}
       alt={`Frame ${selected.index} da versão ${snap.evidenceVersion??1}`}
       className="rounded w-full border border-slate-700" loading="lazy"/>
     <p className="text-slate-500 mt-1">Frame #{selected.index} • offset {selected.offsetFromSnapSeconds}s • T={selected.timestampSeconds}s</p>
   </div>}
   <p className="text-slate-400">Modelo: <strong className="text-white">{model||'Carregando...'}</strong>. Uma chamada de imagem pode gerar cobrança no Vertex AI, inclusive tokens de raciocínio. Limite de 1536 tokens de saída por chamada e intervalo mínimo de 10 minutos por snap na instância do servidor.</p>
   {conflict&&<p className="text-amber-300">Referências humanas conflitantes: resolva antes de testar.</p>}
   <label className="flex gap-2 text-amber-300">
    <input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy}/>
    <span>Autorizo uma única chamada paga para avaliar este frame e compará-lo depois à referência humana.</span>
   </label>
   <button type="button" onClick={()=>void run()} disabled={!consent||busy||!selected||!referenceId||
     conflict||snap.segmentationStatus!=='COACH_CONFIRMED'||snap.frameExtractionStatus!=='COMPLETED'||!model}
    className="rounded border border-cyan-700 bg-cyan-950 px-3 py-2 text-cyan-300 disabled:opacity-40">
    {busy?'Analisando um frame...':'Executar benchmark de 1 frame (pago)'}
   </button>
   {error&&<p role="alert" className="text-rose-300">{error}</p>}
   {notice&&<p role="status" className="text-emerald-300">{notice}</p>}
   <strong className="block text-slate-300">Resultados registrados ({rows.length})</strong>
   {rows.length===0&&<p className="text-slate-500">Nenhum teste de imagem registrado para este snap.</p>}
   {rows.slice(0,10).map(r=><div key={r.benchmarkId} className="rounded border border-slate-800 bg-slate-900 p-2 space-y-1">
     <div className="flex justify-between gap-2">
      <strong>{r.verdict}</strong><span>{r.modelName} • #{r.frameIndex}</span>
     </div>
     <p>IA: <strong>{r.predictedFormation}</strong> | Treinador: <strong>{r.coachFormation}</strong></p>
     <p className="text-slate-400">{r.reason}</p>
     {r.prediction&&<p className="text-slate-400">{r.prediction.visualEvidence} • Limitações: {r.prediction.limitations}</p>}
     {r.evidenceVersion!==(snap.evidenceVersion??1)&&
       <p className="text-amber-300">Resultado histórico: frames alterados depois do teste.</p>}
     <p className="text-slate-500">{r.partition} • Run {r.analysisRunId} • {new Date(r.createdAt).toLocaleString()}</p>
   </div>)}
 </section>;
};
