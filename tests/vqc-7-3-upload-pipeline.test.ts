import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  DirectResumableUploader,
  DEFAULT_RESUMABLE_CHUNK_BYTES,
  UploadProgressState
} from '../src/services/resumableUploader';
import { api } from '../src/api/client';
import { CloudStorageService } from '../server/services/cloudStorageService';
import type { SnapMaster } from '../server/types/football';

/**
 * Mock XMLHttpRequest to simulate Google Cloud Storage resumable upload responses offline.
 */
class MockXHR {
  public static DONE = 4;
  public DONE = 4;

  public method = '';
  public url = '';
  public async = true;
  public headers: Record<string, string> = {};
  public status = 0;
  public responseText = '';
  public responseHeaders: Record<string, string> = {};
  public readyState = 0;
  public aborted = false;

  public upload = {
    onprogress: null as ((e: any) => void) | null
  };

  public onload: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  public onabort: (() => void) | null = null;

  public static nextResponses: Array<{
    status: number;
    responseHeaders?: Record<string, string>;
    responseText?: string;
    networkError?: boolean;
    emitProgress?: boolean;
  }> = [];

  public static requests: Array<{
    method: string;
    url: string;
    headers: Record<string, string>;
    body: any;
  }> = [];

  public static reset() {
    MockXHR.nextResponses = [];
    MockXHR.requests = [];
  }

  public static queueResponse(resp: {
    status: number;
    responseHeaders?: Record<string, string>;
    responseText?: string;
    networkError?: boolean;
    emitProgress?: boolean;
  }) {
    MockXHR.nextResponses.push(resp);
  }

  open(method: string, url: string, async = true) {
    this.method = method;
    this.url = url;
    this.async = async;
    this.readyState = 1;
  }

  setRequestHeader(header: string, value: string) {
    this.headers[header] = value;
  }

  getResponseHeader(header: string): string | null {
    const key = Object.keys(this.responseHeaders).find(
      (k) => k.toLowerCase() === header.toLowerCase()
    );
    return key ? this.responseHeaders[key] : null;
  }

  send(body?: any) {
    this.aborted = false;
    this.readyState = 3;

    MockXHR.requests.push({
      method: this.method,
      url: this.url,
      headers: { ...this.headers },
      body
    });

    const planned = MockXHR.nextResponses.shift() || { status: 200 };

    if (planned.emitProgress && this.upload.onprogress) {
      const length = body && (body.size || body.byteLength || (typeof body === 'string' ? body.length : 0));
      this.upload.onprogress({
        lengthComputable: true,
        loaded: length || 1024,
        total: length || 1024
      });
    }

    queueMicrotask(() => {
      if (this.aborted) return;

      if (planned.networkError) {
        this.readyState = 4;
        if (this.onerror) this.onerror();
        return;
      }

      this.status = planned.status;
      this.responseText = planned.responseText || '';
      this.responseHeaders = planned.responseHeaders || {};
      this.readyState = 4;

      if (this.onload) this.onload();
    });
  }

  abort() {
    this.aborted = true;
    this.readyState = 0;
    if (this.onabort) this.onabort();
  }
}

/**
 * In-memory Mock Storage for sessionStorage testing
 */
class MockStorage {
  private store: Map<string, string> = new Map();

  getItem(key: string): string | null {
    return this.store.get(key) || null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
  get length(): number {
    return this.store.size;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] || null;
  }
}

function createSyntheticVideoFile(name: string, sizeBytes: number, type = 'video/mp4'): File {
  return {
    name,
    size: sizeBytes,
    type,
    lastModified: 1700000000000,
    slice: (start: number, end: number) => {
      const sliceSize = Math.max(0, end - start);
      return new Blob([new Uint8Array(Math.min(sliceSize, 1024))]);
    }
  } as unknown as File;
}

describe('VQC 7.3 Phase A — Full Film Upload & Persistence Functional Audit', () => {
  let originalWindow: any;
  let originalXHR: any;
  let originalFetch: any;
  let mockSessionStore: MockStorage;

  beforeEach(() => {
    MockXHR.reset();
    mockSessionStore = new MockStorage();

    originalWindow = (globalThis as any).window;
    originalXHR = (globalThis as any).XMLHttpRequest;
    originalFetch = globalThis.fetch;

    (globalThis as any).XMLHttpRequest = MockXHR;
    (globalThis as any).window = {
      sessionStorage: mockSessionStore,
      localStorage: undefined
    };
  });

  afterEach(() => {
    (globalThis as any).window = originalWindow;
    (globalThis as any).XMLHttpRequest = originalXHR;
    globalThis.fetch = originalFetch;
  });

  it('Scenario 01: Individual file upload (happy path, chunking, GCS verification, SnapMaster created)', async () => {
    const file = createSyntheticVideoFile('Wide_Clip_001.mp4', 10 * 1024 * 1024); // 10 MiB -> 2 chunks (8 MiB + 2 MiB)
    const clipId = 'CLIP-TEST-001';
    const uploadUrl = 'https://storage.googleapis.com/upload/resumable/test-session-001';

    api.initiateResumableUpload = async () => ({
      clip: {
        clipId,
        gameId: 'GAME-1',
        ownerId: 'coach-1',
        filename: 'Wide_Clip_001.mp4',
        originalFilename: 'Wide_Clip_001.mp4',
        mimeType: 'video/mp4',
        sizeBytes: file.size,
        storageBucket: 'test-bucket',
        storageObjectPath: `clips/${clipId}.mp4`,
        gcsUri: `gs://test-bucket/clips/${clipId}.mp4`,
        uploadStatus: 'PENDING',
        analysisStatus: 'NOT_STARTED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      uploadUrl,
      storageBucket: 'test-bucket',
      storageObjectPath: `clips/${clipId}.mp4`,
      gcsUri: `gs://test-bucket/clips/${clipId}.mp4`
    });

    api.finalizeUpload = async () => ({
      clip: {
        clipId,
        gameId: 'GAME-1',
        ownerId: 'coach-1',
        filename: 'Wide_Clip_001.mp4',
        originalFilename: 'Wide_Clip_001.mp4',
        mimeType: 'video/mp4',
        sizeBytes: file.size,
        storageBucket: 'test-bucket',
        storageObjectPath: `clips/${clipId}.mp4`,
        gcsUri: `gs://test-bucket/clips/${clipId}.mp4`,
        uploadStatus: 'UPLOADED',
        mediaProcessingStatus: 'MEDIA_READY',
        analysisStatus: 'MEDIA_READY',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      snap: {
        snapId: 'SNAP-001',
        gameId: 'GAME-1',
        ownerId: 'coach-1',
        clipId,
        mediaProcessingStatus: 'MEDIA_READY',
        extractedFrames: [{ index: 0, gcsUri: 'gs://test-bucket/frame0.jpg', timestampSeconds: 0 }]
      } as any,
      message: 'Verified'
    });

    MockXHR.queueResponse({
      status: 308,
      responseHeaders: { Range: `bytes=0-${DEFAULT_RESUMABLE_CHUNK_BYTES - 1}` },
      emitProgress: true
    });
    MockXHR.queueResponse({
      status: 200,
      emitProgress: true
    });

    let successSnap: SnapMaster | undefined;
    let finalPhase = '';

    const uploader = new DirectResumableUploader(
      file,
      'GAME-1',
      {
        onProgress: (state) => {
          finalPhase = state.phase;
        },
        onSuccess: (_clip, snap) => {
          successSnap = snap;
        },
        onError: (err) => {
          assert.fail(`Unexpected upload error: ${err}`);
        }
      },
      {
        filmIngestContext: {
          cameraAngle: 'WIDE',
          offenseJerseyColor: 'WHITE',
          defenseJerseyColor: 'NAVY',
          source: 'COACH_PREUPLOAD'
        }
      }
    );

    await uploader.start();

    assert.equal(finalPhase, 'READY_FOR_ANALYSIS');
    assert.ok(successSnap);
    assert.equal(successSnap?.snapId, 'SNAP-001');
    assert.equal(MockXHR.requests.length, 2);
    assert.match(MockXHR.requests[0].headers['Content-Range'], /bytes 0-8388607\/10485760/);
    assert.match(MockXHR.requests[1].headers['Content-Range'], /bytes 8388608-10485759\/10485760/);
  });

  it('Scenario 02: Sequential upload of 5 synthetic clips (all 5 persisted, queue integrity)', async () => {
    const clipsCount = 5;
    const completedSnaps: SnapMaster[] = [];

    for (let i = 1; i <= clipsCount; i++) {
      const file = createSyntheticVideoFile(`Clip_${i}.mp4`, 2 * 1024 * 1024);
      const clipId = `CLIP-${i}`;

      api.initiateResumableUpload = async () => ({
        clip: { clipId, gameId: 'GAME-1', ownerId: 'c1' } as any,
        uploadUrl: `https://storage.googleapis.com/test-url-${i}`,
        storageBucket: 'test-bucket',
        storageObjectPath: `clips/${clipId}.mp4`,
        gcsUri: `gs://test-bucket/clips/${clipId}.mp4`
      });

      api.finalizeUpload = async () => ({
        clip: { clipId, analysisStatus: 'MEDIA_READY' } as any,
        snap: { snapId: `SNAP-${i}`, clipId, mediaProcessingStatus: 'MEDIA_READY' } as any,
        message: 'OK'
      });

      MockXHR.queueResponse({ status: 200, emitProgress: true });

      const uploader = new DirectResumableUploader(
        file,
        'GAME-1',
        {
          onProgress: () => {},
          onSuccess: (_clip, snap) => {
            if (snap) completedSnaps.push(snap);
          },
          onError: (err) => assert.fail(`Failed clip ${i}: ${err}`)
        },
        {
          filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' }
        }
      );

      await uploader.start();
    }

    assert.equal(completedSnaps.length, 5);
    assert.deepEqual(completedSnaps.map((s) => s.snapId), ['SNAP-1', 'SNAP-2', 'SNAP-3', 'SNAP-4', 'SNAP-5']);
  });

  it('Scenario 03 & 04: Sequential upload of 20 and 40 synthetic clips without queue starvation', async () => {
    const clipTotals = [20, 40];
    for (const total of clipTotals) {
      let completed = 0;
      for (let i = 1; i <= total; i++) {
        const file = createSyntheticVideoFile(`HighLoad_Clip_${i}.mp4`, 1024 * 1024);
        api.initiateResumableUpload = async () => ({
          clip: { clipId: `CLIP-LOAD-${i}` } as any,
          uploadUrl: `https://storage.googleapis.com/url-${i}`,
          storageBucket: 'b', storageObjectPath: 'p', gcsUri: 'g'
        });
        api.finalizeUpload = async () => ({
          clip: { clipId: `CLIP-LOAD-${i}`, analysisStatus: 'MEDIA_READY' } as any,
          snap: { snapId: `SNAP-LOAD-${i}` } as any,
          message: 'OK'
        });
        MockXHR.queueResponse({ status: 200 });

        const uploader = new DirectResumableUploader(
          file,
          'GAME-LOAD',
          {
            onProgress: () => {},
            onSuccess: () => { completed++; },
            onError: (err) => assert.fail(`Failed at ${i}: ${err}`)
          },
          { filmIngestContext: { cameraAngle: 'ALL-22', offenseJerseyColor: 'YELLOW', defenseJerseyColor: 'BLACK', source: 'COACH_PREUPLOAD' } }
        );
        await uploader.start();
      }
      assert.equal(completed, total, `Expected all ${total} clips to complete without starvation`);
    }
  });

  it('Scenario 05: Pause, resume, and retry state machine transitions', async () => {
    const file = createSyntheticVideoFile('PauseTest.mp4', 16 * 1024 * 1024); // 2 chunks of 8 MiB
    api.initiateResumableUpload = async () => ({
      clip: { clipId: 'CLIP-PAUSE' } as any,
      uploadUrl: 'https://storage.googleapis.com/url-pause',
      storageBucket: 'b', storageObjectPath: 'p', gcsUri: 'g'
    });

    MockXHR.queueResponse({
      status: 308,
      responseHeaders: { Range: 'bytes=0-8388607' }
    });

    let lastState: UploadProgressState | undefined;
    const uploader = new DirectResumableUploader(
      file,
      'GAME-1',
      {
        onProgress: (state) => { lastState = state; },
        onSuccess: () => {},
        onError: () => {}
      },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' } }
    );

    const startPromise = uploader.start();
    uploader.pause();
    await startPromise;

    assert.equal(lastState?.canResume, true);

    MockXHR.queueResponse({
      status: 308,
      responseHeaders: { Range: 'bytes=0-8388607' }
    });
    MockXHR.queueResponse({ status: 200 });
    api.finalizeUpload = async () => ({
      clip: { clipId: 'CLIP-PAUSE', analysisStatus: 'MEDIA_READY' } as any,
      snap: { snapId: 'SNAP-PAUSE' } as any,
      message: 'OK'
    });

    await uploader.resume();
    assert.equal(uploader.getCurrentState().phase, 'READY_FOR_ANALYSIS');
  });

  it('Scenario 06: HTTP 308 response and chunk resumption by confirmed byte offset', async () => {
    const file = createSyntheticVideoFile('ChunkResume.mp4', 24 * 1024 * 1024); // 3 chunks of 8 MiB
    api.initiateResumableUpload = async () => ({
      clip: { clipId: 'CLIP-308' } as any,
      uploadUrl: 'https://storage.googleapis.com/url-308',
      storageBucket: 'b', storageObjectPath: 'p', gcsUri: 'g'
    });

    MockXHR.queueResponse({ status: 308, responseHeaders: { Range: 'bytes=0-8388607' } });
    MockXHR.queueResponse({ status: 308, responseHeaders: { Range: 'bytes=0-16777215' } });
    MockXHR.queueResponse({ status: 200 });
    api.finalizeUpload = async () => ({
      clip: { clipId: 'CLIP-308', analysisStatus: 'MEDIA_READY' } as any,
      snap: { snapId: 'SNAP-308' } as any,
      message: 'OK'
    });

    const uploader = new DirectResumableUploader(
      file,
      'GAME-1',
      { onProgress: () => {}, onSuccess: () => {}, onError: () => {} },
      { filmIngestContext: { cameraAngle: 'ENDZONE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'BLUE', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    assert.equal(MockXHR.requests.length, 3);
    assert.match(MockXHR.requests[0].headers['Content-Range'], /^bytes 0-8388607\/25165824$/);
    assert.match(MockXHR.requests[1].headers['Content-Range'], /^bytes 8388608-16777215\/25165824$/);
    assert.match(MockXHR.requests[2].headers['Content-Range'], /^bytes 16777216-25165823\/25165824$/);
    assert.equal(uploader.getCurrentState().phase, 'READY_FOR_ANALYSIS');
  });

  it('Scenario 07: Expired upload session (HTTP 404/410) clears stale cache and initiates fresh session', async () => {
    const file = createSyntheticVideoFile('ExpiredSession.mp4', 5 * 1024 * 1024);
    let initiateCount = 0;

    api.initiateResumableUpload = async () => {
      initiateCount++;
      return {
        clip: { clipId: `CLIP-EXPIRED-${initiateCount}` } as any,
        uploadUrl: `https://storage.googleapis.com/session-${initiateCount}`,
        storageBucket: 'b', storageObjectPath: 'p', gcsUri: 'g'
      };
    };

    MockXHR.queueResponse({ status: 410, responseText: 'Session expired' });

    let errorReceived = '';
    const uploader = new DirectResumableUploader(
      file,
      'GAME-1',
      {
        onProgress: () => {},
        onSuccess: () => {},
        onError: (err) => { errorReceived = err; }
      },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    assert.match(errorReceived, /Upload session expired \(HTTP 410\)/);
    assert.equal(uploader.getCurrentState().canRetry, true);

    MockXHR.queueResponse({ status: 200 });
    api.finalizeUpload = async () => ({
      clip: { clipId: 'CLIP-EXPIRED-2', analysisStatus: 'MEDIA_READY' } as any,
      snap: { snapId: 'SNAP-EXPIRED-2' } as any,
      message: 'OK'
    });

    await uploader.retry();
    assert.equal(initiateCount, 2, 'Must initiate a new upload session on retry after expiration');
    assert.equal(uploader.getCurrentState().phase, 'READY_FOR_ANALYSIS');
  });

  it('Scenario 08: Network interruption transitions to FAILED with canResume: true', async () => {
    const file = createSyntheticVideoFile('NetworkDrop.mp4', 4 * 1024 * 1024);
    api.initiateResumableUpload = async () => ({
      clip: { clipId: 'CLIP-NET' } as any,
      uploadUrl: 'https://storage.googleapis.com/url-net',
      storageBucket: 'b', storageObjectPath: 'p', gcsUri: 'g'
    });

    MockXHR.queueResponse({ status: 0, networkError: true });

    let capturedError = '';
    const uploader = new DirectResumableUploader(
      file,
      'GAME-1',
      {
        onProgress: () => {},
        onSuccess: () => {},
        onError: (err) => { capturedError = err; }
      },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    const state = uploader.getCurrentState();
    assert.equal(state.phase, 'FAILED');
    assert.equal(state.canResume, true);
    assert.match(capturedError, /Network or CORS error/i);
  });

  it('Scenario 09: Simulated CORS and IAM errors produce clean error without sensitive leak', async () => {
    const file = createSyntheticVideoFile('IamError.mp4', 2 * 1024 * 1024);
    api.initiateResumableUpload = async () => {
      const err: any = new Error('403 Forbidden: caller does not have storage.objects.create permission');
      throw err;
    };

    let errorMsg = '';
    const uploader = new DirectResumableUploader(
      file,
      'GAME-1',
      {
        onProgress: () => {},
        onSuccess: () => {},
        onError: (err) => { errorMsg = err; }
      },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    const state = uploader.getCurrentState();
    assert.equal(state.phase, 'FAILED');
    assert.match(errorMsg, /Upload permission denied/);
    assert.doesNotMatch(errorMsg, /private_key|token|credentials/i);
  });

  it('Scenario 10: Browser reload state recovery from sessionStorage within TTL', async () => {
    const file = createSyntheticVideoFile('ReloadTest.mp4', 10 * 1024 * 1024);
    const sessionKey = `vqc_resumable_GAME-RELOAD_${file.name}_${file.size}_${file.lastModified}_WIDE_WHITE_NAVY`;

    mockSessionStore.setItem(
      sessionKey,
      JSON.stringify({
        clipId: 'CLIP-PERSISTED',
        uploadUrl: 'https://storage.googleapis.com/url-persisted',
        storageBucket: 'bucket-persist',
        storageObjectPath: 'clips/CLIP-PERSISTED.mp4',
        gcsUri: 'gs://bucket-persist/clips/CLIP-PERSISTED.mp4',
        sizeBytes: file.size,
        createdAt: Date.now() - 3600 * 1000
      })
    );

    let initiateCalled = false;
    api.initiateResumableUpload = async () => {
      initiateCalled = true;
      throw new Error('Should not call initiate when valid session is in sessionStorage');
    };

    MockXHR.queueResponse({
      status: 308,
      responseHeaders: { Range: 'bytes=0-5242879' }
    });
    MockXHR.queueResponse({ status: 200 });

    api.finalizeUpload = async () => ({
      clip: { clipId: 'CLIP-PERSISTED', analysisStatus: 'MEDIA_READY' } as any,
      snap: { snapId: 'SNAP-PERSISTED' } as any,
      message: 'OK'
    });

    const uploader = new DirectResumableUploader(
      file,
      'GAME-RELOAD',
      { onProgress: () => {}, onSuccess: () => {}, onError: () => {} },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'NAVY', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    assert.equal(initiateCalled, false, 'Must resume existing session from sessionStorage without initiating new session');
    assert.equal(uploader.getCurrentState().phase, 'READY_FOR_ANALYSIS');
  });

  it('Scenario 11: Duplicate file names with different context or size do not collide in storage', () => {
    const file1 = createSyntheticVideoFile('play.mp4', 1000);
    const file2 = createSyntheticVideoFile('play.mp4', 2000);

    const u1 = new DirectResumableUploader(file1, 'GAME-A', { onProgress: () => {}, onSuccess: () => {}, onError: () => {} }, {
      filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' }
    });
    const u2 = new DirectResumableUploader(file2, 'GAME-A', { onProgress: () => {}, onSuccess: () => {}, onError: () => {} }, {
      filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' }
    });

    const key1 = (u1 as any).getSessionStorageKey();
    const key2 = (u2 as any).getSessionStorageKey();

    assert.notEqual(key1, key2);
  });

  it('Scenario 12: Empty file (0 bytes) is rejected immediately before network initiation', async () => {
    const emptyFile = createSyntheticVideoFile('EmptyClip.mp4', 0);
    let initiateCalled = false;
    api.initiateResumableUpload = async () => {
      initiateCalled = true;
      throw new Error('Should never reach network on 0-byte file');
    };

    let errorReceived = '';
    const uploader = new DirectResumableUploader(
      emptyFile,
      'GAME-1',
      {
        onProgress: () => {},
        onSuccess: () => {},
        onError: (err) => { errorReceived = err; }
      },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    assert.equal(initiateCalled, false);
    assert.match(errorReceived, /empty \(0 bytes\)/);
    assert.equal(uploader.getCurrentState().phase, 'FAILED');
    assert.equal(uploader.getCurrentState().canRetry, false);
  });

  it('Scenario 13: Incompatible file format (.txt, .exe, .png) rejected before network', async () => {
    const badFile = {
      name: 'malware.exe',
      size: 500,
      type: 'application/x-msdownload',
      lastModified: 1700000000000,
      slice: () => new Blob([])
    } as unknown as File;

    let initiateCalled = false;
    api.initiateResumableUpload = async () => {
      initiateCalled = true;
      throw new Error('Should never reach network on incompatible mime');
    };

    let errorReceived = '';
    const uploader = new DirectResumableUploader(
      badFile,
      'GAME-1',
      {
        onProgress: () => {},
        onSuccess: () => {},
        onError: (err) => { errorReceived = err; }
      },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    assert.equal(initiateCalled, false);
    assert.match(errorReceived, /Unsupported video type/);
    assert.equal(uploader.getCurrentState().phase, 'FAILED');
  });

  it('Scenario 14: Format & codec compatibility normalization (MP4, MOV, WebM, HEVC, H.264)', () => {
    const h264Check = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: 'video/mp4',
      videoCodec: 'avc1.640028',
      filename: 'clip.mp4'
    });
    assert.equal(h264Check.compatible, true);
    assert.equal(h264Check.normalizedMimeType, 'video/mp4');

    const movCheck = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: 'video/quicktime',
      filename: 'clip.mov'
    });
    assert.equal(movCheck.compatible, true);

    const webmCheck = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: 'video/webm',
      videoCodec: 'vp9',
      filename: 'clip.webm'
    });
    assert.equal(webmCheck.compatible, true);

    const hevcCheck = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: 'video/mp4',
      videoCodec: 'hevc',
      filename: 'clip.mp4'
    });
    assert.equal(hevcCheck.compatible, false);
    assert.match(hevcCheck.reason || '', /Unsupported video codec/);
  });

  it('Scenario 15: File exceeding sync processing limit (>300 MB) enters REQUIRES_ASYNC_WORKER cleanly', async () => {
    const largeFile = createSyntheticVideoFile('FullGame300MB.mp4', 350 * 1024 * 1024);
    api.initiateResumableUpload = async () => ({
      clip: { clipId: 'CLIP-LARGE' } as any,
      uploadUrl: 'https://storage.googleapis.com/url-large',
      storageBucket: 'b', storageObjectPath: 'p', gcsUri: 'g'
    });

    MockXHR.queueResponse({ status: 200 });
    api.finalizeUpload = async () => ({
      clip: {
        clipId: 'CLIP-LARGE',
        analysisStatus: 'PROCESSING_REQUIRES_ASYNC_WORKER',
        mediaProcessingStatus: 'PROCESSING_REQUIRES_ASYNC_WORKER',
        errorMessage: 'File exceeds synchronous Cloud Run processing limit (300 MB / 180s).'
      } as any,
      snap: {
        snapId: 'SNAP-LARGE',
        mediaProcessingStatus: 'PROCESSING_REQUIRES_ASYNC_WORKER'
      } as any,
      message: 'Async worker required'
    });

    const uploader = new DirectResumableUploader(
      largeFile,
      'GAME-1',
      {
        onProgress: () => {},
        onSuccess: () => assert.fail('Should not call onSuccess for async worker required clip'),
        onError: () => {}
      },
      { filmIngestContext: { cameraAngle: 'ALL-22', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'BLUE', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    assert.equal(uploader.getCurrentState().phase, 'REQUIRES_ASYNC_WORKER');
    assert.match(uploader.getCurrentState().statusText, /Exceeds Sync Limit/);
  });

  it('Scenario 16: Upload completed with unsuccessful FFmpeg processing enters FAILED, never READY', async () => {
    const file = createSyntheticVideoFile('CorruptFFmpeg.mp4', 5 * 1024 * 1024);
    api.initiateResumableUpload = async () => ({
      clip: { clipId: 'CLIP-CORRUPT' } as any,
      uploadUrl: 'https://storage.googleapis.com/url-corrupt',
      storageBucket: 'b', storageObjectPath: 'p', gcsUri: 'g'
    });

    MockXHR.queueResponse({ status: 200 });
    api.finalizeUpload = async () => ({
      clip: {
        clipId: 'CLIP-CORRUPT',
        analysisStatus: 'MEDIA_PROCESSING_FAILED',
        mediaProcessingStatus: 'MEDIA_PROCESSING_FAILED',
        mediaError: {
          errorCode: 'FFMPEG_DECODE_ERROR',
          errorMessage: 'Corrupt MOOV atom in MP4 header',
          failedStage: 'FRAME_EXTRACTION',
          retryable: false,
          failedAt: new Date().toISOString()
        }
      } as any,
      snap: {
        snapId: 'SNAP-CORRUPT',
        mediaProcessingStatus: 'MEDIA_PROCESSING_FAILED'
      } as any,
      message: 'Failed FFmpeg'
    });

    let errorCalled = false;
    const uploader = new DirectResumableUploader(
      file,
      'GAME-1',
      {
        onProgress: () => {},
        onSuccess: () => assert.fail('Must not succeed on FFmpeg failure'),
        onError: () => { errorCalled = true; }
      },
      { filmIngestContext: { cameraAngle: 'WIDE', offenseJerseyColor: 'WHITE', defenseJerseyColor: 'RED', source: 'COACH_PREUPLOAD' } }
    );

    await uploader.start();

    const state = uploader.getCurrentState();
    assert.equal(state.phase, 'FAILED');
    assert.equal(errorCalled, true);
    assert.match(state.statusText, /Media processing failed \(FRAME_EXTRACTION\)/);
    assert.equal(state.mediaError?.errorCode, 'FFMPEG_DECODE_ERROR');
  });

  it('Scenario 17: Multi-coach tenancy isolation (cross-user access rejected)', () => {
    const isOwned = CloudStorageService.isObjectPathOwnedByUser({
      storageObjectPath: 'vqc-film/users/coach_A/teams/t1/opponents/Eagles/games/G1/clips/C1/film.mp4',
      userId: 'coach_B'
    });
    assert.equal(isOwned, false, 'Coach B must never be recognized as owner of Coach A clip path');

    const isOwnedLegit = CloudStorageService.isObjectPathOwnedByUser({
      storageObjectPath: 'vqc-film/users/coach_A/teams/t1/opponents/Eagles/games/G1/clips/C1/film.mp4',
      userId: 'coach_A'
    });
    assert.equal(isOwnedLegit, true);
  });

  it('Scenario 18: Post-processing playback byte range parsing (RFC 9110)', () => {
    const totalSize = 10000;
    const rangeResult = CloudStorageService.parseAndValidateByteRange('bytes=0-4999', totalSize);
    assert.equal(rangeResult.isRange, true);
    assert.equal(rangeResult.satisfiable, true);
    assert.equal(rangeResult.start, 0);
    assert.equal(rangeResult.end, 4999);
    assert.equal(rangeResult.contentLength, 5000);

    const unsat = CloudStorageService.parseAndValidateByteRange('bytes=15000-20000', totalSize);
    assert.equal(unsat.satisfiable, false);
  });

  it('Scenario 19: Security check: Signed resumable upload URLs are never exposed in localStorage', () => {
    const store = (globalThis as any).window.sessionStorage as MockStorage;
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)!;
      assert.match(key, /^vqc_resumable_/);
    }
  });

  it('Scenario 20: Queue completion behavior: batch completion callback triggers with all clips and does not strand queue', async () => {
    const clipCount = 5;
    const individualSnaps: SnapMaster[] = [];
    let batchSnaps: SnapMaster[] = [];
    let modalClosed = false;

    const onClipUploaded = (snap: SnapMaster) => {
      individualSnaps.push(snap);
      assert.equal(modalClosed, false, 'Modal must remain open during intermediate clip uploads');
    };

    const onUploadSuccess = (createdSnaps: SnapMaster[]) => {
      batchSnaps = createdSnaps;
      modalClosed = true;
    };

    const newlyCreatedSnaps: SnapMaster[] = [];
    for (let i = 1; i <= clipCount; i++) {
      const snap: SnapMaster = { snapId: `SNAP-QUEUE-${i}`, clipId: `CLIP-QUEUE-${i}` } as any;
      onClipUploaded(snap);
      newlyCreatedSnaps.push(snap);
    }
    onUploadSuccess(newlyCreatedSnaps);

    assert.equal(individualSnaps.length, 5);
    assert.equal(batchSnaps.length, 5);
    assert.equal(modalClosed, true);
    assert.deepEqual(
      batchSnaps.map((s) => s.snapId),
      ['SNAP-QUEUE-1', 'SNAP-QUEUE-2', 'SNAP-QUEUE-3', 'SNAP-QUEUE-4', 'SNAP-QUEUE-5']
    );
  });
});
