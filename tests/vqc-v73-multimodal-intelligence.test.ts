import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMultimodalReview } from '../server/analytics/multimodalReview';
import { buildTacticalDossier, wilson95 } from '../server/analytics/tacticalDossier';
import { createUnanalyzedSnap } from '../server/types/football';
import type { RawObservation, TacticalAnalysis, QCReview, SnapMaster } from '../server/types/football';

function fixture(id='s1'): {snap:SnapMaster; obs:RawObservation; tactical:TacticalAnalysis; qc:QCReview} {
  const snap=createUnanalyzedSnap({snapId:id,gameId:'g1',ownerId:'owner1',clipFile:'test.mp4',opponent:'Eagles',targetUnit:'DEFENSE',snapMomentSeconds:3});
  snap.currentAnalysisRunId='RUN-1';snap.evidenceVersion=1;snap.frameExtractionStatus='COMPLETED';
  snap.mediaProcessingStatus='MEDIA_READY';snap.segmentationStatus='COACH_CONFIRMED';
  snap.auditVerified=true;snap.qcStatus='VALIDATED';snap.useInAnalytics='YES';snap.analyticsWeight=1;
  snap.extractedFrames=[
    {index:1,timestampSeconds:2,offsetFromSnapSeconds:-1,phase:'PRE-SNAP',label:'pre',storageBucket:'b',storageObjectPath:'p1',gcsUri:'gs://b/p1',evidenceVersion:1},
    {index:2,timestampSeconds:3,offsetFromSnapSeconds:0,phase:'SNAP',label:'snap',storageBucket:'b',storageObjectPath:'p2',gcsUri:'gs://b/p2',evidenceVersion:1},
    {index:3,timestampSeconds:4,offsetFromSnapSeconds:1,phase:'EARLY POST-SNAP',label:'post',storageBucket:'b',storageObjectPath:'p3',gcsUri:'gs://b/p3',evidenceVersion:1}
  ];
  const obs={observationId:`o-${id}`,snapId:id,gameId:'g1',ownerId:'owner1',source:'AI_FILM_TAGGER',
    evidenceVersion:1,analysisRunId:'RUN-1',phase:'SNAP',unit:'OFFENSE',observationType:'alignment',
    observedFact:'Two eligible receivers each side of ball',confidence:'HIGH',evidenceFrameIndices:[2],
    sourceAngle:'ALL-22 / SIDELINE',analyst:'test',createdAt:'2026-10-08T10:00:00Z'} as RawObservation;
  const tactical={analysisId:`a-${id}`,snapId:id,gameId:'g1',ownerId:'owner1',source:'AI_TACTICAL_ANALYST',
    evidenceVersion:1,analysisRunId:'RUN-1',analysisType:'RUN_SCHEME',primaryHypothesis:'Zone action',
    primaryConfidence:'MEDIUM',supportingObservationIds:[obs.observationId],schemeWin:false,executionWin:false,
    opponentError:false,breakdownType:'UNKNOWN',analyst:'test',qcStatus:'VALIDATED',createdAt:'2026-10-08T10:00:00Z'} as TacticalAnalysis;
  const qc={reviewId:`q-${id}`,snapId:id,gameId:'g1',ownerId:'owner1',evidenceVersion:1,
    analysisRunId:'RUN-1',source:'AI_QC_VALIDATOR',evidenceConflict:false,classificationConflict:false,
    cameraLimitation:false,assignmentAssumption:false,resultBias:false,confidenceInflation:false,
    concerns:[],recommendedAction:'VALIDATE',reviewer:'AI_QC_VALIDATOR',comment:'test',createdAt:'2026-10-08T10:00:00Z'} as QCReview;
  return {snap,obs,tactical,qc};
}
describe('VQC v7.3 multimodal evidence adjudication',()=>{
  it('accepts current visual observations, but only for coach review',()=>{
    const {snap,obs,tactical,qc}=fixture();const r=buildMultimodalReview(snap,[obs],[tactical],[qc]);
    assert.equal(r.status,'READY_FOR_COACH_REVIEW');assert.equal(r.supportedObservations,1);
    assert.equal(r.supportedAnalyses,1);assert.equal(r.frameTimeline.length,3);
  });
  it('blocks stale analysis run and stale frame version',()=>{
    const x=fixture();x.obs.analysisRunId='RUN-OLD';x.snap.extractedFrames![0].evidenceVersion=0;
    const r=buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]);
    assert.equal(r.status,'INSUFFICIENT_MEDIA');assert.equal(r.supportedObservations,0);assert.ok(r.rejectedFindings>=2);
  });
  it('rejects hallucinated indices and cross-snap evidence',()=>{
    const x=fixture();x.obs.evidenceFrameIndices=[99];x.obs.snapId='other';
    const r=buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]);
    assert.equal(r.supportedObservations,0);assert.equal(r.supportedAnalyses,0);
    assert.ok(r.findings[0].reasons.some(s=>s.includes('Cross-snap')));
  });
  it('rejects snap observations linked only to post-snap video',()=>{
    const x=fixture();x.obs.evidenceFrameIndices=[3];
    assert.equal(buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]).supportedObservations,0);
  });
  it('flags conflicting independent formation recount',()=>{
    const x=fixture();x.snap.formationGeometry={atSnapDistribution:'3X1'} as SnapMaster['formationGeometry'];
    x.snap.formationVerification={geometry:{atSnapDistribution:'2X2'}} as SnapMaster['formationVerification'];
    assert.equal(buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]).status,'CONTESTED');
  });
  it('never claims multimedia readiness when a temporal phase is absent',()=>{
    const x=fixture();x.snap.extractedFrames=x.snap.extractedFrames?.filter(f=>f.phase!=='EARLY POST-SNAP');
    assert.equal(buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]).status,'INSUFFICIENT_MEDIA');
  });

  it('blocks QC that recommends exclusion even when its conflict booleans are false',()=>{
    const x=fixture();x.qc.recommendedAction='EXCLUDE';
    assert.equal(buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]).status,'LIMITED');
  });
  it('does not elevate coach-only tactical notes into model evidence',()=>{
    const x=fixture();x.tactical.source='COACH_MANUAL';
    assert.equal(buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]).supportedAnalyses,0);
  });
  it('does not treat coach observations as independent current AI evidence',()=>{
    const x=fixture();x.obs.source='COACH_OBSERVATION';
    assert.equal(buildMultimodalReview(x.snap,[x.obs],[x.tactical],[x.qc]).supportedObservations,0);
  });
});
describe('VQC v7.3 evidence-scoped situational dossier',()=>{
  it('excludes unverified, other opponent and duplicate snaps',()=>{
    const a=fixture('a').snap; a.playType='PASS';a.formationFamily='TRIPS';
    const b={...a,snapId:'b',opponent:'Cowboys'} as SnapMaster;
    const c={...a,snapId:'c',auditVerified:false} as SnapMaster;
    const d=buildTacticalDossier([a,a,b,c],{opponent:'Eagles'});
    assert.equal(d.scoped,3); assert.equal(d.eligible,1);assert.equal(d.excluded,2);
  });
  it('uses only known-label denominators and avoids sparse tendency claims',()=>{
    const snaps=Array.from({length:5},(_,i)=>{
      const s=fixture(`f${i}`).snap;s.playType=i===4?'UNKNOWN':'RUN';return s;
    });
    const d=buildTacticalDossier(snaps,{opponent:'Eagles'});
    const play=d.dimensions.find(p=>p.dimension==='playType')!;
    assert.equal(play.knownDenominator,4);assert.equal(play.unknown,1);
    assert.equal(play.labels[0].rate,1);assert.equal(play.labels[0].status,'INSUFFICIENT_SAMPLE');
  });
  it('provides bounded uncertainty and refuses missing opponent scope',()=>{
    assert.deepEqual(wilson95(1,0),null);
    const ci=wilson95(3,10)!;assert.ok(ci[0]>0&&ci[0]<0.3);assert.ok(ci[1]>0.3&&ci[1]<1);
    assert.throws(()=>buildTacticalDossier([],{opponent:' '}));
  });
  it('derives descriptive patterns only from a sufficient audited sample',()=>{
    const snaps=Array.from({length:6},(_,i)=>{
      const s=fixture(`f${i}`).snap;s.playType=i%2?'RUN':'PASS';return s;
    });
    const d=buildTacticalDossier(snaps,{opponent:'Eagles'});
    assert.equal(d.dimensions[0].labels[0].status,'DESCRIPTIVE_PATTERN');
    assert.equal(d.situational[0].knownPlayTypes,6);
  });
});
