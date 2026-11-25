import React from 'react';
import {censusFieldModel} from './censusFieldModel';
import type {DefensiveAlignment} from '../../../server/football/defensiveAlignment';
import {CoachFieldLayoutBoard} from './CoachFieldLayoutBoard';
import type {FieldCalibrationInput} from '../../../shared/fieldCalibration';

export function CensusFieldBoard({census,defense,frameCount,calibration,calibrationFrameIndex,runId,evidenceVersion,coachPlayers,coachFrameIndex}:{census:unknown;defense?:DefensiveAlignment|null;frameCount:number;calibration?:FieldCalibrationInput|null;calibrationFrameIndex?:number|null;runId?:string|null;evidenceVersion:number;coachPlayers?:Array<{id:string;candidateId?:string;image:{x:number;y:number}}>;coachFrameIndex?:number|null}) {
  const model=censusFieldModel(census,frameCount);
  const censusCurrent=model.census?.analysisRunId===runId&&model.census?.evidenceVersion===evidenceVersion;
  const frameIndex=model.frameIndex;
  const defenseCurrent=defense&&frameIndex!==undefined&&defense.evidenceFrameIndices.includes(frameIndex)?defense:null;
  const defensivePlayers=defenseCurrent?[
    ...defenseCurrent.dl.map((p,i)=>({id:`D${i+1}`,candidateId:p.candidateId,label:`DL ${p.technique} · ${p.side}`,frameIndex:p.frameIndex,imagePoint:p.imagePoint})),
    ...defenseCurrent.linebackers.map((p,i)=>({id:`D${i+1+defenseCurrent.dl.length}`,candidateId:p.candidateId,label:`LB ${p.depth} · ${p.side}`,frameIndex:p.frameIndex,imagePoint:p.imagePoint})),
    ...(defenseCurrent.secondary??[]).map((p,i)=>({id:`D${i+1+defenseCurrent.dl.length+defenseCurrent.linebackers.length}`,candidateId:p.candidateId,label:`${p.role} ${p.depth} · faixa ${p.lane}`,frameIndex:p.frameIndex,imagePoint:p.imagePoint}))
  ]:[];
  const defensiveAtFrame=defensivePlayers.filter(p=>p.frameIndex===frameIndex);
  const calibratedFrame=calibration&&calibrationFrameIndex===frameIndex;
  const fieldPlayers=calibratedFrame&&censusCurrent?[
    ...model.players.map((p,i)=>({p,i})).filter(({p})=>p.frameIndex===frameIndex&&p.imagePoint).map(({p,i})=>({id:`O${i+1}`,side:'OFFENSE' as const,image:p.imagePoint!})),
    ...defensiveAtFrame.filter(p=>p.imagePoint).map(p=>({id:p.id,side:'DEFENSE' as const,image:p.imagePoint!}))
  ]:[];
  const currentCandidateIds=new Set([...model.players.map(p=>p.candidateId),...defensiveAtFrame.map(p=>p.candidateId)].filter((id):id is string=>Boolean(id)));
  const coachValidated=coachFrameIndex===frameIndex?(coachPlayers??[]).filter(p=>p.candidateId&&currentCandidateIds.has(p.candidateId)):[];
  const candidateLabels=new Map<string,string>([
    ...model.players.filter(p=>p.candidateId).map(p=>[p.candidateId!,`Ataque ${p.role}`] as [string,string]),
    ...defensiveAtFrame.filter(p=>p.candidateId).map(p=>[p.candidateId!,`Defesa ${p.label}`] as [string,string])
  ]);
  return <section className="mb-3 rounded-xl border border-white/10 bg-slate-950/40 p-3" data-testid="tagger-census-field">
    <h3 className="font-semibold text-slate-200">Campinho 2D — transcrição do Film Tagger</h3>
    <p className="text-xs text-slate-400">Exibimos somente observações do Tagger. Não completamos jogadores nem convertemos categorias em coordenadas inventadas.</p>
    {model.reason?<p role="status" className="text-amber-300">{model.reason}</p>:!censusCurrent?<p role="status" className="text-amber-300">Censo sem linhagem correspondente à execução ativa; rode o Film Tagger para obter coordenadas atuais.</p>:<>
      {calibratedFrame&&fieldPlayers.length>0?<CoachFieldLayoutBoard calibration={calibration!} players={fieldPlayers} sourceLabel="Film Tagger (estimativa)"/>:<p className="text-xs text-amber-200" role="status">{!calibration?'Calibre o campo com quatro pontos para projetar as coordenadas.':calibrationFrameIndex!==frameIndex?'A calibração não corresponde ao quadro de evidência selecionado.': 'O Tagger não forneceu coordenadas de imagem utilizáveis para este quadro.'}</p>}
      <p className="text-xs text-slate-400">Quadro {frameIndex} · ataque: {model.players.length} observações · defesa: {defensiveAtFrame.length} observações · coordenadas utilizáveis: {fieldPlayers.length}. Jogadores sem ponto de imagem não são desenhados.</p>
      <p role="status" className="text-xs text-emerald-300">Validados pelo treinador neste quadro: {coachValidated.length}{coachValidated.length?` (${coachValidated.map(p=>`${candidateLabels.get(p.candidateId!)} → marca ${p.id}`).join('; ')})`:'. Vincule um marcador manual a um candidato na seção de marcação do treinador.'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <ul className="text-xs text-slate-300" aria-label="Observações do ataque">
          {model.players.map(p=><li key={p.id}>Ataque · {p.role} · {p.across} · {p.placement} · quadro {p.frameIndex}</li>)}
        </ul>
        <ul className="text-xs text-slate-300" aria-label="Observações da defesa">
          {defensiveAtFrame.map(p=><li key={p.id}>Defesa · {p.label} · quadro {p.frameIndex}</li>)}
        </ul>
      </div>
    </>}
  </section>;
}
