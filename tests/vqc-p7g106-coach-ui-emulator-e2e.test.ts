/**
 * P7-G10.6: REAL browser -> Firebase Auth Emulator -> authenticated Express API
 * -> Firestore Emulator transaction -> GET/UI round trip. Synthetic data only.
 * CI-specific, loopback-only, gated; no live project, cloud credentials or media.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type {AddressInfo} from 'node:net';
import {FORMATION_DATASET_GATE_CONTRACT} from '../server/football/formationDatasetGateP7G106Audit';

const RUN=process.env.VQC_RUN_P7G106_EMULATOR_E2E==='1';
const PROJECT='demo-vqc-offline-runner';

const localHost=(s:string,key:string)=>{
 const match=/^(127\.0\.0\.1|localhost):(\d{4,5})$/.exec(s);
 assert.ok(match,key+' must be a loopback host with explicit port');
 return {host:match![1],port:Number(match![2])};
};
function assertEmulatorOnly():void {
 assert.equal(process.env.CI,'true');
 assert.equal(process.env.GCP_PROJECT_ID,PROJECT);
 assert.equal(process.env.GOOGLE_CLOUD_PROJECT,PROJECT);
 assert.equal(process.env.VQC_ENVIRONMENT,undefined);
 assert.equal(process.env.VQC_P7G104_DEVELOPMENT_WRITES,'true');
 assert.ok(!process.env.GOOGLE_APPLICATION_CREDENTIALS);
 assert.ok(!process.env.GCP_SERVICE_ACCOUNT_KEY);
 assert.ok(!process.env.FIREBASE_TOKEN);
 assert.ok(process.env.E2E_BROWSER_EXECUTABLE);
 localHost(process.env.FIRESTORE_EMULATOR_HOST||'','FIRESTORE_EMULATOR_HOST');
 localHost(process.env.FIREBASE_AUTH_EMULATOR_HOST||'','FIREBASE_AUTH_EMULATOR_HOST');
}
test('P7-G10.6: browser coach review and real isolated Firestore append-only API',
 {skip:!RUN,timeout:120000},async()=>{
  assertEmulatorOnly();
  // Fail closed: do not import any live SDK, server, Vite or Playwright
  // modules unless the explicit emulator-only test guard already passed.
  // Normal npm test must neither start a server nor retain watcher handles.
  const [
    {chromium}, {createServer:createViteServer}, {initializeApp,deleteApp},
    {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signOut},
    {doc,getDoc,setDoc,getFirestore,connectFirestoreEmulator,terminate},
    {Firestore}, {createApp}, {P7G106_SNAP_ID,syntheticSnap},
    {AuditVerificationService},{FirestoreRepository}
  ]=await Promise.all([
    import('playwright-core'),import('vite'),import('firebase/app'),
    import('firebase/auth'),import('firebase/firestore'),
    import('@google-cloud/firestore'),import('../server'),
    import('../tools/p7g106/fixture'),
    import('../server/services/auditVerificationService'),
    import('../server/db/firestoreRepository')
  ]);
  const fsHost=localHost(process.env.FIRESTORE_EMULATOR_HOST!,'FIRESTORE_EMULATOR_HOST');
  const authHost=localHost(process.env.FIREBASE_AUTH_EMULATOR_HOST!,'FIREBASE_AUTH_EMULATOR_HOST');
  const admin=new Firestore({projectId:PROJECT,ignoreUndefinedProperties:true});
  const authApp=initializeApp({
   projectId:PROJECT,apiKey:'synthetic-emulator-only',
   appId:'1:000000000:web:p7g106-node'
  },'p7g106-node');
  const nodeAuth=getAuth(authApp);
  connectAuthEmulator(nodeAuth,'http://'+authHost.host+':'+authHost.port,{disableWarnings:true});
  let apiServer:import('node:http').Server|undefined;
  let vite:Awaited<ReturnType<typeof createViteServer>>|undefined;
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
  const originalFlag=process.env.VQC_P7G104_DEVELOPMENT_WRITES;
  try{
    const a=await createUserWithEmailAndPassword(
      nodeAuth,'vqc-p7g106-owner@example.com','SyntheticP7G106!42');
    const owner=a.user.uid;
    // Need the real B token; use distinct Firebase app to avoid replacing A's credentials.
    const bApp=initializeApp({
      projectId:PROJECT,apiKey:'synthetic-emulator-only',
      appId:'1:000000000:web:p7g106-foreign'
    },'p7g106-foreign');
    const bAuth=getAuth(bApp);
    connectAuthEmulator(bAuth,'http://'+authHost.host+':'+authHost.port,{disableWarnings:true});
    try {
      const b=await createUserWithEmailAndPassword(
       bAuth,'vqc-p7g106-foreign@example.com','SyntheticP7G106B!42');
      const foreignToken=await b.user.getIdToken();
      const snapshot={...syntheticSnap,ownerId:owner};
      const snapDoc=admin.collection('snaps').doc(P7G106_SNAP_ID);
      await snapDoc.set(snapshot);
      // Independently admitted by the emulator's privileged Admin SDK;
      // never seeded by UI, owner token or a production endpoint.
      const datasetDoc=admin.collection('formationDatasetAttestations').doc(P7G106_SNAP_ID);
      const trustedDataset={
        contract:FORMATION_DATASET_GATE_CONTRACT,
        source:'TRUSTED_OFFLINE_ASSIGNMENT',
        partition:'DEVELOPMENT',status:'APPROVED',
        ownerId:owner,gameId:snapshot.gameId,snapId:P7G106_SNAP_ID,
        evidenceVersion:1,analysisRunId:syntheticSnap.currentAnalysisRunId!,
        approvedCoachUid:owner,approvedAt:'2026-10-25T00:00:00.000Z'
      };
      await datasetDoc.create(trustedDataset);
      const before=(await snapDoc.get()).data();
      assert.equal(before?.qcStatus,'CONTESTED');
      assert.equal(before?.analyticsWeight,0);
      // P7-G10.21: real emulator transactions, two competing workers and
      // a stale worker that tries to release/commit after lease succession.
      const leaseA=await AuditVerificationService.acquireSnapLock(
        owner,P7G106_SNAP_ID,'MEDIA','SYNTHETIC-WORKER-A');
      assert.ok(leaseA);
      assert.equal(await AuditVerificationService.acquireSnapLock(
        owner,P7G106_SNAP_ID,'MEDIA','SYNTHETIC-WORKER-B'),null);
      assert.equal(await AuditVerificationService.acquireSnapLock(
        owner,P7G106_SNAP_ID,'MEDIA','SYNTHETIC-WORKER-A'),null,
        'same worker display name cannot renew without its token');
      const renewed=await AuditVerificationService.acquireSnapLock(
        owner,P7G106_SNAP_ID,'FILM_TAGGER','SYNTHETIC-WORKER-A',leaseA!);
      assert.deepEqual(renewed,leaseA);
      assert.equal(await AuditVerificationService.releaseSnapLock(
        'SYNTHETIC-OTHER-OWNER',P7G106_SNAP_ID,leaseA!),false);
      assert.equal(await AuditVerificationService.releaseSnapLock(
        owner,P7G106_SNAP_ID,{...leaseA!,leaseToken:'f'.repeat(32)}),false);
      assert.equal(await AuditVerificationService.releaseSnapLock(
        owner,P7G106_SNAP_ID,leaseA!),true);
      const leaseB=await AuditVerificationService.acquireSnapLock(
        owner,P7G106_SNAP_ID,'MEDIA','SYNTHETIC-WORKER-B');
      assert.ok(leaseB);
      assert.equal(leaseB!.fenceEpoch,leaseA!.fenceEpoch+1);
      assert.notEqual(leaseB!.leaseToken,leaseA!.leaseToken);
      assert.equal(await AuditVerificationService.releaseSnapLock(
        owner,P7G106_SNAP_ID,leaseA!),false);
      await assert.rejects(
        FirestoreRepository.updateSnap(owner,P7G106_SNAP_ID,
          {auditVerified:false},undefined,'AI_PIPELINE',leaseA!),
        /VQC_SNAP_LEASE_LOST/);
      assert.equal((await snapDoc.get()).data()?.processingLock?.leaseToken,
        leaseB!.leaseToken);
      assert.equal(await AuditVerificationService.releaseSnapLock(
        owner,P7G106_SNAP_ID,leaseB!),true);
      assert.equal((await snapDoc.get()).data()?.processingLeaseEpoch,2);
      // P7-G10.23: true multi-document atomicity, offline emulated.
      const stageSnap='P7G1023-ATOMIC-DEMO',stageGame='P7G1023-GAME';
      const stageRun='RUN-P7G1023-STAGE',stageRef=admin.collection('snaps').doc(stageSnap);
      await stageRef.create({...snapshot,snapId:stageSnap,gameId:stageGame,
        processingLock:null,processingLeaseEpoch:0,
        evidenceVersion:1,currentAnalysisRunId:null,
        aiAnalysisStatus:'AI_PENDING',auditVerified:false});
      const stageLease=await AuditVerificationService.acquireSnapLock(
        owner,stageSnap,'FILM_TAGGER','P7G1023-TEST-WORKER');
      assert.ok(stageLease);
      const mkRun=(agentName:'FILM_TAGGER'|'FORMATION_VERIFIER')=>({
        runId:stageRun+'_'+agentName,ownerId:owner,snapId:stageSnap,
        gameId:stageGame,evidenceVersion:1,analysisRunId:stageRun,
        agentName,modelName:'SYNTHETIC-NO-VERTEX',
        promptVersion:'SYNTHETIC',schemaVersion:'SYNTHETIC',
        executedAt:'2026-10-26T00:00:00Z',latencyMs:0
      });
      const obs={
        observationId:'OBS-P7G1023-INITIAL',ownerId:owner,
        snapId:stageSnap,gameId:stageGame,evidenceVersion:1,
        analysisRunId:stageRun,source:'AI_FILM_TAGGER' as const,
        phase:'PRE-SNAP' as const,unit:'OFFENSE' as const,
        observationType:'SYNTHETIC',observedFact:'NO REAL PLAYER',
        confidence:'UNKNOWN' as const,sourceAngle:'UNKNOWN' as const,
        analyst:'SYNTHETIC',createdAt:'2026-10-26T00:00:00Z'
      };
      const bundle={stage:'FILM_TAGGER' as const,analysisRunId:stageRun,
        observations:[obs],analysisRuns:[mkRun('FILM_TAGGER'),mkRun('FORMATION_VERIFIER')]};
      await FirestoreRepository.updateSnap(owner,stageSnap,{
        currentAnalysisRunId:stageRun,aiAnalysisStatus:'AI_PROCESSING'
      },undefined,'AI_PIPELINE',stageLease!,bundle);
      assert.equal((await stageRef.get()).data()?.currentAnalysisRunId,stageRun);
      assert.equal((await admin.collection('observations').doc(obs.observationId).get()).exists,true);
      assert.equal((await admin.collection('analysisRuns')
        .doc(stageRun+'_FORMATION_VERIFIER').get()).exists,true);
      // Already-created analysisRuns ID: reject both the new child and snap change.
      const duplicateObs='OBS-P7G1023-DUPLICATE-ROLLBACK';
      await assert.rejects(FirestoreRepository.updateSnap(owner,stageSnap,{
        auditVerified:true,currentAnalysisRunId:stageRun
      },undefined,'AI_PIPELINE',stageLease!,{
        ...bundle,observations:[{...obs,observationId:duplicateObs}]
      }));
      assert.equal((await stageRef.get()).data()?.auditVerified,false);
      assert.equal((await admin.collection('observations').doc(duplicateObs).get()).exists,false);
      assert.equal(await AuditVerificationService.releaseSnapLock(
        owner,stageSnap,stageLease!),true);
      const successor=await AuditVerificationService.acquireSnapLock(
        owner,stageSnap,'FILM_TAGGER','P7G1023-SUCCESSOR');
      assert.ok(successor);
      const staleObs='OBS-P7G1023-STALE-ROLLBACK';
      await assert.rejects(FirestoreRepository.updateSnap(owner,stageSnap,{
        auditVerified:true,currentAnalysisRunId:stageRun
      },undefined,'AI_PIPELINE',stageLease!,{
        ...bundle,observations:[{...obs,observationId:staleObs}],
        analysisRuns:[{...mkRun('FILM_TAGGER'),runId:'RUN-P7G1023-STALE-1'},
          {...mkRun('FORMATION_VERIFIER'),runId:'RUN-P7G1023-STALE-2'}]
      }),/VQC_SNAP_LEASE_LOST/);
      assert.equal((await admin.collection('observations').doc(staleObs).get()).exists,false);
      assert.equal((await stageRef.get()).data()?.auditVerified,false);
      assert.equal(await AuditVerificationService.releaseSnapLock(
        owner,stageSnap,successor!),true);

      // P7-G10.24: same-transaction coach history. Every fixture is
      // synthetic and scoped to the isolated Auth/Firestore emulator.
      const revisionSnap='P7G1024-COACH-ATOMIC';
      const revisionRef=admin.collection('snaps').doc(revisionSnap);
      await revisionRef.create({...snapshot,snapId:revisionSnap,
        gameId:'P7G1024-GAME',processingLock:null,processingLeaseEpoch:0});
      const nextCoverage=snapshot.coverage==='COVER 1'?'COVER 2':'COVER 1';
      const nextFront=snapshot.front==='ODD'?'EVEN':'ODD';
      const revisionsForSnap=()=>admin.collection('revisions')
        .where('snapId','==',revisionSnap).get();
      await FirestoreRepository.updateSnap(owner,revisionSnap,{
        coverage:nextCoverage,front:nextFront
      },'Synthetic coach correction','Coach Staff');
      const revisionRows=await revisionsForSnap();
      assert.equal(revisionRows.size,2);
      assert.deepEqual(revisionRows.docs.map(d=>d.data().fieldName).sort(),
        ['coverage','front']);
      assert.equal((await revisionRef.get()).data()?.coverage,nextCoverage);
      assert.equal((await revisionRef.get()).data()?.front,nextFront);
      for(const row of revisionRows.docs){
        assert.equal(row.data().reason,'Synthetic coach correction');
        assert.equal(row.data().ownerId,owner);
        assert.equal(row.data().gameId,'P7G1024-GAME');
        assert.equal(row.data().snapId,revisionSnap);
      }
      // A no-op correction cannot produce a misleading extra history row.
      await FirestoreRepository.updateSnap(owner,revisionSnap,{
        coverage:nextCoverage
      },'No-op correction','Coach Staff');
      assert.equal((await revisionsForSnap()).size,2);
      // Lost-lease CAS rollback: the old implementation had already written
      // the correction history by the time it noticed this stale fence.
      await assert.rejects(FirestoreRepository.updateSnap(owner,revisionSnap,{
        coverage:snapshot.coverage
      },'Attempt after lost lease','Coach Staff',stageLease!),
      /VQC_SNAP_LEASE_LOST/);
      assert.equal((await revisionsForSnap()).size,2);
      assert.equal((await revisionRef.get()).data()?.coverage,nextCoverage);
      // Reject writes under a different tenant, with no history publication.
      assert.equal(await FirestoreRepository.updateSnap(
        'P7G1024-FOREIGN-OWNER',revisionSnap,
        {front:snapshot.front},'Foreign synthetic revision','Coach Staff'),null);
      assert.equal((await revisionsForSnap()).size,2);

      apiServer=(await createApp()).listen(0,'127.0.0.1');
      await new Promise<void>(resolve=>apiServer!.once('listening',resolve));
      const port=(apiServer.address() as AddressInfo).port;
      const apiOrigin='http://127.0.0.1:'+port;
      vite=await createViteServer({
       root:process.cwd(),
       server:{
        host:'127.0.0.1',port:4186,strictPort:true,
        proxy:{'/api':{target:apiOrigin,changeOrigin:true}}
       },
       clearScreen:false
      });
      await vite.listen();
      browser=await chromium.launch({
       executablePath:process.env.E2E_BROWSER_EXECUTABLE,headless:true
      });
      const page=await browser.newPage();
      const jsErrors:string[]=[];
      page.on('pageerror',err=>jsErrors.push(err.message));
      page.on('request',request=>{
        const url=new URL(request.url());
        if(!['127.0.0.1','localhost'].includes(url.hostname))
          jsErrors.push('Unexpected non-local browser network: '+url.hostname);
      });
      const res=await page.goto('http://127.0.0.1:4186/tools/p7g106/index.html');
      assert.equal(res?.status(),200);
      const panel=page.getByRole('region',{name:'Ontologia tática detalhada P7-G10.4'});
      await panel.waitFor({state:'visible',timeout:30000});
      await page.getByLabel('Direção ofensiva').selectOption('TOP_TO_BOTTOM');
      await page.getByLabel('Frame da formação').selectOption('1');
      for(const side of ['Esquerda ofensiva','Direita ofensiva']){
        await page.getByLabel(side+' — Ameaças na distribuição').selectOption('2');
        await page.getByLabel(side+' — TE attached').selectOption('1');
        await page.getByLabel(side+' — Wing / H').selectOption('0');
        await page.getByLabel(side+' — Detached / WR').selectOption('1');
        await panel.getByRole('group',{name:side}).getByRole('checkbox').check();
      }
      await panel.locator('label:has-text("Elegíveis no backfield") select').selectOption('1');
      await panel.getByRole('combobox',{name:'Backfield',exact:true}).selectOption('SHOTGUN');
      await panel.getByRole('textbox',{name:'Descrição estrutural observada'})
       .fill('P7-G10.6 estrutura sintética Double Tight 2x2');
      await panel.locator('input[list="vqc-p7g10-formation-terms"]').fill('Double Tight');
      await panel.getByRole('checkbox',{name:/Revisei ambos os lados/}).check();
      await panel.getByRole('button',{name:'Registrar anotação detalhada'}).click();
      await panel.getByRole('status').getByText(/Anotação detalhada registrada/).waitFor();
      const docs=await admin.collection('formationOntologyDevelopmentAnnotations')
       .where('ownerId','==',owner).where('snapId','==',P7G106_SNAP_ID).get();
      assert.equal(docs.size,1);
      const record=docs.docs[0].data();
      assert.equal(record.data.partition,'DEVELOPMENT');
      assert.equal(record.data.reviewState,'COACH_REVIEWED');
      assert.equal(record.data.atSnap.eligibleLeft,2);
      assert.equal(record.data.atSnap.eligibleRight,2);
      assert.equal(record.data.naming.proposedPlaybookName,'Double Tight');
      // Real HTTP ID token auth: a separate owner cannot even read this snap.
      const unauthorized=await fetch(apiOrigin+'/api/snaps/'+P7G106_SNAP_ID+
       '/formation-ontology-annotations');
      assert.equal(unauthorized.status,401);
      const foreignList=await fetch(apiOrigin+'/api/snaps/'+P7G106_SNAP_ID+
       '/formation-ontology-annotations',{headers:{Authorization:'Bearer '+foreignToken}});
      assert.equal(foreignList.status,404);
      const foreignWrite=await fetch(apiOrigin+'/api/snaps/'+P7G106_SNAP_ID+
       '/formation-ontology-annotations',{
        method:'POST',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+foreignToken},
        body:JSON.stringify({
         expectedSnapMomentSeconds:2.5,annotation:record.data
        })
      });
      assert.equal(foreignWrite.status,404);
      // Actual security rules: direct owner client writes to server-only collection are forbidden.
      const sdk=getFirestore(bApp);
      connectFirestoreEmulator(sdk,fsHost.host,fsHost.port);
      await assert.rejects(getDoc(doc(sdk,'formationOntologyDevelopmentAnnotations',docs.docs[0].id)),
       (err:unknown)=>(err as {code?:string}).code==='permission-denied');
      await assert.rejects(setDoc(doc(sdk,'formationOntologyDevelopmentAnnotations','forged'),{
       ownerId:owner
      }), (err:unknown)=>(err as {code?:string}).code==='permission-denied');
      // Both the authorized snap owner and a foreign user are denied direct
      // client access to the server-administered partition/reviewer registry.
      const ownerDb=getFirestore(authApp);
      connectFirestoreEmulator(ownerDb,fsHost.host,fsHost.port);
      for(const clientDb of [ownerDb,sdk]){
        await assert.rejects(
          getDoc(doc(clientDb,'formationDatasetAttestations',P7G106_SNAP_ID)),
          (err:unknown)=>(err as {code?:string}).code==='permission-denied');
        await assert.rejects(
          setDoc(doc(clientDb,'formationDatasetAttestations',P7G106_SNAP_ID),{
            partition:'DEVELOPMENT',status:'APPROVED',ownerId:owner
          }),
          (err:unknown)=>(err as {code?:string}).code==='permission-denied');
      }
      await terminate(ownerDb);

      await page.reload({waitUntil:'domcontentloaded'});
      await panel.getByText('P7-G10.6 estrutura sintética Double Tight 2x2').waitFor();
      // A valid coach token and payload may never override trusted HOLDOUT.
      const ownerToken=await a.user.getIdToken();

      // P0.3: complete synthetic coach setup: Auth -> Game -> manual Snap
      // -> audit state -> Scout brief. No GCS write, Vertex or fake QC data.
      const demoGameId='P03-COACH-GAME';
      const demoSnapId='P03-UNANALYZED-SNAP';
      const postJson=(url:string,body:unknown,token=ownerToken)=>fetch(apiOrigin+url,{
        method:'POST',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(body)
      });
      const getWithToken=(url:string,token=ownerToken)=>fetch(apiOrigin+url,{
        headers:{Authorization:'Bearer '+token}
      });
      const gameResponse=await postJson('/api/games',{
        gameId:demoGameId,opponent:'Synthetic Opponent P03',
        date:'2026-10-29',season:'2026',targetUnit:'DEFENSE'
      });
      assert.equal(gameResponse.status,201,'coach creates a real scoped game');
      const demoGame=await gameResponse.json();
      assert.equal(demoGame.ownerId,owner);
      assert.equal((await getWithToken('/api/games/'+demoGameId,foreignToken)).status,404);
      const orphan=await postJson('/api/snaps',{
        snapId:'P03-ORPHAN-SNAP',gameId:'P03-NO-SUCH-GAME'
      });
      assert.equal(orphan.status,404,'no SnapMaster may be created without an owned game');
      assert.equal((await orphan.json()).errorCode,'SNAP_GAME_NOT_FOUND');
      assert.equal((await admin.collection('snaps').doc('P03-ORPHAN-SNAP').get()).exists,false);
      const clipValidation=async(payload:Record<string,unknown>,token=ownerToken)=>
        postJson('/api/clips/initiate-resumable-upload',{
          gameId:demoGameId,originalFilename:'synthetic.mp4',mimeType:'video/mp4',
          sizeBytes:1024,...payload
        },token);
      for(const invalid of [
        {mimeType:'text/plain'},{originalFilename:'synthetic.exe'},
        {originalFilename:'synthetic.mov',mimeType:'video/mp4'},
        {sizeBytes:-1},{sizeBytes:0},{sizeBytes:1.5},
        {sizeBytes:1e16},{originalFilename:'../escape.mp4'}
      ]) {
        const result=await clipValidation(invalid);
        assert.equal(result.status,400,'invalid upload request rejected before GCS: '+JSON.stringify(invalid));
      }
      assert.equal((await clipValidation({},foreignToken)).status,404,
        'a foreign coach cannot start uploading into another coach game');
      assert.equal((await admin.collection('clips').where('gameId','==',demoGameId).get()).size,0,
        'invalid or foreign requests never create GCS upload metadata');
      const noAuthUpload=await fetch(apiOrigin+'/api/clips/initiate-resumable-upload',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({gameId:demoGameId,originalFilename:'synthetic.mp4',
          mimeType:'video/mp4',sizeBytes:1024})
      });
      assert.equal(noAuthUpload.status,401);
      const snapResponse=await postJson('/api/snaps',{
        snapId:demoSnapId,gameId:demoGameId,down:3,distance:7,
        notes:'P0.3 emulator-only manual coach snap, no video or model'
      });
      assert.equal(snapResponse.status,201,'coach can create a snap without footage or an AI result');
      const manualSnap=await snapResponse.json();
      assert.equal(manualSnap.ownerId,owner);
      assert.equal(manualSnap.evidenceVersion,1);
      assert.equal(manualSnap.auditVerified,false);
      assert.equal(manualSnap.down,3);
      assert.equal(manualSnap.distance,7);
      assert.equal((await getWithToken('/api/snaps/'+demoSnapId,foreignToken)).status,404);
      assert.equal((await getWithToken('/api/snaps/'+demoSnapId+'/audit-state',foreignToken)).status,404);
      const auditStateResponse=await getWithToken('/api/snaps/'+demoSnapId+'/audit-state');
      assert.equal(auditStateResponse.status,200);
      const auditState=await auditStateResponse.json();
      assert.ok(auditState && typeof auditState==='object');
      assert.equal((await admin.collection('observations')
        .where('snapId','==',demoSnapId).get()).size,0,
        'manual creation must never fabricate an AI observation');
      const scout=await getWithToken('/api/agents/advance-scout/brief');
      assert.equal(scout.status,200,'scout brief is available without paid inference');
      const report=await scout.json();
      assert.equal(report.eligibleSnaps,0,
        'unaudited manual snaps must not inflate advance-scout denominators');
      const updatedGameResponse=await getWithToken('/api/games/'+demoGameId);
      assert.equal(updatedGameResponse.status,200);
      assert.equal((await updatedGameResponse.json()).totalSnaps,1);
      assert.equal((await admin.collection('clips').where('gameId','==',demoGameId).get()).size,0);
      assert.equal((await admin.collection('aiUsageEvents').get()).size,0,
        'offline coach round trip never consumes provider tokens');

      // P7-G10.16: optional down/distance survives a real Auth/API/Firestore
      // Emulator round trip without changing AI/QC or requiring any model call.
      const situationalUrl=apiOrigin+'/api/snaps/'+P7G106_SNAP_ID+'/situation';
      const situationalWrite=async(
        down:number|null,distance:number|null,expectedSituationRevision:number,
        bearer=ownerToken
      )=>fetch(situationalUrl,{
        method:'PATCH',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+bearer},
        body:JSON.stringify({down,distance,expectedSituationRevision})
      });
      assert.equal((await fetch(situationalUrl,{method:'PATCH',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({down:3,distance:7,expectedSituationRevision:0})
      })).status,401);
      assert.equal((await situationalWrite(3,7,0,foreignToken)).status,404);
      assert.equal((await situationalWrite(3,7,0)).status,200);
      let updatedSituation=(await snapDoc.get()).data();
      assert.equal(updatedSituation?.down,3);
      assert.equal(updatedSituation?.distance,7);
      assert.equal(updatedSituation?.downBucket,'3RD');
      assert.equal(updatedSituation?.distanceBucket,'LONG (7-10)');
      assert.equal(updatedSituation?.situationBucket,'3RD LONG (7-10)');
      assert.equal(updatedSituation?.situationRevision,1);
      assert.equal(updatedSituation?.manualSituation?.source,'COACH_MANUAL');
      assert.equal(updatedSituation?.manualSituation?.editedBy,owner);
      assert.equal(updatedSituation?.qcStatus,before?.qcStatus);
      assert.equal(updatedSituation?.aiAnalysisStatus,before?.aiAnalysisStatus);
      assert.equal(updatedSituation?.evidenceVersion,before?.evidenceVersion);
      assert.equal((await situationalWrite(4,8,0)).status,409,
        'a stale coach tab cannot override another editor');
      assert.equal((await situationalWrite(null,null,1)).status,200);
      updatedSituation=(await snapDoc.get()).data();
      assert.equal(updatedSituation?.down,null);
      assert.equal(updatedSituation?.distance,null);
      assert.equal(updatedSituation?.downBucket,'UNKNOWN');
      assert.equal(updatedSituation?.distanceBucket,'UNKNOWN');
      assert.equal(updatedSituation?.situationBucket,'UNKNOWN');
      assert.equal(updatedSituation?.situationRevision,2);
      const invalid=await fetch(situationalUrl,{
        method:'PATCH',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+ownerToken},
        body:JSON.stringify({down:5,distance:7,expectedSituationRevision:2})
      });
      assert.equal(invalid.status,400);
      assert.equal((await snapDoc.get()).data()?.situationRevision,2);
      // P7-G10.22: the ordinary, non-situation SnapMaster patch must not
      // re-persist outdated down/distance/revision or lease fields.
      await FirestoreRepository.updateSnap(owner,P7G106_SNAP_ID,{
        auditVerified:false
      },undefined,'AI_PIPELINE');
      const afterIndependentPatch=(await snapDoc.get()).data();
      assert.equal(afterIndependentPatch?.situationRevision,2);
      assert.equal(afterIndependentPatch?.down,null);
      assert.equal(afterIndependentPatch?.distance,null);
      assert.equal(afterIndependentPatch?.processingLeaseEpoch,2);

      const appendAsOwner=async()=>fetch(apiOrigin+'/api/snaps/'+P7G106_SNAP_ID+
        '/formation-ontology-annotations',{
          method:'POST',headers:{Authorization:'Bearer '+ownerToken,'Content-Type':'application/json'},
          body:JSON.stringify({expectedSnapMomentSeconds:2.5,annotation:record.data})
        });
      await datasetDoc.update({partition:'HOLDOUT'});
      assert.equal((await appendAsOwner()).status,422);
      await datasetDoc.update({partition:'DEVELOPMENT',approvedCoachUid:b.user.uid});
      assert.equal((await appendAsOwner()).status,422,'unapproved reviewer must be rejected');
      await datasetDoc.update({approvedCoachUid:owner,status:'REVOKED'});
      assert.equal((await appendAsOwner()).status,422,'revoked admission must be rejected');
      await datasetDoc.delete();
      assert.equal((await appendAsOwner()).status,422,'missing attestation must fail closed');
      await datasetDoc.create(trustedDataset);
      assert.equal((await admin.collection('formationOntologyDevelopmentAnnotations')
        .where('ownerId','==',owner).get()).size,1);
      // Simulate stale reference without changing local coach UI state.
      await snapDoc.update({evidenceVersion:2,currentAnalysisRunId:'UPDATED'});
      await page.getByLabel('Frame da formação').selectOption('1');
      await panel.getByRole('textbox',{name:'Descrição estrutural observada'})
       .fill('Stale new record must fail');
      await panel.getByRole('button',{name:'Registrar anotação detalhada'}).click();
      await panel.getByRole('alert').getByText(/T=0|versão|evidência|Snap|registrar/i).waitFor();
      const afterCount=await admin.collection('formationOntologyDevelopmentAnnotations')
       .where('ownerId','==',owner).get();
      assert.equal(afterCount.size,1,'stale submission must NOT append');
      // Feature flag guard can never be bypassed by supplying a valid token.
      process.env.VQC_P7G104_DEVELOPMENT_WRITES='false';
      const disabled=await fetch(apiOrigin+'/api/snaps/'+P7G106_SNAP_ID+
       '/formation-ontology-annotations',{
         method:'POST',headers:{
          Authorization:'Bearer '+await a.user.getIdToken(),
          'Content-Type':'application/json'
         },body:'{}'
       });
      assert.equal(disabled.status,403);
      assert.equal((await disabled.json()).errorCode,'ONTOLOGY_WRITES_DISABLED');
      const after=(await snapDoc.get()).data();
      assert.equal(after?.qcStatus,before?.qcStatus);
      assert.equal(after?.analyticsWeight,before?.analyticsWeight);
      assert.equal((await admin.collection('coachFormationReferences').get()).size,0);
      assert.deepEqual(jsErrors,[]);
      await terminate(sdk);
    }finally {
      await Promise.allSettled([signOut(bAuth),deleteApp(bApp)]);
    }
  }finally {
    process.env.VQC_P7G104_DEVELOPMENT_WRITES=originalFlag;
    await browser?.close();
    await vite?.close();
    if(apiServer)await new Promise<void>(r=>apiServer!.close(()=>r()));
    await Promise.allSettled([signOut(nodeAuth),deleteApp(authApp),admin.terminate()]);
  }
});
