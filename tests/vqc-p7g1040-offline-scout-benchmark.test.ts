import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {
 scoreScoutFormationDiagnosticP7G1040,scoutBenchmarkCandidateP7G1040
} from '../server/football/scoutEvidenceBenchmarkP7G1040';
import {describeScoutFormationP7G1039}
 from '../server/football/formationScoutVocabularyP7G1039';
import type {FormationCompositionInput} from '../server/football/formationCompositorP7G10';

const make=(i:number,overrides:Record<string,unknown>={})=>({
 caseSha256:i.toString(16).padStart(64,'0'),
 partition:'SYNTHETIC',annotationSource:'SYNTHETIC_FIXTURE',
 annotatedVisibility:'KNOWN',annotatedFamily:'TRIPS',
 annotatedDistribution:'3X1',
 candidateStatus:'SUPPORTED_GEOMETRY_ONLY',
 candidateFamily:'TRIPS',candidateDistribution:'3X1',...overrides
});
describe('P7-G10.40 offline scouting benchmark with synthetic/DEVELOPMENT isolation',()=>{
 it('counts correct cases and preserves not-for-deploy status',()=>{
  const result=scoreScoutFormationDiagnosticP7G1040(
   Array.from({length:12},(_,i)=>make(i+1))
  );
  assert.equal(result.state,'DIAGNOSTIC_COMPLETE');
  assert.equal(result.correctlyClassified,12);
  assert.equal(result.incorrectClassifications,0);
  assert.equal(result.precisionAmongPredictions,1);
  assert.equal(result.releaseStatus,'NOT_HOLDOUT_VALIDATED');
  assert.equal(result.canDeploy,false);
  assert.equal(result.canSpend,false);
  assert.equal(result.canPublishAsGroundTruth,false);
 });
 it('penalizes confident predictions when coach evidence was unobservable',()=>{
  const result=scoreScoutFormationDiagnosticP7G1040([
   make(1,{annotatedVisibility:'UNOBSERVABLE',
     annotatedFamily:'UNKNOWN',annotatedDistribution:'UNKNOWN'}),
   make(2,{candidateFamily:'DOUBLES_2X2',
     candidateDistribution:'2X2'}),
   make(3,{candidateStatus:'UNKNOWN',
     candidateFamily:'UNKNOWN',candidateDistribution:'UNKNOWN'})
  ]);
  assert.equal(result.state,'INSUFFICIENT_CASES');
  assert.equal(result.unsupportedClaims,1);
  assert.equal(result.incorrectClassifications,2);
  assert.equal(result.abstentions,1);
  assert.equal(result.correctlyClassified,0);
  assert.equal(result.precisionAmongPredictions,0);
 });
 it('never treats an abstention as a correct classification',()=>{
  const a=scoreScoutFormationDiagnosticP7G1040([
   make(1,{candidateStatus:'UNKNOWN',
     candidateFamily:'UNKNOWN',candidateDistribution:'UNKNOWN'})
  ]);
  assert.equal(a.correctlyClassified,0);
  assert.equal(a.abstentions,1);
  assert.equal(a.precisionAmongPredictions,null);
 });
 it('rejects HOLDOUT, unknown partitions and unreviewed DEVELOPMENT cases',()=>{
  for(const row of [
   make(1,{partition:'HOLDOUT'}),
   make(1,{partition:'PRODUCTION'}),
   make(1,{partition:'DEVELOPMENT'}),
   make(1,{partition:'SYNTHETIC',
     annotationSource:'COACH_REVIEWED_DEVELOPMENT'}),
   make(1,{partition:'DEVELOPMENT',
     annotationSource:'SYNTHETIC_FIXTURE'})
  ])assert.throws(()=>scoreScoutFormationDiagnosticP7G1040([row]),
    /SCHEMA_INVALID|SOURCE_MISMATCH|UNREVIEWED_DEVELOPMENT/);
  const reviewed=scoreScoutFormationDiagnosticP7G1040([
   make(1,{partition:'DEVELOPMENT',
     annotationSource:'COACH_REVIEWED_DEVELOPMENT'})
  ]);
  assert.equal(reviewed.reviewedDevelopmentCases,1);
  assert.equal(reviewed.canDeploy,false);
 });
 it('rejects duplicate records, contradictory visibility and UNKNOWN labels',()=>{
  assert.throws(()=>scoreScoutFormationDiagnosticP7G1040([make(1),make(1)]),
   /DUPLICATE_CASE/);
  for(const row of [
   make(1,{annotatedVisibility:'KNOWN',annotatedFamily:'UNKNOWN'}),
   make(1,{annotatedVisibility:'UNOBSERVABLE',
     annotatedFamily:'TRIPS',annotatedDistribution:'UNKNOWN'}),
   make(1,{candidateStatus:'UNKNOWN',candidateFamily:'TRIPS'}),
   make(1,{candidateStatus:'SUPPORTED_GEOMETRY_ONLY',
     candidateFamily:'UNKNOWN'})
  ])assert.throws(()=>scoreScoutFormationDiagnosticP7G1040([row]),
   /VISIBILITY_CONTRADICTION|UNKNOWN_WITH_LABEL|PREDICTION_MISSING_LABEL/);
 });
 it('integrates with compositional evidence output without live inference',()=>{
  const s={
   receivingThreats:3,attachedTE:0,wingThreats:0,detachedThreats:3,
   grouping:'NONE',spacing:'NORMAL',certainty:'OBSERVED',evidenceFrameIndices:[0]
  };
  const x=describeScoutFormationP7G1039({
   observed:{direction:'BOTTOM_TO_TOP',eligibleLeft:3,eligibleRight:1,
    backfieldEligibleCount:1,emptyBackfield:false},
   left:s,right:{...s,receivingThreats:1,detachedThreats:1},
   backfield:'SHOTGUN',personnel:null
  } as FormationCompositionInput);
  assert.deepEqual(scoutBenchmarkCandidateP7G1040(x),{
   candidateStatus:'SUPPORTED_GEOMETRY_ONLY',
   candidateFamily:'TRIPS',candidateDistribution:'3X1'
  });
 });
});
