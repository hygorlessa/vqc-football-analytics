import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {SnapMaster} from '../server/types/football';
import {assessFormationOntologySubmission} from '../server/football/formationOntologySubmissionP7G104';
import {FORMATION_ANNOTATION_CONTRACT} from '../server/football/formationOntologyAnnotationP7G104';

const snap=(change:Partial<SnapMaster>={})=>({
  snapId:'SYNTHETIC',gameId:'GAME-TEST',ownerId:'OWNER',
  evidenceVersion:3,currentAnalysisRunId:'RUN-X',segmentationStatus:'COACH_CONFIRMED',
  snapMomentSeconds:4.5,extractedFrames:[
    {index:0,phase:'PRE-SNAP',evidenceVersion:3},
    {index:1,phase:'SNAP',evidenceVersion:3},
    {index:2,phase:'EARLY POST-SNAP',evidenceVersion:3}
  ],qcStatus:'CONTESTED',analyticsWeight:0,...change
} as SnapMaster);
const input=()=>({
  expectedSnapMomentSeconds:4.5,
  annotation:{
    contract:FORMATION_ANNOTATION_CONTRACT,partition:'DEVELOPMENT',
    source:'COACH_MANUAL',reviewState:'COACH_REVIEWED',
    lineage:{
      snapId:'SYNTHETIC',evidenceVersion:3,analysisRunId:'RUN-X',
      frameIndices:[1],sourceSha256:null
    },
    atSnap:{
      direction:'BOTTOM_TO_TOP',eligibleLeft:2,eligibleRight:2,
      backfieldEligibleCount:1,emptyBackfield:false,
      left:{receivingThreats:2,attachedTE:1,wingOrH:0,detached:1,grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[1]},
      right:{receivingThreats:2,attachedTE:1,wingOrH:0,detached:1,grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[1]},
      backfield:'SHOTGUN',personnel:'12'
    },
    naming:{
      structuralDescription:'Synthetic two inline TE surfaces',
      proposedPlaybookName:'Double Tight',playbookScope:'STRUCTURAL_DESCRIPTOR',
      provenance:'PLAYBOOK_CANDIDATE',evidenceNote:'synthetic test only'
    }
  }
});
describe('P7-G10.4 guarded coach annotation submission',()=>{
  it('accepts current T=0 development coach annotation, not QC validation',()=>{
    const before=snap();const result=assessFormationOntologySubmission(before,input());
    assert.equal(result.ok,true);assert.equal(before.qcStatus,'CONTESTED');assert.equal(before.analyticsWeight,0);
  });
  it('rejects HOLDOUT even when otherwise well-shaped',()=>{
    const x:any=input();x.annotation.partition='HOLDOUT';
    assert.equal(assessFormationOntologySubmission(snap(),x).ok,false);
  });
  it('rejects AI attempting to record a coach review',()=>{
    const x:any=input();x.annotation.source='AI_UNVERIFIED';
    assert.equal(assessFormationOntologySubmission(snap(),x).ok,false);
  });
  it('rejects wrong snap and does not try to reconcile it',()=>{
    const x:any=input();x.annotation.lineage.snapId='DIFFERENT';
    const r=assessFormationOntologySubmission(snap(),x);assert.equal(r.ok,false);
    if(!r.ok)assert.equal(r.status,409);
  });
  it('rejects stale evidence versions',()=>{
    const r=assessFormationOntologySubmission(snap({evidenceVersion:4}),input());assert.equal(r.ok,false);
  });
  it('rejects mismatched run lineage',()=>{
    const r=assessFormationOntologySubmission(snap({currentAnalysisRunId:'RUN-Y'}),input());assert.equal(r.ok,false);
  });
  it('rejects T=0 drift and does not silently correct timestamps',()=>{
    assert.equal(assessFormationOntologySubmission(snap({snapMomentSeconds:4.8}),input()).ok,false);
  });
  it('blocks saves without confirmed T=0',()=>{
    assert.equal(assessFormationOntologySubmission(snap({segmentationStatus:'UNCONFIRMED'}),input()).ok,false);
  });
  it('rejects any claimed source hash not server-certified',()=>{
    const x:any=input();x.annotation.lineage.sourceSha256='a'.repeat(64);
    const r=assessFormationOntologySubmission(snap(),x);assert.equal(r.ok,false);
    if(!r.ok)assert.equal(r.status,400);
  });
  it('rejects post-snap frames',()=>{
    const x:any=input();x.annotation.lineage.frameIndices=[2];
    x.annotation.atSnap.left.evidenceFrameIndices=[2];x.annotation.atSnap.right.evidenceFrameIndices=[2];
    assert.equal(assessFormationOntologySubmission(snap(),x).ok,false);
  });
  it('rejects frame IDs missing from persisted snap frames',()=>{
    const x:any=input();x.annotation.lineage.frameIndices=[19];
    x.annotation.atSnap.left.evidenceFrameIndices=[19];x.annotation.atSnap.right.evidenceFrameIndices=[19];
    assert.equal(assessFormationOntologySubmission(snap(),x).ok,false);
  });
  it('rejects stale frame versions',()=>{
    const r=assessFormationOntologySubmission(snap({extractedFrames:[
      {index:1,phase:'SNAP',evidenceVersion:2} as any
    ]}),input());assert.equal(r.ok,false);
  });
  it('rejects extra QC/write fields in strict request schema',()=>{
    const x:any=input();x.qcStatus='VALIDATED';
    assert.equal(assessFormationOntologySubmission(snap(),x).ok,false);
  });
  it('allows draft with pre-snap evidence without granting coach review',()=>{
    const x:any=input();x.annotation.reviewState='DRAFT';
    x.annotation.lineage.frameIndices=[0];x.annotation.atSnap.left.evidenceFrameIndices=[];
    x.annotation.atSnap.right.evidenceFrameIndices=[];
    assert.equal(assessFormationOntologySubmission(snap(),x).ok,true);
  });
});
