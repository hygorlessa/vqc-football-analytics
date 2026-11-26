import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CANONICAL_SNAP_FRAME_OFFSETS,
  VideoProcessingService
} from '../server/services/videoProcessingService';
import { CloudStorageService } from '../server/services/cloudStorageService';
import { createUnanalyzedSnap, type ClipRecord } from '../server/types/football';
import { FrameExtractionError, MediaProcessingError } from '../server/errors/vqcErrors';

const execFileAsync = promisify(execFile);

const LOCAL_ENV_KEYS = [
  'VQC_LOCAL_MEDIA_ROOT',
  'GCS_BUCKET',
  'GCS_BUCKET_NAME',
  'VQC_STORAGE_BUCKET',
  'NODE_ENV'
] as const;

async function generateSyntheticMp4(destPath: string, durationSeconds: number): Promise<void> {
  await execFileAsync(VideoProcessingService.getFfmpegBinary(), [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `testsrc=duration=${durationSeconds}:size=320x180:rate=30`,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    destPath
  ]);
}

function assertValidJpegFile(filePath: string): void {
  assert.equal(fs.existsSync(filePath), true, `Expected JPEG to exist at ${filePath}`);
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length > 0, `Expected non-empty JPEG at ${filePath}`);
  assert.equal(buf[0], 0xff, `Expected JPEG SOI byte 0 = 0xFF at ${filePath}`);
  assert.equal(buf[1], 0xd8, `Expected JPEG SOI byte 1 = 0xD8 at ${filePath}`);
}

async function withLocalMediaRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(LOCAL_ENV_KEYS.map((k) => [k, process.env[k]]));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-eof-local-media-'));
  process.env.VQC_LOCAL_MEDIA_ROOT = root;
  delete process.env.GCS_BUCKET;
  delete process.env.GCS_BUCKET_NAME;
  delete process.env.VQC_STORAGE_BUCKET;
  process.env.NODE_ENV = 'test';
  try {
    return await fn(root);
  } finally {
    for (const k of LOCAL_ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe('VideoProcessingService — EOF Frame-Clamping & Partial-Failure Cleanup', () => {
  it('clamps frames strictly before EOF when clipEndSeconds >= videoDurationSeconds (10.0s default window and 4.0s exact EOF)', () => {
    for (const clipEndSeconds of [10.0, 4.0, 3.99]) {
      const specs = VideoProcessingService.computeClampedFrameSpecs({
        clipStartSeconds: 0,
        snapMomentSeconds: 2.0,
        clipEndSeconds,
        videoDurationSeconds: 4.0
      });

      assert.ok(specs.length > 0, `Expected frames for clipEndSeconds=${clipEndSeconds}`);
      for (let i = 0; i < specs.length; i++) {
        assert.ok(
          specs[i].actualTimestamp >= 0 && specs[i].actualTimestamp < 4.0,
          `Timestamp ${specs[i].actualTimestamp} must stay strictly below 4.0s EOF (clipEndSeconds=${clipEndSeconds})`
        );
        if (i > 0) {
          assert.ok(
            specs[i].actualTimestamp > specs[i - 1].actualTimestamp,
            `Expected strictly increasing deduplicated timestamps`
          );
        }
      }

      const last = specs[specs.length - 1];
      assert.equal(last.actualTimestamp, 3.9);
      assert.equal(last.clamped, true);
    }
  });

  it('handles very short clips and late clipStartSeconds safely without ever emitting timestamps >= duration or < 0', () => {
    const ultraShort = VideoProcessingService.computeClampedFrameSpecs({
      clipStartSeconds: 0,
      snapMomentSeconds: 0,
      clipEndSeconds: 0.05,
      videoDurationSeconds: 0.05
    });
    assert.equal(ultraShort.length, 1);
    assert.equal(ultraShort[0].actualTimestamp, 0);

    const shortClip = VideoProcessingService.computeClampedFrameSpecs({
      clipStartSeconds: 0,
      snapMomentSeconds: 0.1,
      clipEndSeconds: 0.2,
      videoDurationSeconds: 0.2
    });
    assert.ok(shortClip.length > 0);
    for (const spec of shortClip) {
      assert.ok(spec.actualTimestamp >= 0 && spec.actualTimestamp < 0.2);
    }

    const lateStart = VideoProcessingService.computeClampedFrameSpecs({
      clipStartSeconds: 3.95,
      snapMomentSeconds: 3.95,
      clipEndSeconds: 4.0,
      videoDurationSeconds: 4.0
    });
    assert.equal(lateStart.length, 1);
    assert.equal(lateStart[0].actualTimestamp, 3.9);
    assert.ok(lateStart[0].actualTimestamp < 4.0);
  });

  it('preserves all 24 canonical frame offsets intact when the clip has headroom before EOF', () => {
    const specs = VideoProcessingService.computeClampedFrameSpecs({
      clipStartSeconds: 0,
      snapMomentSeconds: 3.0,
      clipEndSeconds: 8.0,
      videoDurationSeconds: 10.0
    });

    assert.equal(specs.length, CANONICAL_SNAP_FRAME_OFFSETS.length);
    assert.equal(specs.length, 24);
    assert.deepEqual(
      specs.map((s) => s.requestedRelativeOffset),
      CANONICAL_SNAP_FRAME_OFFSETS.map((o) => o.offsetSeconds)
    );
    assert.ok(specs.every((s) => !s.clamped));
  });

  it('extracts valid non-empty JPEGs with real FFmpeg on a synthetic 4.0s MP4 for clipEndSeconds=10.0 and 4.0', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-eof-ffmpeg-'));
    try {
      const sourceVideoPath = path.join(tmpDir, 'synthetic_4s.mp4');
      await generateSyntheticMp4(sourceVideoPath, 4.0);

      const probed = await VideoProcessingService.probeLocalVideo(sourceVideoPath);
      assert.ok(probed.durationSeconds >= 3.9 && probed.durationSeconds <= 4.1);

      for (const clipEndSeconds of [10.0, 4.0]) {
        const specs = VideoProcessingService.computeClampedFrameSpecs({
          clipStartSeconds: 0,
          snapMomentSeconds: 2.0,
          clipEndSeconds,
          videoDurationSeconds: probed.durationSeconds
        });
        assert.ok(specs.length >= 15);
        assert.ok(specs.every((s) => s.actualTimestamp < probed.durationSeconds));

        for (let i = 0; i < specs.length; i++) {
          const outPath = path.join(tmpDir, `end_${clipEndSeconds}_f_${i}.jpg`);
          await VideoProcessingService.extractSingleFrameJpeg({
            sourceVideoPath,
            outputJpegPath: outPath,
            timestampSeconds: specs[i].actualTimestamp
          });
          assertValidJpegFile(outPath);
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('processSnapMedia succeeds on a 4.0s MP4 with default 10s clipEndSeconds and leaves zero orphaned artifacts on mid-extraction or mid-upload failures', async () => {
    await withLocalMediaRoot(async (root) => {
      const userId = 'coach_eof_test';
      const gameId = 'GAME-EOF-1';
      const clipId = 'CLIP-EOF-1';
      const clipObjectPath = CloudStorageService.buildStorageObjectPath({
        userId,
        gameId,
        clipId,
        filename: 'short_4s.mp4'
      });
      const masterClipLocalPath = CloudStorageService.resolveLocalWritePath(clipObjectPath);
      await generateSyntheticMp4(masterClipLocalPath, 4.0);
      const sizeBytes = fs.statSync(masterClipLocalPath).size;

      const clip: ClipRecord = {
        clipId,
        gameId,
        ownerId: userId,
        originalFilename: 'short_4s.mp4',
        filename: 'short_4s.mp4',
        mimeType: 'video/mp4',
        sizeBytes,
        storageBucket: 'LOCAL',
        storageObjectPath: clipObjectPath,
        gcsUri: '',
        uploadStatus: 'UPLOADED',
        videoProcessingStatus: 'PENDING',
        mediaProcessingStatus: 'UPLOADED',
        analysisStatus: 'UPLOADED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const makeSnap = (snapId: string) => ({
        ...createUnanalyzedSnap({
          snapId,
          gameId,
          clipId,
          ownerId: userId,
          clipFile: 'short_4s.mp4',
          opponent: 'Test Opp',
          targetUnit: 'DEFENSE'
        }),
        clipStartSeconds: 0,
        snapMomentSeconds: 2.0,
        clipEndSeconds: 10.0
      });

      // 1. Happy path: 4.0s clip with finalize-upload's default 10s window succeeds cleanly
      const snapOk = makeSnap('SNAP-EOF-OK');
      const okResult = await VideoProcessingService.processSnapMedia({
        userId,
        clip,
        snap: snapOk
      });
      assert.ok(okResult.extractedFrames.length >= 15);
      assert.ok(
        okResult.extractedFrames.every(
          (f) =>
            f.timestampSeconds < okResult.probedMetadata.durationSeconds &&
            typeof f.actualTimestamp === 'number' &&
            f.actualTimestamp < okResult.probedMetadata.durationSeconds
        )
      );
      const savedSubClip = CloudStorageService.resolveLocalMediaPath('LOCAL', okResult.snapClipObjectPath);
      assert.ok(savedSubClip && fs.statSync(savedSubClip).size > 0);
      for (const frame of okResult.extractedFrames) {
        const savedFrame = CloudStorageService.resolveLocalMediaPath('LOCAL', frame.storageObjectPath);
        assert.ok(savedFrame, `Expected extracted frame ${frame.storageObjectPath} on disk`);
        assertValidJpegFile(savedFrame);
      }

      // 2. Mid-extraction failure: no sub-clip or frame artifacts are uploaded at all
      const snapExtractFail = makeSnap('SNAP-EOF-EXTRACT-FAIL');
      const snapExtractFailDir = path.join(
        root,
        'vqc-film',
        'users',
        userId,
        'games',
        gameId,
        'snaps',
        snapExtractFail.snapId
      );
      const originalExtract = VideoProcessingService.extractSingleFrameJpeg;
      let extractCalls = 0;
      VideoProcessingService.extractSingleFrameJpeg = async (p) => {
        extractCalls++;
        if (extractCalls === 4) {
          throw new FrameExtractionError('Simulated FFmpeg failure at frame #4', true);
        }
        return originalExtract.call(VideoProcessingService, p);
      };
      try {
        await assert.rejects(
          () =>
            VideoProcessingService.processSnapMedia({
              userId,
              clip,
              snap: snapExtractFail
            }),
          (err: any) => err instanceof FrameExtractionError
        );
      } finally {
        VideoProcessingService.extractSingleFrameJpeg = originalExtract;
      }
      assert.equal(
        fs.existsSync(snapExtractFailDir),
        false,
        'Mid-extraction failure must not upload partial sub-clip or frame artifacts'
      );
      assert.equal(fs.existsSync(masterClipLocalPath), true, 'Master clip must remain intact');

      // 3. Mid-upload failure: already-uploaded sub-clip + earlier frames are rolled back cleanly
      const snapUploadFail = makeSnap('SNAP-EOF-UPLOAD-FAIL');
      const snapUploadFailSubClip = CloudStorageService.buildSnapClipObjectPath({
        userId,
        gameId,
        snapId: snapUploadFail.snapId
      });
      const snapUploadFailFrame0 = CloudStorageService.buildSnapFrameObjectPath({
        userId,
        gameId,
        snapId: snapUploadFail.snapId,
        frameIndex: 0
      });
      const snapUploadFailFrame1 = CloudStorageService.buildSnapFrameObjectPath({
        userId,
        gameId,
        snapId: snapUploadFail.snapId,
        frameIndex: 1
      });

      const originalUpload = CloudStorageService.uploadLocalFile;
      let uploadCalls = 0;
      CloudStorageService.uploadLocalFile = async (p) => {
        uploadCalls++;
        // Call 1 = sub-clip, Call 2 = frame 0, Call 3 = frame 1, Call 4 = fail on frame 2
        if (uploadCalls === 4) {
          throw new Error('Simulated GCS transient upload error on frame #3');
        }
        return originalUpload.call(CloudStorageService, p);
      };
      try {
        await assert.rejects(
          () =>
            VideoProcessingService.processSnapMedia({
              userId,
              clip,
              snap: snapUploadFail
            }),
          (err: any) =>
            err instanceof MediaProcessingError && err.errorCode === 'FRAME_UPLOAD_FAILED'
        );
      } finally {
        CloudStorageService.uploadLocalFile = originalUpload;
      }

      assert.equal(
        CloudStorageService.resolveLocalMediaPath('LOCAL', snapUploadFailSubClip),
        null,
        'Uploaded sub-clip must be rolled back after mid-upload failure'
      );
      assert.equal(
        CloudStorageService.resolveLocalMediaPath('LOCAL', snapUploadFailFrame0),
        null,
        'Uploaded frame #1 must be rolled back after mid-upload failure'
      );
      assert.equal(
        CloudStorageService.resolveLocalMediaPath('LOCAL', snapUploadFailFrame1),
        null,
        'Uploaded frame #2 must be rolled back after mid-upload failure'
      );
      assert.equal(fs.existsSync(masterClipLocalPath), true, 'Master clip must remain intact');
    });
  });
});
