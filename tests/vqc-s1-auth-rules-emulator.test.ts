/**
 * S1: exercise committed Firestore Security Rules and Firebase Auth with two
 * synthetic users. Local emulators ONLY. No actual staging/production traffic.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, createUserWithEmailAndPassword,
  signOut, signInWithEmailAndPassword, type Auth
} from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, doc, collection,
  getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where,
  terminate, type Firestore as ClientFirestore
} from 'firebase/firestore';
import { Firestore as AdminFirestore } from '@google-cloud/firestore';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';

const PROJECT = 'demo-vqc-s1-auth-rules';
const RUN = process.env.VQC_RUN_S1_AUTH_RULES_EMULATOR_TESTS === '1';

type Client = { app: FirebaseApp; auth: Auth; db: ClientFirestore };

function localEndpoints(): {fsHost:string;fsPort:number;authHost:string;authPort:number} {
  const parse = (s:string, key:string) => {
    const m=/^(127\.0\.0\.1|localhost):(\d{4,5})$/.exec(s);
    assert.ok(m, key + ' must be loopback-only and explicit');
    const port=Number(m[2]);
    assert.ok(port>=1024 && port<=65535);
    return {host:m[1],port};
  };
  assert.equal(process.env.GCP_PROJECT_ID, PROJECT);
  assert.equal(process.env.GOOGLE_CLOUD_PROJECT, PROJECT);
  assert.equal(process.env.VQC_ENVIRONMENT, undefined,
    'Emulator test must not target live staging');
  assert.ok(!process.env.GOOGLE_APPLICATION_CREDENTIALS,
    'No external credentials permitted');
  assert.ok(!process.env.GCP_SERVICE_ACCOUNT_KEY,
    'No service account JSON permitted');
  assert.ok(!process.env.FIREBASE_TOKEN,
    'No Firebase credentials permitted');
  const f=parse(process.env.FIRESTORE_EMULATOR_HOST||'', 'FIRESTORE_EMULATOR_HOST');
  const a=parse(process.env.FIREBASE_AUTH_EMULATOR_HOST||'', 'FIREBASE_AUTH_EMULATOR_HOST');
  return {fsHost:f.host,fsPort:f.port,authHost:a.host,authPort:a.port};
}

function client(name:string, endpoint:ReturnType<typeof localEndpoints>):Client {
  const app=initializeApp({
    projectId:PROJECT, apiKey:'synthetic-emulator-not-a-credential',
    appId:'1:000000000:web:synthetic-s1-' + name
  }, 'vqc-s1-' + name);
  const auth=getAuth(app);
  connectAuthEmulator(auth, 'http://' + endpoint.authHost + ':' + endpoint.authPort,
    {disableWarnings:true});
  const db=getFirestore(app);
  connectFirestoreEmulator(db, endpoint.fsHost, endpoint.fsPort);
  return {app,auth,db};
}

async function expectForbidden(work:Promise<unknown>, label:string):Promise<void> {
  await assert.rejects(work, (err:unknown) =>
    (err as {code?:string} | null)?.code === 'permission-denied',
    label + ' must be denied by actual emulator rules');
}

test('S1: real rules reject unauthorized and cross-user Firestore operations',
  {skip: !RUN,timeout:120000}, async () => {
    const endpoint=localEndpoints();
    const a=client('coach-a',endpoint);
    const b=client('coach-b',endpoint);
    const anon=client('no-auth',endpoint);
    const server=new AdminFirestore({projectId:PROJECT,ignoreUndefinedProperties:true});
    const adminApp=initializeAdminApp({projectId:PROJECT},'vqc-s1-admin');
    const resources=['games','clips','snaps','observations','tacticalAnalyses',
      'qcReviews','revisions','opponents','players','stSnaps','tendencies',
      'vulnerabilities','ruleLibrary','gameAuditJobs','analysisRuns'];
    try {
      const aRegistration=await createUserWithEmailAndPassword(
        a.auth,'vqc-coach-a@example.com','SyntheticS1CoachA!42');
      const bRegistration=await createUserWithEmailAndPassword(
        b.auth,'vqc-coach-b@example.com','SyntheticS1CoachB!42');
      const aid=aRegistration.user.uid,bid=bRegistration.user.uid;
      assert.notEqual(aid,bid);
      const aToken=await aRegistration.user.getIdToken();
      const bToken=await bRegistration.user.getIdToken();
      assert.equal((await getAdminAuth(adminApp).verifyIdToken(aToken)).uid,aid);
      assert.equal((await getAdminAuth(adminApp).verifyIdToken(bToken)).uid,bid);
      await assert.rejects(()=>getAdminAuth(adminApp).verifyIdToken('invalid-token'));

      // Verify actual email/password login; invalid password must fail.
      await signOut(a.auth);
      await assert.rejects(()=>
        signInWithEmailAndPassword(a.auth,'vqc-coach-a@example.com','WrongSyntheticPass!'));
      const signedIn=await signInWithEmailAndPassword(
        a.auth,'vqc-coach-a@example.com','SyntheticS1CoachA!42');
      assert.equal(signedIn.user.uid,aid);

      // Privileged seed is test-only, under a demo-* emulator project.
      // Firebase Admin is intentionally NOT subject to client security rules.
      for(const c of resources){
        await server.doc(c+'/s1-a').set({ownerId:aid,kind:'synthetic-staging-s1'});
        await server.doc(c+'/s1-b').set({ownerId:bid,kind:'synthetic-staging-s1'});
      }
      await server.doc('engineConfigs/'+aid).set({ownerId:aid,synthetic:true});
      await server.doc('engineConfigs/'+bid).set({ownerId:bid,synthetic:true});

      // Test all domain collections, not only games.
      for(const c of resources){
        const own=doc(a.db,c,'s1-a');
        const foreign=doc(a.db,c,'s1-b');
        assert.equal((await getDoc(own)).data()?.ownerId,aid,c+' own read');
        assert.equal((await getDoc(doc(b.db,c,'s1-b'))).data()?.ownerId,bid,c+' B read');
        await expectForbidden(getDoc(foreign),c+' foreign read');
        await expectForbidden(getDoc(doc(anon.db,c,'s1-a')),c+' anonymous read');
        await expectForbidden(setDoc(doc(a.db,c,'s1-new'),{ownerId:aid}),c+' direct create');
        await expectForbidden(updateDoc(own,{kind:'tampered'}),c+' direct update');
        await expectForbidden(deleteDoc(own),c+' direct delete');
      }

      // Firestore queries are not post-filtered. A must specify ownerId to list.
      const owned=await getDocs(query(collection(a.db,'games'),where('ownerId','==',aid)));
      assert.equal(owned.size,1,'owner-constrained query should list only one game');
      assert.equal(owned.docs[0].data().ownerId,aid);
      await expectForbidden(getDocs(collection(a.db,'games')),'unconstrained query');
      await expectForbidden(getDocs(query(collection(a.db,'games'),
        where('ownerId','==',bid))),'foreign owner query');

      // Privileged synthetic seed; the client can read only its profile, never
      // self-authorize a role or mutate server-owned profile fields.
      await server.doc('users/'+aid).set({displayName:'Synthetic A',role:'coach'});
      await server.doc('users/'+bid).set({displayName:'Synthetic B',role:'coach'});
      assert.equal((await getDoc(doc(a.db,'users',aid))).data()?.displayName,'Synthetic A');
      assert.equal((await getDoc(doc(b.db,'users',bid))).data()?.role,'coach');
      await expectForbidden(getDoc(doc(a.db,'users',bid)),'A reads B profile');
      await expectForbidden(setDoc(doc(a.db,'users',bid),{displayName:'Hacked'}),
        'A overwrites B profile');
      await expectForbidden(setDoc(doc(a.db,'users',aid),{role:'admin'}),
        'A self-assigns elevated privileges');
      await expectForbidden(updateDoc(doc(a.db,'users',aid),{role:'admin'}),
        'A changes role on their own profile');
      await expectForbidden(updateDoc(doc(a.db,'users',aid),{displayName:'Mutated'}),
        'A modifies their own server-managed profile');
      await expectForbidden(deleteDoc(doc(a.db,'users',aid)),
        'A deletes their own server-managed profile');
      await expectForbidden(setDoc(doc(a.db,'users','fresh-user'),{role:'admin'}),
        'A creates a profile for a different user');
      await expectForbidden(getDoc(doc(anon.db,'users',aid)),'unauthenticated profile read');
      await expectForbidden(setDoc(doc(anon.db,'users',aid),{displayName:'Untrusted'}),
        'unauthenticated profile write');

      assert.ok((await getDoc(doc(a.db,'engineConfigs',aid))).exists());
      await expectForbidden(getDoc(doc(a.db,'engineConfigs',bid)),'foreign engine config');
      await expectForbidden(setDoc(doc(a.db,'engineConfigs',aid),{ownerId:aid}),
        'client engine config edit');
      await expectForbidden(getDoc(doc(a.db,'unlistedCollection','new')),
        'undocumented collection access');

      // Team governance is server-owned: even the master and an active
      // coordinator must use the authenticated API instead of direct SDK writes.
      const teamId='s1-team-governance';
      const inviteId='s1-team-invitation';
      const transferId='s1-team-transfer';
      await server.doc('teams/'+teamId).set({
        teamId,name:'Synthetic Team',primaryColor:'#123456',masterUserId:aid
      });
      await server.doc(`teams/${teamId}/memberships/${aid}`).set({
        teamId,userId:aid,role:'HEAD_COACH',status:'ACTIVE'
      });
      await server.doc(`teams/${teamId}/memberships/${bid}`).set({
        teamId,userId:bid,role:'COORDINATOR',status:'ACTIVE'
      });
      await server.doc('teamInvitations/'+inviteId).set({
        teamId,createdBy:aid,tokenHash:'synthetic-digest',useCount:0
      });
      await server.doc('teamOwnershipTransfers/'+transferId).set({
        teamId,fromUserId:aid,toUserId:bid
      });
      await server.doc(`teams/${teamId}/playDiagrams/synthetic-play`).set({teamId,name:'Synthetic play'});
      await server.doc(`teams/${teamId}/playInstalls/synthetic-install`).set({teamId,name:'Synthetic install'});

      const team=doc(a.db,'teams',teamId);
      await expectForbidden(updateDoc(team,{name:'Forged team name'}),
        'master cannot write team identity directly');
      await expectForbidden(updateDoc(team,{masterUserId:bid}),
        'coordinator cannot take master ownership directly');
      await expectForbidden(updateDoc(doc(b.db,'teams',teamId,'memberships',bid),
        {role:'HEAD_COACH'}),'coordinator cannot promote their membership directly');
      await expectForbidden(setDoc(doc(b.db,'teamInvitations','forged-invite'),
        {teamId,createdBy:bid,tokenHash:'forged'}),'coordinator cannot create invitations directly');
      await expectForbidden(updateDoc(doc(b.db,'teamInvitations',inviteId),
        {revokedAt:new Date().toISOString()}),'coordinator cannot revoke invitations directly');
      await expectForbidden(setDoc(doc(b.db,'teamOwnershipTransfers','forged-transfer'),
        {teamId,fromUserId:bid,toUserId:bid}),'coordinator cannot create transfers directly');
      await expectForbidden(updateDoc(doc(b.db,'teamOwnershipTransfers',transferId),
        {acceptedAt:new Date().toISOString()}),'coordinator cannot accept transfers directly');
      await expectForbidden(setDoc(doc(b.db,'teams',teamId,'playDiagrams','forged-play'),
        {teamId,name:'Forged play'}),'coordinator must save plays through the API');
      await expectForbidden(setDoc(doc(b.db,'teams',teamId,'playInstalls','forged-install'),
        {teamId,name:'Forged install'}),'coordinator must save installs through the API');

      // Team and playbook data is API-only: clients get no direct read or write,
      // not even the master, so membership checks always run on the server.
      await server.doc(`teams/${teamId}/playbooks/synthetic-playbook`).set({teamId,name:'Synthetic playbook'});
      await server.doc(`teams/${teamId}/formationTemplates/synthetic-template`).set({teamId,name:'Synthetic template'});
      await server.doc('coachTacticalReferences/synthetic-reference').set({ownerId:aid});
      const apiOnlyPaths:string[][]=[
        ['teams',teamId],
        ['teams',teamId,'memberships',aid],
        ['teams',teamId,'playbooks','synthetic-playbook'],
        ['teams',teamId,'playDiagrams','synthetic-play'],
        ['teams',teamId,'playInstalls','synthetic-install'],
        ['teams',teamId,'formationTemplates','synthetic-template'],
        ['teamInvitations',inviteId],
        ['teamOwnershipTransfers',transferId],
        ['coachTacticalReferences','synthetic-reference']
      ];
      for(const [first,...rest] of apiOnlyPaths){
        const label=[first,...rest].join('/');
        await expectForbidden(getDoc(doc(a.db,first,...rest)),'master direct read of '+label);
        await expectForbidden(getDoc(doc(b.db,first,...rest)),'coordinator direct read of '+label);
        await expectForbidden(getDoc(doc(anon.db,first,...rest)),'anonymous read of '+label);
      }
      await expectForbidden(setDoc(doc(a.db,'teams',teamId,'playbooks','forged-playbook'),
        {teamId,name:'Forged playbook'}),'master must save playbooks through the API');
      await expectForbidden(setDoc(doc(a.db,'teams',teamId,'formationTemplates','forged-template'),
        {teamId,name:'Forged template'}),'master must save formation templates through the API');

      assert.equal((await server.doc('teams/'+teamId).get()).get('name'),'Synthetic Team');
      assert.equal((await server.doc('teams/'+teamId).get()).get('masterUserId'),aid);
      assert.equal((await server.doc(`teams/${teamId}/memberships/${bid}`).get()).get('role'),'COORDINATOR');
      assert.equal((await server.doc('teamInvitations/'+inviteId).get()).get('revokedAt'),undefined);
      assert.equal((await server.doc('teamOwnershipTransfers/'+transferId).get()).get('acceptedAt'),undefined);

      // Data remains intact after denied operations.
      assert.equal((await server.doc('games/s1-a').get()).get('kind'),'synthetic-staging-s1');
      assert.equal((await server.doc('users/'+aid).get()).get('role'),'coach');
      assert.equal((await server.doc('users/'+bid).get()).get('displayName'),'Synthetic B');
    } finally {
      await Promise.allSettled([signOut(a.auth),signOut(b.auth),
        terminate(a.db),terminate(b.db),terminate(anon.db),server.terminate()]);
      await Promise.allSettled([deleteApp(a.app),deleteApp(b.app),deleteApp(anon.app),
        deleteAdminApp(adminApp)]);
    }
  });
