import test from 'node:test';
import assert from 'node:assert/strict';
import {gateFormationFrameEvidence} from '../server/football/formationFrameEvidence';
import {assessFormationGeometry,decideFormationVerification,assessQcFormationRecount} from '../server/football/formationRules';
import {applyCensusToGeometry,normalizeOffenseCensus} from '../server/football/playerCensus';
import type {FormationGeometry} from '../server/types/football';

const geometry:FormationGeometry={classificationMoment:'AT_SNAP',atSnapDistribution:'2X2',eligibleLeft:2,eligibleRight:2,
  backfieldEligibleCount:1,attachedEligibleLeft:0,attachedEligibleRight:0,detachedEligibleLeft:2,detachedEligibleRight:2,
  emptyBackfield:false,tripsSide:'NONE',bunchSide:'NONE',stackSide:'NONE',nubSide:'NONE',presentation:'NORMAL',
  evidenceFrameIndices:[3],confidence:'HIGH',notes:[]};
const frames=[{index:2,phase:'PRE-SNAP' as const,timestampSeconds:2.75},
  {index:3,phase:'SNAP' as const,timestampSeconds:3},
  {index:4,phase:'EARLY POST-SNAP' as const,timestampSeconds:3.125}];

test('post-snap-only agreement cannot verify or QC-validate an at-snap formation',()=>{
  const raw={...geometry,evidenceFrameIndices:[4]};
  const gated=gateFormationFrameEvidence(raw,frames,3);
  const decision=decideFormationVerification({verifierGeometry:gated,taggerGeometry:geometry,modelStatus:'VERIFIED'});
  assert.equal(decision.status,'CONTESTED');
  assert.equal(decision.agreesWithTagger,false);
  assert.equal(assessQcFormationRecount(gated,geometry).validatedAgreement,false);
  assert.deepEqual(raw.evidenceFrameIndices,[4],'source hypothesis is preserved');
});
test('snap and pre-snap anchors remain usable with contextual later citations on legacy/non-census geometry',()=>{
  for(const indices of [[2],[3],[2,3,4]]) {
    const raw={...geometry,evidenceFrameIndices:indices};
    assert.equal(gateFormationFrameEvidence(raw,frames,3),raw);
  }
});
test('missing frame IDs, missing evidence and timestamps after T=0 fail closed',()=>{
  for(const indices of [[],[99],[3,99]]) {
    assert.equal(gateFormationFrameEvidence({...geometry,evidenceFrameIndices:indices},frames,3).confidence,'UNKNOWN');
  }
  assert.equal(gateFormationFrameEvidence(geometry,frames,2.9).confidence,'UNKNOWN');
  assert.equal(gateFormationFrameEvidence(geometry,frames,NaN).confidence,'UNKNOWN');
});
test('QB at SNAP cannot validate five post-snap eligibles in an AT_SNAP census',()=>{
  const census=normalizeOffenseCensus({
    defenseOnScreen:'BELOW',
    orientationEvidence:'defense below offensive line',
    players:[
      {role:'QB',across:'CENTER',placement:'BACKFIELD',frameIndex:3},
      {role:'WR',across:'SCREEN_LEFT',placement:'DETACHED',frameIndex:4},
      {role:'WR',across:'SCREEN_LEFT',placement:'DETACHED',frameIndex:4},
      {role:'TE',across:'SCREEN_RIGHT',placement:'ATTACHED',frameIndex:4},
      {role:'WR',across:'SCREEN_RIGHT',placement:'DETACHED',frameIndex:4},
      {role:'RB',across:'CENTER',placement:'BACKFIELD',frameIndex:4}
    ]
  },5)!;
  const applied=applyCensusToGeometry(geometry,census);
  assert.equal(applied.applied,true);
  assert.deepEqual(applied.geometry.evidenceFrameIndices,[4],'geometry evidenceFrameIndices tracks eligibles, not QB');
  const gatedWithoutCensusArg=gateFormationFrameEvidence(applied.geometry,frames,3);
  assert.equal(gatedWithoutCensusArg.confidence,'UNKNOWN');
  assert.deepEqual(gatedWithoutCensusArg.evidenceFrameIndices,[]);
  assert.equal(assessFormationGeometry(gatedWithoutCensusArg).classifiable,false);
  const gatedWithCensusArg=gateFormationFrameEvidence(applied.geometry,frames,3,census);
  assert.equal(gatedWithCensusArg.confidence,'UNKNOWN');
  assert.equal(assessFormationGeometry(gatedWithCensusArg).classifiable,false);
});
test('mixed eligible frames (one WR at SNAP, others post-snap) fail closed when census is passed',()=>{
  const mixedCensus=normalizeOffenseCensus({
    defenseOnScreen:'BELOW',
    orientationEvidence:'defense below offensive line',
    players:[
      {role:'QB',across:'CENTER',placement:'BACKFIELD',frameIndex:3},
      {role:'WR',across:'SCREEN_LEFT',placement:'DETACHED',frameIndex:3},
      {role:'WR',across:'SCREEN_LEFT',placement:'DETACHED',frameIndex:4},
      {role:'TE',across:'SCREEN_RIGHT',placement:'ATTACHED',frameIndex:4},
      {role:'WR',across:'SCREEN_RIGHT',placement:'DETACHED',frameIndex:4},
      {role:'RB',across:'CENTER',placement:'BACKFIELD',frameIndex:4}
    ]
  },5)!;
  const applied=applyCensusToGeometry(geometry,mixedCensus);
  const gated=gateFormationFrameEvidence(applied.geometry,frames,3,mixedCensus);
  assert.equal(gated.confidence,'UNKNOWN');
  assert.deepEqual(gated.evidenceFrameIndices,[]);
  assert.equal(assessFormationGeometry(gated).classifiable,false);
});
test('census with all five eligibles anchored at PRE-SNAP or SNAP passes',()=>{
  const validCensus=normalizeOffenseCensus({
    defenseOnScreen:'BELOW',
    orientationEvidence:'defense below offensive line',
    players:[
      {role:'QB',across:'CENTER',placement:'BACKFIELD',frameIndex:3},
      {role:'WR',across:'SCREEN_LEFT',placement:'DETACHED',frameIndex:2},
      {role:'WR',across:'SCREEN_LEFT',placement:'DETACHED',frameIndex:3},
      {role:'TE',across:'SCREEN_RIGHT',placement:'ATTACHED',frameIndex:3},
      {role:'WR',across:'SCREEN_RIGHT',placement:'DETACHED',frameIndex:3},
      {role:'RB',across:'CENTER',placement:'BACKFIELD',frameIndex:3}
    ]
  },5)!;
  const applied=applyCensusToGeometry(geometry,validCensus);
  const gated=gateFormationFrameEvidence(applied.geometry,frames,3,validCensus);
  assert.equal(gated.confidence,'HIGH');
  assert.equal(assessFormationGeometry(gated).classifiable,true);
});
