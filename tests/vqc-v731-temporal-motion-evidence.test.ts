import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import type {ExtractedFrameRecord} from '../server/types/football';
import {
 validateMotionEvidence,cleanUnsupportedMotionObservations,
 suppressUnsupportedQcMotionNarrative,MotionEvidenceSchema,removeUnsupportedTemporalNotes
} from '../server/analytics/temporalMotionEvidence';
const frames=[
 {index:0,timestampSeconds:7.67,offsetFromSnapSeconds:-1.5,phase:'PRE-SNAP'},
 {index:1,timestampSeconds:8.42,offsetFromSnapSeconds:-0.75,phase:'PRE-SNAP'},
 {index:2,timestampSeconds:8.92,offsetFromSnapSeconds:-0.25,phase:'PRE-SNAP'},
 {index:3,timestampSeconds:9.17,offsetFromSnapSeconds:0,phase:'SNAP'},
 {index:4,timestampSeconds:9.295,offsetFromSnapSeconds:0.125,phase:'EARLY POST-SNAP'}
] as ExtractedFrameRecord[];
const positive=MotionEvidenceSchema.parse({
 verdict:'OBSERVED',motionType:'JET',playerMarker:'white receiver near sideline',
 startFrameIndex:0,endFrameIndex:2,startX:0.1,startY:0.2,endX:0.5,endY:0.2,
 rationale:'Same player moves prior to T=0'
});
describe('VQC 7.3.1 temporal evidence regression (synthetic only, no holdout labels in prompts)',()=>{
 it('does not infer movement from static doubles and inconsistent upstream labels',()=>{
  const result=validateMotionEvidence(undefined,frames,9.17);
  assert.equal(result.status,'INSUFFICIENT');
  assert.equal(result.normalizedMotion,'UNKNOWN');
  assert.equal(result.explicitChangeAllowed,false);
 });
 it('rejects snapshots after the snap and same-time evidence',()=>{
  assert.equal(validateMotionEvidence({...positive,endFrameIndex:3},frames,9.17).status,'INSUFFICIENT');
  assert.equal(validateMotionEvidence({...positive,endFrameIndex:0},frames,9.17).status,'INSUFFICIENT');
  assert.equal(validateMotionEvidence({...positive,startFrameIndex:2,endFrameIndex:0},frames,9.17).status,'INSUFFICIENT');
 });
 it('requires an identifiable player and coordinate displacement',()=>{
  assert.equal(validateMotionEvidence({...positive,playerMarker:''},frames,9.17).status,'INSUFFICIENT');
  assert.equal(validateMotionEvidence({...positive,endX:0.105,endY:0.2},frames,9.17).status,'CONTRADICTORY');
  assert.equal(validateMotionEvidence({...positive,endX:null},frames,9.17).status,'INSUFFICIENT');
 });
 it('even cited tracking remains AI provisional, not coach-confirmed motion',()=>{
  const result=validateMotionEvidence(positive,frames,9.17);
  assert.equal(result.status,'PROVISIONAL_CITED');
  assert.deepEqual(result.frameIndices,[0,2]);
  assert.equal(result.normalizedMotion,'UNKNOWN');
  assert.equal(result.explicitChangeAllowed,false);
 });
 it('does not confuse NOT_OBSERVED with a proven NONE',()=>{
  const result=validateMotionEvidence(MotionEvidenceSchema.parse({verdict:'NOT_OBSERVED'}),frames,9.17);
  assert.equal(result.status,'NO_CITED_MOTION');
  assert.equal(result.normalizedMotion,'UNKNOWN');
 });
 it('drops AI movement stories lacking temporal evidence without changing other observations',()=>{
  const obs=[
   {observationType:'MOTION',observedFact:'Receiver shifts from right to left before snap',confidence:'HIGH' as const,evidenceFrameIndices:[3]},
   {observationType:'FORMATION_GEOMETRY',observedFact:'At snap there are two receivers on each side',confidence:'HIGH' as const,evidenceFrameIndices:[3]}
  ];
  const result=cleanUnsupportedMotionObservations(obs,validateMotionEvidence(undefined,frames,9.17));
  assert.equal(result.removed,1);
  assert.equal(result.observations.length,1);
  assert.match(result.observations[0].observedFact,/two receivers/);
 });
 it('never passes self-cited provisional motion as evidence to Tactical Analyst',()=>{
  const obs=[
   {observationType:'MOTION',observedFact:'Player moved laterally at -0.75 seconds',
    confidence:'HIGH' as const,evidenceFrameIndices:[0,2]},
   {observationType:'FORMATION_GEOMETRY',observedFact:'2X2 distribution at T=0',
    confidence:'HIGH' as const,evidenceFrameIndices:[3]}
  ];
  const result=cleanUnsupportedMotionObservations(obs,validateMotionEvidence(positive,frames,9.17));
  assert.equal(result.removed,1);
  assert.equal(result.observations.length,1);
  assert.equal(result.observations[0].observationType,'FORMATION_GEOMETRY');
 });
 it('suppresses QC causal motion story even if reported player track is AI-plausible',()=>{
  const params={
   comment:'Pre-snap motion shifts the formation from 1x3 to 2x2.',
   concerns:['Receiver shifts sides between frames','Independent geometry is inconsistent'],
   motionEvidence:positive,frames,snapMomentSeconds:9.17
  };
  const result=suppressUnsupportedQcMotionNarrative(params);
  assert.equal(result.flagged,true);
  assert.doesNotMatch(result.comment,/from 1x3 to 2x2/);
  assert.ok(result.concerns.some(x=>x.startsWith('MOTION_EVIDENCE_UNSUPPORTED')));
  assert.ok(result.concerns.some(x=>x==='Independent geometry is inconsistent'));
 });
 it('refuses QC validation based on bare claims while keeping original raw lineage',()=>{
  const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  assert.match(ai,/d\.motion='UNKNOWN'/);
  assert.match(ai,/d\.geometry\.preMotionDistribution='UNKNOWN'/);
  assert.match(ai,/d\.formationRecount\.preMotionDistribution='UNKNOWN'/);
  assert.match(ai,/d\.comment=motionCheck\.comment/);
  assert.match(ai,/d\.confidenceInflation=true/);
  assert.match(ai,/temporalIssue.*d\.recommendedAction === 'VALIDATE'/);
  assert.match(ai,/rawModelOutput: text/);
 });
 it('removes speculative shift stories embedded in geometry notes while retaining census notes',()=>{
  const result=removeUnsupportedTemporalNotes([
   'Eligible threats split two and two at the snap',
   'Receiver shifts the formation from 1x3 to 2x2',
   'Ball located at the offensive center'
  ]);
  assert.equal(result.removed,1);
  assert.equal(result.notes.length,2);
  assert.ok(result.notes.every(n=>!n.includes('shifts')));
 });
 it('keeps explicitly post-snap movement observations for coverage and route analysis',()=>{
  const obs=[
    {phase:'EARLY POST-SNAP',observationType:'DEFENSIVE_ROTATION',observedFact:'Safety shifted after the snap to deep middle',confidence:'HIGH' as const,evidenceFrameIndices:[4]},
    {phase:'PRE-SNAP',observationType:'MOTION',observedFact:'Receiver moved before the snap from left to right',confidence:'HIGH' as const,evidenceFrameIndices:[0,2]}
  ];
  const result=cleanUnsupportedMotionObservations(obs,validateMotionEvidence(positive,frames,9.17));
  assert.equal(result.removed,1);
  assert.equal(result.observations.length,1);
  assert.equal(result.observations[0].phase,'EARLY POST-SNAP');
 });
 it('verifies ancillary guardrails for tactical free-text and QC geometry notes',()=>{
  const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  assert.match(ai,/removeUnsupportedTemporalNotes\(d\.geometry\.notes\)/);
  assert.match(ai,/removeUnsupportedTemporalNotes\(d\.formationGeometry\.notes\)/);
  assert.match(ai,/removeUnsupportedTemporalNotes\(d\.formationRecount\.notes\)/);
  assert.match(ai,/d\.expectedResponsibility='Responsibility involving an alleged/);
  assert.match(ai,/d\.uncertaintyReason='Original temporal explanation withheld/);
  assert.match(ai,/evidenceConflict: d\.evidenceConflict \|\| temporalIssue/);
  assert.match(ai,/upstreamTemporalIssue=.*TACTICAL_TEMPORAL_CLAIM_UNVERIFIED:/);
  assert.match(ai,/QC_UPSTREAM_TEMPORAL_UNVERIFIED/);
 });
 it('retains unknown history with static at-snap doubles geometry',()=>{
  const notes=removeUnsupportedTemporalNotes(['At T=0, two offensive receivers are aligned on each side']);
  assert.deepEqual(notes.notes,['At T=0, two offensive receivers are aligned on each side']);
  assert.equal(validateMotionEvidence(undefined,frames,9.17).normalizedMotion,'UNKNOWN');
 });
 it('prompts demand two chronological pre-snap frames and do not copy coach references',()=>{
  const tagger=readFileSync(new URL('../server/prompts/filmTagger.ts',import.meta.url),'utf8');
  const qc=readFileSync(new URL('../server/prompts/qcValidator.ts',import.meta.url),'utf8');
  assert.match(tagger,/two distinct, chronological pre-snap frames/);
  assert.match(qc,/two different chronological PRE-SNAP frames/);
  assert.doesNotMatch(tagger,/Georgia Tech|Clip 002|Holdout label/);
  assert.doesNotMatch(qc,/Georgia Tech|Clip 002|Holdout label/);
 });
});
