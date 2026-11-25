import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {censusFieldModel} from '../src/components/field/censusFieldModel';
import {CensusFieldBoard} from '../src/components/field/CensusFieldBoard';
import {normalizeOffenseCensus} from '../server/football/playerCensus';
import type {DefensiveAlignment} from '../server/football/defensiveAlignment';
import type {FieldCalibrationInput} from '../shared/fieldCalibration';

const player=(role:string,across:string,placement:string,frameIndex=0,imagePoint?:{x:number;y:number})=>({role,across,placement,frameIndex,...(imagePoint?{imagePoint}:{})});
const raw={defenseOnScreen:'LEFT',orientationEvidence:'synthetic yard lines',players:[player('TE','SCREEN_TOP','ATTACHED'),player('TE','SCREEN_BOTTOM','ATTACHED'),player('WR','SCREEN_TOP','DETACHED'),player('WR','SCREEN_BOTTOM','DETACHED'),player('RB','CENTER','BACKFIELD'),player('QB','CENTER','BACKFIELD')]};
test('transmits each observed role, placement and screen side without substituting a template',()=>{
  const before=JSON.stringify(raw);
  const m=censusFieldModel(raw,1);
  assert.equal(m.reason,null);
  assert.equal(m.players.length,6);
  assert.equal(m.players.filter(p=>p.role==='TE').length,2);
  assert.equal(m.players[0].across,'SCREEN_TOP');
  assert.equal(m.players[1].across,'SCREEN_BOTTOM');
  assert.equal(m.players.filter(p=>p.role==='OL').length,0);
  assert.equal(m.census?.analysisRunId,undefined,'does not fabricate lineage when absent');
  assert.equal(m.players.every(p=>p.candidateId===undefined),true,'does not fabricate candidateId without lineage');
  assert.equal(JSON.stringify(raw),before);
});
test('does not invent coordinates when observations or orientation are missing',()=>{
  assert.equal(censusFieldModel(undefined,1).players.length,0);
  const unknownOrientation=censusFieldModel({...raw,defenseOnScreen:'UNKNOWN'},1);
  assert.equal(unknownOrientation.players.length,6,'visible categorical observations remain candidates');
  assert.equal(unknownOrientation.players.every(p=>p.imagePoint===undefined),true,'no field position is fabricated without image points');
  assert.equal(censusFieldModel(raw,0).players.length,0);
});
test('rejects mixing observations of separate frames into one alignment',()=>{
  assert.equal(censusFieldModel({...raw,players:[...raw.players,player('OL','CENTER','ATTACHED',1)]},2).players.length,0);
});
test('preserves persisted lineage and candidateIds in CensusFieldBoard, rejecting stale runs and mismatched calibration frames',()=>{
  const withPoints={...raw,players:raw.players.map((p,i)=>({...p,imagePoint:{x:0.2+i*0.1,y:0.4}}))};
  const persisted=normalizeOffenseCensus(withPoints,2,{analysisRunId:'RUN-CURRENT',evidenceVersion:3})!;
  const model=censusFieldModel(persisted,2);
  assert.equal(model.census?.analysisRunId,'RUN-CURRENT');
  assert.equal(model.census?.evidenceVersion,3);
  assert.equal(model.players[0].candidateId,'RUN-CURRENT:O:0:1');

  const calibration:FieldCalibrationInput={
    imagePoints:[
      {x:0.1,y:0.8},
      {x:0.9,y:0.8},
      {x:0.8,y:0.2},
      {x:0.2,y:0.2}
    ],
    lineSpacingYards:10,
    fieldWidthYards:53.33,
    attackToward:'B',
    ball:{x:0.5,y:0.5}
  };
  const defense:DefensiveAlignment={
    source:'AI_HYPOTHESIS',evidenceVersion:3,analysisRunId:'RUN-CURRENT',
    front:'4-2-5',defensivePersonnel:'4-2-5 NICKEL',nickelSide:'RIGHT',
    dl:[{candidateId:'RUN-CURRENT:D:DL:1',side:'LEFT',technique:'5',frameIndex:0,imagePoint:{x:0.4,y:0.55}}],
    linebackers:[{candidateId:'RUN-CURRENT:D:LB:1',side:'MIDDLE',depth:'MID',frameIndex:0,imagePoint:{x:0.5,y:0.45}}],
    secondary:[],evidenceFrameIndices:[0],confidence:'HIGH'
  };

  const okHtml=renderToStaticMarkup(React.createElement(CensusFieldBoard,{
    census:persisted,defense,frameCount:2,calibration,calibrationFrameIndex:0,
    runId:'RUN-CURRENT',evidenceVersion:3,
    coachPlayers:[{id:'C1',candidateId:'RUN-CURRENT:O:0:1',image:{x:0.2,y:0.4}}],coachFrameIndex:0
  }));
  assert.equal(okHtml.includes('Censo sem linhagem correspondente'),false,'current run census must not be rejected');
  assert.equal(okHtml.includes('ataque: 6 observações · defesa: 2 observações · coordenadas utilizáveis: 8'),true);
  assert.equal(okHtml.includes('Validados pelo treinador neste quadro: 1'),true);
  assert.equal(okHtml.includes('Film Tagger (estimativa)'),true);

  const staleHtml=renderToStaticMarkup(React.createElement(CensusFieldBoard,{
    census:persisted,defense,frameCount:2,calibration,calibrationFrameIndex:0,
    runId:'RUN-NEWER',evidenceVersion:3
  }));
  assert.equal(staleHtml.includes('Censo sem linhagem correspondente'),true,'stale census must be rejected');

  const wrongFrameHtml=renderToStaticMarkup(React.createElement(CensusFieldBoard,{
    census:persisted,defense,frameCount:2,calibration,calibrationFrameIndex:1,
    runId:'RUN-CURRENT',evidenceVersion:3
  }));
  assert.equal(wrongFrameHtml.includes('A calibração não corresponde ao quadro de evidência selecionado.'),true);
});
test('FilmRoom keeps EvidenceReplayBoard imported and mounted with active snap lineage',()=>{
  const filmRoom=fs.readFileSync(path.resolve('src/pages/FilmRoom.tsx'),'utf8');
  assert.match(filmRoom,/import\s*\{\s*EvidenceReplayBoard\s*\}\s*from\s*'\.\.\/components\/field\/EvidenceReplayBoard'/);
  assert.match(filmRoom,/<EvidenceReplayBoard\s+snapId=\{selectedSnap\.snapId\}\s+runId=\{selectedSnap\.currentAnalysisRunId\}\s+evidenceVersion=\{selectedSnap\.evidenceVersion\s*\?\?\s*1\}\s+seconds=\{videoCurrentTime\s*\?\?\s*selectedSnap\.snapMomentSeconds\}\s*\/>/);
});
