import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {appendHumanDecision,reconcileShell,ShellReconciliationRecordSchema,type ShellLabel} from '../server/analytics/shellReconciliation';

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
