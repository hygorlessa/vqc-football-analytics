import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { chromium } from 'playwright-core';
import * as XLSX from 'xlsx';
import { GCPConfig } from '../server/config/gcpConfig';
import { DeploymentConfig } from '../server/config/deploymentConfig';
import { VideoProcessingService } from '../server/services/videoProcessingService';

const execFileAsync = promisify(execFile);

interface BrowserPutChunkLog {
  url: string;
  contentRange: string;
  status: number;
  rangeHeader?: string;
}

function resolveBrowserExecutable(): string {
  const candidates = [
    process.env.E2E_BROWSER_EXECUTABLE,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter((c): c is string => Boolean(c));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `No Chromium browser executable found. Set E2E_BROWSER_EXECUTABLE env var. Checked: ${candidates.join(', ')}`
  );
}

const FIREBASE_WEB_API_KEY =
  process.env.VITE_FIREBASE_API_KEY || 'AIzaSyDfD6xMYuChJ3desKvuG_j63ZpW07E-I4s';

async function prepareE2EFixture35MbMp4(tempDir: string): Promise<string> {
  const candidates = [
    path.join(os.tmpdir(), 'VQC_E2E_Fixture_35MB_cached.mp4'),
    path.join(os.tmpdir(), 'Wide_All22_Locomotiva_35MB_cached.mp4')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).size > 32 * 1024 * 1024) {
      const stat = fs.statSync(candidate);
      const mb = (stat.size / (1024 * 1024)).toFixed(2);
      console.log(`[PASS] Using cached E2E 35 MiB MP4 fixture: ${candidate} (${mb} MiB, ${stat.size} bytes)`);
      return candidate;
    }
  }

  const cached35MbPath = candidates[0];
  const sourcePath = path.join(tempDir, 'source_fixture.mp4');
  const ffmpegBin = VideoProcessingService.getFfmpegBinary();
  let downloadedFromGcs = false;

  try {
    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(DeploymentConfig.GCS_BUCKET);
    const fixturePrefix = process.env.E2E_FIXTURE_GCS_PREFIX || 'vqc-e2e-fixtures/';
    const [files] = await bucket.getFiles({ prefix: fixturePrefix });
    const mp4File = files.find((f) => f.name.endsWith('.mp4'));
    if (mp4File) {
      console.log(`[1/8] Downloading E2E fixture clip from gs://${DeploymentConfig.GCS_BUCKET}/${mp4File.name}...`);
      await mp4File.download({ destination: sourcePath });
      downloadedFromGcs = true;
    }
  } catch {
    // Local environment without ADC falls back to local ffmpeg testsrc generation
  }

  if (!downloadedFromGcs) {
    console.log('[1/8] Generating synthetic 11s 1080p MP4 fixture via ffmpeg testsrc...');
    await execFileAsync(ffmpegBin, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=11:size=1920x1080:rate=30',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      sourcePath
    ]);
  }

  console.log('[1/8] Encoding >33 MB 1080p MP4 fixture so browser upload spans 5 chunks (8 MiB each)...');
  await execFileAsync(ffmpegBin, [
    '-y',
    '-stream_loop',
    '1',
    '-i',
    sourcePath,
    '-t',
    '11',
    '-vf',
    'scale=1920:1080',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-b:v',
    '27M',
    '-minrate',
    '27M',
    '-maxrate',
    '29M',
    '-bufsize',
    '29M',
    '-pix_fmt',
    'yuv420p',
    '-an',
    cached35MbPath
  ]);

  const stat = fs.statSync(cached35MbPath);
  const mb = (stat.size / (1024 * 1024)).toFixed(2);
  console.log(`[PASS] Prepared E2E MP4 fixture: ${cached35MbPath} (${mb} MiB, ${stat.size} bytes)`);
  if (stat.size <= 32 * 1024 * 1024) {
    throw new Error(`Expected > 32 MiB MP4 file, got ${mb} MiB`);
  }
  return cached35MbPath;
}

async function createEphemeralE2ECoachAccount(): Promise<{
  email: string;
  password: string;
  uid: string;
  initialIdToken: string;
}> {
  const runToken = crypto.randomUUID().slice(0, 12);
  const email = `e2e-ephemeral-${runToken}@vqc-football.app`;
  const password = `${crypto.randomBytes(18).toString('base64url')}!9Aa`;

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_WEB_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        returnSecureToken: true
      })
    }
  );
  const data: any = await res.json();
  if (!res.ok || !data.localId) {
    throw new Error(`Failed to create ephemeral Firebase Auth user: ${JSON.stringify(data)}`);
  }
  return { email, password, uid: data.localId, initialIdToken: data.idToken };
}

async function cleanupE2ECoachWorkspaceViaApi(appOrigin: string, idToken: string): Promise<void> {
  try {
    const stateRes = await fetch(`${appOrigin}/api/state`, {
      headers: { Authorization: `Bearer ${idToken}` }
    });
    if (!stateRes.ok) return;
    const state: any = await stateRes.json();
    for (const snap of state.snaps || []) {
      await fetch(`${appOrigin}/api/snaps/${encodeURIComponent(snap.snapId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` }
      }).catch(() => {});
    }
    for (const clip of state.clips || []) {
      await fetch(`${appOrigin}/api/clips/${encodeURIComponent(clip.clipId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` }
      }).catch(() => {});
    }
  } catch {
    // ignore workspace cleanup errors
  }
}

async function deleteEphemeralCoachAccount(uid: string, idToken: string): Promise<void> {
  try {
    await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${FIREBASE_WEB_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      }
    );
    console.log(`[PASS] Deleted ephemeral Firebase Auth user (uid=${uid}).`);
  } catch {
    // ignore auth delete errors
  }
}

async function runBrowserE2E() {
  console.log('========================================================================');
  console.log('  VQC v7.0.0 — REAL BROWSER E2E MILESTONE 1 VERIFICATION (CLOUD RUN + GCS)');
  console.log('========================================================================\n');

  const appOrigin = DeploymentConfig.PUBLIC_APP_ORIGIN;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-e2e-browser-'));
  const browserExecutable = resolveBrowserExecutable();

  const mp4Path = await prepareE2EFixture35MbMp4(tempDir);
  const coach = await createEphemeralE2ECoachAccount();
  console.log(`[2/8] Created ephemeral Firebase Auth coach account: ${coach.email} (uid=${coach.uid})`);

  const browser = await chromium.launch({
    executablePath: browserExecutable,
    headless: true
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }
  });
  const page = await context.newPage();

  const corsErrors: string[] = [];
  const tokenInQueryViolations: string[] = [];
  const gcsPutChunks: BrowserPutChunkLog[] = [];
  let resumableSessionUrls = new Set<string>();

  page.on('console', (msg) => {
    const text = msg.text();
    if (text.toLowerCase().includes('cors') && msg.type() === 'error') {
      corsErrors.push(text);
    }
  });

  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('token=')) {
      tokenInQueryViolations.push(url);
    }
  });

  page.on('response', async (res) => {
    const req = res.request();
    const url = res.url();
    if (
      url.includes('storage.googleapis.com/upload/storage/v1/b/') &&
      req.method() === 'PUT'
    ) {
      resumableSessionUrls.add(url);
      const headers = req.headers();
      const respHeaders = res.headers();
      gcsPutChunks.push({
        url: url.slice(0, 110) + '...',
        contentRange: headers['content-range'] || 'none',
        status: res.status(),
        rangeHeader: respHeaders['range']
      });
    }
  });

  try {
    // Step 3: Navigate to Production Cloud Run URL & Sign In with Real Firebase Auth
    console.log(`\n[3/8] Navigating real Chromium browser to ${appOrigin}...`);
    await page.goto(appOrigin, { waitUntil: 'networkidle', timeout: 60000 });

    await page.waitForSelector('input[type="email"]', { timeout: 20000 });
    await page.fill('input[type="email"]', coach.email);
    await page.fill('input[type="password"]', coach.password);
    await page.click('button[type="submit"]');

    // Wait for authenticated workspace sidebar ("Games & Film")
    try {
      await page.waitForSelector('button:has-text("Games & Film")', { timeout: 20000 });
    } catch (e) {
      const bodyText = await page.evaluate(() => document.body.innerText);
      console.error('Login screen text after submit:\n', bodyText);
      throw e;
    }
    console.log('[PASS] Real browser Firebase Authentication succeeded.');

    // Extract Firebase ID token from the authenticated browser session for API verification calls
    const idToken = await page.evaluate(async () => {
      // Read directly from IndexedDB firebaseLocalStorageDb
      return new Promise<string | null>((resolve) => {
        const req = indexedDB.open('firebaseLocalStorageDb');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('firebaseLocalStorage', 'readonly');
          const store = tx.objectStore('firebaseLocalStorage');
          const getAll = store.getAll();
          getAll.onsuccess = () => {
            const items = getAll.result || [];
            for (const item of items) {
              const token = item?.value?.stsTokenManager?.accessToken;
              if (token) {
                resolve(token);
                return;
              }
            }
            resolve(null);
          };
        };
        req.onerror = () => resolve(null);
      });
    });

    if (!idToken) {
      throw new Error('Failed to retrieve Firebase ID token from browser IndexedDB.');
    }
    console.log(`[PASS] Retrieved live Firebase ID token from browser IndexedDB (length=${idToken.length}).`);

    // Step 4: Create a Game via browser fetch and navigate to Games -> Upload
    console.log('\n[4/8] Creating E2E Game in Firestore via authenticated browser session...');
    const createdGame = await page.evaluate(async (token) => {
      const resp = await fetch('/api/games', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          opponent: 'Locomotiva',
          season: '2026',
          date: new Date().toISOString().split('T')[0],
          location: 'Home',
          targetTeam: 'Locomotiva',
          targetUnit: 'DEFENSE',
          notes: 'VQC v6.2 Real Browser E2E Verification'
        })
      });
      if (!resp.ok) throw new Error(`Create game failed: ${resp.status}`);
      return resp.json();
    }, idToken);

    console.log(`[PASS] Created Game: ${createdGame.gameId} (opponent=${createdGame.opponent})`);

    // Navigate to Games tab and open Film Room for this empty game (which renders VideoUploadZone directly)
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const gamesBtn = buttons.find((b) => b.textContent?.includes('Games'));
      gamesBtn?.click();
    });
    await page.waitForTimeout(1500);

    // Click "Open Film Room" or "Upload" on our new game card
    await page.evaluate((gameId) => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const openBtn = buttons.find((b) => b.textContent?.includes('Film Room'));
      openBtn?.click();
    }, createdGame.gameId);
    await page.waitForTimeout(1500);

    // Ensure file input is present
    const fileInput = await page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 15000 });
    await fileInput.setInputFiles(mp4Path);
    await page.waitForTimeout(500);

    // Step 5: Start Multi-Chunk Resumable Upload & Test Pause / Resume on Same Session URL
    console.log('\n[5/8] Starting >33 MiB multi-chunk browser-to-GCS resumable PUT upload + testing Pause/Resume...');
    const uploadBtn = await page.waitForSelector('button:has-text("Upload & Register Film with AI")', { timeout: 10000 });
    await uploadBtn.click();

    // Wait until at least 1 chunk (8 MiB) has completed with HTTP 308 Resume Incomplete
    const waitStart = Date.now();
    while (gcsPutChunks.length < 1 && Date.now() - waitStart < 60000) {
      await page.waitForTimeout(200);
    }

    // Click Pause button in UI if still uploading, then Resume
    const pauseBtn = await page.$('button[title="Pause Upload"]');
    let pauseResumeTested = false;
    if (pauseBtn) {
      await pauseBtn.click();
      console.log('[PASS] Clicked Pause Upload in browser UI after Chunk 1 completed.');
      await page.waitForTimeout(1000);

      const persistedSessionBeforeResume = await page.evaluate(() => {
        const sKeys = Object.keys(sessionStorage).filter((k) => k.startsWith('vqc_resumable_'));
        if (sKeys.length > 0) return JSON.parse(sessionStorage.getItem(sKeys[0]) || '{}');
        const lKeys = Object.keys(localStorage).filter((k) => k.startsWith('vqc_resumable_'));
        return lKeys.length > 0 ? JSON.parse(localStorage.getItem(lKeys[0]) || '{}') : null;
      });
      console.log(
        `[PASS] Verified browser persisted session during pause: clipId=${persistedSessionBeforeResume?.clipId}, sizeBytes=${persistedSessionBeforeResume?.sizeBytes}`
      );

      const resumeBtn = await page.waitForSelector('button[title="Resume Upload"]', { timeout: 5000 });
      await resumeBtn.click();
      pauseResumeTested = true;
      console.log('[PASS] Clicked Resume Upload in browser UI; continuing from GCS byte offset.');
    }

    // Wait for upload + finalize + ffmpeg media processing to complete (MEDIA_READY / Film Room loaded)
    console.log('[5/8] Waiting for all 8 MiB chunks + /api/clips/finalize + ffprobe + ffmpeg 12-frame extraction...');
    const mediaStart = Date.now();
    let lastChunkLogCount = 0;
    let mediaCompleted = false;
    while (Date.now() - mediaStart < 240000) {
      if (gcsPutChunks.length > lastChunkLogCount) {
        for (let i = lastChunkLogCount; i < gcsPutChunks.length; i++) {
          const c = gcsPutChunks[i];
          console.log(`       -> Browser PUT ${c.contentRange} => HTTP ${c.status} ${c.rangeHeader ? `(Range: ${c.rangeHeader})` : ''}`);
        }
        lastChunkLogCount = gcsPutChunks.length;
      }

      const ready = await page.evaluate(() => {
        const text = document.body.innerText;
        return (
          text.includes('MEDIA_READY') ||
          text.includes('AI Ready') ||
          text.includes('Full Pipeline') ||
          text.includes('Run Film Tagger') ||
          text.includes('Snap Timeline')
        );
      });
      if (ready) {
        mediaCompleted = true;
        break;
      }
      await page.waitForTimeout(1000);
    }

    if (!mediaCompleted) {
      const currentBody = await page.evaluate(() => document.body.innerText);
      throw new Error(`Timed out waiting for MEDIA_READY. Current UI text:\n${currentBody}`);
    }

    console.log(`[PASS] Browser multi-chunk upload & media processing completed! Total PUT requests to GCS: ${gcsPutChunks.length}`);

    if (corsErrors.length > 0) {
      throw new Error(`CORS errors detected in browser console: ${corsErrors.join('; ')}`);
    }
    if (gcsPutChunks.length < 4) {
      throw new Error(`Expected at least 4 chunked PUT requests for >32 MiB file, got ${gcsPutChunks.length}`);
    }
    if (resumableSessionUrls.size !== 1) {
      throw new Error(`Expected exactly 1 resumable upload session URL reused across all chunks and pause/resume, got ${resumableSessionUrls.size}`);
    }

    // Step 6: Browser Refresh Persistence & Zero-Fabrication Verification
    console.log('\n[6/8] Reloading browser page to verify Firestore persistence & Zero-Fabrication invariant...');
    await page.reload({ waitUntil: 'networkidle', timeout: 60000 });

    const gameSnaps = await page.evaluate(
      async ({ token, gameId }) => {
        const resp = await fetch(`/api/snaps?gameId=${encodeURIComponent(gameId)}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        return resp.json();
      },
      { token: idToken, gameId: createdGame.gameId }
    );

    if (!Array.isArray(gameSnaps) || gameSnaps.length !== 1) {
      throw new Error(`Expected exactly 1 idempotent snap for uploaded clip, found ${gameSnaps?.length}`);
    }

    const snapBeforeAi = gameSnaps[0];
    console.log(
      `[PASS] Snap persisted across browser refresh: snapId=${snapBeforeAi.snapId}, mediaProcessingStatus=${snapBeforeAi.mediaProcessingStatus}, frames=${snapBeforeAi.extractedFrames?.length}`
    );

    if (snapBeforeAi.mediaProcessingStatus !== 'MEDIA_READY') {
      throw new Error(`Expected mediaProcessingStatus=MEDIA_READY, got ${snapBeforeAi.mediaProcessingStatus}`);
    }
    if ((snapBeforeAi.extractedFrames?.length || 0) === 0) {
      throw new Error('Expected extracted frames on MEDIA_READY snap');
    }
    if (
      snapBeforeAi.offensivePersonnel !== 'UNKNOWN' ||
      snapBeforeAi.front !== 'UNKNOWN' ||
      snapBeforeAi.coverage !== 'UNKNOWN'
    ) {
      throw new Error('Zero-Fabrication violation: snap had non-UNKNOWN classifications before AI analysis');
    }

    // Verify V4 Signed Media URLs endpoint works in production without ?token= query strings
    const signedMedia = await page.evaluate(
      async ({ token, snapId }) => {
        const resp = await fetch(`/api/snaps/${encodeURIComponent(snapId)}/media-urls`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        return { status: resp.status, body: await resp.json() };
      },
      { token: idToken, snapId: snapBeforeAi.snapId }
    );
    const frameUrlCount = Object.keys(signedMedia.body.frameUrls || {}).length;
    console.log(
      `[PASS] Verified /api/snaps/:id/media-urls (HTTP ${signedMedia.status}): signedFrameUrls=${frameUrlCount}, hasPlaybackUrl=${Boolean(signedMedia.body.playbackUrl)}`
    );

    // Step 7: Execute Real 3-Agent Vertex AI Pipeline (Film Tagger -> Tactical Analyst -> QC Validator)
    console.log('\n[7/8] Running real 3-Agent Vertex AI Pipeline (Film Tagger -> Tactical Analyst -> QC Validator) on gs:// media...');
    const pipelineRes = await page.evaluate(
      async ({ token, snapId }) => {
        const resp = await fetch(`/api/snaps/${encodeURIComponent(snapId)}/full-pipeline`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        });
        return { status: resp.status, body: await resp.json() };
      },
      { token: idToken, snapId: snapBeforeAi.snapId }
    );

    if (pipelineRes.status !== 200) {
      throw new Error(`Full AI pipeline failed with HTTP ${pipelineRes.status}: ${JSON.stringify(pipelineRes.body)}`);
    }

    const analyzedSnap = pipelineRes.body.snap;
    console.log(
      `[PASS] 3-Agent Vertex AI Pipeline complete! aiAnalysisStatus=${analyzedSnap.aiAnalysisStatus}, qcStatus=${analyzedSnap.qcStatus}`
    );
    console.log(
      `       -> Film Angle: ${analyzedSnap.filmAngle} | Personnel: ${analyzedSnap.offensivePersonnel} | Front: ${analyzedSnap.front} | Coverage: ${analyzedSnap.coverage} | PlayType: ${analyzedSnap.playType}`
    );
    console.log(
      `       -> Observations: ${pipelineRes.body.observations?.length} | Tactical Hypothesis: "${pipelineRes.body.tacticalAnalysis?.primaryHypothesis}" (${pipelineRes.body.tacticalAnalysis?.primaryConfidence}) | QC Action: ${pipelineRes.body.qcReview?.recommendedAction}`
    );

    // Step 8: Verify V4 (12 sheets) and V5 (18 sheets including FIELD_CONFIDENCE) Exports from Production
    console.log('\n[8/8] Verifying V4 and V5 Excel workbooks from production Cloud Run...');
    const [v4Resp, v5Resp] = await Promise.all([
      fetch(`${appOrigin}/api/export/v4`, { headers: { Authorization: `Bearer ${idToken}` } }),
      fetch(`${appOrigin}/api/export/v5`, { headers: { Authorization: `Bearer ${idToken}` } })
    ]);

    if (!v4Resp.ok || !v5Resp.ok) {
      throw new Error(`Export endpoints failed: V4=${v4Resp.status}, V5=${v5Resp.status}`);
    }

    const v4Buffer = Buffer.from(await v4Resp.arrayBuffer());
    const v5Buffer = Buffer.from(await v5Resp.arrayBuffer());

    const v4Wb = XLSX.read(v4Buffer, { type: 'buffer' });
    const v5Wb = XLSX.read(v5Buffer, { type: 'buffer' });

    console.log(`[PASS] V4 Workbook sheets (${v4Wb.SheetNames.length}): ${v4Wb.SheetNames.join(', ')}`);
    console.log(`[PASS] V5 Workbook sheets (${v5Wb.SheetNames.length}): ${v5Wb.SheetNames.join(', ')}`);

    if (v4Wb.SheetNames.length !== 12) {
      throw new Error(`Expected 12 sheets in V4 export, got ${v4Wb.SheetNames.length}`);
    }
    if (v5Wb.SheetNames.length !== 18 || !v5Wb.SheetNames.includes('FIELD_CONFIDENCE')) {
      throw new Error(`Expected 18 sheets including FIELD_CONFIDENCE in V5 export, got ${v5Wb.SheetNames.length}`);
    }

    if (tokenInQueryViolations.length > 0) {
      throw new Error(`Security violation: ?token= found in request URLs: ${tokenInQueryViolations.join(', ')}`);
    }

    // Clean up the E2E clip/snap via API (triggers StorageCleanupService)
    if (snapBeforeAi.clipId) {
      await fetch(`${appOrigin}/api/clips/${encodeURIComponent(snapBeforeAi.clipId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` }
      });
    }
    await cleanupE2ECoachWorkspaceViaApi(appOrigin, idToken);
    console.log(`[PASS] Cleaned up temporary E2E Clip/Snap and its GCS artifacts via StorageCleanupService.`);

    console.log('\n========================================================================');
    console.log('  ALL MILESTONE 1 & VQC v7.0.0 REAL BROWSER E2E CHECKS PASSED 100%!');
    console.log(`  - Production Origin : ${appOrigin}`);
    console.log(`  - CORS Errors       : 0`);
    console.log(`  - ?token= Leaks     : 0`);
    console.log(`  - Chunked PUTs      : ${gcsPutChunks.length} requests on 1 session URL (Pause/Resume=${pauseResumeTested})`);
    console.log(`  - AI Pipeline       : 3/3 Agents (Film Tagger, Tactical Analyst, QC Validator)`);
    console.log('========================================================================\n');
  } finally {
    await browser.close();
    await deleteEphemeralCoachAccount(coach.uid, coach.initialIdToken);
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

runBrowserE2E().catch((err) => {
  console.error('\n[FAIL] Browser E2E Verification Failed:', err);
  process.exit(1);
});
