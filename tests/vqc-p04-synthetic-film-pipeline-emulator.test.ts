/**
 * P0.4: generated local MP4 -> REAL ffprobe/12 JPEGs/SHA-256 manifest
 * -> synthetic, test-only GCS metadata -> genuine Auth + API + Firestore
 * transactions for four *MOCKED* agents -> QC -> Scout report.
 *
 * Does NOT upload to GCS, call Vertex, infer football from pixels, or touch
 * real GOLD/HOLDOUT. The pretend gs:// URIs are never fetched.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import type {
  ExtractedFrameRecord,RawObservation,AnalysisRunRecord,TacticalAnalysis,
  QCReview,FormationGeometry,ClipRecord
} from '../server/types/football';
import {prepareFilm} from '../scripts/prepare-offline-film';

const RUN=process.env.VQC_RUN_P04_SYNTHETIC_PIPELINE==='1';
const PROJECT='demo-vqc-offline-runner';
const sha256=(file:string)=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function checkIsolation(){
  assert.equal(process.env.CI,'true');
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(process.env.GCP_PROJECT_ID,PROJECT);
  assert.equal(process.env.GOOGLE_CLOUD_PROJECT,PROJECT);
  assert.equal(process.env.VQC_ENVIRONMENT,undefined);
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(127\.0\.0\.1|localhost):\d{4,5}$/);
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST||'',/^(127\.0\.0\.1|localhost):\d{4,5}$/);
  for(const key of [
    'GOOGLE_APPLICATION_CREDENTIALS','GCP_SERVICE_ACCOUNT_KEY',
    'FIREBASE_TOKEN','VQC_VERTEX_PAID_ADMISSION','VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS'
  ])assert.ok(!process.env[key],key+' MUST be empty');
}
type Manifest={
  classificationStatus:string;sourceSha256:string;
  snaps:Array<{snapMomentSeconds:number;frames:Array<{
    timestampSeconds:number;requestedOffsetFromSnapSeconds:number;
    actualOffsetFromSnapSeconds:number;image:string;sha256:string;
  }>}>
};
const phase=(i:number):ExtractedFrameRecord['phase']=>
  i<3?'PRE-SNAP':i===3?'SNAP':i<7?'EARLY POST-SNAP':
  i<9?'CONCEPT DEVELOPMENT':i<11?'DECISION / THROW':'FINISH / AFTERMATH';

test('P0.4 isolated synthetic video -> 4 mocked agent stages -> audited Scout report',
  {skip:!RUN,timeout:180000},async()=>{
  checkIsolation(); // BEFORE importing or connecting any backend SDK
  const [
    {Firestore},{createApp},{FirestoreRepository},{AuditVerificationService},
    {initializeApp,deleteApp},{getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signOut}
  ]=await Promise.all([
    import('@google-cloud/firestore'),import('../server'),
    import('../server/db/firestoreRepository'),
    import('../server/services/auditVerificationService'),
    import('firebase/app'),import('firebase/auth')
  ]);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vqc-p04-synthetic-'));
  const admin=new Firestore({projectId:PROJECT,ignoreUndefinedProperties:true});
  const authPort=Number(process.env.FIREBASE_AUTH_EMULATOR_HOST!.split(':')[1]);
  const appA=initializeApp({projectId:PROJECT,apiKey:'emulator-only-synthetic',
    appId:'1:000000000:web:p04-owner'},'p04-owner');
  const appB=initializeApp({projectId:PROJECT,apiKey:'emulator-only-synthetic',
    appId:'1:000000000:web:p04-foreign'},'p04-foreign');
  const authA=getAuth(appA),authB=getAuth(appB);
  connectAuthEmulator(authA,'http://127.0.0.1:'+authPort,{disableWarnings:true});
  connectAuthEmulator(authB,'http://127.0.0.1:'+authPort,{disableWarnings:true});
  let httpServer:import('node:http').Server|undefined;
  try{
    // Actual local pixels, ffmpeg/ffprobe extraction, and cryptographic checks.
    const video=path.join(temp,'fictional-drone.mp4');
    execFileSync('ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i',
      'testsrc2=size=320x180:rate=10:duration=11','-c:v','mpeg4',video],
      {timeout:30000});
    const root=path.join(temp,'evidence');
    const manifest=JSON.parse(fs.readFileSync(prepareFilm(video,root,[3]),'utf8')) as Manifest;
    assert.equal(manifest.classificationStatus,'NOT_ANALYZED');
    assert.equal(manifest.sourceSha256,sha256(video));
    assert.equal(manifest.snaps.length,1);
    assert.equal(manifest.snaps[0].snapMomentSeconds,3);
    // 24 canonical offsets; clips shorter than the window clamp and deduplicate, but never below the original 12
    assert.ok(manifest.snaps[0].frames.length>=12&&manifest.snaps[0].frames.length<=24,'physical JPEG frames required: '+manifest.snaps[0].frames.length);
    for(const frame of manifest.snaps[0].frames){
      const filename=path.resolve(root,frame.image);
      assert.ok(filename.startsWith(root+path.sep),'no frame path traversal');
      assert.ok(fs.statSync(filename).size>0,'real JPEG exists');
      assert.equal(sha256(filename),frame.sha256,'real frame hash matches manifest');
    }

    const first=await createUserWithEmailAndPassword(
      authA,'vqc-p04-a@example.com','P04SyntheticOnly!42');
    const second=await createUserWithEmailAndPassword(
      authB,'vqc-p04-b@example.com','P04SyntheticOnly!43');
    const owner=first.user.uid,other=second.user.uid;
    const [tokenA,tokenB]=await Promise.all([first.user.getIdToken(),second.user.getIdToken()]);
    httpServer=(await createApp()).listen(0,'127.0.0.1');
    await new Promise<void>(resolve=>httpServer!.once('listening',resolve));
    const address=httpServer.address() as import('node:net').AddressInfo;
    const host='http://127.0.0.1:'+address.port;
    const request=(endpoint:string,token:string,method='GET',body?:unknown)=>
      fetch(host+'/api'+endpoint,{
        method,headers:{Authorization:'Bearer '+token,
          ...(body!==undefined?{'Content-Type':'application/json'}:{})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})
      });
    const gameId='P04-FICTIONAL-GAME',clipId='P04-FICTIONAL-CLIP';
    const response=await request('/games',tokenA,'POST',{
      gameId,opponent:'P04 Fictional Defense',date:'2026-10-29',
      season:'2026',targetUnit:'DEFENSE'
    });
    assert.equal(response.status,201,'real authenticated API creates owner game');
    assert.equal((await request('/games/'+gameId,tokenB)).status,404);

    // This is a mock of post-GCS metadata only: no real GCS upload occurs.
    const fakeBucket='demo-vqc-p04-no-gcs';
    const fakePrefix='vqc-film/users/'+owner+'/games/'+gameId+'/snaps/SNAP-'+clipId;
    const clip:ClipRecord={
      clipId,gameId,ownerId:owner,filename:'fictional-drone.mp4',
      originalFilename:'fictional-drone.mp4',mimeType:'video/mp4',
      sizeBytes:fs.statSync(video).size,storageBucket:fakeBucket,
      storageObjectPath:fakePrefix+'/source.mp4',
      gcsUri:'gs://'+fakeBucket+'/'+fakePrefix+'/source.mp4',
      uploadStatus:'UPLOADED',analysisStatus:'UPLOADED',
      createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()
    };
    await admin.collection('clips').doc(clipId).create(clip);
    const {snap,created}=await FirestoreRepository.ensureInitialSnapForClip({
      ownerId:owner,clip,opponent:'P04 Fictional Defense',targetUnit:'DEFENSE'
    });
    assert.equal(created,true);
    const retry=await FirestoreRepository.ensureInitialSnapForClip({
      ownerId:owner,clip,opponent:'P04 Fictional Defense',targetUnit:'DEFENSE'
    });
    assert.equal(retry.created,false,'upload finalization must not duplicate snap');
    const snapId=snap.snapId;
    assert.equal(snap.currentAnalysisRunId,null);
    assert.equal((await request('/snaps/'+snapId+'/audit-state',tokenA)).status,200);
    assert.equal((await request('/snaps/'+snapId,tokenB)).status,404);

    const frames:ExtractedFrameRecord[]=manifest.snaps[0].frames.map((f,i)=>({
      index:i,offsetFromSnapSeconds:f.actualOffsetFromSnapSeconds,
      requestedRelativeOffset:f.requestedOffsetFromSnapSeconds,
      timestampSeconds:f.timestampSeconds,label:'P04 TEST ONLY '+i,
      phaseLabel:'SYNTHETIC',phase:phase(i),evidenceVersion:1,
      storageBucket:fakeBucket,storageObjectPath:fakePrefix+'/frame_'+i+'.jpg',
      gcsUri:'gs://'+fakeBucket+'/'+fakePrefix+'/frame_'+i+'.jpg'
    }));
    await FirestoreRepository.updateSnap(owner,snapId,{
      mediaProcessingStatus:'MEDIA_READY',frameExtractionStatus:'COMPLETED',
      extractedFrames:frames,extractedFrameTimestamps:frames.map(f=>f.timestampSeconds),
      snapClipGcsUri:clip.gcsUri,segmentationStatus:'COACH_CONFIRMED',
      snapMomentSource:'COACH'
    },undefined,'AI_PIPELINE');
    const state=async()=> {
      const res=await request('/snaps/'+snapId+'/audit-state',tokenA);
      assert.equal(res.status,200);
      return res.json() as Promise<{
        firstMissingStage:string;mediaComplete:boolean;filmTaggerComplete:boolean;
        tacticalAnalystComplete:boolean;qcValidatorComplete:boolean;
        isEvidenceVerifiedAudited:boolean;
      }>;
    };
    assert.equal((await state()).firstMissingStage,'FILM_TAGGER');
    const RUN_ID='RUN-P04-TEST-MOCKED';
    const makeRun=(agentName:AnalysisRunRecord['agentName']):AnalysisRunRecord=>({
      runId:RUN_ID+'_'+agentName,ownerId:owner,gameId,snapId,
      evidenceVersion:1,analysisRunId:RUN_ID,agentName,
      modelName:'MOCKED_NO_VERTEX_CALL',promptVersion:'P04_TEST_ONLY',
      schemaVersion:'SYNTHETIC',executedAt:'2026-10-29T00:00:00Z',latencyMs:0
    });
    const geometry:FormationGeometry={
      classificationMoment:'AT_SNAP',atSnapDistribution:'2X2',
      eligibleLeft:2,eligibleRight:2,backfieldEligibleCount:1,
      attachedEligibleLeft:0,attachedEligibleRight:0,
      detachedEligibleLeft:2,detachedEligibleRight:2,emptyBackfield:false,
      tripsSide:'NONE',bunchSide:'NONE',stackSide:'NONE',nubSide:'NONE',
      presentation:'NORMAL',evidenceFrameIndices:[3],
      confidence:'UNKNOWN',notes:['Mocked fixture: NOT inferred from actual pixels']
    };
    const obs:RawObservation={
      observationId:'OBS-P04-MOCK',ownerId:owner,gameId,snapId,
      evidenceVersion:1,analysisRunId:RUN_ID,source:'AI_FILM_TAGGER',
      phase:'SNAP',unit:'OFFENSE',observationType:'SIMULATED',
      observedFact:'Deterministic mock output, not real football detection',
      evidenceFrameIndices:[3],confidence:'UNKNOWN',sourceAngle:'DRONE',
      analyst:'P04_MOCK_ONLY',createdAt:'2026-10-29T00:00:00Z'
    };
    const tagLease=await AuditVerificationService.acquireSnapLock(
      owner,snapId,'FILM_TAGGER','P04-MOCK-FILM');
    assert.ok(tagLease);
    try{
      await FirestoreRepository.updateSnap(owner,snapId,{
        currentAnalysisRunId:RUN_ID,aiAnalysisStatus:'AI_PROCESSING',
        qcStatus:'TAGGED',formationFamily:'DOUBLES / 2x2',
        formationGeometry:geometry,formationVerification:{
          status:'VERIFIED',agreesWithFilmTagger:true,
          correctedFormationFamily:'DOUBLES / 2x2',correctedFormation:'DOUBLES / 2x2',
          geometry,issues:['Synthetic test classification, not real evidence'],
          explanation:'MOCKED: no Vertex request',modelName:'MOCKED_NO_VERTEX_CALL',
          promptVersion:'P04_TEST_ONLY',schemaVersion:'SYNTHETIC',
          evidenceVersion:1,analysisRunId:RUN_ID,verifiedAt:'2026-10-29T00:00:00Z'
        }
      },undefined,'AI_PIPELINE',tagLease!,{
        stage:'FILM_TAGGER',analysisRunId:RUN_ID,observations:[obs],
        analysisRuns:[makeRun('FILM_TAGGER'),makeRun('FORMATION_VERIFIER')]
      });
    }finally{
      assert.equal(await AuditVerificationService.releaseSnapLock(owner,snapId,tagLease!),true);
    }
    assert.equal((await state()).firstMissingStage,'TACTICAL_ANALYST');

    const tac:TacticalAnalysis={
      analysisId:'TAC-P04-MOCK',ownerId:owner,gameId,snapId,
      evidenceVersion:1,analysisRunId:RUN_ID,source:'AI_TACTICAL_ANALYST',
      analysisType:'DEFENSE_STRUCTURE',primaryHypothesis:'TEST_ONLY',
      primaryConfidence:'UNKNOWN',supportingObservationIds:[obs.observationId],
      schemeWin:false,executionWin:false,opponentError:false,
      breakdownType:'UNKNOWN',analyst:'P04_MOCK_ONLY',qcStatus:'REVIEW',
      createdAt:'2026-10-29T00:00:00Z'
    };
    const tacLease=await AuditVerificationService.acquireSnapLock(
      owner,snapId,'TACTICAL_ANALYST','P04-MOCK-TACTICAL');
    assert.ok(tacLease);
    try{
      await FirestoreRepository.updateSnap(owner,snapId,{
        currentAnalysisRunId:RUN_ID,qcStatus:'TACTICAL_ANALYSIS_COMPLETE'
      },undefined,'AI_PIPELINE',tacLease!,{
        stage:'TACTICAL_ANALYST',analysisRunId:RUN_ID,
        tacticalAnalysis:tac,analysisRuns:[makeRun('TACTICAL_ANALYST')]
      });
    }finally{
      assert.equal(await AuditVerificationService.releaseSnapLock(owner,snapId,tacLease!),true);
    }
    assert.equal((await state()).firstMissingStage,'QC_VALIDATOR');
    const qc:QCReview={
      reviewId:'QC-P04-MOCK',ownerId:owner,gameId,snapId,
      evidenceVersion:1,analysisRunId:RUN_ID,source:'AI_QC_VALIDATOR',
      upstreamAnalysisId:tac.analysisId,
      evidenceConflict:false,classificationConflict:false,cameraLimitation:false,
      assignmentAssumption:false,resultBias:false,confidenceInflation:false,
      concerns:['Simulated provider response; no accuracy claim'],
      recommendedAction:'VALIDATE',reviewer:'P04_MOCK_ONLY',
      comment:'Tests transaction and report gating, not football truth',
      createdAt:'2026-10-29T00:00:00Z'
    };
    const qcLease=await AuditVerificationService.acquireSnapLock(
      owner,snapId,'QC_VALIDATOR','P04-MOCK-QC');
    assert.ok(qcLease);
    try{
      await FirestoreRepository.updateSnap(owner,snapId,{
        currentAnalysisRunId:RUN_ID,qcStatus:'VALIDATED',aiAnalysisStatus:'AI_READY',
        auditVerified:true,auditCompletionSource:'AI_PIPELINE_AUDITED',
        firstMissingStage:'COMPLETE',useInAnalytics:'YES',
        analyticsWeight:1,playType:'RUN',formationFamily:'DOUBLES / 2x2'
      },undefined,'AI_PIPELINE',qcLease!,{
        stage:'QC_VALIDATOR',analysisRunId:RUN_ID,
        qcReview:qc,analysisRuns:[makeRun('QC_VALIDATOR')]
      });
    }finally{
      assert.equal(await AuditVerificationService.releaseSnapLock(owner,snapId,qcLease!),true);
    }
    assert.equal((await state()).firstMissingStage,'COMPLETE');
    assert.equal((await state()).isEvidenceVerifiedAudited,true);
    for(const collection of ['observations','tacticalAnalyses','qcReviews']){
      const count=(await admin.collection(collection).where('snapId','==',snapId).get()).size;
      assert.equal(count,1,collection+' has exact one persisted child artifact');
    }
    assert.equal((await admin.collection('analysisRuns')
      .where('snapId','==',snapId).get()).size,4);

    const briefRes=await request('/agents/advance-scout/brief',tokenA);
    assert.equal(briefRes.status,200);
    const brief=await briefRes.json();
    assert.equal(brief.eligibleSnaps,1,'audited mock snap is counted');
    assert.equal(brief.patterns[0].n,1);
    assert.equal(brief.patterns[0].isRepeatable,false,
      'one snap must not become a strong tendency');
    const foreignBrief=await request('/agents/advance-scout/brief',tokenB);
    assert.equal(foreignBrief.status,200);
    assert.equal((await foreignBrief.json()).eligibleSnaps,0);
    const summaryRes=await request('/games/'+gameId+'/audit-status',tokenA);
    assert.equal(summaryRes.status,200);
    const summary=await summaryRes.json();
    assert.equal(summary.summary.auditedSnaps,1);
    assert.equal(summary.summary.fullyVerified,true);
    assert.equal((await admin.collection('aiUsageEvents').get()).size,0);
    assert.equal((await admin.collection('vertexBudgetReservations').get()).size,0);

    // A coach changes T=0: old artifacts remain immutable but are NEVER
    // allowed to count for this new evidence version or in scout statistics.
    await FirestoreRepository.updateSnap(owner,snapId,{
      snapMomentSeconds:4
    },'Coach corrected T=0','Coach Staff');
    const invalidated=await state();
    assert.equal(invalidated.firstMissingStage,'MEDIA');
    assert.equal(invalidated.isEvidenceVerifiedAudited,false);
    const revised=await request('/agents/advance-scout/brief',tokenA);
    assert.equal(revised.status,200);
    assert.equal((await revised.json()).eligibleSnaps,0,
      'stale film/tactical/QC artifacts must not leak into scout');
    assert.equal((await request('/snaps/'+snapId+'/audit-state',tokenB)).status,404);
    assert.equal((await admin.collection('analysisRuns').where('snapId','==',snapId).get()).size,4,
      'old records stay for audit, but lose eligibility');
  }finally{
    if(httpServer)await new Promise<void>(resolve=>httpServer!.close(()=>resolve()));
    await Promise.allSettled([signOut(authA),signOut(authB)]);
    await Promise.allSettled([deleteApp(appA),deleteApp(appB),admin.terminate()]);
    fs.rmSync(temp,{recursive:true,force:true});
  }
});
