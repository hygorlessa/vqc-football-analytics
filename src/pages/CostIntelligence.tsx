import React,{useCallback,useEffect,useState} from 'react';
import { Wallet,RefreshCw,AlertTriangle,Save,Plus,Trash2 } from 'lucide-react';
import {api} from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import type {AiCostReport,CostSettingsInput} from '../../server/analytics/costIntelligence';

const brl=(v:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v);
const num=(v:number)=>new Intl.NumberFormat('pt-BR').format(v);
const format=(value:number|null)=>value===null?'':String(value);
const displayRate=(value:number|undefined)=>value===undefined?'':Number(value.toFixed(6)).toString();
const n=(s:string)=>s.trim()===''?null:Number(s);
const currencyLabel='R$ por 1 milhão de tokens (câmbio indicativo USD/BRL 4,9872 em 12/10/2026)';

export const CostIntelligence:React.FC=()=>{
 const {t: tr}=useLocale();
 const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
 const [report,setReport]=useState<AiCostReport|null>(null);
 const [settings,setSettings]=useState<CostSettingsInput|null>(null);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const load=useCallback(async()=>{
   setLoading(true);setError('');
   try{
    const r=await api.getCostOverview(month);setReport(r);setSettings(r.settings);
   }catch(e:any){setError(e?.body?.error||e?.message||'Não foi possível carregar o consumo de IA.');}
   finally{setLoading(false);}
 },[month]);
 useEffect(()=>{void load()},[load]);
 const save=async()=>{
   if(!settings)return;
   setSaving(true);setError('');setNotice('');
   try{
    await api.saveCostSettings(settings);
    setNotice('Configurações salvas. As tarifas são declarações manuais, não preços sincronizados com o Google.');
    await load();
   }catch(e:any){setError(e?.body?.error||e?.message||'Não foi possível salvar. Verifique as tarifas.');}
   finally{setSaving(false);}
 };
 return <div className="flex-1 overflow-y-auto bg-slate-950 p-6 space-y-5 font-mono text-xs text-slate-200">
   <div className="flex flex-wrap items-start justify-between gap-3">
     <div><h1 className="flex items-center gap-2 text-2xl font-bold text-white"><Wallet className="text-cyan-400"/> {tr("Cost & Token Intelligence")}</h1>
      <p className="mt-1 text-slate-400">{tr("Consumo do Vertex AI medido por chamada. Nenhuma chamada de IA é disparada por este painel.")}</p>
     </div>
     <div className="flex gap-2 items-end">
      <label className="text-slate-400">{tr("Mês")}
        <input aria-label="Mês do consumo" type="month" value={month} onChange={e=>setMonth(e.target.value)}
        className="block rounded border border-slate-700 bg-slate-900 p-2 text-white"/>
      </label>
      <button type="button" onClick={()=>void load()} disabled={loading}
        className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-cyan-300 disabled:opacity-50">
        <RefreshCw className="w-4 h-4"/></button>
     </div>
   </div>
   <div className="border border-amber-800 rounded-lg bg-amber-950/30 p-3 text-amber-200 flex gap-2">
     <AlertTriangle className="w-4 h-4 shrink-0"/>
     <span>Estimativa de tokens com tarifas editáveis. Pré-configuração: preços publicados em USD convertidos a câmbio indicativo USD/BRL de 12/10/2026; confirme as tarifas cobradas em BRL no seu contrato. Saldo R$ 1.758,61, expiração aproximada em 04/01/2027 e orçamento mensal sugerido R$ 500 são referências manuais, não dados sincronizados. Não é a fatura oficial; não inclui Cloud Run, Storage ou Firestore. A telemetria começa após a instalação. Alertas não bloqueiam cobranças.</span>
   </div>
   {error&&<p role="alert" className="rounded border border-rose-800 bg-rose-950 p-3 text-rose-200">{error}</p>}
   {notice&&<p role="status" className="text-emerald-300">{notice}</p>}
   {loading&&<p>{tr("Carregando dados financeiros...")}</p>}
   {report&&!loading&&<>
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      {[
        ['Custo estimado conhecido',brl(report.knownEstimatedBrl)],
        ['Chamadas ao Vertex',num(report.totalCalls)],
        ['Tokens de entrada',num(report.inputTokens)],
        ['Tokens de saída',num(report.outputTokens)]
      ].map(([label,value])=><div key={label} className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-2">
        <div className="text-slate-400">{label}</div><div className="text-xl font-bold text-white">{value}</div>
      </div>)}
    </div>
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-2">
      <div className="flex flex-wrap gap-4">
       <span>{tr("Respostas:")} <strong className="text-emerald-300">{report.responded}</strong></span>
       <span>{tr("Quota 429:")} <strong className="text-amber-300">{report.quotaRejected}</strong></span>
       <span>{tr("Outras falhas:")} <strong>{report.failed}</strong></span>
       <span>{tr("Sem tokens informados:")} <strong className="text-amber-300">{report.unknownUsageCalls}</strong></span>
       <span>{tr("Sem tarifa:")} <strong className="text-amber-300">{report.unpricedCalls}</strong></span>
      </div>
      {!report.estimatedCostComplete&&<p className="text-amber-300">
       {tr("Total parcial: existem chamadas sem uso medido e/ou sem tarifa. Não interprete o valor acima como custo total.")}
      </p>}
      <p>Orçamento mensal: {settings?.monthlyBudgetBrl===null?'não configurado':brl(settings?.monthlyBudgetBrl??0)}
       {' • '}Consumo conhecido: {report.budgetUsePercent===null?'indeterminado':report.budgetUsePercent.toFixed(1)+'%'}
      </p>
      {report.budgetAlert&&<p role="alert" className="text-amber-300 font-bold">{tr("Alerta: a estimativa conhecida atingiu o percentual definido do orçamento.")}</p>}
    </div>
    <div className="border border-slate-800 rounded-lg bg-slate-900 p-4 space-y-3">
      <h2 className="text-base font-bold text-white">{tr("Custo conhecido por jogo e por auditoria")}</h2>
      {report.gameTotals.length===0?<p className="text-slate-400">{tr("Ainda não há jogos com telemetria instrumentada.")}</p>:
       <div className="overflow-x-auto"><table className="w-full text-left">
        <thead className="text-cyan-300"><tr>{['Jogo','Chamadas','Snaps distintos','Custo estimado conhecido','Média por snap'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead>
        <tbody>{report.gameTotals.map(g=><tr key={g.gameId} className="border-t border-slate-800">
         <td className="p-2">{g.gameId}</td><td className="p-2">{g.calls}</td><td className="p-2">{g.distinctSnaps}</td>
         <td className="p-2">{brl(g.estimatedKnownBrl)}{(g.missingUsageCalls>0||g.unpricedCalls>0)&&' (parcial)'}</td>
         <td className="p-2">{g.costPerSnapBrl===null?'Indeterminada':brl(g.costPerSnapBrl)}</td>
        </tr>)}</tbody></table></div>}
      <h3 className="text-sm font-bold text-cyan-300">{tr("Execuções de auditoria (run ID)")}</h3>
      {report.auditTotals.map((a,i)=><div key={i} className="flex flex-wrap justify-between gap-2 border-t border-slate-800 pt-2">
       <span>{a.gameId||'Sem jogo'} • {a.analysisRunId} • {a.calls} chamadas</span>
       <span>{brl(a.estimatedKnownBrl)}{(a.missingUsageCalls>0||a.unpricedCalls>0)?' (estimativa parcial)':''}</span>
      </div>)}
    </div>
    <div className="border border-slate-800 rounded-lg bg-slate-900 p-4 space-y-3">
      <h2 className="text-base font-bold text-white">{tr("Detalhamento por agente / modelo / jogo / snap")}</h2>
      {!report.rows.length?<p className="text-slate-400">{tr("Nenhuma chamada instrumentada neste mês. Auditorias antigas não são retroativamente precificadas.")}</p>:
      <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr className="text-cyan-300 border-b border-slate-700">
       {['Agente','Modelo','Jogo / Snap','Chamadas','Entrada','Saída','Quota 429','Indefinidos','Estimativa conhecida'].map(h=><th key={h} className="px-2 py-2">{h}</th>)}
      </tr></thead><tbody>{report.rows.map((r,i)=><tr key={i} className="border-b border-slate-800">
       <td className="p-2">{r.agent}</td><td className="p-2">{r.modelName}</td>
       <td className="p-2">{r.gameId||'—'} / {r.snapId||'—'}</td><td className="p-2">{r.calls}</td>
       <td className="p-2">{num(r.inputTokens)}</td><td className="p-2">{num(r.outputTokens)}</td><td className="p-2">{r.quotaRejected}</td>
       <td className="p-2">{r.unknownUsageCalls+r.unpricedCalls}</td>
       <td className="p-2">{brl(r.knownEstimatedBrl)}</td>
      </tr>)}</tbody></table></div>}
    </div>
   </>}
   {settings&&<section className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-4">
    <h2 className="text-base font-bold text-white">{tr("Configuração financeira manual")}</h2>
    <p className="text-slate-400">Os campos iniciais utilizam o saldo e o prazo que você informou. O câmbio foi fixado em 12/10/2026 apenas para referência. Verifique os preços efetivos do Cloud Billing. As alterações só serão persistidas ao clicar em Salvar configuração.</p>
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
     <label>{tr("Orçamento mensal (R$)")}
      <input aria-label="Orçamento mensal" type="number" min="0" step="0.01" value={format(settings.monthlyBudgetBrl)}
       onChange={e=>setSettings(s=>s&&({...s,monthlyBudgetBrl:n(e.target.value)}))}
       className="block w-full mt-1 rounded bg-slate-950 border border-slate-700 p-2"/>
     </label>
     <label>{tr("Créditos restantes informados (R$)")}
      <input aria-label="Créditos restantes" type="number" min="0" step="0.01" value={format(settings.creditsRemainingBrl)}
       onChange={e=>setSettings(s=>s&&({...s,creditsRemainingBrl:n(e.target.value)}))}
       className="block w-full mt-1 rounded bg-slate-950 border border-slate-700 p-2"/>
     </label>
     <label>{tr("Data de expiração dos créditos")}
      <input aria-label="Validade dos créditos" type="date" value={settings.creditsExpiryDate||''}
       onChange={e=>setSettings(s=>s&&({...s,creditsExpiryDate:e.target.value||null}))}
       className="block w-full mt-1 rounded bg-slate-950 border border-slate-700 p-2"/>
     </label>
     <label>{tr("Alerta ao atingir (%)")}
      <input aria-label="Percentual do alerta" type="number" min="1" max="100" step="1" value={settings.alertAtPercent}
       onChange={e=>setSettings(s=>s&&({...s,alertAtPercent:Number(e.target.value)}))}
       className="block w-full mt-1 rounded bg-slate-950 border border-slate-700 p-2"/>
     </label>
    </div>
    <div className="space-y-2">
     <div className="flex items-center justify-between">
      <strong>Tarifas por modelo — {currencyLabel}</strong>
      <button type="button" onClick={()=>setSettings(s=>s&&({...s,rates:[...s.rates,{modelName:'',inputBrlPerMillion:0,outputBrlPerMillion:0}]}))}
       disabled={settings.rates.length>=30} className="flex items-center gap-1 border border-cyan-800 px-3 py-2 rounded text-cyan-300 disabled:opacity-40">
       <Plus className="w-3.5 h-3.5"/> {tr("Adicionar modelo")}</button>
     </div>
     {settings.rates.map((rate,index)=><div key={index} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end border border-slate-800 p-2 rounded">
       <label>{tr("Modelo")}
        <input aria-label={`Modelo ${index+1}`} value={rate.modelName} placeholder="gemini-2.5-pro"
         onChange={e=>setSettings(s=>s&&({...s,rates:s.rates.map((r,i)=>i===index?{...r,modelName:e.target.value}:r)}))}
         className="block w-full mt-1 rounded bg-slate-950 border border-slate-700 p-2"/>
       </label>
       {(['inputBrlPerMillion','outputBrlPerMillion'] as const).map(field=><label key={field}>
        {field==='inputBrlPerMillion'?'Entrada (R$ / 1M)':'Saída (R$ / 1M)'}
        <input type="number" min="0" step="0.000001" value={displayRate(rate[field])}
         onChange={e=>setSettings(s=>s&&({...s,rates:s.rates.map((r,i)=>i===index?{...r,[field]:Number(e.target.value)}:r)}))}
         className="block w-full mt-1 rounded bg-slate-950 border border-slate-700 p-2"/>
       </label>)}
       {(['longContextInputBrlPerMillion','longContextOutputBrlPerMillion','cachedInputBrlPerMillion','longContextCachedInputBrlPerMillion'] as const).map(field=>(
        <label key={field} className="text-slate-400">{({
          longContextInputBrlPerMillion:'Entrada acima de 200 mil',
          longContextOutputBrlPerMillion:'Saída acima de 200 mil',
          cachedInputBrlPerMillion:'Entrada cache até 200 mil',
          longContextCachedInputBrlPerMillion:'Entrada cache acima de 200 mil'
        } as const)[field]} (R$ / 1M)
         <input type="number" min="0" step="0.000001"
          value={displayRate(rate[field])}
          onChange={e=>setSettings(s=>s&&({...s,rates:s.rates.map((r,i)=>i===index?{
            ...r,[field]:e.target.value===''?undefined:Number(e.target.value)
          }:r)}))}
          className="block w-full mt-1 rounded bg-slate-950 border border-slate-700 p-2"/>
        </label>
       ))}
       <button type="button" onClick={()=>setSettings(s=>s&&({...s,rates:s.rates.filter((_,i)=>i!==index)}))}
        className="flex items-center justify-center gap-1 p-2 rounded border border-slate-700 text-rose-300">
        <Trash2 className="w-3.5 h-3.5"/> {tr("Excluir")}</button>
      </div>)}
    </div>
    <button type="button" onClick={()=>void save()} disabled={saving} className="flex items-center gap-2 bg-cyan-700 rounded px-4 py-2 font-bold text-white disabled:opacity-40">
      <Save className="w-4 h-4"/>{saving?'Salvando...':'Salvar configuração'}
    </button>
   </section>}
 </div>;
};
