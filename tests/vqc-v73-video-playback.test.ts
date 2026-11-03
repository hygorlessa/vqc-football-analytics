import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import express from 'express';
import http from 'node:http';
import {
  CloudStorageService,
  MediaPlaybackStatus
} from '../server/services/cloudStorageService';
import {
  MediaSessionManager,
  FirestoreDbLike,
  mergeRevocationStatesMonotonically,
  hasVerifiableMediaSessionCookie,
  createMediaSessionToken,
  verifyMediaSessionToken,
  verifyMediaSessionCookieFromHeader,
  revokeMediaSessionToken,
  revokeMediaSessionFromCookieHeader,
  revokeMediaSessionForUser,
  issueMediaSessionCookie,
  clearMediaSessionCookie,
  simulateServerRestartForMediaAuth,
  hasForbiddenQueryCredential,
  requireAuth
} from '../server/middleware/authMiddleware';
import { createUnanalyzedSnap, ClipRecord, SnapMaster } from '../server/types/football';
import { api, buildAuthenticatedMediaUrl } from '../src/api/client';
import { executeSignOutWithMediaCleanup } from '../src/auth/AuthContext';
import {
  describeMediaPlaybackState,
  canCoachConfirmSnapMoment
} from '../src/components/FilmPlayer';

function makeClip(overrides: Partial<ClipRecord> = {}): ClipRecord {
  const ownerId = overrides.ownerId || 'user-alpha';
  const gameId = overrides.gameId || 'GAME-100';
  const clipId = overrides.clipId || 'CLIP-100';
  const filename = overrides.filename || 'Wide_-_Clip_001.mp4';
  return {
    clipId,
    gameId,
    ownerId,
    teamId: 'team-1',
    opponentId: 'Eagles',
    filename,
    originalFilename: overrides.originalFilename || 'Wide - Clip 001.mp4',
    mimeType: 'video/mp4',
    videoCodec: 'h264',
    sizeBytes: 3615182,
    durationSeconds: 9.5,
    storageBucket: 'analise-de-videos-vqc',
    storageObjectPath: `vqc-film/users/${ownerId}/teams/team-1/opponents/Eagles/games/${gameId}/clips/${clipId}/${filename}`,
    gcsUri: `gs://analise-de-videos-vqc/vqc-film/users/${ownerId}/teams/team-1/opponents/Eagles/games/${gameId}/clips/${clipId}/${filename}`,
    uploadStatus: 'UPLOADED',
    mediaProcessingStatus: 'MEDIA_READY',
    analysisStatus: 'MEDIA_READY',
    createdAt: '2026-10-10T12:00:00.000Z',
    updatedAt: '2026-10-10T12:00:00.000Z',
    ...overrides
  };
}

function makeSnap(overrides: Partial<SnapMaster> = {}): SnapMaster {
  const ownerId = overrides.ownerId || 'user-alpha';
  const gameId = overrides.gameId || 'GAME-100';
  const snapId = overrides.snapId || 'GAME-100-S001';
  const base = createUnanalyzedSnap({
    snapId,
    gameId,
    ownerId,
    clipId: 'CLIP-100',
    clipFile: 'Wide - Clip 001.mp4',
    opponent: 'Eagles',
    targetUnit: 'DEFENSE',
    snapMomentSeconds: 3.0
  });
  return {
    ...base,
    mediaProcessingStatus: 'MEDIA_READY',
    snapClipObjectPath: `vqc-film/users/${ownerId}/games/${gameId}/snaps/${snapId}/clip.mp4`,
    extractedFrames: [
      {
        index: 0,
        timestampSeconds: 1.5,
        offsetFromSnapSeconds: -1.5,
        phase: 'PRE-SNAP',
        label: 'Pre-Snap -1.5s',
        storageBucket: 'analise-de-videos-vqc',
        storageObjectPath: `vqc-film/users/${ownerId}/games/${gameId}/snaps/${snapId}/frames/frame_01.jpg`,
        gcsUri: `gs://analise-de-videos-vqc/vqc-film/users/${ownerId}/games/${gameId}/snaps/${snapId}/frames/frame_01.jpg`,
        evidenceVersion: 1
      }
    ],
    ...overrides
  };
}

describe('VQC 7.3.0 — Video Player & Media Integrity Suite', () => {
  beforeEach(() => {
    mock.method(CloudStorageService, 'getSignedReadUrl', async () => {
      throw new Error('TEST_SIGNING_UNAVAILABLE');
    });
  });

  afterEach(() => mock.restoreAll());

  it('keeps test-lifecycle detection out of the production storage service', () => {
    const serviceSource = fs.readFileSync(
      path.resolve(process.cwd(), 'server/services/cloudStorageService.ts'),
      'utf8'
    );

    assert.doesNotMatch(serviceSource, /npm_lifecycle_event/);
    assert.doesNotMatch(serviceSource, /process\.argv\.some\([^\n]+--test/);
  });

  // 1. Vídeo com URL assinada válida
  it('1. resolves a playable video with a short-lived V4 signed HTTPS URL when signing succeeds', async () => {
    const clip = makeClip();
    const snap = makeSnap();

    const result = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip }),
        getGameClips: async () => [clip],
        inspectObject: async () => ({
          status: 'AVAILABLE',
          sizeBytes: clip.sizeBytes,
          contentType: 'video/mp4'
        }),
        getSignedReadUrl: async ({ storageObjectPath }) =>
          `https://storage.googleapis.com/analise-de-videos-vqc/${storageObjectPath}?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Expires=1800&X-Goog-Signature=deadbeef`
      }
    });

    assert.equal(result.httpStatus, 200);
    assert.equal(result.body.mediaStatus, 'PLAYABLE');
    assert.equal(result.body.deliveryMode, 'SIGNED_URL');
    assert.equal(result.body.activeSource, 'PRIMARY_CLIP');
    assert.equal(result.body.canConfirmSnapMoment, true);
    assert.ok(result.body.playbackUrl.startsWith('https://storage.googleapis.com/'));
    assert.ok(result.body.snapClipUrl?.startsWith('https://storage.googleapis.com/'));

    const clientUrl = await buildAuthenticatedMediaUrl(result.body.playbackUrl);
    assert.equal(clientUrl, result.body.playbackUrl);
  });

  // 2. Falha na geração da URL assinada
  it('2. falls back to authenticated Range stream when V4 signed URL generation fails, or reports SIGNED_URL_UNAVAILABLE_OR_EXPIRED when fallback is disabled', async () => {
    const clip = makeClip();
    const snap = makeSnap({ snapClipObjectPath: undefined });

    const withStreamFallback = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap,
      allowStreamFallback: true,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip }),
        getGameClips: async () => [clip],
        inspectObject: async () => ({
          status: 'AVAILABLE',
          sizeBytes: clip.sizeBytes,
          contentType: 'video/mp4'
        }),
        getSignedReadUrl: async () => {
          throw new Error('SigningError: Cannot sign data without client_email');
        }
      }
    });

    assert.equal(withStreamFallback.httpStatus, 200);
    assert.equal(withStreamFallback.body.mediaStatus, 'PLAYABLE');
    assert.equal(withStreamFallback.body.deliveryMode, 'AUTHENTICATED_STREAM');
    assert.equal(withStreamFallback.body.playbackUrl, `/api/clips/${clip.clipId}/stream`);

    // Frontend buildAuthenticatedMediaUrl must accept the authenticated stream route directly (no empty string, no full-video Blob)
    const resolvedStreamUrl = await buildAuthenticatedMediaUrl(withStreamFallback.body.playbackUrl);
    assert.equal(resolvedStreamUrl, `/api/clips/${clip.clipId}/stream`);

    const withoutStreamFallback = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap,
      allowStreamFallback: false,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip }),
        getGameClips: async () => [clip],
        inspectObject: async () => ({
          status: 'AVAILABLE',
          sizeBytes: clip.sizeBytes,
          contentType: 'video/mp4'
        }),
        getSignedReadUrl: async () => {
          throw new Error('SigningError: Cannot sign data without client_email');
        }
      }
    });

    assert.equal(withoutStreamFallback.httpStatus, 200);
    assert.equal(withoutStreamFallback.body.mediaStatus, 'SIGNED_URL_UNAVAILABLE_OR_EXPIRED');
    assert.equal(withoutStreamFallback.body.playbackUrl, '');
    assert.equal(withoutStreamFallback.body.canConfirmSnapMoment, false);
  });

  // 3. Arquivo ausente no GCS (e fallback para snapClipUrl quando verificado)
  it('3. reports FILE_NOT_FOUND when GCS object is missing, or uses verified snapClipUrl fallback when available', async () => {
    const clip = makeClip();
    const snapWithoutSubclip = makeSnap({ snapClipObjectPath: undefined });

    const missingResult = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: snapWithoutSubclip,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip }),
        getGameClips: async () => [clip],
        inspectObject: async () => ({
          status: 'NOT_FOUND',
          errorCode: 'GCS_OBJECT_NOT_FOUND',
          errorMessage: 'Object does not exist in GCS.'
        })
      }
    });

    assert.equal(missingResult.httpStatus, 200);
    assert.equal(missingResult.body.mediaStatus, 'FILE_NOT_FOUND');
    assert.equal(missingResult.body.playbackUrl, '');
    assert.equal(missingResult.body.canConfirmSnapMoment, false);

    // When primary clip is missing in GCS but sliced snapClipObjectPath exists and is verified, use snapClipUrl
    const snapWithSubclip = makeSnap();
    const subclipFallbackResult = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: snapWithSubclip,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip }),
        getGameClips: async () => [clip],
        inspectObject: async ({ storageObjectPath }) => {
          if (storageObjectPath.endsWith('/clip.mp4')) {
            return { status: 'AVAILABLE', sizeBytes: 5627589, contentType: 'video/mp4' };
          }
          return { status: 'NOT_FOUND', errorCode: 'GCS_OBJECT_NOT_FOUND' };
        },
        getSignedReadUrl: async () => {
          throw new Error('No signBlob');
        }
      }
    });

    assert.equal(subclipFallbackResult.body.mediaStatus, 'PLAYABLE');
    assert.equal(subclipFallbackResult.body.activeSource, 'SNAP_SUBCLIP');
    assert.equal(
      subclipFallbackResult.body.playbackUrl,
      `/api/snaps/${snapWithSubclip.snapId}/subclip/stream`
    );
  });

  // 4. Referência inválida de clipe
  it('4. detects invalid clip references (nonexistent clipId or cross-game clipId)', async () => {
    const snap = makeSnap({ clipId: 'CLIP-DOES-NOT-EXIST', snapClipObjectPath: undefined });

    const notFoundClipResult = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'NOT_FOUND' }),
        getGameClips: async () => []
      }
    });

    assert.equal(notFoundClipResult.body.mediaStatus, 'FILE_NOT_FOUND');
    assert.equal(notFoundClipResult.body.errorCode, 'CLIP_NOT_FOUND');
    assert.equal(notFoundClipResult.body.canConfirmSnapMoment, false);

    // Cross-game clip reference must be rejected
    const otherGameClip = makeClip({ clipId: 'CLIP-OTHER-GAME', gameId: 'GAME-999' });
    const crossGameSnap = makeSnap({ clipId: 'CLIP-OTHER-GAME', snapClipObjectPath: undefined });

    const crossGameResult = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: crossGameSnap,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip: otherGameClip }),
        getGameClips: async () => []
      }
    });

    assert.equal(crossGameResult.body.mediaStatus, 'FILE_NOT_FOUND');
    assert.equal(crossGameResult.body.errorCode, 'CROSS_GAME_CLIP_REFERENCE');
    assert.equal(crossGameResult.body.canConfirmSnapMoment, false);
  });

  // 5. Registro legado sem clipId
  it('5. resolves legacy snaps without clipId only when an unambiguous match exists in the same owner and game', async () => {
    const legacySnap = makeSnap({
      clipId: undefined,
      clipFile: 'Wide - Clip 001.mp4',
      snapClipObjectPath: undefined
    });
    const matchingClip = makeClip({
      clipId: 'CLIP-LEGACY-1',
      gameId: 'GAME-100',
      ownerId: 'user-alpha',
      originalFilename: 'Wide - Clip 001.mp4'
    });
    const unrelatedClip = makeClip({
      clipId: 'CLIP-LEGACY-2',
      gameId: 'GAME-100',
      ownerId: 'user-alpha',
      originalFilename: 'Tight - Clip 002.mp4',
      filename: 'Tight_-_Clip_002.mp4'
    });

    // Single unambiguous match within same game & owner
    const resolved = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: legacySnap,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'NOT_FOUND' }),
        getGameClips: async () => [matchingClip, unrelatedClip],
        inspectObject: async () => ({
          status: 'AVAILABLE',
          sizeBytes: matchingClip.sizeBytes,
          contentType: 'video/mp4'
        }),
        getSignedReadUrl: async () => 'https://storage.googleapis.com/signed-legacy'
      }
    });

    assert.equal(resolved.body.mediaStatus, 'PLAYABLE');
    assert.equal(resolved.body.clipId, 'CLIP-LEGACY-1');
    assert.equal(resolved.body.matchedBy, 'LEGACY_UNAMBIGUOUS_FILENAME');

    // Multiple clips with same filename in the same game -> refuse automatic selection (AMBIGUOUS_LEGACY_CLIP)
    const duplicateClip = makeClip({
      clipId: 'CLIP-LEGACY-DUP',
      gameId: 'GAME-100',
      ownerId: 'user-alpha',
      originalFilename: 'Wide - Clip 001.mp4'
    });
    const ambiguous = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: legacySnap,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'NOT_FOUND' }),
        getGameClips: async () => [matchingClip, duplicateClip]
      }
    });

    assert.equal(ambiguous.body.mediaStatus, 'UNVERIFIED_DB_RECORD');
    assert.equal(ambiguous.body.errorCode, 'AMBIGUOUS_LEGACY_CLIP');
    assert.equal(ambiguous.body.playbackUrl, '');

    // No matching clip in the game (only unrelatedClip exists) -> NEVER pick gameClips[0]
    const unmapped = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: legacySnap,
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'NOT_FOUND' }),
        getGameClips: async () => [unrelatedClip]
      }
    });

    assert.equal(unmapped.body.mediaStatus, 'UNVERIFIED_DB_RECORD');
    assert.equal(unmapped.body.errorCode, 'UNMAPPED_LEGACY_CLIP');
    assert.equal(unmapped.body.playbackUrl, '');
  });

  // 6 & 7. Streaming com suporte HTTP Range e erros HTTP 401, 403, 404 e 416
  it('6 & 7. supports HTTP Range (200, 206) and enforces HTTP 401, 403, 404, and 416 on streaming routes', async () => {
    const sampleBuffer = Buffer.alloc(4096);
    for (let i = 0; i < sampleBuffer.length; i++) {
      sampleBuffer[i] = i % 251;
    }

    // Unit-check RFC 9110 byte range parser
    const rFull = CloudStorageService.parseAndValidateByteRange(undefined, 4096);
    assert.deepEqual(rFull, {
      isRange: false,
      satisfiable: true,
      start: 0,
      end: 4095,
      contentLength: 4096,
      totalSize: 4096
    });

    const rPartial = CloudStorageService.parseAndValidateByteRange('bytes=100-199', 4096);
    assert.deepEqual(rPartial, {
      isRange: true,
      satisfiable: true,
      start: 100,
      end: 199,
      contentLength: 100,
      totalSize: 4096
    });

    const rSuffix = CloudStorageService.parseAndValidateByteRange('bytes=-256', 4096);
    assert.deepEqual(rSuffix, {
      isRange: true,
      satisfiable: true,
      start: 3840,
      end: 4095,
      contentLength: 256,
      totalSize: 4096
    });

    const rUnsatisfiable = CloudStorageService.parseAndValidateByteRange('bytes=5000-6000', 4096);
    assert.equal(rUnsatisfiable.satisfiable, false);

    // Live Express server test for 200, 206, 401, 403, 404, and 416
    const app = express();
    app.use('/api', requireAuth, (req, res) => {
      if (req.path === '/clips/CLIP-FORBIDDEN/stream') {
        return res.status(403).json({ error: 'Access denied', errorCode: 'MEDIA_ACCESS_DENIED' });
      }
      if (req.path === '/clips/CLIP-MISSING/stream') {
        return res.status(404).json({ error: 'Clip not found', errorCode: 'CLIP_NOT_FOUND' });
      }
      if (req.path === '/clips/CLIP-100/stream') {
        const range = CloudStorageService.parseAndValidateByteRange(
          req.headers.range,
          sampleBuffer.length
        );
        if (!range.satisfiable) {
          res.setHeader('Content-Range', `bytes */${sampleBuffer.length}`);
          return res.status(416).json({
            error: range.reason,
            errorCode: 'RANGE_NOT_SATISFIABLE'
          });
        }
        const slice = sampleBuffer.subarray(range.start, range.end + 1);
        if (range.isRange) {
          res.writeHead(206, {
            'Content-Range': `bytes ${range.start}-${range.end}/${sampleBuffer.length}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': range.contentLength,
            'Content-Type': 'video/mp4'
          });
        } else {
          res.writeHead(200, {
            'Content-Length': sampleBuffer.length,
            'Content-Type': 'video/mp4',
            'Accept-Ranges': 'bytes'
          });
        }
        Readable.from(slice).pipe(res);
        return;
      }
      res.status(404).end();
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const validCookie = `vqc_media_session=${createMediaSessionToken({
        uid: 'user-alpha',
        email: 'coach@vqc.test',
        teamId: 'team_user-alpha'
      })}`;

      // 401 when unauthenticated
      const res401 = await fetch(`${baseUrl}/api/clips/CLIP-100/stream`);
      assert.equal(res401.status, 401);

      // 401 when token is passed in URL query string (?token=...)
      const resQueryToken = await fetch(
        `${baseUrl}/api/clips/CLIP-100/stream?token=leaked-firebase-jwt`,
        { headers: { Cookie: validCookie } }
      );
      assert.equal(resQueryToken.status, 401);

      // 403 when clip belongs to another user
      const res403 = await fetch(`${baseUrl}/api/clips/CLIP-FORBIDDEN/stream`, {
        headers: { Cookie: validCookie }
      });
      assert.equal(res403.status, 403);

      // 404 when clip/file does not exist
      const res404 = await fetch(`${baseUrl}/api/clips/CLIP-MISSING/stream`, {
        headers: { Cookie: validCookie }
      });
      assert.equal(res404.status, 404);

      // 200 OK full stream
      const res200 = await fetch(`${baseUrl}/api/clips/CLIP-100/stream`, {
        headers: { Cookie: validCookie }
      });
      assert.equal(res200.status, 200);
      assert.equal(res200.headers.get('accept-ranges'), 'bytes');
      const fullBytes = Buffer.from(await res200.arrayBuffer());
      assert.equal(fullBytes.length, 4096);
      assert.deepEqual(fullBytes, sampleBuffer);

      // 206 Partial Content Range request
      const res206 = await fetch(`${baseUrl}/api/clips/CLIP-100/stream`, {
        headers: {
          Cookie: validCookie,
          Range: 'bytes=128-383'
        }
      });
      assert.equal(res206.status, 206);
      assert.equal(res206.headers.get('content-range'), 'bytes 128-383/4096');
      assert.equal(res206.headers.get('content-length'), '256');
      const partialBytes = Buffer.from(await res206.arrayBuffer());
      assert.deepEqual(partialBytes, sampleBuffer.subarray(128, 384));

      // 416 Range Not Satisfiable
      const res416 = await fetch(`${baseUrl}/api/clips/CLIP-100/stream`, {
        headers: {
          Cookie: validCookie,
          Range: 'bytes=8192-9000'
        }
      });
      assert.equal(res416.status, 416);
      assert.equal(res416.headers.get('content-range'), 'bytes */4096');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 8. Vídeo com formato incompatível
  it('8. detects incompatible video formats/codecs (HEVC, ProRes, AVI, MKV) and falls back to H.264 snapClipUrl only when verified', async () => {
    const hevcCheck = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: 'video/mp4',
      videoCodec: 'hevc',
      filename: 'All22_HEVC.mp4'
    });
    assert.equal(hevcCheck.compatible, false);

    const aviCheck = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: 'video/x-msvideo',
      videoCodec: 'h264',
      filename: 'legacy_capture.avi'
    });
    assert.equal(aviCheck.compatible, false);

    const h264Check = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: 'video/mp4',
      videoCodec: 'h264',
      filename: 'Wide - Clip 001.mp4'
    });
    assert.equal(h264Check.compatible, true);

    const incompatibleClip = makeClip({
      mimeType: 'video/quicktime',
      videoCodec: 'prores',
      originalFilename: 'CameraMaster.mov'
    });

    // Without snapClipUrl -> returns UNSUPPORTED_FORMAT
    const unsupportedResult = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: makeSnap({ snapClipObjectPath: undefined }),
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip: incompatibleClip }),
        getGameClips: async () => [incompatibleClip],
        inspectObject: async () => ({
          status: 'AVAILABLE',
          sizeBytes: incompatibleClip.sizeBytes,
          contentType: 'video/quicktime'
        })
      }
    });

    assert.equal(unsupportedResult.body.mediaStatus, 'UNSUPPORTED_FORMAT');
    assert.equal(unsupportedResult.body.errorCode, 'UNSUPPORTED_VIDEO_FORMAT');
    assert.equal(unsupportedResult.body.playbackUrl, '');
    assert.equal(unsupportedResult.body.canConfirmSnapMoment, false);

    // With verified H.264 snapClipObjectPath -> automatically falls back to snapClipUrl
    const fallbackResult = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: makeSnap(),
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FOUND', clip: incompatibleClip }),
        getGameClips: async () => [incompatibleClip],
        inspectObject: async () => ({
          status: 'AVAILABLE',
          sizeBytes: 5000000,
          contentType: 'video/mp4'
        }),
        getSignedReadUrl: async () => 'https://storage.googleapis.com/signed-h264-subclip'
      }
    });

    assert.equal(fallbackResult.body.mediaStatus, 'PLAYABLE');
    assert.equal(fallbackResult.body.activeSource, 'SNAP_SUBCLIP');
    assert.equal(fallbackResult.body.playbackUrl, 'https://storage.googleapis.com/signed-h264-subclip');
  });

  // 9. Isolamento entre usuários
  it('9. enforces strict per-user isolation across snaps, clips, GCS object paths, and media session cookies', async () => {
    // Object path ownership verification
    assert.equal(
      CloudStorageService.isObjectPathOwnedByUser({
        storageObjectPath: 'vqc-film/users/user-alpha/games/GAME-100/snaps/GAME-100-S001/clip.mp4',
        userId: 'user-alpha',
        gameId: 'GAME-100',
        snapId: 'GAME-100-S001'
      }),
      true
    );
    assert.equal(
      CloudStorageService.isObjectPathOwnedByUser({
        storageObjectPath: 'vqc-film/users/user-beta/games/GAME-100/snaps/GAME-100-S001/clip.mp4',
        userId: 'user-alpha',
        gameId: 'GAME-100',
        snapId: 'GAME-100-S001'
      }),
      false
    );
    assert.equal(
      CloudStorageService.isObjectPathOwnedByUser({
        storageObjectPath: 'vqc-film/users/user-alpha/../user-beta/games/GAME-100/clip.mp4',
        userId: 'user-alpha'
      }),
      false
    );

    // Cross-tenant snap access rejected with 403 ACCESS_DENIED
    const otherUserSnap = makeSnap({ ownerId: 'user-beta' });
    const crossTenantSnapRes = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: otherUserSnap
    });
    assert.equal(crossTenantSnapRes.httpStatus, 403);
    assert.equal(crossTenantSnapRes.body.mediaStatus, 'ACCESS_DENIED');
    assert.equal(crossTenantSnapRes.body.playbackUrl, '');

    // Cross-tenant clip access rejected with 403 ACCESS_DENIED
    const crossTenantClipRes = await CloudStorageService.resolveSnapMediaBundle({
      userId: 'user-alpha',
      snap: makeSnap({ ownerId: 'user-alpha' }),
      deps: {
        getClipWithAccessCheck: async () => ({ status: 'FORBIDDEN' }),
        getGameClips: async () => []
      }
    });
    assert.equal(crossTenantClipRes.httpStatus, 403);
    assert.equal(crossTenantClipRes.body.mediaStatus, 'ACCESS_DENIED');

    // Media session cookie signature, expiry, and logout revocation verification
    const rawCookie = createMediaSessionToken(
      {
        uid: 'user-alpha',
        email: 'alpha@vqc.test',
        teamId: 'team_user-alpha'
      },
      600
    );
    const verified = verifyMediaSessionToken(rawCookie);
    assert.ok(verified);
    assert.equal(verified.uid, 'user-alpha');
    assert.equal(
      verifyMediaSessionCookieFromHeader(`vqc_media_session=${rawCookie}`)?.uid,
      'user-alpha'
    );

    // Tampered payload or signature must be rejected
    const [payloadPart, sigPart] = rawCookie.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        uid: 'user-beta',
        email: 'beta@vqc.test',
        iat: Date.now(),
        exp: Date.now() + 600000,
        v: 1
      })
    ).toString('base64url');
    assert.equal(verifyMediaSessionToken(`${tamperedPayload}.${sigPart}`), null);
    assert.equal(verifyMediaSessionToken(`${payloadPart}.invalidsignature`), null);

    // Logout revocation: revoking user-alpha immediately invalidates previously issued cookies
    revokeMediaSessionForUser('user-alpha', Date.now() + 10);
    assert.equal(verifyMediaSessionToken(rawCookie), null);
    assert.equal(
      verifyMediaSessionCookieFromHeader(`vqc_media_session=${rawCookie}`),
      null
    );

    // Cookie clearing helper sets Max-Age=0 and HttpOnly; SameSite=Strict
    let clearedCookieHeader = '';
    clearMediaSessionCookie({
      setHeader: (_name: string, val: string) => {
        clearedCookieHeader = val;
      }
    } as any);
    assert.ok(clearedCookieHeader.includes('vqc_media_session=;'));
    assert.ok(clearedCookieHeader.includes('Max-Age=0'));
    assert.ok(clearedCookieHeader.includes('HttpOnly'));
    assert.ok(clearedCookieHeader.includes('SameSite=Strict'));
  });

  // 10. Ausência de vazamento de credenciais + integridade tática na UI
  it('10. prevents credential leakage in URLs/logs and gates snap moment confirmation on verified real playback', async () => {
    // Reject any URL containing tokens or secrets in query string
    assert.equal(
      await buildAuthenticatedMediaUrl('/api/clips/CLIP-100/stream?token=eyJhbGciOiJSUzI1NiJ9'),
      ''
    );
    assert.equal(
      await buildAuthenticatedMediaUrl('https://storage.googleapis.com/bucket/clip.mp4?idToken=secret'),
      ''
    );
    assert.equal(
      await buildAuthenticatedMediaUrl('https://storage.googleapis.com/bucket/clip.mp4?access_token=secret'),
      ''
    );
    assert.equal(
      await buildAuthenticatedMediaUrl('Wide - Clip 001.mp4'),
      ''
    );
    assert.equal(hasForbiddenQueryCredential({ token: 'abc' }), true);
    assert.equal(hasForbiddenQueryCredential({ idToken: 'abc' }), true);
    assert.equal(hasForbiddenQueryCredential({ private_key: 'abc' }), true);
    assert.equal(hasForbiddenQueryCredential({ gameId: 'GAME-1' }), false);

    // Redaction helper strips query strings and signatures from signed URLs
    const fullSigned =
      'https://storage.googleapis.com/analise-de-videos-vqc/vqc-film/users/u1/clip.mp4?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Credential=sa%40proj.iam.gserviceaccount.com&X-Goog-Signature=supersecrethex';
    const redacted = CloudStorageService.redactSensitiveUrl(fullSigned);
    assert.ok(!redacted.includes('supersecrethex'));
    assert.ok(!redacted.includes('sa%40proj'));
    assert.ok(redacted.includes('REDACTED_SIGNED_PARAMS'));

    // Verify all 7 required UI states have distinct titles and badges and never masquerade as a playable video
    const allStatuses: MediaPlaybackStatus[] = [
      'PLAYABLE',
      'FILE_NOT_FOUND',
      'ACCESS_DENIED',
      'SIGNED_URL_UNAVAILABLE_OR_EXPIRED',
      'UNSUPPORTED_FORMAT',
      'CONNECTION_ERROR',
      'UNVERIFIED_DB_RECORD'
    ];
    const badges = new Set<string>();
    for (const status of allStatuses) {
      const desc = describeMediaPlaybackState(status, { clipFile: 'Wide - Clip 001.mp4' });
      assert.equal(desc.status, status);
      assert.ok(desc.badgeText.length > 0);
      assert.ok(desc.title.length > 0);
      badges.add(desc.badgeText);
    }
    assert.equal(badges.size, 7);

    // Section 4: Coach can confirm snap moment ONLY when mediaStatus === 'PLAYABLE' and real video playback is verified
    assert.equal(
      canCoachConfirmSnapMoment({
        mediaStatus: 'PLAYABLE',
        hasPlaybackSrc: true,
        isVideoPlaybackVerified: false
      }),
      false
    );
    assert.equal(
      canCoachConfirmSnapMoment({
        mediaStatus: 'UNVERIFIED_DB_RECORD',
        hasPlaybackSrc: false,
        isVideoPlaybackVerified: false
      }),
      false
    );
    assert.equal(
      canCoachConfirmSnapMoment({
        mediaStatus: 'PLAYABLE',
        hasPlaybackSrc: true,
        isVideoPlaybackVerified: true
      }),
      true
    );
  });

  // 11. Revogação seguida de nova autenticação (sem reativar tokens antigos)
  it('11. keeps previously revoked media session tokens invalid when issueMediaSessionCookie() creates a new session on re-authentication', () => {
    const coach = {
      uid: 'coach-reauth-test',
      email: 'reauth@vqc.test',
      teamId: 'team_coach-reauth-test'
    };

    let setCookie1 = '';
    const tokenSession1 = issueMediaSessionCookie(
      {
        setHeader: (_name: string, val: string) => {
          setCookie1 = val;
        }
      } as any,
      coach
    );
    const cookieHeader1 = setCookie1.split(';')[0];

    // Session 1 is initially valid
    assert.equal(verifyMediaSessionToken(tokenSession1)?.uid, coach.uid);
    assert.equal(verifyMediaSessionCookieFromHeader(cookieHeader1)?.uid, coach.uid);

    // User logs out: revoke Session 1 via cookie header and user cutoff
    const revokeResult = revokeMediaSessionFromCookieHeader(cookieHeader1);
    assert.equal(revokeResult.revoked, true);
    assert.equal(revokeResult.uid, coach.uid);

    // Session 1 is now invalid
    assert.equal(verifyMediaSessionToken(tokenSession1), null);
    assert.equal(verifyMediaSessionCookieFromHeader(cookieHeader1), null);

    // User immediately re-authenticates (even within the same millisecond):
    // issueMediaSessionCookie issues Session 2 WITHOUT clearing prior revocations
    let setCookie2 = '';
    const tokenSession2 = issueMediaSessionCookie(
      {
        setHeader: (_name: string, val: string) => {
          setCookie2 = val;
        }
      } as any,
      coach
    );
    const cookieHeader2 = setCookie2.split(';')[0];

    // New Session 2 is valid
    assert.equal(verifyMediaSessionToken(tokenSession2)?.uid, coach.uid);
    assert.equal(verifyMediaSessionCookieFromHeader(cookieHeader2)?.uid, coach.uid);

    // CRITICAL: Old Session 1 MUST remain revoked and MUST NOT be re-activated
    assert.equal(verifyMediaSessionToken(tokenSession1), null);
    assert.equal(verifyMediaSessionCookieFromHeader(cookieHeader1), null);
  });

  // 12. Persistência de chave de assinatura e revogação após reinicialização do servidor
  it('12. preserves both signing key and token revocations across server restarts', () => {
    const coach = {
      uid: 'coach-restart-test',
      email: 'restart@vqc.test',
      teamId: 'team_coach-restart-test'
    };

    const revokedBeforeRestartToken = createMediaSessionToken(coach, 600);
    assert.equal(verifyMediaSessionToken(revokedBeforeRestartToken)?.uid, coach.uid);

    // Revoke first token, then issue a second active token before server restart
    const rev = revokeMediaSessionToken(revokedBeforeRestartToken);
    assert.equal(rev.revoked, true);
    assert.equal(rev.persisted, true);

    const activeAcrossRestartToken = createMediaSessionToken(coach, 600);
    assert.equal(verifyMediaSessionToken(revokedBeforeRestartToken), null);
    assert.equal(verifyMediaSessionToken(activeAcrossRestartToken)?.uid, coach.uid);

    // Simulate process restart (wipes in-memory signing key cache & in-memory revocation state)
    simulateServerRestartForMediaAuth();

    // After restart:
    // 1. Revoked token remains rejected (loaded from persistent revocation store)
    assert.equal(verifyMediaSessionToken(revokedBeforeRestartToken), null);
    // 2. Active token issued before restart remains valid (verified using persistent signing key)
    assert.equal(verifyMediaSessionToken(activeAcrossRestartToken)?.uid, coach.uid);
  });

  // 13. Funcionamento com múltiplas instâncias independentes
  it('13. enforces media session revocations across multiple independent server instances without re-activating old tokens', () => {
    const sharedStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-multi-instance-test-'));
    try {
      const instanceA = new MediaSessionManager({ storageDir: sharedStorageDir });
      const instanceB = new MediaSessionManager({ storageDir: sharedStorageDir });

      const coach = {
        uid: 'coach-multi-instance',
        email: 'multi@vqc.test',
        teamId: 'team_coach-multi-instance'
      };

      // Instance A issues Session 1
      let cookieHeader1 = '';
      const token1 = instanceA.issueCookie(
        {
          setHeader: (_name: string, val: string) => {
            cookieHeader1 = val.split(';')[0];
          }
        } as any,
        coach
      );

      // Both Instance A and Instance B accept Session 1
      assert.equal(instanceA.verifyToken(token1)?.uid, coach.uid);
      assert.equal(instanceB.verifyToken(token1)?.uid, coach.uid);
      assert.equal(instanceB.verifyCookieFromHeader(cookieHeader1)?.uid, coach.uid);

      // Logout hits Instance A -> Instance A revokes Session 1
      const revResult = instanceA.revokeCookieFromHeader(cookieHeader1);
      assert.equal(revResult.revoked, true);
      assert.equal(revResult.persisted, true);

      // Re-authentication hits Instance A -> Instance A issues Session 2
      let cookieHeader2 = '';
      const token2 = instanceA.issueCookie(
        {
          setHeader: (_name: string, val: string) => {
            cookieHeader2 = val.split(';')[0];
          }
        } as any,
        coach
      );

      // Subsequent media stream request hits Instance B:
      // Instance B MUST reject old Session 1 and MUST accept new Session 2
      assert.equal(instanceB.verifyToken(token1), null);
      assert.equal(instanceB.verifyCookieFromHeader(cookieHeader1), null);
      assert.equal(instanceB.verifyToken(token2)?.uid, coach.uid);
      assert.equal(instanceB.verifyCookieFromHeader(cookieHeader2)?.uid, coach.uid);
    } finally {
      fs.rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  // 14. Falha de rede durante logout não impede firebaseSignOut() e relata honestamente falha de revogação remota
  it('14. guarantees local firebaseSignOut() executes when /api/auth/logout fails or throws, without falsely claiming remote revocation', async () => {
    // Subcase A: logoutMediaSession throws a network exception
    let firebaseSignOutCallsA = 0;
    let cacheClearedCallsA = 0;
    const fakeAuthObj = { currentUser: { uid: 'coach-net-fail' } };

    const resultWhenThrows = await executeSignOutWithMediaCleanup({
      logoutMediaSession: async () => {
        throw new Error('fetch failed: ECONNREFUSED 127.0.0.1:3000');
      },
      getAuthInstance: async () => fakeAuthObj,
      runFirebaseSignOut: async (authArg) => {
        assert.equal(authArg, fakeAuthObj);
        firebaseSignOutCallsA += 1;
      },
      clearLocalMediaCache: () => {
        cacheClearedCallsA += 1;
      }
    });

    assert.equal(firebaseSignOutCallsA, 1);
    assert.equal(cacheClearedCallsA, 1);
    assert.equal(resultWhenThrows.firebaseSignedOut, true);
    assert.equal(resultWhenThrows.remoteMediaRevoked, false);
    assert.equal(resultWhenThrows.remoteLogoutStatus, 'REMOTE_LOGOUT_FAILED');
    assert.ok(resultWhenThrows.warning?.includes('ECONNREFUSED'));

    // Subcase B: api.logoutMediaSession() against an unreachable/failing fetch vs. unverified request
    const originalFetch = globalThis.fetch;
    try {
      // Simulate network error inside api.logoutMediaSession()
      globalThis.fetch = (async () => {
        throw new Error('Network offline');
      }) as any;

      const apiLogoutNetErr = await api.logoutMediaSession();
      assert.equal(apiLogoutNetErr.remoteRevoked, false);
      assert.equal(apiLogoutNetErr.status, 'REMOTE_LOGOUT_FAILED');
      assert.ok(apiLogoutNetErr.error?.includes('Network offline'));

      let firebaseSignOutCallsB = 0;
      const resultWhenApiFails = await executeSignOutWithMediaCleanup({
        logoutMediaSession: () => api.logoutMediaSession(),
        getAuthInstance: async () => fakeAuthObj,
        runFirebaseSignOut: async () => {
          firebaseSignOutCallsB += 1;
        }
      });
      assert.equal(firebaseSignOutCallsB, 1);
      assert.equal(resultWhenApiFails.firebaseSignedOut, true);
      assert.equal(resultWhenApiFails.remoteMediaRevoked, false);
      assert.equal(resultWhenApiFails.remoteLogoutStatus, 'REMOTE_LOGOUT_FAILED');
      assert.ok(resultWhenApiFails.warning);

      // Simulate backend returning 200 COOKIE_CLEARED_ONLY when no verifiable token was sent
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            status: 'COOKIE_CLEARED_ONLY',
            mediaSessionRevoked: false,
            cookieCleared: true,
            reason: 'NO_VERIFIABLE_SESSION_TOKEN'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as any;

      const unverifiedLogout = await api.logoutMediaSession();
      assert.equal(unverifiedLogout.remoteRevoked, false);
      assert.equal(unverifiedLogout.cookieCleared, true);
      assert.equal(unverifiedLogout.status, 'COOKIE_CLEARED_ONLY');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 15. Tentativa de reutilização de cookies antigos contra rota de streaming HTTP Range após logout e novo login
  it('15. rejects replay of old/revoked media session cookies on HTTP Range stream routes even after user logs back in', async () => {
    const sampleBuffer = Buffer.alloc(1024, 0x42);
    const coach = {
      uid: 'coach-replay-guard',
      email: 'replay@vqc.test',
      teamId: 'team_coach-replay-guard'
    };

    const app = express();
    app.post('/api/auth/logout', (req, res) => {
      const rev = revokeMediaSessionFromCookieHeader(req.headers.cookie);
      clearMediaSessionCookie(res, false);
      if (!rev.revoked) {
        return res.status(200).json({
          status: 'COOKIE_CLEARED_ONLY',
          mediaSessionRevoked: false,
          cookieCleared: true
        });
      }
      return res.status(200).json({
        status: 'REVOKED',
        mediaSessionRevoked: true,
        cookieCleared: true
      });
    });

    app.use('/api', requireAuth, (req, res) => {
      if (req.path === '/clips/CLIP-100/stream') {
        const range = CloudStorageService.parseAndValidateByteRange(
          req.headers.range,
          sampleBuffer.length
        );
        if (!range.satisfiable) {
          res.setHeader('Content-Range', `bytes */${sampleBuffer.length}`);
          return res.status(416).end();
        }
        const slice = sampleBuffer.subarray(range.start, range.end + 1);
        res.writeHead(range.isRange ? 206 : 200, {
          ...(range.isRange
            ? { 'Content-Range': `bytes ${range.start}-${range.end}/${sampleBuffer.length}` }
            : {}),
          'Accept-Ranges': 'bytes',
          'Content-Length': range.contentLength,
          'Content-Type': 'video/mp4'
        });
        Readable.from(slice).pipe(res);
        return;
      }
      res.status(404).end();
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // 1. Issue first session cookie (Cookie V1)
      let rawSetCookieV1 = '';
      issueMediaSessionCookie(
        {
          setHeader: (_name: string, val: string) => {
            rawSetCookieV1 = val;
          }
        } as any,
        coach
      );
      const cookieV1 = rawSetCookieV1.split(';')[0];

      // Cookie V1 works for HTTP Range streaming before logout
      const preLogoutRes = await fetch(`${baseUrl}/api/clips/CLIP-100/stream`, {
        headers: { Cookie: cookieV1, Range: 'bytes=0-127' }
      });
      assert.equal(preLogoutRes.status, 206);

      // 2. Call POST /api/auth/logout with Cookie V1
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: cookieV1 }
      });
      assert.equal(logoutRes.status, 200);
      const logoutBody = (await logoutRes.json()) as any;
      assert.equal(logoutBody.status, 'REVOKED');
      assert.equal(logoutBody.mediaSessionRevoked, true);
      assert.ok(logoutRes.headers.get('set-cookie')?.includes('Max-Age=0'));

      // 3. Coach logs in again and gets a brand-new session cookie (Cookie V2)
      let rawSetCookieV2 = '';
      issueMediaSessionCookie(
        {
          setHeader: (_name: string, val: string) => {
            rawSetCookieV2 = val;
          }
        } as any,
        coach
      );
      const cookieV2 = rawSetCookieV2.split(';')[0];

      // 4. Attempt to reuse/replay old Cookie V1 -> MUST be rejected with 401 and cleared
      const replayRes = await fetch(`${baseUrl}/api/clips/CLIP-100/stream`, {
        headers: { Cookie: cookieV1, Range: 'bytes=0-127' }
      });
      assert.equal(replayRes.status, 401);
      assert.ok(replayRes.headers.get('set-cookie')?.includes('Max-Age=0'));

      // 5. New Cookie V2 -> MUST succeed with 206 Partial Content
      const newSessionRes = await fetch(`${baseUrl}/api/clips/CLIP-100/stream`, {
        headers: { Cookie: cookieV2, Range: 'bytes=0-127' }
      });
      assert.equal(newSessionRes.status, 206);
      assert.equal(newSessionRes.headers.get('content-range'), 'bytes 0-127/1024');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 16. Confirmação estrita de revogação persistente vs. limpeza de cookie vs. falha de persistência
  it('16. never declares REVOKED when revocationPersisted is false and distinguishes REVOKED, COOKIE_CLEARED_ONLY, PERSISTENCE_FAILED, and REMOTE_LOGOUT_FAILED in client.ts', async () => {
    const coach = {
      uid: 'coach-persistence-check',
      email: 'persist@vqc.test',
      teamId: 'team_coach-persistence-check'
    };

    const sharedStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-persist-confirm-'));
    try {
      const workingManager = new MediaSessionManager({
        storageDir: sharedStorageDir,
        secretOverride: 'a'.repeat(64)
      });
      const failingPersistenceManager = new MediaSessionManager({
        storageDir: sharedStorageDir,
        secretOverride: 'a'.repeat(64),
        simulateStorageUnavailable: true
      });

      let cookieHeader = '';
      workingManager.issueCookie(
        {
          setHeader: (_name: string, val: string) => {
            cookieHeader = val.split(';')[0];
          }
        } as any,
        coach
      );

      // When persistence fails, revokeCookieFromHeaderAsync MUST return revoked: false, persisted: false
      const failedRev = await failingPersistenceManager.revokeCookieFromHeaderAsync(cookieHeader);
      assert.equal(failedRev.persisted, false);
      assert.equal(failedRev.revoked, false);
      assert.ok(failedRev.error);

      // Express endpoint mirroring POST /api/auth/logout contract
      let useFailingManager = true;
      const app = express();
      app.post('/api/auth/logout', async (req, res) => {
        const mgr = useFailingManager ? failingPersistenceManager : workingManager;
        const hasCookie = mgr.hasVerifiableCookieInHeader(req.headers.cookie);
        clearMediaSessionCookie(res, false);
        if (!hasCookie) {
          return res.status(200).json({
            status: 'COOKIE_CLEARED_ONLY',
            mediaSessionRevoked: false,
            revocationPersisted: false,
            cookieCleared: true,
            reason: 'NO_VERIFIABLE_SESSION_TOKEN'
          });
        }
        const rev = await mgr.revokeCookieFromHeaderAsync(req.headers.cookie);
        if (!rev.revoked || !rev.persisted) {
          return res.status(503).json({
            status: 'PERSISTENCE_FAILED',
            mediaSessionRevoked: false,
            revocationPersisted: false,
            cookieCleared: true,
            error: rev.error || 'Persistence failed'
          });
        }
        return res.status(200).json({
          status: 'REVOKED',
          mediaSessionRevoked: true,
          revocationPersisted: true,
          cookieCleared: true
        });
      });

      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      try {
        // 1. Storage unavailable -> POST /api/auth/logout returns 503 PERSISTENCE_FAILED, NOT REVOKED
        const resFail = await fetch(`${baseUrl}/api/auth/logout`, {
          method: 'POST',
          headers: { Cookie: cookieHeader }
        });
        assert.equal(resFail.status, 503);
        assert.ok(resFail.headers.get('set-cookie')?.includes('Max-Age=0'));
        const bodyFail = (await resFail.json()) as any;
        assert.equal(bodyFail.status, 'PERSISTENCE_FAILED');
        assert.equal(bodyFail.mediaSessionRevoked, false);
        assert.equal(bodyFail.revocationPersisted, false);
        assert.equal(bodyFail.cookieCleared, true);

        // 2. Storage available -> POST /api/auth/logout returns 200 REVOKED with revocationPersisted: true
        useFailingManager = false;
        const resOk = await fetch(`${baseUrl}/api/auth/logout`, {
          method: 'POST',
          headers: { Cookie: cookieHeader }
        });
        assert.equal(resOk.status, 200);
        const bodyOk = (await resOk.json()) as any;
        assert.equal(bodyOk.status, 'REVOKED');
        assert.equal(bodyOk.mediaSessionRevoked, true);
        assert.equal(bodyOk.revocationPersisted, true);
        assert.equal(bodyOk.cookieCleared, true);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }

      // 3. Verify api.logoutMediaSession() client classification for all states
      const originalFetch = globalThis.fetch;
      try {
        // 3a. Server bug simulation: mediaSessionRevoked: true but revocationPersisted: false -> client MUST classify as PERSISTENCE_FAILED
        globalThis.fetch = (async () =>
          new Response(
            JSON.stringify({
              status: 'REVOKED',
              mediaSessionRevoked: true,
              revocationPersisted: false,
              cookieCleared: true
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )) as any;

        const unpersistedRes = await api.logoutMediaSession();
        assert.equal(unpersistedRes.status, 'PERSISTENCE_FAILED');
        assert.equal(unpersistedRes.remoteRevoked, false);
        assert.equal(unpersistedRes.revocationPersisted, false);
        assert.equal(unpersistedRes.cookieCleared, true);

        // 3b. executeSignOutWithMediaCleanup when persistence fails still executes firebaseSignOut and surfaces warning
        let fbSignedOut = 0;
        const signOutPersistenceFail = await executeSignOutWithMediaCleanup({
          logoutMediaSession: () => api.logoutMediaSession(),
          getAuthInstance: async () => ({ uid: coach.uid }),
          runFirebaseSignOut: async () => {
            fbSignedOut += 1;
          }
        });
        assert.equal(fbSignedOut, 1);
        assert.equal(signOutPersistenceFail.firebaseSignedOut, true);
        assert.equal(signOutPersistenceFail.remoteMediaRevoked, false);
        assert.equal(signOutPersistenceFail.revocationPersisted, false);
        assert.equal(signOutPersistenceFail.remoteLogoutStatus, 'PERSISTENCE_FAILED');
        assert.ok(signOutPersistenceFail.warning);

        // 3c. Confirmed persistent revocation -> REVOKED
        globalThis.fetch = (async () =>
          new Response(
            JSON.stringify({
              status: 'REVOKED',
              mediaSessionRevoked: true,
              revocationPersisted: true,
              cookieCleared: true
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )) as any;

        const confirmedRes = await api.logoutMediaSession();
        assert.equal(confirmedRes.status, 'REVOKED');
        assert.equal(confirmedRes.remoteRevoked, true);
        assert.equal(confirmedRes.revocationPersisted, true);
        assert.equal(confirmedRes.cookieCleared, true);
      } finally {
        globalThis.fetch = originalFetch;
      }
    } finally {
      fs.rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  // 17. Gravações concorrentes multi-instância (transações Firestore com OCC + bloqueio atômico local)
  it('17. preserves 100% of concurrent revocations across multiple instances using Firestore transactions (with optimistic concurrency retries) and local atomic file locks', async () => {
    // Part A: Centralized Firestore Transactional Store with optimistic concurrency control (OCC)
    const docs = new Map<string, { version: number; data: any }>();
    let transactionAttempts = 0;
    let occRetriesTriggered = 0;

    const transactionalFirestore: FirestoreDbLike = {
      collection: (colName: string) => ({
        doc: (docId: string) => {
          const key = `${colName}/${docId}`;
          return {
            __key: key,
            get: async () => {
              const entry = docs.get(key);
              return {
                exists: Boolean(entry),
                data: () => (entry ? JSON.parse(JSON.stringify(entry.data)) : undefined)
              };
            },
            set: async (data: any) => {
              const prev = docs.get(key);
              docs.set(key, {
                version: (prev?.version ?? 0) + 1,
                data: JSON.parse(JSON.stringify(data))
              });
            }
          } as any;
        }
      }),
      runTransaction: async <T>(
        updateFn: (tx: { get(docRef: any): Promise<any>; set(docRef: any, data: any): any }) => Promise<T>
      ): Promise<T> => {
        for (let attempt = 0; attempt < 25; attempt++) {
          transactionAttempts += 1;
          const readVersions = new Map<string, number>();
          const stagedWrites = new Map<string, any>();

          const tx = {
            get: async (docRef: any) => {
              const key = docRef.__key;
              // Yield to event loop so concurrent transactions interleave and trigger real OCC contention
              await new Promise((r) => setImmediate(r));
              const entry = docs.get(key);
              readVersions.set(key, entry?.version ?? 0);
              return {
                exists: Boolean(entry),
                data: () => (entry ? JSON.parse(JSON.stringify(entry.data)) : undefined)
              };
            },
            set: (docRef: any, data: any) => {
              stagedWrites.set(docRef.__key, JSON.parse(JSON.stringify(data)));
            }
          };

          const result = await updateFn(tx);
          await new Promise((r) => setImmediate(r));

          // Optimistic concurrency check: abort & retry if any read doc changed since tx.get()
          let conflict = false;
          for (const [key, readVer] of readVersions.entries()) {
            const currentVer = docs.get(key)?.version ?? 0;
            if (currentVer !== readVer) {
              conflict = true;
              break;
            }
          }
          if (conflict) {
            occRetriesTriggered += 1;
            continue;
          }

          for (const [key, data] of stagedWrites.entries()) {
            const currentVer = docs.get(key)?.version ?? 0;
            docs.set(key, { version: currentVer + 1, data });
          }
          return result;
        }
        throw new Error('Max Firestore transaction retries exceeded');
      }
    };

    const sharedSecret = 'c'.repeat(64);
    const node1 = new MediaSessionManager({
      isCloudRun: true,
      secretOverride: sharedSecret,
      firestoreDb: transactionalFirestore
    });
    const node2 = new MediaSessionManager({
      isCloudRun: true,
      secretOverride: sharedSecret,
      firestoreDb: transactionalFirestore
    });
    const node3 = new MediaSessionManager({
      isCloudRun: true,
      secretOverride: sharedSecret,
      firestoreDb: transactionalFirestore
    });
    const nodes = [node1, node2, node3];

    // Issue 12 distinct session tokens across the 3 Cloud Run nodes
    const tokensToRevoke: string[] = [];
    for (let i = 0; i < 12; i++) {
      const issuer = nodes[i % nodes.length];
      const token = await issuer.createTokenAsync({
        uid: `coach-concurrent-${i % 4}`,
        email: `coach${i % 4}@vqc.test`,
        teamId: `team_${i % 4}`
      });
      tokensToRevoke.push(token);
    }

    // Fire all 12 revocations concurrently across the 3 independent Cloud Run nodes
    const concurrentRevResults = await Promise.all(
      tokensToRevoke.map((token, idx) => nodes[(idx + 1) % nodes.length].revokeTokenAsync(token))
    );

    // Every single concurrent revocation must have succeeded and persisted without lost updates
    for (const rev of concurrentRevResults) {
      assert.equal(rev.revoked, true);
      assert.equal(rev.persisted, true);
    }
    assert.ok(transactionAttempts >= 12);
    assert.ok(occRetriesTriggered >= 1, 'Expected OCC contention retries during concurrent writes');

    // Every revoked token must be rejected across ALL 3 Cloud Run nodes
    for (const token of tokensToRevoke) {
      for (const node of nodes) {
        assert.equal(await node.verifyTokenAsync(token), null);
      }
    }

    // Issue new tokens for each of the 4 coaches after concurrent revocations -> all new tokens must be valid on all nodes,
    // while all 12 old tokens remain rejected
    for (let c = 0; c < 4; c++) {
      const newToken = await node1.createTokenAsync({
        uid: `coach-concurrent-${c}`,
        email: `coach${c}@vqc.test`,
        teamId: `team_${c}`
      });
      assert.equal((await node2.verifyTokenAsync(newToken))?.uid, `coach-concurrent-${c}`);
      assert.equal((await node3.verifyTokenAsync(newToken))?.uid, `coach-concurrent-${c}`);
    }
    for (const oldToken of tokensToRevoke) {
      assert.equal(await node3.verifyTokenAsync(oldToken), null);
    }

    // Part B: Concurrent local file writes across multiple local MediaSessionManager instances
    const localDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-local-concurrent-'));
    try {
      const localManagers = Array.from({ length: 4 }, () =>
        new MediaSessionManager({ storageDir: localDir, secretOverride: sharedSecret })
      );
      const localTokens = localManagers.map((mgr, idx) =>
        mgr.createToken({
          uid: `local-user-${idx}`,
          email: `local${idx}@vqc.test`,
          teamId: `team_local_${idx}`
        })
      );

      const localRevs = await Promise.all(
        localTokens.map((tok, idx) => localManagers[(idx + 1) % 4].revokeTokenAsync(tok))
      );
      for (const r of localRevs) {
        assert.equal(r.revoked, true);
        assert.equal(r.persisted, true);
      }
      for (const tok of localTokens) {
        assert.equal(localManagers[0].verifyToken(tok), null);
      }
    } finally {
      fs.rmSync(localDir, { recursive: true, force: true });
    }
  });

  // 18. Indisponibilidade do armazenamento e proibição de arquivo local isolado no Cloud Run
  it('18. forbids local-file-only distributed revocation in Cloud Run and fails closed when revocation storage is unavailable', async () => {
    const sharedSecret = 'd'.repeat(64);

    // Subcase A: Cloud Run instance WITHOUT centralized Firestore store
    const unconfiguredCloudRunManager = new MediaSessionManager({
      isCloudRun: true,
      secretOverride: sharedSecret,
      firestoreDb: null
    });

    const diag = unconfiguredCloudRunManager.getDiagnostics();
    assert.equal(diag.environment, 'cloud_run');
    assert.equal(diag.localFileStoreAllowed, false);
    assert.equal(diag.revocationStoreBackend, 'disabled_cloud_run');
    assert.equal(diag.certifiedForDistributedProduction, false);
    assert.ok(diag.productionRequirementsPending.length > 0);

    const tokenOnCloudRun = unconfiguredCloudRunManager.createToken({
      uid: 'coach-cloudrun-nofs',
      email: 'cloudrun@vqc.test',
      teamId: 'team_cloudrun'
    });

    // Attempting to revoke without Firestore in Cloud Run MUST fail persistence and refuse local file fallback
    const cloudRunRev = await unconfiguredCloudRunManager.revokeTokenAsync(tokenOnCloudRun);
    assert.equal(cloudRunRev.revoked, false);
    assert.equal(cloudRunRev.persisted, false);
    assert.ok(cloudRunRev.error?.includes('Cloud Run'));

    // Verification in Cloud Run without a valid centralized revocation store fails closed (null)
    assert.equal(await unconfiguredCloudRunManager.verifyTokenAsync(tokenOnCloudRun), null);
    assert.equal(unconfiguredCloudRunManager.verifyToken(tokenOnCloudRun), null);

    // Subcase B: Firestore store becomes unavailable mid-operation (throws network/IAM error)
    let firestoreOnline = true;
    const flakyFirestore: FirestoreDbLike = {
      collection: () => ({
        doc: () => ({
          get: async () => {
            if (!firestoreOnline) {
              throw new Error('14 UNAVAILABLE: Firestore service unreachable');
            }
            return { exists: false, data: () => undefined };
          },
          set: async () => {
            if (!firestoreOnline) {
              throw new Error('14 UNAVAILABLE: Firestore service unreachable');
            }
          }
        })
      }),
      runTransaction: async (fn) => {
        if (!firestoreOnline) {
          throw new Error('14 UNAVAILABLE: Firestore transaction aborted');
        }
        return fn({
          get: async () => ({ exists: false, data: () => undefined }),
          set: () => {}
        });
      }
    };

    const prodManager = new MediaSessionManager({
      isCloudRun: true,
      secretOverride: sharedSecret,
      firestoreDb: flakyFirestore
    });

    assert.equal(prodManager.getDiagnostics().certifiedForDistributedProduction, true);
    const validToken = await prodManager.createTokenAsync({
      uid: 'coach-flaky-store',
      email: 'flaky@vqc.test',
      teamId: 'team_flaky'
    });
    assert.equal((await prodManager.verifyTokenAsync(validToken))?.uid, 'coach-flaky-store');

    // Now Firestore goes offline:
    firestoreOnline = false;

    // 1. Revocation attempt reports persisted: false, revoked: false (never claims success)
    const outageRev = await prodManager.revokeTokenAsync(validToken);
    assert.equal(outageRev.revoked, false);
    assert.equal(outageRev.persisted, false);
    assert.ok(outageRev.error?.includes('UNAVAILABLE'));

    // 2. Token verification fails closed (returns null) during revocation store outage
    assert.equal(await prodManager.verifyTokenAsync(validToken), null);
  });

  // 19. Impossibilidade de reativar sessões antigas (monotonicidade estrita de cutoffs e JTIs)
  it('19. guarantees strict monotonicity so old sessions can never be reactivated by out-of-order timestamps or re-logins', () => {
    const nowMs = Date.now();
    const stateA = {
      version: 1 as const,
      updatedAtMs: nowMs,
      revokedJtis: { jti_old: nowMs + 60_000 },
      revokedUsers: { 'user-mono': nowMs + 5000 }
    };
    const stateWithOlderTimestamp = {
      version: 1 as const,
      updatedAtMs: nowMs - 10_000,
      revokedJtis: { jti_second: nowMs + 120_000 },
      revokedUsers: { 'user-mono': nowMs - 50_000 }
    };

    const merged = mergeRevocationStatesMonotonically([stateA, stateWithOlderTimestamp], nowMs);
    // Cutoff must never decrease even when merged with an older timestamp
    assert.equal(merged.revokedUsers['user-mono'], nowMs + 5000);
    // Both unexpired JTIs must be retained
    assert.equal(merged.revokedJtis.jti_old, nowMs + 60_000);
    assert.equal(merged.revokedJtis.jti_second, nowMs + 120_000);

    // Live manager check: passing a past timestamp to revokeUserSessions never lowers an existing cutoff
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-monotonic-test-'));
    try {
      const mgr = new MediaSessionManager({
        storageDir: tempDir,
        secretOverride: 'e'.repeat(64)
      });
      const coach = {
        uid: 'coach-monotonic',
        email: 'mono@vqc.test',
        teamId: 'team_mono'
      };

      const t1 = mgr.createToken(coach);
      const rev1 = mgr.revokeToken(t1);
      assert.equal(rev1.revoked, true);
      assert.equal(rev1.persisted, true);
      const cutoffAfterT1 = rev1.cutoffMs!;

      // Issue T2 and revoke T2
      const t2 = mgr.createToken(coach);
      assert.equal(mgr.verifyToken(t2)?.uid, coach.uid);
      const rev2 = mgr.revokeToken(t2);
      assert.equal(rev2.revoked, true);
      assert.ok(rev2.cutoffMs! >= cutoffAfterT1);

      // Attempt to call revokeUserSessions with a timestamp in the distant past (1970 / Date.now() - 1h)
      const revPast = mgr.revokeUserSessions(coach.uid, Date.now() - 3_600_000);
      assert.equal(revPast.persisted, true);
      assert.ok(revPast.cutoffMs! >= rev2.cutoffMs!);

      // Issue T3 via issueCookie
      const t3 = mgr.issueCookie({ setHeader: () => {} } as any, coach);
      assert.equal(mgr.verifyToken(t3)?.uid, coach.uid);

      // Neither T1 nor T2 can ever become valid again
      assert.equal(mgr.verifyToken(t1), null);
      assert.equal(mgr.verifyToken(t2), null);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
