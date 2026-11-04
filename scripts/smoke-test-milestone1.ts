import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { GCPConfig } from '../server/config/gcpConfig';
import { CloudStorageService } from '../server/services/cloudStorageService';
import { VideoProcessingService } from '../server/services/videoProcessingService';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { GeminiAIService } from '../server/ai/geminiClient';
import { ClipRecord, createUnanalyzedSnap } from '../server/types/football';

dotenv.config();

const execFileAsync = promisify(execFile);

/**
 * VQC Milestone 1 End-to-End Production Smoke Test
 *
 * Verifies the exact Milestone 1 acceptance path against real Google Cloud resources:
 * 1. Authenticated coach identity (uid)
 * 2. Creates a Game in Firestore
 * 3. Generates or loads a real MP4 > 32 MB and uploads it directly to private GCS via resumable PUT
 * 4. Confirms persistence in GCS & Firestore (survives browser refresh)
 * 5. Marks/creates an unanalyzed snap (verifying zero fabricated football values)
 * 6. Extracts real snap sub-clip and 12 high-density JPEG frames via ffmpeg to private GCS
 * 7. Runs Vertex AI Gemini Film Tagger (gs:// video + 12 gs:// frames)
 * 8. Runs Vertex AI Gemini Tactical Analyst (12 gs:// frames + observations)
 * 9. Runs Vertex AI Gemini QC Validator (gs:// video + 12 gs:// frames + observations + tactical hypothesis)
 * 10. Verifies full lineage persisted in Firestore
 */
async function runMilestone1SmokeTest() {
  console.log('================================================================');
  console.log('  VQC MILESTONE 1 — REAL GCP END-TO-END PRODUCTION SMOKE TEST');
  console.log('================================================================\n');

  // Step 0: Verify GCP & ffmpeg prerequisites
  const diag = GCPConfig.getDiagnostics();
  const ffmpegCheck = await VideoProcessingService.checkAvailability();

  if (!diag.isConfigured) {
    console.error('[FAIL] Missing required Google Cloud environment variables:', diag.missingVars.join(', '));
    console.error('Please copy .env.example to .env and configure GCP_PROJECT_ID and GCS_BUCKET.');
    process.exit(1);
  }

  if (!ffmpegCheck.available) {
    console.error('[FAIL] ffmpeg / ffprobe not available:', ffmpegCheck.error);
    process.exit(1);
  }

  console.log(`[PASS] GCP Project: ${diag.projectId} | Bucket: gs://${diag.bucketName} | Vertex Location: ${diag.vertexLocation}`);
  console.log(`[PASS] Video Worker: ${ffmpegCheck.ffmpegVersion}`);

  const testCoachUid = process.env.SMOKE_TEST_USER_UID || 'coach_smoke_test_vqc';
  const sampleMp4EnvPath = process.env.SMOKE_TEST_MP4_PATH;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-smoke-m1-'));
  const localMp4Path = sampleMp4EnvPath
    ? path.resolve(sampleMp4EnvPath)
    : path.join(tempDir, 'vqc_sample_all22_35mb.mp4');

  try {
    // Step 1: Ensure we have a real MP4 > 32 MB
    const minRequiredBytes = 33 * 1024 * 1024; // 33 MB (> 32 MB Cloud Run HTTP/1.1 limit)
    if (!fs.existsSync(localMp4Path) || fs.statSync(localMp4Path).size < minRequiredBytes) {
      console.log('\n[1/8] Generating real >32 MB H.264 MP4 test film via ffmpeg...');
      const ffmpegBin = VideoProcessingService.getFfmpegBinary();
      await execFileAsync(ffmpegBin, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=1920x1080:rate=30',
        '-t',
        '12',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-b:v',
        '26M',
        '-minrate',
        '26M',
        '-maxrate',
        '28M',
        '-bufsize',
        '28M',
        '-pix_fmt',
        'yuv420p',
        localMp4Path
      ]);
    }

    const fileStats = fs.statSync(localMp4Path);
    const sizeMb = (fileStats.size / (1024 * 1024)).toFixed(2);
    if (fileStats.size <= 32 * 1024 * 1024) {
      throw new Error(`Sample MP4 must be > 32 MB to prove direct GCS upload bypasses Cloud Run body limits (actual: ${sizeMb} MB).`);
    }
    console.log(`[PASS] Sample MP4 ready: ${localMp4Path} (${sizeMb} MB)`);

    // Step 2: Create Game in Firestore
    console.log('\n[2/8] Creating Game in Firestore...');
    const gameId = `GAME-SMOKE-${Date.now()}`;
    const game = await FirestoreRepository.createGame(testCoachUid, {
      gameId,
      ownerId: testCoachUid,
      opponent: 'Synthetic Opponent',
      season: '2026',
      date: new Date().toISOString().split('T')[0],
      location: 'Away',
      targetTeam: 'Synthetic Opponent',
      targetUnit: 'DEFENSE',
      totalClips: 0,
      totalSnaps: 0,
      validatedSnaps: 0,
      pendingQCSnaps: 0,
      notes: 'Milestone 1 E2E Smoke Test Game',
      createdAt: new Date().toISOString()
    });
    console.log(`[PASS] Persisted Game in Firestore: ${game.gameId}`);

    // Step 3: Initiate Direct Resumable Upload Session & Stream >32MB MP4 to GCS
    console.log('\n[3/8] Initiating direct resumable GCS upload session & PUTting >32MB MP4...');
    const clipId = `CLIP-SMOKE-${Date.now()}`;
    const session = await CloudStorageService.createResumableUploadSession({
      userId: testCoachUid,
      teamId: 'smoke-team',
      opponentId: game.opponent,
      gameId: game.gameId,
      clipId,
      originalFilename: path.basename(localMp4Path),
      mimeType: 'video/mp4',
      sizeBytes: fileStats.size
    });

    const videoBuffer = fs.readFileSync(localMp4Path);
    const putResponse = await fetch(session.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Range': `bytes 0-${fileStats.size - 1}/${fileStats.size}`
      },
      body: videoBuffer
    });

    if (putResponse.status !== 200 && putResponse.status !== 201) {
      throw new Error(`Direct GCS resumable PUT failed with HTTP ${putResponse.status}: ${await putResponse.text()}`);
    }

    const verifiedUpload = await CloudStorageService.finalizeUpload({
      clipId,
      storageBucket: session.storageBucket,
      storageObjectPath: session.storageObjectPath,
      mimeType: 'video/mp4'
    });
    console.log(`[PASS] Direct GCS resumable upload verified: ${verifiedUpload.gcsUri} (${verifiedUpload.sizeBytes} bytes)`);

    const now = new Date().toISOString();
    const clipRecord: ClipRecord = {
      clipId,
      gameId: game.gameId,
      ownerId: testCoachUid,
      teamId: 'smoke-team',
      opponentId: game.opponent,
      filename: path.basename(localMp4Path),
      originalFilename: path.basename(localMp4Path),
      mimeType: 'video/mp4',
      sizeBytes: verifiedUpload.sizeBytes,
      storageBucket: session.storageBucket,
      storageObjectPath: session.storageObjectPath,
      gcsUri: verifiedUpload.gcsUri,
      uploadStatus: 'UPLOADED',
      analysisStatus: 'READY',
      createdAt: now,
      updatedAt: now
    };
    await FirestoreRepository.createClip(testCoachUid, clipRecord);

    // Step 4: Create Unanalyzed Snap & Verify Zero-Fabrication Invariant
    console.log('\n[4/8] Creating unanalyzed snap in Firestore (Zero-Fabrication Check)...');
    const snapId = `${game.gameId}-S001`;
    const initialSnap = createUnanalyzedSnap({
      snapId,
      gameId: game.gameId,
      clipId: clipRecord.clipId,
      ownerId: testCoachUid,
      clipFile: clipRecord.originalFilename,
      videoUrl: `/api/clips/${clipRecord.clipId}/stream`,
      opponent: game.opponent,
      targetUnit: 'DEFENSE',
      clipStartSeconds: 0,
      snapMomentSeconds: 3.0,
      clipEndSeconds: 10.0
    });

    if (
      initialSnap.offensivePersonnel !== 'UNKNOWN' ||
      initialSnap.front !== 'UNKNOWN' ||
      initialSnap.coverage !== 'UNKNOWN' ||
      initialSnap.boxCount !== null
    ) {
      throw new Error('Zero-Fabrication violation: Initial snap contained pre-populated football classifications.');
    }
    let snap = await FirestoreRepository.createSnap(testCoachUid, initialSnap);
    console.log(`[PASS] Unanalyzed Snap ${snap.snapId} persisted with UNKNOWN/null defaults.`);

    // Step 5: Extract Real Snap Sub-Clip & 12 High-Density JPEG Frames via ffmpeg to GCS
    console.log('\n[5/8] Slicing snap sub-clip & extracting 12 high-density JPEG frames via ffmpeg to GCS...');
    const mediaResult = await VideoProcessingService.processSnapMedia({
      userId: testCoachUid,
      clip: clipRecord,
      snap
    });

    if (mediaResult.extractedFrames.length !== 12) {
      throw new Error(`Expected 12 extracted frames, got ${mediaResult.extractedFrames.length}`);
    }

    snap = (await FirestoreRepository.updateSnap(testCoachUid, snap.snapId, {
      snapClipGcsUri: mediaResult.snapClipGcsUri,
      snapClipObjectPath: mediaResult.snapClipObjectPath,
      extractedFrames: mediaResult.extractedFrames,
      extractedFrameTimestamps: mediaResult.extractedFrames.map((f) => f.timestampSeconds)
    }))!;
    console.log(`[PASS] Uploaded sliced clip (${snap.snapClipGcsUri}) and 12 JPEG frames to GCS.`);

    // Step 6: Run Agent 1 — Film Tagger on Vertex AI
    console.log('\n[6/8] Running Agent 1: Film Tagger on Vertex AI with gs:// video + 12 gs:// frames...');
    const tagResult = await GeminiAIService.runFilmTagger(snap, clipRecord);
    await FirestoreRepository.addObservations(testCoachUid, tagResult.observations);
    snap = (await FirestoreRepository.updateSnap(testCoachUid, snap.snapId, tagResult.snapUpdates))!;
    console.log(
      `[PASS] Film Tagger (${tagResult.modelUsed}) returned ${tagResult.observations.length} observations | Confidence: ${snap.filmTaggerConfidence}`
    );

    // Step 7: Run Agent 2 — Tactical Analyst on Vertex AI
    console.log('\n[7/8] Running Agent 2: Tactical Analyst on Vertex AI...');
    const tacResult = await GeminiAIService.runTacticalAnalyst(snap, tagResult.observations);
    await FirestoreRepository.addTacticalAnalysis(testCoachUid, tacResult.tacticalAnalysis);
    snap = (await FirestoreRepository.updateSnap(testCoachUid, snap.snapId, tacResult.snapUpdates))!;
    console.log(
      `[PASS] Tactical Analyst (${tacResult.modelUsed}) Primary Hypothesis: ${tacResult.tacticalAnalysis.primaryHypothesis} (${tacResult.tacticalAnalysis.primaryConfidence})`
    );

    // Step 8: Run Agent 3 — QC Validator on Vertex AI
    console.log('\n[8/8] Running Agent 3: QC Validator on Vertex AI...');
    const qcResult = await GeminiAIService.runQCValidator(
      snap,
      tacResult.tacticalAnalysis,
      tagResult.observations,
      clipRecord
    );
    await FirestoreRepository.addQCReview(testCoachUid, qcResult.qcReview);
    snap = (await FirestoreRepository.updateSnap(testCoachUid, snap.snapId, qcResult.snapUpdates))!;
    console.log(
      `[PASS] QC Validator (${qcResult.modelUsed}) Action: ${qcResult.qcReview.recommendedAction} | Final QC Status: ${snap.qcStatus} | Final Confidence: ${snap.finalConfidence}`
    );

    // Verify Reload from Firestore (simulating browser refresh)
    const reloadedSnap = await FirestoreRepository.getSnapById(testCoachUid, snap.snapId);
    const reloadedObs = await FirestoreRepository.getObservations(testCoachUid, snap.snapId);
    const reloadedTac = await FirestoreRepository.getTacticalAnalyses(testCoachUid, snap.snapId);
    const reloadedQc = await FirestoreRepository.getQCReviews(testCoachUid, snap.snapId);

    if (!reloadedSnap || reloadedObs.length === 0 || reloadedTac.length === 0 || reloadedQc.length === 0) {
      throw new Error('Firestore persistence verification failed on reload.');
    }

    console.log('\n================================================================');
    console.log('  MILESTONE 1 SMOKE TEST PASSED END-TO-END!');
    console.log(`  Game ID:          ${game.gameId}`);
    console.log(`  Clip GCS URI:     ${clipRecord.gcsUri}`);
    console.log(`  Sub-Clip GCS URI: ${reloadedSnap.snapClipGcsUri}`);
    console.log(`  Extracted Frames: ${reloadedSnap.extractedFrames?.length} JPEGs in GCS`);
    console.log(`  Observations:     ${reloadedObs.length}`);
    console.log(`  Tactical Hyp:     ${reloadedTac[0].primaryHypothesis} (${reloadedTac[0].primaryConfidence})`);
    console.log(`  QC Status:        ${reloadedSnap.qcStatus} (Weight: ${reloadedSnap.analyticsWeight})`);
    console.log('================================================================\n');
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

runMilestone1SmokeTest().catch((err) => {
  console.error('\n[MILESTONE 1 SMOKE TEST FAILED]:', err);
  process.exit(1);
});
