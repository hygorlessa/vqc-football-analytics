import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {
  CAMERA_HINT_EXPERIMENT_CONTRACT,evaluateCameraHintPairedDevelopment,
  type CameraHintPairedObservation
} from '../server/football/cameraHintPairedDevelopmentP7G1020';

const SHA='a'.repeat(64),CONFIG='b'.repeat(64),PROMPT='c'.repeat(64);
const validPrediction=(formation:'TRIPS LEFT'|'TRIPS RIGHT'|'DOUBLES 2X2'|'UNKNOWN')=>({
  formation,
  distribution:formation==='TRIPS LEFT'?'3X1' as const:formation==='TRIPS RIGHT'?'1X3' as const:
    formation==='DOUBLES 2X2'?'2X2' as const:'UNKNOWN' as const,
  tripsSide:formation==='TRIPS LEFT'?'LEFT' as const:
    formation==='TRIPS RIGHT'?'RIGHT' as const:
    formation==='DOUBLES 2X2'?'NONE' as const:'UNKNOWN' as const,
  visualEvidence:'SYNTHETIC ONLY',limitations:'NO REAL VIDEO INSPECTED'
});
function pair(n:number,options:{
  before?:'TRIPS LEFT'|'TRIPS RIGHT'|'DOUBLES 2X2'|'UNKNOWN';
  after?:'TRIPS LEFT'|'TRIPS RIGHT'|'DOUBLES 2X2'|'UNKNOWN';
  angle?:'DRONE'|'ENDZONE'|'ALL-22'|'TV'|'UNKNOWN';
  reference?:'TRIPS LEFT'|'TRIPS RIGHT'|'DOUBLES 2X2'|'UNKNOWN';
}={}):CameraHintPairedObservation{
  const angle=options.angle??(['DRONE','ENDZONE','ALL-22'] as const)[n%3];
  const frameSHA=n.toString(16).padStart(64,'0');
  return {
    partition:'DEVELOPMENT',
    identity:{ownerId:'SYNTHETIC-OWNER',gameId:'SYNTHETIC-GAME-'+n%5,
      canonicalSnapId:'SYNTHETIC-SNAP-'+n,
      sourceVideoSha256:SHA,frameSha256:frameSHA,frameIndex:0,cameraAngle:angle},
    independentCoachReference:{referenceId:'SYNTHETIC-REF-'+n,
      reviewerId:'OTHER-SYNTHETIC-COACH',
      formation:options.reference??'TRIPS LEFT',evidenceFrameSha256:frameSHA,
      reviewStatus:'COACH_REVIEWED'},
    baseline:{analysisRunId:'SYNTHETIC-B-'+n,
      modelId:'gemini-3.1-pro-preview',promptTemplateSha256:PROMPT,
      generationConfigSha256:CONFIG,frameSha256:frameSHA,
      hintMode:'NO_CAMERA_HINT',prediction:validPrediction(options.before??'UNKNOWN')},
    cameraHinted:{analysisRunId:'SYNTHETIC-H-'+n,
      modelId:'gemini-3.1-pro-preview',promptTemplateSha256:PROMPT,
      generationConfigSha256:CONFIG,frameSha256:frameSHA,
      hintMode:'COACH_CAMERA_HINT',prediction:validPrediction(options.after??'TRIPS LEFT')}
  };
}
const cohort=()=>Array.from({length:60},(_,i)=>pair(i));
describe('P7-G10.20 offline paired camera-hint development experiment',()=>{
  it('does not turn empty or 1/1 data into certified accuracy',()=>{
    const a=evaluateCameraHintPairedDevelopment([]);
    assert.equal(a.contract,CAMERA_HINT_EXPERIMENT_CONTRACT);
    assert.equal(a.partition,'DEVELOPMENT');
    assert.equal(a.certification,'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT');
    assert.equal(a.totals.baselineStrictAccuracy,null);
    assert.equal(a.totals.hintedStrictAccuracy,null);
    assert.equal(a.verdict,'INSUFFICIENT_PAIRED_EVIDENCE');
    const b=evaluateCameraHintPairedDevelopment([pair(1)]);
    assert.ok(b.gates.includes('INSUFFICIENT_SNAPS'));
    assert.ok(b.gates.includes('INSUFFICIENT_GAMES'));
    assert.equal(b.totals.hintOnlyCorrect,1);
  });
  it('passes illustrative diverse synthetic gate WITHOUT production certification',()=>{
    const a=evaluateCameraHintPairedDevelopment(cohort());
    assert.equal(a.verdict,'PROVISIONAL_GAIN_NOT_CAUSAL_OR_CERTIFIED');
    assert.deepEqual(a.gates,[]);
    assert.equal(a.distinctSnaps,60);
    assert.equal(a.distinctGames,5);
    assert.equal(a.totals.knownReference,60);
    assert.equal(a.totals.hintedResolved,60);
    assert.equal(a.totals.hintOnlyCorrect,60);
    assert.equal(a.totals.baselineOnlyCorrect,0);
    assert.equal(a.totals.improvementPercentagePoints,100);
    assert.equal(a.byCamera.length,3);
    assert.equal(a.byGame.length,5);
    assert.ok(a.caveats.some(x=>x.includes('does not measure per-player')));
  });
  it('catches one snap repeated across frames, reviewers, or reruns',()=>{
    const a=pair(0),b=pair(0);
    b.identity.frameIndex=1;
    b.baseline.analysisRunId='DIFFERENT-B';
    b.cameraHinted.analysisRunId='DIFFERENT-H';
    assert.throws(()=>evaluateCameraHintPairedDevelopment([a,b]),/CAMERA_PAIR_DUPLICATE_SNAP/);
  });
  it('rejects arms with the same run ID or reused run IDs between snaps',()=>{
    const x=pair(0);x.cameraHinted.analysisRunId=x.baseline.analysisRunId;
    assert.throws(()=>evaluateCameraHintPairedDevelopment([x]),/CAMERA_PAIR_REPLAYED_OR_SHARED_RUN/);
    const a=pair(1),b=pair(2);b.baseline.analysisRunId=a.cameraHinted.analysisRunId;
    assert.throws(()=>evaluateCameraHintPairedDevelopment([a,b]),/CAMERA_PAIR_REPLAYED_OR_SHARED_RUN/);
  });
  it('rejects changes to model, prompt template and generation config',()=>{
    for(const field of ['modelId','promptTemplateSha256','generationConfigSha256'] as const){
      const x=pair(1);
      x.cameraHinted[field]=field==='modelId'?'OTHER-MODEL':'d'.repeat(64);
      assert.throws(()=>evaluateCameraHintPairedDevelopment([x]),/CAMERA_PAIR_UNCONTROLLED_MODEL_CONFIG/);
    }
  });
  it('rejects different arm images or coach reference frame',()=>{
    for(const part of ['baseline','cameraHinted','independentCoachReference'] as const){
      const x=pair(1);
      if(part==='independentCoachReference')x.independentCoachReference.evidenceFrameSha256='d'.repeat(64);
      else x[part].frameSha256='d'.repeat(64);
      assert.throws(()=>evaluateCameraHintPairedDevelopment([x]),/CAMERA_PAIR_DIFFERENT_FRAME_OR_REFERENCE/);
    }
  });
  it('refuses swapped A/B labels and same-person coach self-label',()=>{
    const x=pair(1);x.baseline.hintMode='COACH_CAMERA_HINT';
    assert.throws(()=>evaluateCameraHintPairedDevelopment([x]),/CAMERA_PAIR_ARM_LABELS_INVALID/);
    const y=pair(2);y.independentCoachReference.reviewerId=y.identity.ownerId;
    assert.throws(()=>evaluateCameraHintPairedDevelopment([y]),/CAMERA_PAIR_REVIEWER_NOT_INDEPENDENT/);
  });
  it('blocks HOLDOUT, invalid instructions and unsupported prediction tags',()=>{
    const x=pair(1);(x as any).partition='HOLDOUT';
    assert.throws(()=>evaluateCameraHintPairedDevelopment([x]));
    const y=pair(2);(y.baseline as any).ignoreSafety='force guessed results';
    assert.throws(()=>evaluateCameraHintPairedDevelopment([y]));
    const z=pair(3);(z.cameraHinted.prediction as any).formation='COVER 1';
    assert.throws(()=>evaluateCameraHintPairedDevelopment([z]));
  });
  it('does not erase UNKNOWN or invalid predictions from the denominator',()=>{
    const a=evaluateCameraHintPairedDevelopment([
      pair(1,{before:'UNKNOWN',after:'UNKNOWN'}),
      pair(2,{before:'TRIPS RIGHT',after:'TRIPS LEFT'}),
      pair(3,{before:'TRIPS LEFT',after:'TRIPS RIGHT'})
    ]);
    assert.equal(a.totals.total,3);
    assert.equal(a.totals.baselineUnknownOrInvalid,1);
    assert.equal(a.totals.hintedUnknownOrInvalid,1);
    assert.equal(a.totals.baselineOnlyCorrect,1);
    assert.equal(a.totals.hintOnlyCorrect,1);
    assert.equal(a.totals.baselineStrictAccuracy,0.333333);
    assert.equal(a.totals.hintedStrictAccuracy,0.333333);
    assert.ok(a.gates.includes('NO_MEASURED_STRICT_GAIN'));
  });
  it('shows known reference coverage and abstains on unscorable human refs',()=>{
    const list=cohort();for(let i=0;i<20;i++)list[i].independentCoachReference.formation='UNKNOWN';
    const a=evaluateCameraHintPairedDevelopment(list);
    assert.equal(a.totals.total,60);
    assert.equal(a.totals.knownReference,40);
    assert.equal(a.totals.unscorableReference,20);
    assert.ok(a.gates.includes('LOW_KNOWN_REFERENCE_COVERAGE'));
    assert.equal(a.totals.hintedStrictCorrect,40);
  });
  it('does not claim improvement from an uninformative UNKNOWN camera label',()=>{
    const list=cohort();list[0].identity.cameraAngle='UNKNOWN';
    const a=evaluateCameraHintPairedDevelopment(list);
    assert.equal(a.totals.uninformativeAngle,1);
    assert.ok(a.gates.includes('UNINFORMATIVE_CAMERA_ANGLE'));
    assert.equal(a.verdict,'INSUFFICIENT_PAIRED_EVIDENCE');
  });
  it('separately reports decreased resolution when the treatment abstains',()=>{
    const list=cohort();for(let i=0;i<20;i++)
      list[i].cameraHinted.prediction=validPrediction('UNKNOWN');
    const a=evaluateCameraHintPairedDevelopment(list);
    assert.equal(a.totals.hintedResolved,40);
    assert.equal(a.totals.hintedUnknownOrInvalid,20);
    assert.equal(a.totals.hintedResolvedCoverage,0.666667);
    assert.ok(a.gates.includes('LOW_HINT_RESOLVED_COVERAGE'));
  });
  it('refuses tiny discordance sample even if treatment looks perfect',()=>{
    const list=cohort();
    for(let i=5;i<60;i++)list[i].baseline.prediction=validPrediction('TRIPS LEFT');
    const a=evaluateCameraHintPairedDevelopment(list);
    assert.equal(a.totals.discordantPairs,5);
    assert.ok(a.gates.includes('INSUFFICIENT_DISCORDANT_PAIRS'));
  });
  it('is read-only and deterministic across reordering',()=>{
    const rows=cohort(),before=JSON.stringify(rows);
    const a=evaluateCameraHintPairedDevelopment(rows);
    assert.equal(JSON.stringify(rows),before);
    const b=evaluateCameraHintPairedDevelopment([...rows].reverse());
    assert.deepEqual(a.totals,b.totals);
    assert.deepEqual(a.byCamera,b.byCamera);
    assert.deepEqual(a.byGame,b.byGame);
  });
  it('rejects invalid policy rather than relaxing study thresholds',()=>{
    assert.throws(()=>evaluateCameraHintPairedDevelopment(cohort(),{
      minDistinctSnaps:0,minDistinctGames:1,minKnownReferenceCoverage:0.8,
      minHintedResolvedCoverage:0.8,minDiscordantPairs:20
    }),/CAMERA_PAIR_INPUT_OR_POLICY_INVALID/);
  });
});
