import React,{useEffect,useState} from 'react';
import type {SnapMaster} from '../../server/types/football';
import {api} from '../api/client';
import {FORMATION_TERM_SENSES,lookupTerm} from '../../server/football/formationOntologyV1';
import {
  FORMATION_ANNOTATION_CONTRACT,validateFormationOntologyAnnotation,
  type FormationOntologyAnnotation
} from '../../server/football/formationOntologyAnnotationP7G104';
import type {StoredFormationOntologyAnnotation} from '../../server/football/formationOntologySubmissionP7G104';

type Surface=FormationOntologyAnnotation['atSnap']['left'];
type Alignment=FormationOntologyAnnotation['atSnap'];
type CounterKey='receivingThreats'|'attachedTE'|'wingOrH'|'detached';
type SurfaceSide='left'|'right';
const countOptions=['', '0','1','2','3','4','5'];
const asCount=(v:string):number|null=>v===''?null:Number(v);
const blankSurface=():Surface=>({
  receivingThreats:null,attachedTE:null,wingOrH:null,detached:null,
  grouping:'UNKNOWN',spacing:'UNKNOWN',evidenceFrameIndices:[]
});
const initial=():Alignment=>({
  direction:'UNKNOWN',eligibleLeft:null,eligibleRight:null,backfieldEligibleCount:null,
  emptyBackfield:null,left:blankSurface(),right:blankSurface(),backfield:'UNKNOWN',personnel:null
});
const libraryTerms=[...new Set(FORMATION_TERM_SENSES.filter(t=>t.domain==='FORMATION').map(t=>t.term))].sort();
const classes='w-full min-w-0 rounded border border-slate-700 bg-slate-950 p-2 text-slate-100';
const countFields:[CounterKey,string][]=[
  ['receivingThreats','Ameaças na distribuição'],
  ['attachedTE','TE attached'],
  ['wingOrH','Wing / H'],
  ['detached','Detached / WR']
];
export const FormationOntologyReviewPanel:React.FC<{snap:SnapMaster}>=({snap})=>{
  const [alignment,setAlignment]=useState<Alignment>(initial);
  const [frameIndex,setFrameIndex]=useState<number|null>(null);
  const [description,setDescription]=useState('');
  const [name,setName]=useState('');
  const [scope,setScope]=useState('');
  const [evidenceNote,setEvidenceNote]=useState('');
  const [reviewed,setReviewed]=useState(false);
  const [records,setRecords]=useState<StoredFormationOntologyAnnotation[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const frames=(snap.extractedFrames??[])
    .filter(f=>(f.phase==='PRE-SNAP'||f.phase==='SNAP') &&
      (f.evidenceVersion===undefined||f.evidenceVersion===(snap.evidenceVersion??1)) &&
      Number.isInteger(f.index)&&f.index>=0&&f.index<=50);
  const selected=frames.find(f=>f.index===frameIndex);
  const canWrite=snap.segmentationStatus==='COACH_CONFIRMED' && frameIndex!==null;
  const nameSenses=name.trim()?lookupTerm(name,'FORMATION'):[];
  const scopes=nameSenses.filter(t=>t.grade==='PROGRAM_SPECIFIC').map(t=>t.scope);
  const setSide=(side:SurfaceSide,patch:Partial<Surface>)=>
    setAlignment(old=>{
      const updated={...old[side],...patch};
      return {...old,[side]:updated,[side==='left'?'eligibleLeft':'eligibleRight']:updated.receivingThreats};
    });
  const setGlobalCount=(key:'backfieldEligibleCount',val:string)=>
    setAlignment(old=>({...old,[key]:asCount(val)}));
  useEffect(()=>{
    let alive=true;
    setAlignment(initial());setFrameIndex(null);setDescription('');setName('');setScope('');
    setEvidenceNote('');setReviewed(false);setRecords([]);setError('');setNotice('');
    api.getFormationOntologyAnnotations(snap.snapId)
      .then(items=>{if(alive)setRecords(items)})
      .catch(err=>{if(alive)setError(err?.message||'Não foi possível consultar anotações detalhadas.')});
    return ()=>{alive=false};
  },[snap.snapId,snap.evidenceVersion,snap.currentAnalysisRunId,snap.snapMomentSeconds]);
  const selectFrame=(value:string)=>{
    setFrameIndex(value===''?null:Number(value));
    setReviewed(false);
    setAlignment(old=>({...old,
      left:{...old.left,evidenceFrameIndices:[]},
      right:{...old.right,evidenceFrameIndices:[]}
    }));
  };
  const build=():FormationOntologyAnnotation=>{
    const term=name.trim()||null;
    const system=scope.trim()||null;
    const provenance:FormationOntologyAnnotation['naming']['provenance']=
      !term?'STRUCTURAL_OBSERVATION':
      system&&nameSenses.some(t=>t.scope===system&&t.grade==='PROGRAM_SPECIFIC') ?
        'PLAYBOOK_CANDIDATE':'UNRESOLVED_TERM';
    return {
      contract:FORMATION_ANNOTATION_CONTRACT,partition:'DEVELOPMENT',source:'COACH_MANUAL',
      reviewState:reviewed?'COACH_REVIEWED':'DRAFT',
      lineage:{
        snapId:snap.snapId,evidenceVersion:snap.evidenceVersion??1,
        analysisRunId:snap.currentAnalysisRunId??null,
        frameIndices:frameIndex===null?[]:[frameIndex],sourceSha256:null
      },
      atSnap:alignment,
      naming:{
        structuralDescription:description.trim(),
        proposedPlaybookName:term,playbookScope:system,
        provenance,evidenceNote:evidenceNote.trim()
      }
    };
  };
  const save=async()=>{
    setError('');setNotice('');
    if(!canWrite){setError('Confirme T=0 e selecione um frame da execução atual.');return}
    if(reviewed&&selected?.phase!=='SNAP'){setError('Para marcar como revisado, selecione um frame da fase SNAP.');return}
    const draft=build(),validation=validateFormationOntologyAnnotation(draft);
    if(!validation.valid){setError(validation.errors.slice(0,4).join(' | '));return}
    setBusy(true);
    try{
      const item=await api.createFormationOntologyAnnotation(snap.snapId,{
        expectedSnapMomentSeconds:snap.snapMomentSeconds,annotation:validation.record
      });
      setRecords(items=>[item,...items]);
      setNotice('Anotação detalhada registrada em coleção separada de DEVELOPMENT. A referência original não foi alterada.');
      setReviewed(false);
    }catch(err:any){
      setError(err?.body?.error||err?.message||'Falha no registro.');
    }finally{setBusy(false)}
  };
  const renderSide=(side:SurfaceSide,label:string)=><fieldset className="rounded border border-slate-700 p-3 space-y-2 min-w-0">
    <legend className="px-1 text-cyan-300 font-semibold">{label}</legend>
    <div className="grid grid-cols-2 gap-2">
      {countFields.map(([key,text])=><label key={key} className="block text-slate-300">
        {text}
        <select aria-label={label+' — '+text} className={classes} value={alignment[side][key]??''}
          onChange={e=>setSide(side,{[key]:asCount(e.target.value)})}>
          {countOptions.map(o=><option key={o} value={o}>{o===''?'Não observado':o}</option>)}
        </select>
      </label>)}
    </div>
    <div className="grid grid-cols-2 gap-2">
      <label className="block text-slate-300">Agrupamento
        <select aria-label={label+' — Agrupamento'} className={classes} value={alignment[side].grouping}
          onChange={e=>setSide(side,{grouping:e.target.value as Surface['grouping']})}>
          {(['UNKNOWN','NONE','BUNCH','STACK','CLUSTER'] as const).map(t=><option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className="block text-slate-300">Espaçamento
        <select aria-label={label+' — Espaçamento'} className={classes} value={alignment[side].spacing}
          onChange={e=>setSide(side,{spacing:e.target.value as Surface['spacing']})}>
          {(['UNKNOWN','NORMAL','WIDE','CONDENSED','NASTY'] as const).map(t=><option key={t} value={t}>{t}</option>)}
        </select>
      </label>
    </div>
    <label className="flex gap-2 items-center text-slate-300">
      <input type="checkbox" disabled={frameIndex===null}
        checked={frameIndex!==null&&alignment[side].evidenceFrameIndices.includes(frameIndex)}
        onChange={e=>setSide(side,{evidenceFrameIndices:e.target.checked&&frameIndex!==null?[frameIndex]:[]})}/>
      Conferi este lado no frame selecionado
    </label>
  </fieldset>;
  return <section className="rounded border border-sky-800 bg-slate-900 p-3 space-y-3 text-xs" aria-label="Ontologia tática detalhada P7-G10.4">
    <div className="space-y-1">
      <strong className="text-sky-300">P7-G10.4 — Anotação tática detalhada (DEVELOPMENT)</strong>
      <p className="text-slate-400">Separada da referência tradicional. Aqui o nome não substitui os jogadores e alinhamentos observados. Nenhum campo valida automaticamente o QC ou o GOLD.</p>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="block text-slate-300">Direção do ataque na imagem
        <select aria-label="Direção ofensiva" value={alignment.direction} className={classes}
          onChange={e=>setAlignment(a=>({...a,direction:e.target.value as Alignment['direction']}))}>
          {([
            ['UNKNOWN','Não determinada'],
            ['BOTTOM_TO_TOP','Baixo → cima'],
            ['TOP_TO_BOTTOM','Cima → baixo'],
            ['LEFT_TO_RIGHT','Esquerda → direita'],
            ['RIGHT_TO_LEFT','Direita → esquerda']
          ] as const).map(([v,l])=><option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label className="block text-slate-300">Frame da execução atual (evidência)
        <select aria-label="Frame da formação" value={frameIndex??''} className={classes}
          onChange={e=>selectFrame(e.target.value)}>
          <option value="">Selecione</option>
          {frames.map(f=><option key={f.index} value={f.index}>
            Frame {f.index} • {f.phase} • {f.offsetFromSnapSeconds.toFixed(2)}s
          </option>)}
        </select>
      </label>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {renderSide('left','Esquerda ofensiva')}
      {renderSide('right','Direita ofensiva')}
    </div>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      <label className="block text-slate-300">Elegíveis no backfield
        <select className={classes} value={alignment.backfieldEligibleCount??''}
          onChange={e=>setGlobalCount('backfieldEligibleCount',e.target.value)}>
          {countOptions.map(o=><option key={o} value={o}>{o===''?'Desconhecido':o}</option>)}
        </select>
      </label>
      <label className="block text-slate-300">Backfield
        <select className={classes} value={alignment.backfield}
          onChange={e=>setAlignment(a=>({...a,backfield:e.target.value as Alignment['backfield']}))}>
          {(['UNKNOWN','UNDER_CENTER','SHOTGUN','PISTOL','I','SPLIT_BACKS','FULL_HOUSE','EMPTY','OTHER'] as const)
            .map(x=><option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      <label className="block text-slate-300">Empty?
        <select className={classes} value={alignment.emptyBackfield===null?'UNKNOWN':String(alignment.emptyBackfield)}
          onChange={e=>setAlignment(a=>({...a,emptyBackfield:e.target.value==='UNKNOWN'?null:e.target.value==='true'}))}>
          <option value="UNKNOWN">Desconhecido</option><option value="true">Sim</option><option value="false">Não</option>
        </select>
      </label>
      <label className="block text-slate-300">Personnel (se observado)
        <input aria-label="Personnel confirmado" className={classes} maxLength={12}
          value={alignment.personnel??''} placeholder="Ex.: 12"
          onChange={e=>setAlignment(a=>({...a,personnel:e.target.value.trim()||null}))}/>
      </label>
    </div>
    <label className="block text-slate-300">Descrição estrutural observada
      <textarea className={classes} rows={2} maxLength={300} value={description}
        placeholder="Ex.: duas superfícies attached, 2×2, shotgun, spacing condensado"
        onChange={e=>setDescription(e.target.value)}/>
    </label>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <label className="block text-slate-300">Nome do playbook (opcional; hipótese)
        <input className={classes} list="vqc-p7g10-formation-terms" maxLength={120}
          value={name} onChange={e=>{setName(e.target.value);setScope('')}} placeholder="Trey, Deuce, Double Tight..."/>
        <datalist id="vqc-p7g10-formation-terms">
          {libraryTerms.map(x=><option key={x} value={x}/>)}
        </datalist>
      </label>
      <label className="block text-slate-300">Sistema / definição
        <select className={classes} value={scope} onChange={e=>setScope(e.target.value)}
          disabled={scopes.length===0}>
          <option value="">Desconhecido — manter hipótese</option>
          {[...new Set(scopes)].map(s=><option key={s} value={s}>{s}</option>)}
        </select>
      </label>
    </div>
    {name.trim()!==''&&<p className="text-amber-300">Nomes específicos dependem do playbook; “Double-Tie” não está validado como sinônimo de Double Tight.</p>}
    <label className="block text-slate-300">Observações de evidência e limitações
      <textarea className={classes} rows={2} maxLength={600} value={evidenceNote} onChange={e=>setEvidenceNote(e.target.value)}/>
    </label>
    <label className="flex items-start gap-2 text-slate-300">
      <input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}
        disabled={selected?.phase!=='SNAP'}/>
      <span>Revisei ambos os lados no frame SNAP selecionado; registrar como COACH_REVIEWED (caso contrário, DRAFT).</span>
    </label>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy||!canWrite} onClick={()=>void save()}
        className="rounded border border-sky-600 bg-sky-900 px-3 py-2 text-white disabled:opacity-40">
        {busy?'Salvando...':'Registrar anotação detalhada'}
      </button>
      <span className="text-slate-500">Somente DEVELOPMENT • append-only • não modifica a referência antiga</span>
    </div>
    {snap.segmentationStatus!=='COACH_CONFIRMED'&&<p className="text-amber-300">Confirme T=0 para registrar esta anotação.</p>}
    {frames.length===0&&<p className="text-amber-300">Sem frame pré-snap/snap da versão atual; registro desabilitado.</p>}
    {error&&<p role="alert" className="text-rose-300">{error}</p>}
    {notice&&<p role="status" className="text-emerald-300">{notice}</p>}
    <div className="space-y-2">
      <strong className="text-sky-300">Anotações detalhadas registradas ({records.length})</strong>
      {records.map(item=><div key={item.annotationId} className="rounded border border-slate-700 p-2 text-slate-300 space-y-1">
        <strong>{item.data.naming.structuralDescription}</strong>
        <p>{item.data.atSnap.eligibleLeft??'?'}×{item.data.atSnap.eligibleRight??'?'} • {item.data.naming.proposedPlaybookName||'Sem nome específico'} • {item.data.reviewState}</p>
        <p className="text-slate-500">Versão {item.evidenceVersion} • {new Date(item.createdAt).toLocaleString()} • {item.evidenceVersion===(snap.evidenceVersion??1)?'Versão atual':'Registro histórico'}</p>
      </div>)}
    </div>
  </section>;
};
