import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {TendencyEngine} from '../server/analytics/tendencyEngine';
import {usableForShellTraining,prepareShellTrainingExamples} from '../server/curriculum/evidenceAgents';
import {appendHumanDecision,reconcileShell,recordShellReview,shellLabelFromText,ShellReconciliationRecordSchema,ShellReviewRequestSchema,shellExcludedFromDefinitiveUse,type ShellLabel} from '../server/analytics/shellReconciliation';

const src=(p:string)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const req={label:'2-HIGH' as ShellLabel,lastFrameSeconds:5.767,frameSeconds:5.767,justification:'synthetic review',evidenceSufficient:true};
const review=(existing:any,run='run-1',request=req)=>recordShellReview({existing,clipId:'c',snapId:'s',analysisRunId:run,evidenceVersion:1,taggerShell:'1-HIGH',tacticalText:'a 2-high safety shell',request,reviewer:'coach-test',decidedAt:'2026-11-23T12:00:00Z'});

describe('shell review wiring',()=>{
  it('reads the label from free text and from the stored shell',()=>{
    assert.deepEqual(['1-HIGH','a 2 high shell','2-High','none',undefined].map(shellLabelFromText),['1-HIGH','2-HIGH','2-HIGH','UNKNOWN','UNKNOWN']);
  });
  it('creates the record of the current run from the stored agent readings and appends the decision',()=>{
    const [r]=review(undefined);
    assert.deepEqual(r.readings.map(x=>x.label),['1-HIGH','2-HIGH']);
    assert.equal(reconcileShell(r).label,'2-HIGH');
    const again=review([r],'run-1',{...req,label:'UNKNOWN'});
    assert.equal(again.length,1);
    assert.equal(again[0].humanDecisions.length,2);
  });
  it('keeps one record per execution and never edits the earlier run',()=>{
    const first=review(undefined,'run-1');
    const both=review(first,'run-2');
    assert.equal(both.length,2);
    assert.deepEqual(both[0],first[0]);
  });
  it('rejects a frame outside the window and unknown request fields',()=>{
    assert.throws(()=>review(undefined,'run-1',{...req,frameSeconds:4}));
    assert.equal(ShellReviewRequestSchema.safeParse({...req,spatialMarks:[]}).success,false);
    assert.equal(ShellReviewRequestSchema.safeParse({...req,justification:' '}).success,false);
  });
  it('is exposed by a route with no AI call, a client call and a Film Room panel',()=>{
    const api=src('server/routes/api.ts');
    const route=api.slice(api.indexOf("'/snaps/:id/shell-review'"),api.indexOf("'/snaps/:id/extract-frames'"));
    assert.match(route,/ShellReviewRequestSchema\.safeParse\(req\.body\)/);
    assert.match(route,/recordShellReview\(/);
    assert.match(route,/SHELL_REVIEW_NO_RUN/);
    assert.doesNotMatch(route,/meteredVertexCall|GeminiAIService|runFilmTagger|runTacticalAnalyst/);
    assert.match(src('src/api/client.ts'),/addShellReview: \(snapId: string/);
    assert.match(src('src/pages/FilmRoom.tsx'),/<ShellReviewPanel/);
    assert.match(src('src/components/ShellReviewPanel.tsx'),/api\.addShellReview\(snap\.snapId/);
  });
});

const reading=(source:'FILM_TAGGER'|'TACTICAL_ANALYST',label:ShellLabel,extra={})=>({source,label,evidence:'synthetic test evidence',analysisRunId:'run-1',evidenceVersion:1,phase:'PRE_SNAP' as const,...extra});
const record=(tagger:ShellLabel,tactical:ShellLabel,humanDecisions:unknown[]=[])=>({
  schema_version:'VQC-SHELL-RECONCILIATION-01',clipId:'clip-test',snapId:'snap-test',analysisRunId:'run-1',evidenceVersion:1,phase:'PRE_SNAP',
  observation_window:{lastFrameSeconds:5.767,lookbackSeconds:0.5},definitionsVersion:'defs-1',
  readings:[reading('FILM_TAGGER',tagger),reading('TACTICAL_ANALYST',tactical)],humanDecisions
});
const decision=(label:ShellLabel,extra={})=>({label,reviewer:'coach-test',frameSeconds:5.767,justification:'synthetic review',decidedAt:'2026-11-23T12:00:00Z',phase:'PRE_SNAP',evidenceSufficient:true,...extra});

describe('shell reconciliation',()=>{
  it('turns a disagreement into UNKNOWN / CONTESTED with confidence <= MEDIUM',()=>{
    assert.deepEqual(reconcileShell(record('1-HIGH','2-HIGH')),{state:'CONTESTED',label:'UNKNOWN',confidenceCap:'MEDIUM',excludeFromDefinitiveMetrics:true});
  });
  it('keeps a definitive label only when both agents agree',()=>{
    assert.equal(reconcileShell(record('2-HIGH','2-HIGH')).state,'AGREED');
    assert.equal(reconcileShell(record('UNKNOWN','UNKNOWN')).label,'UNKNOWN');
    assert.equal(reconcileShell(record('1-HIGH','UNKNOWN')).state,'INSUFFICIENT');
  });
  it('does not accept spatial marks as a way to resolve the conflict',()=>{
    assert.throws(()=>reconcileShell(record('1-HIGH','2-HIGH',[decision('2-HIGH',{spatialMarks:[{u:1,d:11}]})])));
  });
  it('does not reconcile readings from another execution or phase',()=>{
    const r=record('1-HIGH','1-HIGH');
    assert.throws(()=>ShellReconciliationRecordSchema.parse({...r,readings:[r.readings[0],{...r.readings[1],analysisRunId:'run-2'}]}));
    assert.throws(()=>ShellReconciliationRecordSchema.parse({...r,readings:[r.readings[0],{...r.readings[1],phase:'POST_SNAP'}]}));
    assert.throws(()=>ShellReconciliationRecordSchema.parse({...r,readings:[r.readings[0],r.readings[0]]}));
  });
  it('lets an explicit human decision resolve, or keep UNKNOWN, without erasing the conflict',()=>{
    const base=record('1-HIGH','2-HIGH');
    const resolved=appendHumanDecision(base,decision('2-HIGH'));
    assert.deepEqual(reconcileShell(resolved),{state:'HUMAN_RESOLVED',label:'2-HIGH',confidenceCap:'HIGH',excludeFromDefinitiveMetrics:false});
    assert.deepEqual(resolved.readings,base.readings);
    assert.equal(reconcileShell(appendHumanDecision(base,decision('UNKNOWN'))).state,'HUMAN_UNKNOWN');
    assert.equal(base.humanDecisions.length,0);
  });
  it('a later decision is appended, never overwrites the earlier one',()=>{
    const first=appendHumanDecision(record('1-HIGH','2-HIGH'),decision('UNKNOWN'));
    const second=appendHumanDecision(first,decision('1-HIGH',{decidedAt:'2026-11-24T12:00:00Z'}));
    assert.equal(second.humanDecisions.length,2);
    assert.equal(reconcileShell(second).label,'1-HIGH');
    assert.throws(()=>appendHumanDecision(second,decision('2-HIGH',{decidedAt:'2026-11-22T12:00:00Z'})));
  });
  it('refuses a definitive human label without sufficient evidence',()=>{
    assert.throws(()=>appendHumanDecision(record('1-HIGH','2-HIGH'),decision('2-HIGH',{evidenceSufficient:false})));
    assert.equal(reconcileShell(appendHumanDecision(record('1-HIGH','2-HIGH'),decision('UNKNOWN',{evidenceSufficient:false}))).label,'UNKNOWN');
  });
  it('rejects invalid input: frame outside the window, lookback > 0.5 s, post-snap phase, missing reviewer, extra fields',()=>{
    const base=record('1-HIGH','2-HIGH');
    assert.throws(()=>appendHumanDecision(base,decision('2-HIGH',{frameSeconds:5.9})));
    assert.throws(()=>appendHumanDecision(base,decision('2-HIGH',{frameSeconds:5.2})));
    assert.throws(()=>ShellReconciliationRecordSchema.parse({...base,observation_window:{lastFrameSeconds:5.767,lookbackSeconds:0.6}}));
    assert.throws(()=>appendHumanDecision(base,decision('2-HIGH',{phase:'POST_SNAP'})));
    assert.throws(()=>appendHumanDecision(base,decision('2-HIGH',{reviewer:' '})));
    assert.throws(()=>ShellReconciliationRecordSchema.parse({...base,extra:1}));
  });
});

describe('definitive shell eligibility',()=>{
  const contested=record('1-HIGH','2-HIGH');
  const snap=(r:any[]= [contested],run:string|null='run-1',version=1)=>({shellReviews:r,currentAnalysisRunId:run,evidenceVersion:version});
  it('excludes contested, insufficient and human-unknown current-run shell labels',()=>{
    assert.equal(shellExcludedFromDefinitiveUse(snap()),true);
    const insufficient=record('1-HIGH','UNKNOWN');
    assert.equal(shellExcludedFromDefinitiveUse(snap([insufficient])),true);
    const unknown=appendHumanDecision(contested,decision('UNKNOWN'));
    assert.equal(shellExcludedFromDefinitiveUse(snap([unknown])),true);
  });
  it('allows agreed and explicitly human-resolved shell labels',()=>{
    assert.equal(shellExcludedFromDefinitiveUse(snap([record('2-HIGH','2-HIGH')])),false);
    assert.equal(shellExcludedFromDefinitiveUse(snap([appendHumanDecision(contested,decision('2-HIGH'))])),false);
  });
  it('matches the active run and evidence version only; missing legacy records remain unaffected',()=>{
    assert.equal(shellExcludedFromDefinitiveUse(snap([contested],'run-other')),false);
    assert.equal(shellExcludedFromDefinitiveUse(snap([contested],'run-1',2)),false);
    assert.equal(shellExcludedFromDefinitiveUse(snap([],null)),false);
  });
  it('excludes contested shell dimensions from metrics while preserving unrelated dimensions',()=>{
    const s={...snap(),shellPre:'1-HIGH',playType:'PASS',qcStatus:'VALIDATED',useInAnalytics:'YES',analyticsWeight:1,auditVerified:true,finalConfidence:'HIGH',filmTaggerConfidence:'HIGH',classificationEvidence:{shell:{value:'1-HIGH',confidence:'HIGH',provenance:'FILM_TAGGER',sourceObservationIds:[]},playType:{value:'PASS',confidence:'HIGH',provenance:'FILM_TAGGER',sourceObservationIds:[]}}} as any;
    assert.equal(TendencyEngine.getFieldEligibilityWeight(s,'shellPre',true),0);
    assert.equal(TendencyEngine.getPatternEligibilityWeight(s,{patternId:'shell',name:'shell',unit:'DEFENSE',condition1Field:'down',condition1Label:'down',outcomeField:'shellPre',outcomeLabel:'shell'},true),0);
    assert.ok(TendencyEngine.getFieldEligibilityWeight(s,'playType',true)>0);
    const resolved=appendHumanDecision(contested,decision('2-HIGH'));
    assert.ok(TendencyEngine.getFieldEligibilityWeight({...s,shellReviews:[resolved]},'shellPre',true)>0);
  });
  it('offers a shell-targeted training gate without changing generic eligible examples',()=>{
    const shellSnap={...snap(),auditVerified:true,qcStatus:'VALIDATED',useInAnalytics:'YES',analyticsWeight:1} as any;
    assert.equal(usableForShellTraining(shellSnap),false);
    assert.equal(usableForShellTraining({...shellSnap,shellReviews:[appendHumanDecision(contested,decision('2-HIGH'))]}),true);
    assert.equal(usableForShellTraining({...shellSnap,shellReviews:[],currentAnalysisRunId:'run-legacy'}),true);
  });
});

 describe('reconciled analytical labels',()=>{
  it('counts the human label in Pattern Lab and prepares only definitive training targets without mutating source',()=>{
    const resolved=appendHumanDecision(record('1-HIGH','2-HIGH'),decision('2-HIGH'));
    const s={snapId:'s',currentAnalysisRunId:'run-1',evidenceVersion:1,shellReviews:[resolved],shellPre:'1-HIGH',down:1,qcStatus:'VALIDATED',auditVerified:true,useInAnalytics:'YES',analyticsWeight:1} as any;
    const before=JSON.stringify(s);
    const config={minComparableSample:1,strongTendencySample:3,candidateMinRate:0.5,strongMinRate:0.6,candidateMinLift:1,strongMinLift:1} as any;
    const result=TendencyEngine.evaluateCustomPattern([s],'down','1','shellPre','2-HIGH',[],config);
    assert.equal(result.matchingN,1);
    assert.equal(TendencyEngine.evaluateCustomPattern([s],'shellPre','2-HIGH','down','1',[],config).comparableN,1);
    assert.equal(TendencyEngine.evaluateCustomPattern([s],'down','1','shellPre','1-HIGH',[],config).matchingN,0);
    assert.deepEqual(prepareShellTrainingExamples([s]).map(x=>x.label),['2-HIGH']);
    assert.equal(prepareShellTrainingExamples([{...s,shellReviews:[record('1-HIGH','2-HIGH')]}]).length,0);
    assert.equal(prepareShellTrainingExamples([{...s,shellReviews:[]}]).length,0);
    assert.equal(JSON.stringify(s),before);
  });
 });
