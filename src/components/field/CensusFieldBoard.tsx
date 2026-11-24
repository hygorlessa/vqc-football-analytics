import React from 'react';
import {censusFieldModel} from './censusFieldModel';
import type {OffenseFacing} from '../../../server/football/playerCensus';

export function CensusFieldBoard({census,frameCount,coachFacing}:{census:unknown;frameCount:number;coachFacing?:OffenseFacing}) {
  const model=censusFieldModel(census,frameCount,coachFacing);
  return <section className="mb-3 rounded-xl border border-white/10 bg-slate-950/40 p-3" data-testid="tagger-census-field">
    <h3 className="font-semibold text-slate-200">Campinho 2D — observações por jogador do Film Tagger</h3>
    <p className="text-xs text-slate-400">Hipótese da IA. Lados relativos ao ataque; espaços e ordem dentro de cada grupo são esquemáticos. Sem medida em jardas, rotas ou movimento inferido.</p>
    {model.reason ? <p role="status" className="text-amber-300">{model.reason}</p> : <>
      <p className="text-xs text-slate-400">Quadro de evidência: {model.frameIndex}. Defesa sem observações por jogador neste censo.</p>
      <svg viewBox="0 0 600 400" role="img" aria-label="Alinhamento categórico do censo ofensivo" className="w-full rounded bg-emerald-950/60">
        <text x="15" y="25" fill="white">Esquerda do ataque</text><text x="410" y="25" fill="white">Direita do ataque</text>
        <text x="220" y="55" fill="white">Ataque avança ↑</text>
        {model.players.map(p=><g key={p.id}><title>{`${p.role}: ${p.side}, ${p.placement}, quadro ${p.frameIndex}`}</title><circle cx={p.x} cy={p.y} r="15" fill="#2563eb"/><text x={p.x} y={p.y+4} fill="white" textAnchor="middle" fontSize="11">{p.role}</text></g>)}
      </svg>
      <ul className="text-xs text-slate-400">{model.players.map(p=><li key={p.id}>{p.role} · {p.side} · {p.placement} · quadro {p.frameIndex}</li>)}</ul>
    </>}
  </section>;
}
