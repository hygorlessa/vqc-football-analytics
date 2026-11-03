import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import type {SnapMaster} from '../server/types/football';
import type {CoachFormationReference} from '../server/analytics/coachFormationReference';
import {SingleFrameBenchmarkInputSchema,checkSingleFrameEligibility,
  parseSingleFramePrediction,compareSingleFramePrediction
} from '../server/analytics/singleFrameBenchmark';
const snap={
  snapId:'S001',gameId:'G001',ownerId:'COACH',segmentationStatus:'COACH_CONFIRMED',
  frameExtractionStatus:'COMPLETED',evidenceVersion:3,snapMomentSeconds:4.39,
  extractedFrames:[
    {index:2,phase:'PRE-SNAP',offsetFromSnapSeconds:-0.25,evidenceVersion:3,
     timestampSeconds:4.14,gcsUri:'gs://vqc/owner/G001/S001/2.jpg'},
    {index:3,phase:'SNAP',offsetFromSnapSeconds:0,evidenceVersion:3,
     timestampSeconds:4.39,gcsUri:'gs://vqc/owner/G001/S001/3.jpg'},
    {index:9,phase:'CONCEPT DEVELOPMENT',offsetFromSnapSeconds:1.5,evidenceVersion:3,
     timestampSeconds:5.89,gcsUri:'gs://vqc/owner/G001/S001/9.jpg'}
  ]
} as SnapMaster;
const ref={
  referenceId:'CFR-1',snapId:'S001',gameId:'G001',ownerId:'COACH',
  evidenceVersion:3,snapMomentSeconds:4.39,formation:'TRIPS LEFT',
  benchmarkPartition:'HOLDOUT'
} as CoachFormationReference;
const input={frameIndex:3,referenceId:'CFR-1',expectedEvidenceVersion:3,
  expectedSnapMomentSeconds:4.39,expectedModel:'gemini-3.1-pro-preview',acknowledgeCost:true as const};
const prediction={
  formation:'TRIPS LEFT' as const, distribution:'3X1' as const,tripsSide:'LEFT' as const,
  visualEvidence:'Three eligible players aligned to the offense-left.',
  limitations:'A cropped frame limits confidence in attached TE.'
};
describe('VQC 7.3: one-frame multimodal benchmark without QC promotion',()=>{
  it('requires explicit paid permission and a locked model before validation',()=>{
    assert.equal(SingleFrameBenchmarkInputSchema.safeParse(input).success,true);
    assert.equal(SingleFrameBenchmarkInputSchema.safeParse({...input,acknowledgeCost:false}).success,false);
    assert.equal(SingleFrameBenchmarkInputSchema.safeParse({...input,unapprovedUri:'gs://evil/bucket'}).success,false);
  });
  it('requires current coach T=0, current JPEG evidence and human reference',()=>{
    const ok=checkSingleFrameEligibility(snap,[ref],input);
    assert.equal(ok.ok,true);
    if(ok.ok)assert.equal(ok.frame.index,3);
    assert.equal(checkSingleFrameEligibility(snap,[ref],{...input,expectedEvidenceVersion:2}).ok,false);
    assert.equal(checkSingleFrameEligibility(snap,[ref],{...input,frameIndex:9}).ok,false);
    assert.equal(checkSingleFrameEligibility(snap,[],input).ok,false);
    assert.equal(checkSingleFrameEligibility({...snap,segmentationStatus:undefined},[ref],input).ok,false);
  });
  it('rejects conflicting current human references',()=>{
    assert.equal(checkSingleFrameEligibility(snap,[ref,{...ref,referenceId:'CFR-2',formation:'TRIPS RIGHT'}],input).ok,false);
  });
  it('rejects impossible structured predictions instead of silently changing labels',()=>{
    assert.deepEqual(parseSingleFramePrediction(JSON.stringify(prediction)),prediction);
    assert.equal(parseSingleFramePrediction(JSON.stringify({...prediction,distribution:'2X2'})),null);
    assert.equal(parseSingleFramePrediction(JSON.stringify({...prediction,tripsSide:'RIGHT'})),null);
    assert.equal(parseSingleFramePrediction('{"formation":"TRIPS LEFT"}'),null);
  });
  it('parses explicit two-back Trips surfaces without collapsing them into 3x1',()=>{
    const left={...prediction,formation:'TRIPS LEFT 3X0' as const,distribution:'3X0' as const};
    const right={...prediction,formation:'TRIPS RIGHT 0X3' as const,distribution:'0X3' as const,tripsSide:'RIGHT' as const};
    assert.deepEqual(parseSingleFramePrediction(JSON.stringify(left)),left);
    assert.deepEqual(parseSingleFramePrediction(JSON.stringify(right)),right);
  });
  it('keeps one-frame abstentions and failed parsing indeterminate',()=>{
    assert.equal(compareSingleFramePrediction(null,ref).verdict,'INDETERMINATE');
    assert.equal(compareSingleFramePrediction({...prediction,formation:'UNKNOWN',distribution:'UNKNOWN',tripsSide:'UNKNOWN'},ref).verdict,'INDETERMINATE');
    assert.equal(compareSingleFramePrediction(prediction,ref).verdict,'MATCH');
    assert.equal(compareSingleFramePrediction({...prediction,formation:'TRIPS RIGHT',distribution:'1X3',tripsSide:'RIGHT'},ref).verdict,'MISMATCH');
  });
  it('never sends the coach formation or reference note into the Vision prompt',()=>{
    const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
    const from=ai.indexOf('public static async runSingleFrameVision');
    const to=ai.indexOf('public static resolveVertexModel',from);
    const block=ai.slice(from,to);
    assert.ok(from>=0&&to>from);
    assert.match(block,/fileData:\{fileUri:params.frameUri,mimeType:'image\/jpeg'\}/);
    assert.match(block,/meteredVertexCall/);
    assert.doesNotMatch(block,/reference\.formation|coachFormation|runFormationVerifier\(/);
    assert.match(block,/maxOutputTokens:1536/);
  });
  it('protects owner-specific frame scope and model choice before the paid call',()=>{
    const routes=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
    assert.match(routes,/checkSingleFrameEligibility\(snap,referenceList,input\)/);
    assert.match(routes,/isObjectPathOwnedByUser/);
    assert.match(routes,/input.expectedModel!==config.geminiDeepModel/);
    assert.match(routes,/singleFrameCooldowns\.set\(key,Date\.now\(\)\+SINGLE_FRAME_COOLDOWN_MS\)/);
    assert.match(routes,/acquireExpensiveRouteSlot\(uid\)/);
    assert.match(routes,/req\.user!\.uid/);
  });
  it('does not update QC, stats or previously submitted AI evidence',()=>{
    const db=readFileSync(new URL('../server/db/firestoreRepository.ts',import.meta.url),'utf8');
    const start=db.indexOf('public static async addSingleFrameBenchmark');
    const end=db.indexOf('// Human references are append-only',start);
    const block=db.slice(start,end);
    assert.match(block,/tx\.create\(benchDoc,record\)/);
    assert.doesNotMatch(block,/tx\.update\(snapDoc|setQC|VALIDATED|analyticsWeight/);
    const ui=readFileSync(new URL('../src/components/SingleFrameBenchmarkPanel.tsx',import.meta.url),'utf8');
    assert.match(ui,/checked=\{consent\}/);
    assert.match(ui,/disabled=\{!consent\|\|busy/);
    assert.doesNotMatch(ui,/useEffect\(\(\)=>\s*\{?\s*run\(/);
  });
});
