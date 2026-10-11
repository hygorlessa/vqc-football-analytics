import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import express from 'express';
import http from 'node:http';
import {
  CloudStorageService,
  MediaPlaybackStatus
} from '../server/services/cloudStorageService';
import {
  createMediaSessionToken,
  verifyMediaSessionToken,
  verifyMediaSessionCookieFromHeader,
  revokeMediaSessionForUser,
  clearMediaSessionRevocationForUser,
  clearMediaSessionCookie,
  hasForbiddenQueryCredential,
  requireAuth
} from '../server/middleware/authMiddleware';
import { createUnanalyzedSnap, ClipRecord, SnapMaster } from '../server/types/football';
import { buildAuthenticatedMediaUrl } from '../src/api/client';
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
    clearMediaSessionRevocationForUser('user-alpha');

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
});
