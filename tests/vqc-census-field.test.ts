import {test} from 'node:test';
import assert from 'node:assert/strict';
import {censusFieldModel} from '../src/components/field/censusFieldModel';

const player=(role:string,across:string,placement:string,frameIndex=0)=>({role,across,placement,frameIndex});
const raw={defenseOnScreen:'LEFT',orientationEvidence:'synthetic yard lines',players:[player('TE','SCREEN_TOP','ATTACHED'),player('TE','SCREEN_BOTTOM','ATTACHED'),player('WR','SCREEN_TOP','DETACHED'),player('WR','SCREEN_BOTTOM','DETACHED'),player('RB','CENTER','BACKFIELD'),player('QB','CENTER','BACKFIELD')]};
test('transmits each observed role, placement and offense side without substituting a template',()=>{
  const before=JSON.stringify(raw);
  const m=censusFieldModel(raw,1);
  assert.equal(m.reason,null);
  assert.equal(m.players.length,6);
  assert.equal(m.players.filter(p=>p.role==='TE').length,2);
  assert.equal(m.players[0].side,'RIGHT');
  assert.equal(m.players[1].side,'LEFT');
  assert.equal(m.players.filter(p=>p.role==='OL').length,0);
  assert.equal(JSON.stringify(raw),before);
});
test('does not draw an invented formation when observations or orientation are missing',()=>{
  assert.equal(censusFieldModel(undefined,1).players.length,0);
  assert.equal(censusFieldModel({...raw,defenseOnScreen:'UNKNOWN'},1).players.length,0);
  assert.equal(censusFieldModel(raw,1,'UP').players.length,0);
  assert.equal(censusFieldModel(raw,0).players.length,0);
});
test('rejects mixing observations of separate frames into one alignment',()=>{
  assert.equal(censusFieldModel({...raw,players:[...raw.players,player('OL','CENTER','ATTACHED',1)]},2).players.length,0);
});
