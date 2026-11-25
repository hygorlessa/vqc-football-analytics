import {normalizeOffenseCensus} from '../../../server/football/playerCensus';

/** Preserve only the Tagger's stated observations. Do not invent diagram coordinates from categorical labels. */
export function censusFieldModel(raw:unknown,frameCount:number) {
  const census=normalizeOffenseCensus(raw,frameCount);
  if(!census) return {players:[],reason:'Censo por jogador ausente ou inválido.',census:null};
  const frames=new Set(census.players.map(p=>p.frameIndex));
  if(frames.size!==1) return {players:[],reason:'O censo mistura quadros; selecione uma observação do mesmo instante.',census:null};
  const players=census.players.map((p,i)=>({...p,id:`census-${i}`}));
  return {players,reason:null,frameIndex:census.players[0]?.frameIndex,census};
}
