import React,{useEffect,useState} from 'react';
import { BarChart3,ShieldCheck,AlertTriangle,RefreshCw,Film } from 'lucide-react';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import type {FormationBenchmark,BenchmarkPartition,BenchmarkMetric} from '../../server/analytics/formationBenchmark';

const badge=(v:string)=>v==='MATCH'?'text-emerald-300':v==='MISMATCH'?'text-rose-300':
 v==='INTERNAL_CONFLICT'?'text-red-300':'text-amber-300';
const sampleLabel=(m:BenchmarkMetric)=>{
 if(m.agreementRate===null)return `Aguardando amostra (n=${m.scorable})`;
 return `${m.agreementRate}% de concordância (${m.match}/${m.scorable})`;
};
export const BenchmarkCenter:React.FC<{onOpenFilmRoom:(gameId:string)=>void}>=({onOpenFilmRoom})=>{
 const {t: tr}=useLocale();
 const [data,setData]=useState<FormationBenchmark|null>(null);
 const [opponent,setOpponent]=useState('');
 const [opponents,setOpponents]=useState<string[]>([]);
 const [partition,setPartition]=useState<BenchmarkPartition>('DEVELOPMENT');
 const [loading,setLoading]=useState(true),[error,setError]=useState('');
 const load=async (filter:string)=>{
  setLoading(true);setError('');
  try{
   const benchmark=await api.getFormationBenchmark(filter||undefined);
   setData(benchmark);
   if(!filter)setOpponents([...new Set(benchmark.cases.map(c=>c.opponent))].sort());
  }catch(e:any){setError(e?.body?.error||e?.message||'Não foi possível carregar o benchmark.');}
  finally{setLoading(false);}
 };
 useEffect(()=>{void load(opponent);},[opponent]);
 const cases=(data?.cases||[]).filter(c=>c.partition===partition);
 const metrics=(data?.metrics||[]).filter(m=>m.partition===partition);
 const versions=(data?.versionMetrics||[]).filter(v=>v.partition===partition);
 return <div className="w-full min-w-0 flex-none space-y-5 overflow-visible bg-slate-950 p-3 font-mono text-xs text-slate-200 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-6">
  <div className="flex flex-wrap justify-between items-start gap-3">
   <div>
    <h1 className="flex gap-2 items-center text-2xl font-black text-white"><BarChart3 className="text-cyan-400"/> {tr("Benchmark Center")} <span className="text-cyan-400">7.3</span></h1>
    <p className="mt-1 text-slate-400">{tr("Comparação de saídas originais da IA com referências humanas — sem executar modelos ou alterar scouting.")}</p>
   </div>
   <button type="button" onClick={()=>void load(opponent)} disabled={loading}
    className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-cyan-300 flex items-center gap-1 disabled:opacity-40">
    <RefreshCw className="w-3.5 h-3.5"/> {tr("Atualizar resultados")}</button>
  </div>
  <div className="flex flex-wrap gap-3 items-end border border-slate-800 bg-slate-900 rounded-lg p-4">
   <label className="text-slate-400">{tr("Adversário")}
    <select aria-label="Filtrar adversário no benchmark" value={opponent} onChange={e=>setOpponent(e.target.value)}
     className="mt-1 block w-full min-w-0 rounded border border-slate-700 bg-slate-950 p-2 text-slate-200 sm:min-w-48">
     <option value="">{tr("Todos")}</option>{opponents.map(o=><option key={o} value={o}>{o}</option>)}
    </select>
   </label>
   <label className="text-slate-400">{tr("Conjunto de avaliação")}
    <select aria-label="Conjunto do benchmark" value={partition} onChange={e=>setPartition(e.target.value as BenchmarkPartition)}
     className="block mt-1 p-2 rounded bg-slate-950 border border-slate-700 text-slate-200">
     <option value="DEVELOPMENT">{tr("Desenvolvimento (conhecido)")}</option>
     <option value="HOLDOUT">{tr("Teste cego (holdout)")}</option>
    </select>
   </label>
   {data&&<div className="text-slate-400">
    {data.developmentCount} em desenvolvimento • {data.holdoutCount} em holdout • {data.unscorableReferenceCount} não comparáveis
   </div>}
  </div>
  {error&&<p role="alert" className="p-3 rounded bg-rose-950 border border-rose-800 text-rose-300">{error}</p>}
  {loading&&<p role="status" className="text-cyan-300">{tr("Carregando registros auditáveis do Firestore...")}</p>}
  {data&&!loading&&<>
   <div className="rounded border border-amber-800 bg-amber-950/30 text-amber-300 p-3 leading-relaxed flex gap-2">
    <AlertTriangle className="w-4 h-4 shrink-0"/><span>{data.warning} S001, utilizado para melhorar os prompts, pertence ao conjunto de desenvolvimento, não a um teste cego.</span>
   </div>
   <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
    {metrics.map(m=><div key={m.agent} className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-2">
     <strong className="text-cyan-300">{m.agent.replaceAll('_',' ')}</strong>
     <div className="text-lg font-bold text-white">{sampleLabel(m)}</div>
     <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
      <div className="bg-emerald-500 h-full" style={{width:`${m.scorable?100*m.match/m.scorable:0}%`}}/>
     </div>
     <div className="text-slate-400">MATCH {m.match} • MISMATCH {m.mismatch} • INDETERMINATE {m.abstain} • CONFLICT {m.internalConflict} • SEM DADOS {m.missing}</div>
     <p className="text-slate-500">Cobertura: {m.coverageRate===null?'amostra insuficiente':m.coverageRate+'%'} • {m.samples} casos</p>
    </div>)}
   </div>
   <section className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3">
    <h2 className="text-base font-bold text-white">{tr("Comparação por versão de prompt/modelo")}</h2>
    <p className="text-slate-400">{tr("Coortes retrospectivas não pareadas: diferenças entre versões não demonstram melhora sem a mesma amostra cega.")}</p>
    {versions.length===0?<p className="text-slate-500">{tr("Nenhuma execução recuperada para este conjunto.")}</p>:(
     <div className="w-full min-w-0 overflow-x-auto overscroll-x-contain"><table className="min-w-[580px] text-left text-xs"><thead><tr className="text-cyan-300 border-b border-slate-700">
      <th className="p-2">{tr("Agente")}</th><th className="p-2">Prompt</th><th className="p-2">{tr("Modelo")}</th><th className="p-2">{tr("Matches")}</th><th className="p-2">{tr("Divergências")}</th><th className="p-2">{tr("Não conclusivos")}</th><th className="p-2">{tr("Concordância")}</th>
     </tr></thead><tbody>{versions.map((v,i)=><tr key={i} className="border-b border-slate-800">
      <td className="p-2">{v.agent}</td><td className="p-2">{v.promptVersion}</td><td className="p-2">{v.modelName}</td><td className="p-2">{v.match}</td>
      <td className="p-2">{v.mismatch}</td><td className="p-2">{v.abstain+v.internalConflict+v.missing}</td>
      <td className="p-2">{v.agreementRate===null?'n insuficiente':v.agreementRate+'%'}</td>
     </tr>)}</tbody></table></div>)}
   </section>
   <section className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3">
    <h2 className="text-base font-bold text-white">Casos de referência ({cases.length})</h2>
    {cases.length===0?<p className="text-slate-500">{tr("Nenhum snap com referência humana única, vigente e compatível neste conjunto. Não execute auditorias pagas para preencher métricas.")}</p>:
     <div className="space-y-2">{cases.map(c=><div key={c.snapId} className="min-w-0 space-y-2 break-words rounded border border-slate-800 bg-slate-950 p-3">
      <div className="flex justify-between flex-wrap gap-2 items-center"><strong className="text-cyan-300">{c.opponent} / {c.snapId}</strong>
       <button type="button" className="flex items-center gap-1 border border-slate-700 rounded px-2 py-1 hover:bg-slate-800"
        onClick={()=>onOpenFilmRoom(c.gameId)}><Film className="w-3 h-3"/> {tr("Abrir Film Room")}</button>
      </div>
      <div>{tr("Treinador:")} <strong className="text-emerald-300">{c.formation}</strong> • Ângulo {c.angle} • QC {c.qcStatus} • Peso {c.statisticalWeight} • Run {c.analysisRunId||'N/A'}</div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
       {c.comparison.agents.map(a=><div key={a.agent} className="border border-slate-800 rounded p-2">
        <strong className="text-slate-300">{a.agent.replaceAll('_',' ')}</strong>
        <div className={badge(a.verdict)}>{a.verdict}</div>
        <div className="text-slate-400">{a.claimedDistribution} • {a.claimedTripsSide}</div>
       </div>)}
      </div>
     </div>)}</div>}
   </section>
  </>}
 </div>;
};
