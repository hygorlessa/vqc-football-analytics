import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {
 buildDevelopmentFormationScorecard,
 wilsonLower95,
 VQC_P7G1015_SCORECARD_CONTRACT
} from '../server/football/developmentScorecardP7G1015';
import type {
 FormationBenchmarkObservation,FormationAxis,AxisVerdict,
 FieldwiseFormationComparison
} from '../server/football/formationDevelopmentComparisonP7G105';

const ALL_AXES:FormationAxis[]=[
 'NUMERIC_DISTRIBUTION','OFFENSE_RELATIVE_SIDE','BACKFIELD_ELIGIBLES',
 'ATTACHED_TE_LEFT','ATTACHED_TE_RIGHT','WING_H_LEFT','WING_H_RIGHT',
 'GROUPING_LEFT','GROUPING_RIGHT','SPACING_LEFT','SPACING_RIGHT',
 'SPECIFIC_PLAYBOOK_NAME'
];
function comparison(
 overwrite:Partial<Record<FormationAxis,AxisVerdict>>={},
 status:FieldwiseFormationComparison['status']='COMPARABLE'
):FieldwiseFormationComparison{
 return {
   status,reasons:status==='BLOCKED'?['SYNTHETIC_INSUFFICIENT_ADMISSION']:[],
   axes:status==='BLOCKED'?[]:ALL_AXES.map(axis=>({
     axis,verdict:overwrite[axis]??(
       axis==='NUMERIC_DISTRIBUTION'||axis==='OFFENSE_RELATIVE_SIDE'||
       axis==='BACKFIELD_ELIGIBLES'?'MATCH':'NOT_COMPARABLE'
     ),
     coachValue:'SYNTHETIC',modelValue:'SYNTHETIC',reason:'SYNTHETIC_ONLY'
   })),
   source:'DEVELOPMENT_ORIGINAL_MODEL_VS_COACH',
   comparisonContract:'VQC-P7G10.5-FIELDWISE-01'
 };
}
function observation(n:number,cmp=comparison(),gameNo=1):FormationBenchmarkObservation{
 return {identity:{
   ownerId:'SYNTHETIC-OWNER',gameId:'SYNTHETIC-GAME-'+gameNo,
   snapId:'SYNTHETIC-SNAP-'+n,evidenceVersion:1,analysisRunId:'RUN-'+n,
   reviewerUid:'SYNTHETIC-COACH',coachAnnotationId:'SYNTHETIC-REVIEW-'+n,
   snapFrameIndex:0
 },comparison:cmp};
}
const cohort=(n=30)=>Array.from({length:n},(_,i)=>observation(i,comparison(),(i%5)+1));
const axis=(report:ReturnType<typeof buildDevelopmentFormationScorecard>,key:FormationAxis)=>
 report.axes.find(x=>x.axis===key)!;
describe('P7-G10.15 evidence-first development-only visual tactical scorecard',()=>{
 it('refuses to represent an empty cohort as 100 percent accuracy',()=>{
   const r=buildDevelopmentFormationScorecard([]);
   assert.equal(r.independentSnaps,0);
   assert.equal(r.independentGames,0);
   assert.equal(r.pilotGate,'BELOW_DEFINED_THRESHOLDS');
   assert.equal(axis(r,'NUMERIC_DISTRIBUTION').agreement,null);
   assert.equal(axis(r,'NUMERIC_DISTRIBUTION').wilsonLower95,null);
   assert.equal(axis(r,'NUMERIC_DISTRIBUTION').coverage,0);
   assert.ok(r.gates.some(g=>g.code==='UNSCORABLE_AXIS'));
 });
 it('reports a one-snap perfect match as statistically uncertain',()=>{
   const r=buildDevelopmentFormationScorecard([observation(1)]);
   assert.equal(axis(r,'NUMERIC_DISTRIBUTION').agreement,1);
   assert.ok(axis(r,'NUMERIC_DISTRIBUTION').wilsonLower95!<0.22);
   assert.ok(axis(r,'NUMERIC_DISTRIBUTION').wilsonLower95!>0.20);
   assert.ok(r.gates.some(g=>g.code==='UNCERTAIN_AGREEMENT'));
 });
 it('accepts only a sufficiently diverse development PILOT, never certifies release',()=>{
   const r=buildDevelopmentFormationScorecard(cohort());
   assert.equal(r.pilotGate,'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED');
   assert.equal(r.certification,'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT');
   assert.equal(r.partition,'DEVELOPMENT');
   assert.equal(r.contract,VQC_P7G1015_SCORECARD_CONTRACT);
   assert.deepEqual(r.gates,[]);
   assert.equal(r.independentSnaps,30);
   assert.equal(r.independentGames,5);
   assert.equal(axis(r,'NUMERIC_DISTRIBUTION').comparableSamples,30);
   assert.ok(axis(r,'NUMERIC_DISTRIBUTION').wilsonLower95!>0.75);
   assert.equal(axis(r,'ATTACHED_TE_LEFT').agreement,null);
 });
 it('prevents one game with 30 snaps from passing the independence gate',()=>{
   const r=buildDevelopmentFormationScorecard(
     Array.from({length:30},(_,i)=>observation(i))
   );
   assert.equal(r.pilotGate,'BELOW_DEFINED_THRESHOLDS');
   assert.deepEqual(r.gates.map(x=>x.code),['TOO_FEW_GAMES']);
 });
 it('keeps contested as denominator loss rather than silently counting a match',()=>{
   const rows=cohort();
   for(let i=0;i<10;i++)rows[i].comparison.axes.find(
     a=>a.axis==='NUMERIC_DISTRIBUTION'
   )!.verdict='CONTESTED';
   const r=buildDevelopmentFormationScorecard(rows),a=axis(r,'NUMERIC_DISTRIBUTION');
   assert.equal(a.matches,20);
   assert.equal(a.contested,10);
   assert.equal(a.comparableSamples,20);
   assert.equal(a.coverage,0.666667);
   assert.equal(a.agreement,1);
   assert.ok(r.gates.some(g=>g.code==='LOW_COVERAGE'&&g.axis==='NUMERIC_DISTRIBUTION'));
 });
 it('reports blocked and insufficient samples in coverage, without false accuracy',()=>{
   const rows=cohort();
   rows[0].comparison=comparison({},'BLOCKED');
   rows[1].comparison=comparison(Object.fromEntries(
     ALL_AXES.map(x=>[x,'NOT_COMPARABLE'])) as Partial<Record<FormationAxis,AxisVerdict>>,
     'INSUFFICIENT'
   );
   const r=buildDevelopmentFormationScorecard(rows);
   assert.equal(r.blockedComparisons,1);
   assert.equal(r.insufficientComparisons,1);
   assert.equal(r.scoredComparisons,28);
   assert.equal(axis(r,'BACKFIELD_ELIGIBLES').notScoredBlockedOrMissing,1);
   assert.equal(axis(r,'BACKFIELD_ELIGIBLES').notComparable,1);
   assert.equal(axis(r,'BACKFIELD_ELIGIBLES').coverage,0.933333);
 });
 it('is fail-closed for duplicate original snaps even with different run and reviewer',()=>{
   const first=observation(1);
   const second={...observation(2),identity:{...observation(2).identity,
     snapId:first.identity.snapId,analysisRunId:'RE-RUN',
     coachAnnotationId:'REANNOTATED',reviewerUid:'ANOTHER-COACH'}};
   assert.throws(()=>buildDevelopmentFormationScorecard([first,second]),/DUPLICATE_BENCHMARK_SNAP/);
 });
 it('rejects incomplete axis vectors to block selectively reported successes',()=>{
   const x=observation(1);x.comparison.axes.pop();
   assert.throws(()=>buildDevelopmentFormationScorecard([x]),/INCOMPLETE_SCORECARD_AXES/);
 });
 it('rejects duplicate axis entries and malformed status mismatches',()=>{
   const x=observation(1);
   x.comparison.axes[1].axis=x.comparison.axes[0].axis;
   assert.throws(()=>buildDevelopmentFormationScorecard([x]),/INVALID_OR_DUPLICATE_SCORECARD_AXIS/);
   const y=observation(2,comparison({},'INSUFFICIENT'));
   assert.throws(()=>buildDevelopmentFormationScorecard([y]),/STATUS_VECTOR_CONTRADICTION/);
 });
 it('never counts fabricated blocked axes as unexamined truths',()=>{
   const x=observation(1,comparison({},'BLOCKED'));
   x.comparison.axes.push({axis:'NUMERIC_DISTRIBUTION',verdict:'MATCH',
     coachValue:'3X1',modelValue:'3X1',reason:'FORGED'});
   assert.throws(()=>buildDevelopmentFormationScorecard([x]),/BLOCKED_COMPARISON_CONTAINS_AXES/);
 });
 it('rejects bad policy thresholds instead of silently passing',()=>{
   for(const x of [
     {minIndependentSnaps:0,minIndependentGames:1,minComparableCoverage:0.8,minWilsonLowerBound95:0.75},
     {minIndependentSnaps:1,minIndependentGames:0,minComparableCoverage:0.8,minWilsonLowerBound95:0.75},
     {minIndependentSnaps:1,minIndependentGames:1,minComparableCoverage:1.1,minWilsonLowerBound95:0.75},
     {minIndependentSnaps:1,minIndependentGames:1,minComparableCoverage:0.8,minWilsonLowerBound95:NaN}
   ])assert.throws(()=>buildDevelopmentFormationScorecard(cohort(),x),/SCORECARD_POLICY_INVALID/);
 });
 it('Wilson lower bound validates bad counts and zero denominator',()=>{
   assert.equal(wilsonLower95(0,0),null);
   assert.equal(wilsonLower95(0,5),0);
   assert.ok(wilsonLower95(5,5)!<1);
   for(const [a,b] of [[1,0],[-1,3],[4,3],[2.5,3]]){
     assert.throws(()=>wilsonLower95(a,b),/INVALID_WILSON_COUNTS/);
   }
 });
 it('does not mutate input references',()=>{
   const rows=cohort(),before=JSON.stringify(rows);
   buildDevelopmentFormationScorecard(rows);
   assert.equal(JSON.stringify(rows),before);
 });
});
