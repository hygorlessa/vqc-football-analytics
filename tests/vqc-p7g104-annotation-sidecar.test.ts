import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {
  FORMATION_ANNOTATION_CONTRACT,
  FormationOntologyAnnotationSchema,
  validateFormationOntologyAnnotation
} from '../server/football/formationOntologyAnnotationP7G104';

const surface=(n:number,a:number,w:number,d:number)=>({
  receivingThreats:n,attachedTE:a,wingOrH:w,detached:d,
  grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[0]
});
const valid=()=>({
  contract:FORMATION_ANNOTATION_CONTRACT,
  partition:'DEVELOPMENT',source:'COACH_MANUAL',reviewState:'COACH_REVIEWED',
  lineage:{snapId:'SYNTHETIC-ONLY',evidenceVersion:1,analysisRunId:null,frameIndices:[0,1],sourceSha256:'a'.repeat(64)},
  atSnap:{
    direction:'TOP_TO_BOTTOM',eligibleLeft:1,eligibleRight:3,backfieldEligibleCount:1,
    emptyBackfield:false,left:surface(1,0,0,1),right:surface(3,1,0,2),
    backfield:'SHOTGUN',personnel:'11'
  },
  naming:{structuralDescription:'Synthetic 1x3 with attached TE',proposedPlaybookName:null,
    playbookScope:null,provenance:'STRUCTURAL_OBSERVATION',evidenceNote:'Only synthetic frame indices'}
});
const check=(v:unknown)=>validateFormationOntologyAnnotation(v);
const mutate=(fn:(v:ReturnType<typeof valid>)=>void)=>{const v=valid();fn(v);return v};
describe('P7-G10.4 versioned formation sidecar, synthetic-only',()=>{
 it('accepts a reviewed developmental structure with lineage',()=>{
  const r=check(valid());assert.equal(r.valid,true);
  if(r.valid){assert.equal(r.assessment.spatial.distribution,'1X3');assert.equal(r.assessment.spatial.tripsSide,'RIGHT')}
 });
 it('retains legacy numeric projection without rewriting original label',()=>{
  const r=check(valid());if(!r.valid)throw Error(r.errors.join(','));
  assert.deepEqual(r.assessment.legacyReadOnly,{
   family:'TRIPS',formation:'TRIPS RIGHT',distribution:'1X3',tripsSide:'RIGHT'
  });
  assert.equal(r.record.naming.proposedPlaybookName,null);
 });
 it('does not accept HOLDOUT as input partition',()=>{
  const v:any=valid();v.partition='HOLDOUT';assert.equal(check(v).valid,false);
 });
 it('does not allow AI hypotheses to masquerade as human reviewed',()=>{
  const v:any=valid();v.source='AI_UNVERIFIED';assert.equal(check(v).valid,false);
 });
 it('accepts an explicitly unverified AI hypothesis, not coach evidence',()=>{
  const v:any=valid();v.source='AI_UNVERIFIED';v.reviewState='UNVERIFIED_AI_HYPOTHESIS';
  assert.equal(check(v).valid,true);
 });
 it('rejects AI-state on a coach-created annotation',()=>{
  const v:any=valid();v.reviewState='UNVERIFIED_AI_HYPOTHESIS';assert.equal(check(v).valid,false);
 });
 it('rejects a count mismatch between surface and observed distribution',()=>{
  const v=mutate(x=>{x.atSnap.left.receivingThreats=2});assert.equal(check(v).valid,false);
 });
 it('rejects accounting exceeding five eligibles',()=>{
  const v=mutate(x=>{x.atSnap.backfieldEligibleCount=2});assert.equal(check(v).valid,false);
 });
 it('rejects incorrect surface inventory',()=>{
  const v=mutate(x=>{x.atSnap.right.detached=3});assert.equal(check(v).valid,false);
 });
 it('rejects a three-man bunch on a one-man side',()=>{
  const v=mutate(x=>{x.atSnap.left.grouping='BUNCH'});assert.equal(check(v).valid,false);
 });
 it('requires actual cited frames for human-reviewed sides',()=>{
  const v=mutate(x=>{x.atSnap.left.evidenceFrameIndices=[]});assert.equal(check(v).valid,false);
 });
 it('rejects evidence indexes outside source lineage',()=>{
  const v=mutate(x=>{x.atSnap.right.evidenceFrameIndices=[4]});assert.equal(check(v).valid,false);
 });
 it('rejects fake SHA-256 without pretending validation of real media',()=>{
  const v=mutate(x=>{x.lineage.sourceSha256='not-a-hash'});assert.equal(check(v).valid,false);
 });
 it('preserves unknown values as unknown rather than manufacturing players',()=>{
  const v:any=valid();v.reviewState='DRAFT';v.atSnap.eligibleLeft=null;v.atSnap.left.receivingThreats=null;
  v.atSnap.backfieldEligibleCount=null;v.atSnap.left.attachedTE=null;v.atSnap.left.wingOrH=null;
  v.atSnap.left.detached=null;
  const r=check(v);assert.equal(r.valid,true);
  if(r.valid)assert.equal(r.assessment.spatial.status,'UNKNOWN');
 });
 it('keeps a 2x2 Double Tight structure separate from a playbook name',()=>{
  const v:any=valid();v.atSnap.eligibleLeft=2;v.atSnap.eligibleRight=2;
  v.atSnap.left=surface(2,1,0,1);v.atSnap.right=surface(2,1,0,1);
  const r=check(v);assert.equal(r.valid,true);
  if(r.valid)assert.equal(r.assessment.legacyReadOnly.family,'DOUBLES / 2x2');
 });
 it('does not infer a playbook-specific formation solely from naming',()=>{
  const v:any=valid();v.naming.proposedPlaybookName='Trey';v.naming.provenance='UNRESOLVED_TERM';
  const r=check(v);assert.equal(r.valid,true);
  if(r.valid)assert.equal(r.assessment.naming.status,'UNRESOLVED');
 });
 it('requires scope for a specific candidate',()=>{
  const v:any=valid();v.naming.proposedPlaybookName='Deuce';v.naming.provenance='PLAYBOOK_CANDIDATE';
  assert.equal(check(v).valid,false);
 });
 it('records a scoped nomenclature only as candidate, not verified',()=>{
  const v:any=valid();v.atSnap.eligibleLeft=2;v.atSnap.eligibleRight=2;
  v.atSnap.left=surface(2,1,0,1);v.atSnap.right=surface(2,1,0,1);
  v.naming.proposedPlaybookName='Deuce';v.naming.provenance='PLAYBOOK_CANDIDATE';
  v.naming.playbookScope='OHIO_STATE_PLAYBOOK_2021';
  const r=check(v);assert.equal(r.valid,true);
  if(r.valid){assert.equal(r.assessment.naming.status,'SCOPED_CANDIDATE');assert.equal(r.assessment.naming.catalogSenseIds.length,1)}
 });
 it('does not promote a generic glossary term to a program-specific formation call',()=>{
  const v:any=valid();
  v.naming.proposedPlaybookName='Trey';
  v.naming.playbookScope='SCOUTING_ACADEMY';
  v.naming.provenance='PLAYBOOK_CANDIDATE';
  const r=check(v);assert.equal(r.valid,true);
  if(r.valid)assert.equal(r.assessment.naming.status,'UNRESOLVED');
 });
 it('never promotes unresolved Double-Tie to a verified term',()=>{
  const v:any=valid();v.naming.proposedPlaybookName='Double-Tie';v.naming.provenance='UNRESOLVED_TERM';
  v.naming.playbookScope='UNRESOLVED_REQUESTED_TERM';
  const r=check(v);assert.equal(r.valid,true);
  if(r.valid)assert.equal(r.assessment.naming.status,'UNRESOLVED');
 });
 it('rejects unknown schema keys that could masquerade as output modifications',()=>{
  const v:any=valid();v.autoRewriteGold=true;assert.equal(check(v).valid,false);
 });
 it('never mutates a source object when assessing a formation',()=>{
  const v=valid();const before=JSON.stringify(v);check(v);assert.equal(JSON.stringify(v),before);
 });
 it('retains preexisting schema as a separate contract',()=>{
  assert.equal(FORMATION_ANNOTATION_CONTRACT,'VQC-P7G10.4-DEVELOPMENT-FORMATION-ANNOTATION-01');
  assert.equal(FormationOntologyAnnotationSchema.safeParse(valid()).success,true);
 });
});
