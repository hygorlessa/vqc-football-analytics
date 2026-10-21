import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {connectAuthEmulator, getAuth as getClientAuth, signInAnonymously, signOut} from 'firebase/auth';
import {getAuth} from 'firebase-admin/auth';
import {test} from 'node:test';
import {deleteApp, initializeApp} from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs,
  getFirestore, query, setDoc, terminate, updateDoc, where
} from 'firebase/firestore';
import {GCPConfig} from '../server/config/gcpConfig';

const PROJECT = 'demo-vqc-grpc-compat';
const ENABLED = process.env.VQC_RUN_FIRESTORE_EMULATOR_TESTS === '1';

function requireLocalEmulator(): {host: string; port: number; authHost: string; authPort: number} {
  const address = process.env.FIRESTORE_EMULATOR_HOST || '';
  const match = /^(127\.0\.0\.1|localhost):(\d{2,5})$/.exec(address);
  assert.ok(match, 'A loopback-only FIRESTORE_EMULATOR_HOST is required');
  const port = Number(match[2]);
  assert.ok(port >= 1024 && port <= 65535, 'A non-privileged emulator port is required');
  assert.equal(process.env.GCP_PROJECT_ID, PROJECT);
  assert.equal(process.env.GOOGLE_CLOUD_PROJECT, PROJECT);
  assert.ok(!process.env.GCP_SERVICE_ACCOUNT_KEY,
    'The emulator gate must never load real service account credentials');
  assert.ok(!process.env.GOOGLE_APPLICATION_CREDENTIALS,
    'The emulator gate must never load application default credentials');
  const authAddress = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
  const authMatch = /^(127\.0\.0\.1|localhost):(\d{2,5})$/.exec(authAddress);
  assert.ok(authMatch, 'An explicit loopback-only Firebase Auth emulator is required');
  const authPort = Number(authMatch[2]);
  assert.ok(authPort >= 1024 && authPort <= 65535);
  return {host: match[1], port, authHost: authMatch[1], authPort};
}

test('patched gRPC is compatible with VQC server Firestore and Firebase client over local emulator',
  {skip: !ENABLED, timeout: 120000}, async () => {
    const {host, port, authHost, authPort} = requireLocalEmulator();
    const require = createRequire(import.meta.url);
    assert.equal(require('@grpc/grpc-js/package.json').version, '1.14.5',
      'Validate the exact patched gRPC version under review');

    const app = initializeApp({
      apiKey: 'synthetic-emulator-only',
      appId: '1:123456789:web:synthetic-emulator',
      projectId: PROJECT
    }, 'vqc-firestore-grpc-emulator');
    const client = getFirestore(app);
    connectFirestoreEmulator(client, host, port);
    const clientAuth = getClientAuth(app);
    connectAuthEmulator(clientAuth, `http://${authHost}:${authPort}`, {disableWarnings: true});
    // Firebase Admin v14 removed the legacy app.auth() namespace.
    // Instantiate its modular Auth service locally without contacting production.
    const adminApp = GCPConfig.getFirebaseAdmin();
    assert.equal(adminApp.options.projectId, PROJECT);
    assert.equal(getAuth(adminApp).app, adminApp);
    const server = GCPConfig.getFirestore();
    const path = 'vqc_grpc_compat_checks/synthetic-only';
    const serverRef = server.doc(path);
    const clientRef = doc(client, path);

    try {
      // Prove the modular Firebase Admin v14 token verifier accepts a token
      // created by the official local Auth emulator, without production keys.
      const localCredential = await signInAnonymously(clientAuth);
      const localToken = await localCredential.user.getIdToken();
      const decoded = await getAuth(adminApp).verifyIdToken(localToken);
      assert.equal(decoded.uid, localCredential.user.uid);
      assert.equal(decoded.aud, PROJECT);
      await assert.rejects(() => getAuth(adminApp).verifyIdToken('invalid-emulator-token'));

      // The same synthetic document must be readable across both SDKs.
      await serverRef.set({ownerId: 'synthetic-ci', version: 1, source: 'server'});
      const fromClient = await getDoc(clientRef);
      assert.ok(fromClient.exists(), 'Firebase client cannot read server-written document');
      assert.equal(fromClient.data().version, 1);
      assert.equal(fromClient.data().source, 'server');

      await updateDoc(clientRef, {version: 2, source: 'client'});
      const fromServer = await serverRef.get();
      assert.ok(fromServer.exists, 'Server cannot read client-written document');
      assert.equal(fromServer.get('version'), 2);
      assert.equal(fromServer.get('source'), 'client');

      await server.runTransaction(async tx => {
        const current = await tx.get(serverRef);
        assert.equal(current.get('version'), 2);
        tx.update(serverRef, {version: 3, source: 'transaction'});
      });
      const afterTransaction = await getDoc(clientRef);
      assert.equal(afterTransaction.data()?.version, 3);
      assert.equal(afterTransaction.data()?.source, 'transaction');

      const matching = await getDocs(query(collection(client, 'vqc_grpc_compat_checks'),
        where('ownerId', '==', 'synthetic-ci')));
      assert.equal(matching.size, 1);
      assert.equal(matching.docs[0].id, 'synthetic-only');

      await deleteDoc(clientRef);
      assert.equal((await serverRef.get()).exists, false);
    } finally {
      await Promise.allSettled([signOut(clientAuth), terminate(client), server.terminate()]);
      await deleteApp(app);
    }
  });
