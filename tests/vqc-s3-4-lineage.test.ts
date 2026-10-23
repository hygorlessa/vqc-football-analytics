import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import {
  changeSnapTemporalWindow, validateWindow, S3TemporalError,
  type TemporalSnap, type TemporalStore, type TemporalTransaction,
  type TemporalArchive, type TemporalInvalidationEvent, type TemporalIdempotencyRecord,
  type TemporalChangeRequest,
} from '../server/services/s3TemporalLineage';
import {
  evaluateEvidenceForCurrentAnalysis, filterCurrentVerifiedEvidence,
} from '../server/services/s3EvidenceReadGate';
import {
  verifyPinnedGcsObject, deleteGcsGenerationSafely, gcsObjectLockKey,
  type GcsMetadata, type PinnedGcsProvider, type ObjectReferenceLockStore,
  type ReferenceLease,
} from '../server/services/s3GcsIntegrityGate';

const stamp = () => '2026-10-23T00:00:00.000Z';
const sha = (x: Uint8Array | string) => createHash('sha256').update(x).digest('hex');
const owner = 'coach_A_UID';
function fixture(): TemporalSnap {
  return {
    snapId: 'SNAP-001', gameId: 'GAME-01', ownerId: owner,
    clipStartSeconds: 1, snapMomentSeconds: 2, clipEndSeconds: 4,
    recordVersion: 4, evidenceVersion: 7, qcStatus: 'VALIDATED',
    auditVerified: true, auditCompletionSource: 'COACH_VALIDATED_MANUAL',
    aiAnalysisStatus: 'COMPLETE',
    aiLineage: { tagger: { runId: 'AI-RUN-01', coverage: 'COVER_3' } },
    currentAnalysisRunId: 'AI-RUN-01',
    classificationEvidence: { coverage: { value: 'COVER_3', observation: 'obs-1' } },
    visualEvidenceLineage: { frames: ['gs://example/frame-4'] },
    tacticalFields: { coverage: 'COVER_3', front: 'ODD', motion: 'UNKNOWN' },
    revisions: [{ id: 'coach-rev-1', field: 'front', from: 'UNKNOWN', to: 'ODD' }],
    updatedAt: '2026-10-22T20:00:00.000Z',
  };
}
function req(overrides: Partial<TemporalChangeRequest> = {}): TemporalChangeRequest {
  return {
    actorUid: owner, snapId: 'SNAP-001', expectedRecordVersion: 4,
    idempotencyKey: 'session-unique-A1', reason: 'Coach corrected T zero',
    updates: { snapMomentSeconds: 2.5 }, ...overrides,
  };
}

class MemoryTemporalStore implements TemporalStore {
  snaps = new Map<string, TemporalSnap>([['SNAP-001', fixture()]]);
  archive = new Map<string, TemporalArchive>();
  events = new Map<string, TemporalInvalidationEvent>();
  idem = new Map<string, TemporalIdempotencyRecord>();
  failNextCommit = false;
  retryCallback = false;
  // Serial commit provides MVCC-like conflict checks with recordVersion under concurrent calls.
  private pending = Promise.resolve();
  async runTransaction<T>(callback: (tx: TemporalTransaction) => Promise<T>): Promise<T> {
    const prev = this.pending;
    let unlock!: () => void;
    this.pending = new Promise<void>(resolve => { unlock = resolve; });
    await prev;
    try {
      const runOnce = async (commit: boolean) => {
        const nextSnaps = structuredClone(this.snaps);
        const nextArchives = structuredClone(this.archive);
        const nextEvents = structuredClone(this.events);
        const nextIdem = structuredClone(this.idem);
        let writeStarted = false;
        const tx: TemporalTransaction = {
          readSnap: async id => {
            if (writeStarted) throw new Error('Firestore semantic violation: read after write');
            return structuredClone(nextSnaps.get(id) ?? null);
          },
          readIdempotency: async id => {
            if (writeStarted) throw new Error('Firestore semantic violation: read after write');
            return structuredClone(nextIdem.get(id) ?? null);
          },
          writeSnap: s => { writeStarted = true; nextSnaps.set(s.snapId, structuredClone(s)); },
          createArchive: h => {
            writeStarted = true;
            if (nextArchives.has(h.archiveId)) throw new Error('History must be immutable');
            nextArchives.set(h.archiveId, structuredClone(h));
          },
          createInvalidation: ev => { writeStarted = true; nextEvents.set(ev.eventId, structuredClone(ev)); },
          createIdempotency: item => { writeStarted = true; nextIdem.set(item.id, structuredClone(item)); },
        };
        const result = await callback(tx);
        if (commit) {
          if (this.failNextCommit) { this.failNextCommit = false; throw new Error('simulated commit outage'); }
          this.snaps = nextSnaps;
          this.archive = nextArchives;
          this.events = nextEvents;
          this.idem = nextIdem;
        }
        return result;
      };
      if (this.retryCallback) { this.retryCallback = false; await runOnce(false); }
      return await runOnce(true);
    } finally { unlock(); }
  }
}

const path = 'vqc-film/users/coach_A_UID/games/g1/snaps/s1/trajectory.json';
const bucket = 'analise-de-videos-vqc-staging';
class MemoryGcs implements PinnedGcsProvider {
  contents = Buffer.from('valid trajectory content');
  generation = '42';
  calls = { streamed: 0, deleted: 0, chunkMax: 0 };
  mutateDuringRead = false;
  wrongSize = false;
  async getMetadata(_bucket: string, _path: string): Promise<GcsMetadata> {
    return { generation: this.generation,
      sizeBytes: this.contents.length + (this.wrongSize ? 1 : 0), contentType: 'application/json' };
  }
  async *streamGeneration(_bucket: string, _path: string, generation: string): AsyncIterable<Uint8Array> {
    if (generation !== this.generation) throw new Error('version cannot be retrieved');
    for (let i = 0; i < this.contents.length; i += 256 * 1024) {
      const chunk = this.contents.subarray(i, i + 256 * 1024);
      this.calls.chunkMax = Math.max(this.calls.chunkMax, chunk.length);
      this.calls.streamed++;
      yield chunk;
      if (this.mutateDuringRead) { this.generation = String(Number(this.generation) + 1); this.mutateDuringRead = false; }
    }
  }
  async deleteGeneration(_bucket: string, _path: string, generation: string) {
    if (generation !== this.generation) throw new Error('generation precondition mismatch');
    this.calls.deleted++;
  }
}
class MemoryLock implements ObjectReferenceLockStore {
  private readonly states = new Map<string, ReferenceLease>();
  lease(key: string, next: Partial<ReferenceLease>) {
    const p = this.states.get(key) ?? { active: 0, pending: 0, archived: 0,
      isGold: false, isHoldout: false, deletionStatus: 'ACTIVE' as const };
    this.states.set(key, { ...p, ...next });
  }
  async reserveDeletion(key: string): Promise<'RESERVED' | 'REFERENCED' | 'PROTECTED'> {
    const p = await this.getReferenceLease(key);
    if (p.isGold || p.isHoldout || p.archived > 0) return 'PROTECTED';
    if (p.active > 0 || p.pending > 0) return 'REFERENCED';
    this.lease(key, { deletionStatus: 'DELETE_RESERVED' });
    return 'RESERVED';
  }
  async getReferenceLease(key: string): Promise<ReferenceLease> {
    return this.states.get(key) ?? { active: 0, pending: 0, archived: 0, isGold: false,
      isHoldout: false, deletionStatus: 'ACTIVE' };
  }
  /** Simulate the transaction needed to prohibit attachment after reservation. */
  async attach(key: string): Promise<boolean> {
    const s = await this.getReferenceLease(key);
    if (s.deletionStatus !== 'ACTIVE') return false;
    this.lease(key, { active: s.active + 1 });
    return true;
  }
}

const outcomeOf = async (store: MemoryTemporalStore, r: TemporalChangeRequest = req()) =>
  changeSnapTemporalWindow(store, r, stamp);
const expectCode = async (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (e: unknown) => (e instanceof Error && 'code' in e && e.code === code));

test('01: change of T=0 archives old evidence and increments version once', async () => {
  const store = new MemoryTemporalStore();
  const v = await outcomeOf(store);
  assert.equal(v.status, 'UPDATED'); assert.equal(v.snap.snapMomentSeconds, 2.5);
  assert.equal(v.snap.evidenceVersion, 8); assert.equal(v.snap.recordVersion, 5);
});
test('02: start/end of clip also invalidates timeline', async () => {
  const store = new MemoryTemporalStore();
  const o = await outcomeOf(store, req({ updates: { clipStartSeconds: 0, clipEndSeconds: 5 } }));
  assert.equal(o.status, 'UPDATED'); assert.equal(store.events.size, 1);
  assert.deepEqual([...store.events.values()][0]?.changedFields, ['clipStartSeconds', 'clipEndSeconds']);
});
test('03: unchanged temporal edit preserves evidence and record versions', async () => {
  const store = new MemoryTemporalStore();
  const v = await outcomeOf(store, req({ updates: { snapMomentSeconds: 2 } }));
  assert.equal(v.status, 'UNCHANGED'); assert.equal(v.snap.evidenceVersion, 7);
  assert.equal(v.snap.recordVersion, 4); assert.equal(store.archive.size, 0);
});
test('04: repeated identical request does not increment versions or create more history', async () => {
  const store = new MemoryTemporalStore();
  await outcomeOf(store); const r = await outcomeOf(store);
  assert.equal(r.replayed, true); assert.equal(store.events.size, 1);
  assert.equal(store.archive.size, 1); assert.equal(store.snaps.get('SNAP-001')?.evidenceVersion, 8);
});
test('05: concurrent editors with old expected version cannot both commit', async () => {
  const store = new MemoryTemporalStore();
  const r = await Promise.allSettled([
    outcomeOf(store, req({ idempotencyKey: 'first-request-A1' })),
    outcomeOf(store, req({ idempotencyKey: 'second-request-B1', updates: { snapMomentSeconds: 3 } })),
  ]);
  assert.equal(r.filter(v => v.status === 'fulfilled').length, 1);
  assert.equal(store.snaps.get('SNAP-001')?.recordVersion, 5);
});
test('06: human revision records survive temporal invalidation', async () => {
  const store = new MemoryTemporalStore();
  const before = structuredClone(store.snaps.get('SNAP-001')?.revisions);
  await outcomeOf(store);
  assert.deepEqual(store.snaps.get('SNAP-001')?.revisions, before);
  assert.equal([...store.archive.values()][0]?.humanRevisionCount, 1);
});
test('07: AI lineage and tactical classifications archived and cleared', async () => {
  const store = new MemoryTemporalStore(); await outcomeOf(store);
  const snap = store.snaps.get('SNAP-001'); const old = [...store.archive.values()][0];
  assert.equal(snap?.aiLineage, null); assert.equal(snap?.currentAnalysisRunId, null);
  assert.equal(snap?.tacticalFields.coverage, 'UNKNOWN');
  assert.deepEqual(old?.previousAiLineage, fixture().aiLineage);
  assert.deepEqual(old?.previousClassificationEvidence, fixture().classificationEvidence);
});
test('08: stale evidence excluded from tendency aggregation input', async () => {
  const store = new MemoryTemporalStore(); await outcomeOf(store);
  const stale = { snapId: 'SNAP-001', ownerId: owner, evidenceVersion: 7, freshness: 'ACTIVE' as const };
  assert.equal(filterCurrentVerifiedEvidence([stale], store.snaps).length, 0);
});
test('09: stale vulnerability/VPS evidence excluded', async () => {
  const store = new MemoryTemporalStore(); await outcomeOf(store);
  const v = { snapId: 'SNAP-001', ownerId: owner, evidenceVersion: 7, value: 19 };
  assert.equal(filterCurrentVerifiedEvidence([v], store.snaps).length, 0);
});
test('10: old game plan/export evidence excluded, not fabricated', async () => {
  const store = new MemoryTemporalStore(); await outcomeOf(store);
  const e = [{ snapId: 'SNAP-001', ownerId: owner, evidenceVersion: 7, coverage: 'COVER_3' }];
  assert.deepEqual(filterCurrentVerifiedEvidence(e, store.snaps), []);
});
test('11: GOLD not consumed without re-certification after a temporal edit', async () => {
  const store = new MemoryTemporalStore(); await outcomeOf(store);
  assert.equal(evaluateEvidenceForCurrentAnalysis({ snapId: 'SNAP-001', ownerId: owner,
    evidenceVersion: 8, split: 'GOLD', humanCertified: false }, store.snaps.get('SNAP-001')).eligible, false);
  assert.equal(store.archive.size, 1);
});
test('12: HOLDOUT never eligible for tactical analytics, even on same version', () => {
  assert.equal(evaluateEvidenceForCurrentAnalysis({ snapId: 'SNAP-001', ownerId: owner,
    evidenceVersion: 7, split: 'HOLDOUT' }, fixture()).reason, 'HOLDOUT_ISOLATED');
});
test('13: trajectory artifact pinned to earlier evidenceVersion becomes stale', async () => {
  const store = new MemoryTemporalStore(); await outcomeOf(store);
  assert.equal(evaluateEvidenceForCurrentAnalysis({ snapId: 'SNAP-001', ownerId: owner,
    evidenceVersion: 7, humanCertified: true }, store.snaps.get('SNAP-001')).reason, 'STALE_VERSION');
});
test('14: same idempotency key reused with altered payload fails closed', async () => {
  const store = new MemoryTemporalStore(); await outcomeOf(store);
  await expectCode(outcomeOf(store, req({ updates: { snapMomentSeconds: 3 } })), 'IDEMPOTENCY_CONFLICT');
});
test('15: failed transaction commit has zero partial archive/outbox/snap writes', async () => {
  const store = new MemoryTemporalStore(); store.failNextCommit = true;
  await assert.rejects(outcomeOf(store), /simulated commit outage/);
  assert.equal(store.snaps.get('SNAP-001')?.evidenceVersion, 7);
  assert.equal(store.events.size, 0); assert.equal(store.archive.size, 0); assert.equal(store.idem.size, 0);
});
test('16: GCS generation change between streamed data and final check blocks reference', async () => {
  const gcs = new MemoryGcs(); gcs.mutateDuringRead = true;
  await expectCode(verifyPinnedGcsObject(gcs, { ownerUid: owner, bucket, objectPath: path,
    declaredSha256: sha(gcs.contents), maxBytes: 4096 }), 'GENERATION_CHANGED');
});
test('17: GCS exact generation enforced on delete, not silently latest object', async () => {
  const gcs = new MemoryGcs(); const locks = new MemoryLock();
  // Simulate authorized deletion, but provider rejects stale generation.
  const before = process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED;
  process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED = 'I_AUTHORIZE_S3_STAGING_GENERATION_DELETE';
  try {
    await assert.rejects(deleteGcsGenerationSafely(gcs, locks, {
      projectId: 'analise-de-videos-vqc-staging', ownerUid: owner, bucket, objectPath: path,
      expectedGeneration: '41', operatorConfirmation: 'I_AUTHORIZE_S3_STAGING_GENERATION_DELETE',
    }), /generation precondition mismatch/);
  } finally {
    if (before === undefined) delete process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED;
    else process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED = before;
  }
  assert.equal(gcs.calls.deleted, 0);
});
test('18: shared object cannot be deleted, new attachment blocked after reservation', async () => {
  const locks = new MemoryLock(); const k = gcsObjectLockKey(bucket, path, '42');
  assert.equal(await locks.attach(k), true);
  assert.equal(await locks.reserveDeletion(k), 'REFERENCED');
  locks.lease(k, { active: 0 });
  assert.equal(await locks.reserveDeletion(k), 'RESERVED');
  assert.equal(await locks.attach(k), false);
});
test('19: large object is SHA-256 hashed incrementally with fixed-size chunks', async () => {
  const gcs = new MemoryGcs(); gcs.contents = Buffer.alloc(8 * 1024 * 1024, 31);
  const got = await verifyPinnedGcsObject(gcs, { ownerUid: owner, bucket, objectPath: path,
    declaredSha256: sha(gcs.contents), maxBytes: 16 * 1024 * 1024 });
  assert.equal(got.sizeBytes, 8 * 1024 * 1024);
  assert.ok(gcs.calls.chunkMax <= 256 * 1024);
  assert.ok(gcs.calls.streamed >= 32);
});
test('20: physical GCS delete disabled by default', async () => {
  const before = process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED;
  delete process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED;
  try {
    const gcs = new MemoryGcs();
    await expectCode(deleteGcsGenerationSafely(gcs, new MemoryLock(), {
      projectId: 'analise-de-videos-vqc-staging', ownerUid: owner, bucket,
      objectPath: path, expectedGeneration: '42' }), 'DELETE_DISABLED');
    assert.equal(gcs.calls.deleted, 0);
  } finally { if (before !== undefined) process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED = before; }
});
test('21: Firestore transaction callback retried, still exactly one effective update', async () => {
  const store = new MemoryTemporalStore(); store.retryCallback = true;
  await outcomeOf(store);
  assert.equal(store.archive.size, 1); assert.equal(store.events.size, 1);
  assert.equal(store.snaps.get('SNAP-001')?.recordVersion, 5);
});
test('22: access to another coach snap fails closed', async () => {
  const store = new MemoryTemporalStore();
  await expectCode(outcomeOf(store, req({ actorUid: 'coach_B_UID' })), 'NOT_FOUND');
  assert.equal(store.archive.size, 0);
});
test('23: malformed temporal window rejected with no changes', async () => {
  const store = new MemoryTemporalStore();
  await expectCode(outcomeOf(store, req({ updates: { snapMomentSeconds: 99 } })), 'INVALID_WINDOW');
  assert.equal(store.events.size, 0);
  assert.throws(() => validateWindow({ clipStartSeconds: 0, snapMomentSeconds: Number.NaN, clipEndSeconds: 4 }));
});
test('24: absent expected version is never accepted for temporal edits', async () => {
  const store = new MemoryTemporalStore();
  await expectCode(outcomeOf(store, req({ expectedRecordVersion: NaN })), 'VERSION_REQUIRED');
});
test('25: unknown or archived evidence is excluded, even with matching version', () => {
  assert.equal(evaluateEvidenceForCurrentAnalysis({ snapId: 'SNAP-001', ownerId: owner,
    evidenceVersion: 7, freshness: 'STALE' }, fixture()).eligible, false);
  assert.equal(evaluateEvidenceForCurrentAnalysis({ snapId: 'SNAP-001', ownerId: 'other',
    evidenceVersion: 7 }, fixture()).reason, 'OWNER_MISMATCH');
});
test('26: path traversal and cross-owner GCS references blocked', async () => {
  const gcs = new MemoryGcs();
  await expectCode(verifyPinnedGcsObject(gcs, { ownerUid: owner, bucket,
    objectPath: 'vqc-film/users/someone_else/games/s1/a.mp4',
    declaredSha256: sha(gcs.contents), maxBytes: 1000 }), 'FORBIDDEN_NAMESPACE');
  await expectCode(verifyPinnedGcsObject(gcs, { ownerUid: owner, bucket,
    objectPath: `vqc-film/users/${owner}/../other/file`,
    declaredSha256: sha(gcs.contents), maxBytes: 1000 }), 'FORBIDDEN_NAMESPACE');
});
test('27: stream size mismatch and wrong hash blocked', async () => {
  const gcs = new MemoryGcs(); gcs.wrongSize = true;
  await expectCode(verifyPinnedGcsObject(gcs, { ownerUid: owner, bucket, objectPath: path,
    declaredSha256: sha(gcs.contents), maxBytes: 1000 }), 'SIZE_MISMATCH');
  gcs.wrongSize = false;
  await expectCode(verifyPinnedGcsObject(gcs, { ownerUid: owner, bucket, objectPath: path,
    declaredSha256: sha('bad content'), maxBytes: 1000 }), 'HASH_MISMATCH');
});
test('28: GOLD/HOLDOUT objects never eligible for physical deletion', async () => {
  const locks = new MemoryLock();
  const key = gcsObjectLockKey(bucket, path, '42');
  locks.lease(key, { isHoldout: true });
  assert.equal(await locks.reserveDeletion(key), 'PROTECTED');
  locks.lease(key, { isHoldout: false, isGold: true });
  assert.equal(await locks.reserveDeletion(key), 'PROTECTED');
});
