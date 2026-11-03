import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GCPConfig } from '../server/config/gcpConfig';
import { FirestoreRepository } from '../server/db/firestoreRepository';

type StoredRecord = Record<string, unknown>;

class FakeDocumentReference {
  constructor(private readonly db: FakeFirestore, readonly path: string) {}

  collection(name: string) {
    return new FakeCollection(this.db, `${this.path}/${name}`);
  }

  async get() {
    const value = this.db.records.get(this.path);
    return { exists: value !== undefined, data: () => value };
  }
}

class FakeCollection {
  constructor(private readonly db: FakeFirestore, private readonly path: string) {}

  doc(id: string) {
    return new FakeDocumentReference(this.db, `${this.path}/${id}`);
  }
}

class FakeFirestore {
  readonly records = new Map<string, StoredRecord>();
  private transactionTail: Promise<void> = Promise.resolve();

  collection(name: string) {
    return new FakeCollection(this, name);
  }

  async runTransaction<T>(operation: (transaction: {
    get: (reference: FakeDocumentReference) => Promise<Awaited<ReturnType<FakeDocumentReference['get']>>>;
    set: (reference: FakeDocumentReference, value: StoredRecord) => void;
  }) => Promise<T>): Promise<T> {
    const previous = this.transactionTail;
    let release!: () => void;
    this.transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;

    const writes: Array<{ path: string; value: StoredRecord }> = [];
    try {
      const result = await operation({
        get: (reference) => reference.get(),
        set: (reference, value) => writes.push({ path: reference.path, value })
      });
      for (const write of writes) this.records.set(write.path, write.value);
      return result;
    } finally {
      release();
    }
  }
}

describe('playbook studio revision persistence', () => {
  it('rejects a stale edit and preserves the newer play revision', async () => {
    const firestore = new FakeFirestore();
    const teamId = 'team-revision-test';
    const recordId = 'shared-play';
    const recordPath = `teams/${teamId}/playDiagrams/${recordId}`;
    firestore.records.set(recordPath, {
      teamId,
      revision: 1,
      name: 'RBAC test copy',
      notes: 'original version'
    });

    const previousGetFirestore = GCPConfig.getFirestore;
    GCPConfig.getFirestore = (() => firestore as never) as typeof GCPConfig.getFirestore;
    try {
      const competingSaves = await Promise.allSettled([
        FirestoreRepository.savePlaybookStudioRecord(
          teamId,
          'playDiagrams',
          recordId,
          { teamId, revision: 1, name: 'RBAC test copy', notes: 'version A' },
          1,
          'coach-a'
        ),
        FirestoreRepository.savePlaybookStudioRecord(
          teamId,
          'playDiagrams',
          recordId,
          { teamId, revision: 1, name: 'RBAC test copy', notes: 'stale version B' },
          1,
          'coach-b'
        ),
      ]);

      assert.equal(competingSaves[0].status, 'fulfilled');
      assert.equal(competingSaves[1].status, 'rejected');
      if (competingSaves[0].status !== 'fulfilled' || competingSaves[1].status !== 'rejected') {
        throw new Error('Expected the concurrent stale save to be rejected after the first commit.');
      }
      assert.equal(competingSaves[0].value.revision, 2);
      assert.equal(competingSaves[0].value.notes, 'version A');
      const conflict = competingSaves[1].reason as { httpStatus?: number; errorCode?: string };
      assert.equal(conflict.httpStatus, 409);
      assert.equal(conflict.errorCode, 'STALE_PLAYBOOK_REVISION');

      const current = firestore.records.get(recordPath);
      assert.equal(current?.revision, 2);
      assert.equal(current?.notes, 'version A');
      assert.equal(firestore.records.get(`${recordPath}/revisions/2`)?.notes, 'version A');
    } finally {
      GCPConfig.getFirestore = previousGetFirestore;
    }
  });
});
