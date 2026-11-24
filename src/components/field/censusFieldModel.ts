import {normalizeOffenseCensus,resolveFacing,acrossToOffenseSide,type OffenseFacing} from '../../../server/football/playerCensus';

/** Categorical placement only: the census does not supply image coordinates or distances. */
export function censusFieldModel(raw:unknown,frameCount:number,coachFacing?:OffenseFacing) {
  const census=normalizeOffenseCensus(raw,frameCount);
  if(!census) return {players:[],reason:'Censo por jogador ausente ou inválido.'};
  const orientation=resolveFacing(census,coachFacing);
  if(orientation.conflict || orientation.facing==='UNKNOWN') return {players:[],reason:'Orientação não resolvida; revise a direção do ataque.'};
  const frames=new Set(census.players.map(p=>p.frameIndex));
  if(frames.size!==1) return {players:[],reason:'O censo mistura quadros; selecione uma observação do mesmo instante.'};
  const groups=new Map<string,number>();
  const players=census.players.map((p,i)=>{
    const side=acrossToOffenseSide(p.across,orientation.facing);
    const key=`${side}:${p.placement}`;
    const slot=groups.get(key)??0;groups.set(key,slot+1);
    const sign=side==='LEFT'?-1:side==='RIGHT'?1:0;
    const base=p.placement==='DETACHED'?190:p.placement==='ATTACHED'?75:45;
    // Offsets distinguish observations within a category, not their observed order or spacing.
    return {...p,id:`census-${i}`,side,x:300+sign*(base+slot*32),y:p.placement==='BACKFIELD'?200+slot*35:120+slot*30};
  });
  return {players,reason:null,frameIndex:census.players[0]?.frameIndex};
}
