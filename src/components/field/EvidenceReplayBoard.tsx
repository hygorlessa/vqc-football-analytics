import React,{useState} from 'react';
import {FieldReplaySchema,replayAt,type FieldReplay} from '../../../shared/fieldReplay';

/** Read-only local preview. No upload, identity promotion, analysis mutation or synthetic trajectories. */
export function EvidenceReplayBoard({snapId,runId,evidenceVersion,seconds}:{snapId:string;runId?:string|null;evidenceVersion:number;seconds:number}) {
  const [replay,setReplay]=useState<FieldReplay|null>(null);
  const [error,setError]=useState('');
  const current=replay?.snapId===snapId&&replay.analysisRunId===runId&&replay.evidenceVersion===evidenceVersion?replay:null;
  const points=current?replayAt(current,seconds):[];
  async function read(file?:File){
    setReplay(null);setError('');if(!file)return;
    try{
      if(file.size>20_000_000)throw new Error('Arquivo excede 20 MB.');
      const r=FieldReplaySchema.parse(JSON.parse(await file.text()));
      if(r.snapId!==snapId||r.analysisRunId!==runId||r.evidenceVersion!==evidenceVersion)throw new Error('A sequência pertence a outra jogada, execução ou versão.');
      setReplay(r);
    }catch(e){setError(e instanceof Error?e.message:'Sequência inválida.');}
  }
  return <section className="mb-3 rounded-xl border border-white/10 p-3">
    <h3 className="font-semibold">Reprodução temporal por evidências — prévia local</h3>
    <p className="text-xs text-slate-400">Importe posições em jardas, calibradas por quadro e com referência fixa na bola do snap. Segue o relógio do vídeo. Não envia arquivos.</p>
    <input aria-label="Importar sequência temporal calibrada" type="file" accept=".json" onChange={e=>void read(e.target.files?.[0])}/>
    {error&&<p role="alert">{error}</p>}
    {current&&<><p>{current.source==='HUMAN_REVIEWED'?'Sequência declarada como revisada pelo humano':'Rastros candidatos — identidade não confirmada'} · {seconds.toFixed(3)} s</p>
      <svg viewBox="0 0 600 600" role="img" aria-label="Posições temporais calibradas" className="w-full max-w-xl bg-emerald-950/60">
        <line x1="0" x2="600" y1="420" y2="420" stroke="white"/><text x="5" y="410" fill="white">LOS do snap</text>
        {points.map(p=>{
          // Visual weight follows the evidence: confirmed (yellow ring) > bounded by two confirmations > plain tracker candidate (faint, dashed).
          const confirmed=p.identity==='HUMAN_CONFIRMED_AT_THIS_FRAME',candidate=p.identity==='CANDIDATE_TRACKED_FROM_HUMAN_SEED';
          return <g key={p.id} opacity={candidate?0.45:p.identity==='CANDIDATE_BRIDGED_BETWEEN_HUMAN_CONFIRMATIONS'?0.8:1}><title>{`${p.id}: ${p.identity??'identidade não informada'}; ${p.basis??'base não informada'}`}</title><circle cx={p.u*10+300} cy={420-p.d*10} r={p.side==='BALL'?4:9} fill={p.side==='BALL'?'white':p.side==='OFFENSE'?'#3b82f6':'#ef4444'} stroke={confirmed?'#facc15':candidate?'white':'none'} strokeWidth={confirmed?3:1.5} strokeDasharray={candidate?'3 2':undefined}/><text x={p.u*10+300} y={405-p.d*10} fill="white" fontSize="10">{p.id}</text></g>;
        })}
      </svg><p className="text-xs text-slate-400">Anel amarelo: identidade confirmada pelo treinador neste quadro. Opaco sem anel: candidato entre duas confirmações. Claro e tracejado: candidato do rastreador, sem confirmação de identidade (medido: 57–89% de acerto em amostras pequenas). Pés estimados, não observados.</p>{!points.length&&<p>Sem posições contínuas confiáveis neste instante.</p>}</>}
  </section>;
}
