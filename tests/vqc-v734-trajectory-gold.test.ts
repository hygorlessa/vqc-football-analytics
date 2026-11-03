import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawn, type ChildProcess} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, it} from 'node:test';
import {chromium} from 'playwright-core';
import {
  parseTrajectoryDraft,
  parseTrajectoryGold,
  trajectoryIoU,
  TRAJECTORY_DRAFT_VERSION,
  TRAJECTORY_GOLD_VERSION,
  TRAJECTORY_PURPOSE,
  type AthleteTrajectoryRecord,
  type RosterAthlete,
  type TrajectoryGold
} from '../server/analytics/trajectoryGoldSchema';

const ids = Array.from({length: 22}, (_, index) => `ATH-${String(index + 1).padStart(2, '0')}`);
const roster: RosterAthlete[] = ids.map((athleteId, index) => ({
  athleteId,
  sourceFrameIndex: 0,
  sourceAnnotationId: `source-${index + 1}`
}));

function anchoredRecord(index: number): AthleteTrajectoryRecord {
  return {
    athleteId: ids[index],
    presence: 'PRESENT',
    annotationType: 'BOUNDING_BOX',
    pointSemantics: null,
    center: null,
    box: {x: 0.01 + index * 0.04, y: 0.2, width: 0.02, height: 0.08},
    visibility: 'CLEAR',
    observationMethod: 'ANCHORED_FRAME_0',
    independentObservation: false,
    sourceFrameIndex: 0,
    sourceAnnotationId: `source-${index + 1}`,
    reviewStatus: 'HUMAN_CONFIRMED'
  };
}

function laterRecord(index: number, frameIndex: number): AthleteTrajectoryRecord {
  if (index === 1 && frameIndex === 1) {
    return {
      athleteId: ids[index], presence: 'OCCLUDED', annotationType: 'UNOBSERVED',
      pointSemantics: null, center: null, box: null, visibility: null,
      observationMethod: 'MANUAL_VISIBILITY_STATE', independentObservation: true,
      sourceFrameIndex: null, sourceAnnotationId: null, reviewStatus: 'HUMAN_CONFIRMED'
    };
  }
  if (index % 2 === 0) {
    return {
      athleteId: ids[index], presence: 'PRESENT', annotationType: 'CENTER_POINT',
      pointSemantics: 'TORSO_CENTER', center: {x: 0.02 + index * 0.04, y: 0.4}, box: null,
      visibility: 'PARTIAL', observationMethod: 'MANUAL_OBSERVATION', independentObservation: true,
      sourceFrameIndex: null, sourceAnnotationId: null, reviewStatus: 'HUMAN_CONFIRMED'
    };
  }
  return {
    athleteId: ids[index], presence: 'PRESENT', annotationType: 'BOUNDING_BOX',
    pointSemantics: null, center: null,
    box: {x: 0.01 + index * 0.04, y: 0.21, width: 0.02, height: 0.08},
    visibility: 'CLEAR', observationMethod: 'MANUAL_OBSERVATION', independentObservation: true,
    sourceFrameIndex: null, sourceAnnotationId: null, reviewStatus: 'HUMAN_CONFIRMED'
  };
}

function sampleTrajectoryGold(): TrajectoryGold {
  return {
    version: TRAJECTORY_GOLD_VERSION,
    datasetSplit: 'DEVELOPMENT',
    purpose: TRAJECTORY_PURPOSE,
    automaticTacticalApproval: false,
    provenance: 'HUMAN_COACH_TRAJECTORY_ANNOTATION',
    snapId: 'snap-development-synthetic',
    evidenceVersion: 1,
    analysisRunId: 'run-development-synthetic',
    sourceVideoSha256: 'a'.repeat(64),
    sourceManifestSha256: 'b'.repeat(64),
    sourceCoachGoldSha256: 'c'.repeat(64),
    reviewerId: 'synthetic-reviewer',
    frameCount: 3,
    roster: structuredClone(roster),
    frames: [0, 1, 2].map(frameIndex => ({
      frameIndex,
      frameSha256: String(frameIndex + 1).repeat(64),
      timestampSeconds: 2.39 + frameIndex * 0.2,
      timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS' as const,
      cameraState: 'UNKNOWN' as const,
      reviewStatus: 'COACH_REVIEWED' as const,
      records: frameIndex === 0 ? ids.map((_, index) => anchoredRecord(index)) :
        ids.map((_, index) => laterRecord(index, frameIndex))
    }))
  };
}

describe('VQC 7.3.4 trajectory GOLD contract', () => {
  it('accepts 22 reviewed identities without inferred team or tactical role', () => {
    const parsed = parseTrajectoryGold(sampleTrajectoryGold());
    assert.equal(parsed.roster.length, 22);
    assert.deepEqual(Object.keys(parsed.roster[0]).sort(),
      ['athleteId', 'sourceAnnotationId', 'sourceFrameIndex']);
    assert.equal(parsed.frames[0].records[0].independentObservation, false);
    assert.equal(parsed.frames[1].records[0].independentObservation, true);
  });

  it('rejects inferred side/role fields in the strict roster', () => {
    const raw = sampleTrajectoryGold() as unknown as any;
    raw.roster[0].side = 'OFFENSE';
    assert.throws(() => parseTrajectoryGold(raw));
  });

  it('keeps torso centers and geometric box centers semantically separate', () => {
    const raw = sampleTrajectoryGold();
    const center = raw.frames[1].records[0];
    center.box = {x: 0.1, y: 0.1, width: 0.1, height: 0.1};
    assert.throws(() => parseTrajectoryGold(raw), /CENTER_POINT requires one TORSO_CENTER/);
  });

  it('computes IoU only for comparable bounding boxes', () => {
    const gold = sampleTrajectoryGold();
    const boxA = gold.frames[1].records[3];
    const boxB = structuredClone(boxA);
    assert.ok(Math.abs((trajectoryIoU(boxA, boxB) ?? 0) - 1) < 1e-12);
    assert.equal(trajectoryIoU(gold.frames[1].records[0], boxB), null);
    assert.equal(trajectoryIoU(gold.frames[1].records[1], boxB), null);
  });

  it('rejects coordinates for OCCLUDED, OUT_OF_FRAME and UNCERTAIN', () => {
    for (const presence of ['OCCLUDED', 'OUT_OF_FRAME', 'UNCERTAIN'] as const) {
      const raw = sampleTrajectoryGold();
      const record = raw.frames[1].records[1];
      record.presence = presence;
      record.center = {x: 0.5, y: 0.5};
      assert.throws(() => parseTrajectoryGold(raw), /cannot have coordinates or visibility/);
    }
  });

  it('rejects unconfirmed athletes, incomplete frames and HOLDOUT', () => {
    const unconfirmed = sampleTrajectoryGold();
    unconfirmed.frames[2].records[4].reviewStatus = 'DRAFT';
    assert.throws(() => parseTrajectoryGold(unconfirmed), /unconfirmed athlete records/);

    const incomplete = sampleTrajectoryGold();
    incomplete.frames[2].records.pop();
    assert.throws(() => parseTrajectoryGold(incomplete));

    const holdout = sampleTrajectoryGold() as unknown as any;
    holdout.datasetSplit = 'HOLDOUT';
    assert.throws(() => parseTrajectoryGold(holdout));
  });

  it('accepts a partial draft but preserves all frame-0 anchors and real lineage', () => {
    const final = sampleTrajectoryGold();
    const draft: any = structuredClone(final);
    draft.version = TRAJECTORY_DRAFT_VERSION;
    draft.reviewerId = '';
    draft.frames[1].reviewStatus = 'PENDING_REVIEW';
    draft.frames[1].records = draft.frames[1].records.slice(0, 2);
    draft.frames[1].records[0].reviewStatus = 'DRAFT';
    draft.frames[2].reviewStatus = 'PENDING_REVIEW';
    draft.frames[2].records = [];
    assert.equal(parseTrajectoryDraft(draft).frames[1].records.length, 2);

    draft.frames[0].records.pop();
    assert.throws(() => parseTrajectoryDraft(draft), /Frame 0/);
  });
});

function browserExecutable(): string | null {
  const candidates = [
    process.env.E2E_BROWSER_EXECUTABLE,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].filter((candidate): candidate is string => Boolean(candidate));
  return candidates.find(existsSync) || null;
}

function syntheticLocalFixture(directory: string, frameCount = 3): {
  manifestPath: string; sourceGoldPath: string; outputPath: string; draftPath: string; sourceHash: string;
  legacyPath: string; legacyHash: string;
} {
  // A local 96x64 JPEG exercises real zoom/scroll behavior without reading project media.
  const image = Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCABAAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD7QooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD//Z',
    'base64'
  );
  const frameSha = crypto.createHash('sha256').update(image).digest('hex');
  const frames = Array.from({length: frameCount}, (_, index) => {
    const file = `pre_${String(index).padStart(3, '0')}.jpg`;
    writeFileSync(path.join(directory, file), image);
    return {index, timestampSeconds: 2.39 + index * 0.2, offsetFromSnapSeconds: -2 + index * 0.2,
      phase: 'PRE-SNAP', file, sha256: frameSha,
      timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'};
  });
  const manifest = {version: 'VQC-7.3.2-DENSE-PRESNAP-01', purpose: 'OFFLINE_REVIEW_ONLY',
    automaticMotionApproval: false, snapId: 'SNAP-SYNTHETIC-UI', evidenceVersion: 1,
    analysisRunId: 'RUN-SYNTHETIC-UI', snapMomentSeconds: 4.39, clipStartSeconds: 0,
    clipEndSeconds: 5, sourceVideoFile: 'synthetic-local.mp4', sourceVideoSha256: 'a'.repeat(64),
    sourceFrameRate: 30, sampledFps: 5, windowSeconds: 2, frameCount, frames};
  const boxes = ids.map((athleteId, index) => ({annotationId: `source-${index + 1}`, athleteId,
    identityConfidence: 'COACH_CONFIRMED', visibility: 'CLEAR', annotationMethod: 'MANUAL',
    box: {x: 0.01 + index * 0.04, y: 0.2, width: 0.02, height: 0.08}}));
  const sourceGold = {version: 'VQC-7.3.3-COACH-GOLD-01', datasetSplit: 'DEVELOPMENT',
    provenance: 'HUMAN_COACH_ANNOTATION', snapId: manifest.snapId, evidenceVersion: 1,
    analysisRunId: manifest.analysisRunId, sourceVideoSha256: manifest.sourceVideoSha256,
    reviewerId: 'source-reviewer', frames: frames.map((frame, index) => ({frameIndex: index,
      frameSha256: frame.sha256, timestampSeconds: frame.timestampSeconds, reviewStatus: 'COACH_REVIEWED',
      cameraState: 'UNKNOWN', boxes: index === 0 ? boxes : []}))};
  const manifestPath = path.join(directory, 'dense-manifest.json');
  const sourceGoldPath = path.join(directory, 'gold-source.json');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  writeFileSync(sourceGoldPath, JSON.stringify(sourceGold, null, 2));
  const sourceHash = crypto.createHash('sha256').update(readFileSync(sourceGoldPath)).digest('hex');
  const legacy = {version: TRAJECTORY_GOLD_VERSION, datasetSplit: 'DEVELOPMENT',
    provenance: 'HUMAN_COACH_TRAJECTORY_ANNOTATION', snapId: manifest.snapId,
    evidenceVersion: manifest.evidenceVersion, analysisRunId: manifest.analysisRunId,
    sourceVideoSha256: manifest.sourceVideoSha256, sourceGoldDetectionSha256: sourceHash,
    reviewerId: 'legacy-reviewer', frameCount, roster: ids.map(athleteId => ({athleteId, side: 'OFFENSE'})),
    frames: frames.map(frame => ({frameIndex: frame.index, frameSha256: frame.sha256,
      timestampSeconds: frame.timestampSeconds, cameraState: 'STATIC', reviewStatus: 'COACH_REVIEWED',
      records: ids.map((athleteId, index) => ({athleteId, presence: 'PRESENT', annotationType: 'POINT',
        center: {x: 0.02 + index * 0.04, y: 0.3 + frame.index * 0.01}, box: null,
        visibility: 'CLEAR', observationMethod: frame.index === 0 ? 'ANCHORED_FRAME_0' :
          'MANUAL_OBSERVATION'}))}))};
  const legacyPath = path.join(directory, 'trajectory-legacy.json');
  writeFileSync(legacyPath, JSON.stringify(legacy, null, 2));
  const legacyHash = crypto.createHash('sha256').update(readFileSync(legacyPath)).digest('hex');
  return {manifestPath, sourceGoldPath, outputPath: path.join(directory, 'trajectory-final.json'),
    draftPath: path.join(directory, 'trajectory-draft.json'),
    sourceHash, legacyPath, legacyHash};
}

async function waitForServer(process: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`trajectory server timeout: ${output}`)), 15000);
    assert.ok(process.stdout);
    assert.ok(process.stderr);
    process.stdout.on('data', chunk => {
      output += chunk.toString();
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    process.stderr.on('data', chunk => { output += chunk.toString(); });
    process.once('exit', code => { clearTimeout(timeout); reject(new Error(`trajectory server exited ${code}: ${output}`)); });
  });
}

const runRealBrowser = process.env.VQC_RUN_LOCAL_BROWSER_TESTS === '1';

describe('VQC 7.3.4 real local trajectory annotation interface', () => {
  it('hides repeat and ghost aids in independent later-point review mode',
    {skip: !runRealBrowser, timeout: 45000}, async () => {
      const executable = browserExecutable();
      assert.ok(executable, 'Set E2E_BROWSER_EXECUTABLE to a local Chromium/Edge executable');
      const directory = mkdtempSync(path.join(os.tmpdir(), 'vqc-trajectory-independent-'));
      const fixture = syntheticLocalFixture(directory);
      const python = process.env.VQC_PYTHON_EXECUTABLE || 'python';
      const child = spawn(python, [path.resolve('scripts/annotate-trajectories-offline.py'),
        '--manifest', fixture.manifestPath, '--source-gold', fixture.sourceGoldPath,
        '--out', fixture.outputPath, '--draft', fixture.draftPath, '--port', '0',
        '--no-open-browser', '--require-independent-later-points'],
      {cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe']});
      let browser;
      try {
        const address = await waitForServer(child);
        browser = await chromium.launch({executablePath: executable, headless: true});
        const page = await browser.newPage({viewport: {width: 1400, height: 900}});
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.locator('.athlete').first().waitFor();
        assert.equal(await page.locator('#modeBadge').isVisible(), true);
        assert.equal(await page.locator('#repeatControls').isHidden(), true);
        assert.equal(await page.locator('#ghostControl').isHidden(), true);
        const bootstrap = await page.evaluate(async () =>
          (await fetch('/api/bootstrap')).json() as Promise<Record<string, unknown>>);
        assert.equal(bootstrap.requireIndependentLaterPoints, true);
      } finally {
        await browser?.close(); child.kill(); rmSync(directory, {recursive: true, force: true});
      }
    });

  it('navigates, validates empty/incomplete fields, saves and resumes a draft without altering source GOLD',
    {skip: !runRealBrowser, timeout: 45000}, async () => {
      const executable = browserExecutable();
      assert.ok(executable, 'Set E2E_BROWSER_EXECUTABLE to a local Chromium/Edge executable');
      const directory = mkdtempSync(path.join(os.tmpdir(), 'vqc-trajectory-ui-'));
      const fixture = syntheticLocalFixture(directory);
      const python = process.env.VQC_PYTHON_EXECUTABLE || 'python';
      const child = spawn(python, [path.resolve('scripts/annotate-trajectories-offline.py'),
        '--manifest', fixture.manifestPath, '--source-gold', fixture.sourceGoldPath,
        '--out', fixture.outputPath, '--draft', fixture.draftPath, '--port', '0', '--no-open-browser'],
      {cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe']});
      let browser;
      try {
        const address = await waitForServer(child);
        browser = await chromium.launch({executablePath: executable, headless: true});
        const page = await browser.newPage({viewport: {width: 1400, height: 900}});
        const requests: string[] = [];
        page.on('request', request => requests.push(request.url()));
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.locator('.athlete').first().waitFor();
        assert.equal(await page.locator('.athlete').count(), 22);
        assert.equal(await page.locator('#chkGhost').isChecked(), false, 'ghosting must default off');
        assert.equal(await page.locator('#reviewerInput').inputValue(), '');

        assert.equal(await page.locator('#btnZoomFit').count(), 1);
        assert.equal(await page.locator('#btnZoom100').count(), 1);
        assert.equal(await page.locator('#btnZoom150').count(), 1);
        await page.locator('#canvasWrap').evaluate(element => {
          const wrap = element as HTMLElement;
          wrap.style.width = '80px';
          wrap.style.height = '48px';
          wrap.style.minHeight = '0';
        });
        await page.click('#btnZoom150');
        await page.waitForTimeout(50);
        const zoomLayout = await page.locator('#canvasWrap').evaluate((wrapElement) => {
          const wrap = wrapElement as HTMLElement;
          const canvas = wrap.querySelector('canvas') as HTMLCanvasElement;
          wrap.scrollTo({left: 0, top: 0});
          const wrapRect = wrap.getBoundingClientRect();
          const canvasRect = canvas.getBoundingClientRect();
          return {
            manualZoom: wrap.classList.contains('manual-zoom'),
            activeButton: document.querySelector('#btnZoom150')?.classList.contains('active'),
            displayWidth: canvasRect.width,
            displayHeight: canvasRect.height,
            hasHorizontalScroll: wrap.scrollWidth > wrap.clientWidth,
            hasVerticalScroll: wrap.scrollHeight > wrap.clientHeight,
            canvasLeft: canvasRect.left,
            canvasTop: canvasRect.top,
            viewportLeft: wrapRect.left,
            viewportTop: wrapRect.top,
          };
        });
        assert.equal(zoomLayout.manualZoom, true);
        assert.equal(zoomLayout.activeButton, true);
        assert.equal(zoomLayout.displayWidth, 144);
        assert.equal(zoomLayout.displayHeight, 96);
        assert.equal(zoomLayout.hasHorizontalScroll, true);
        assert.equal(zoomLayout.hasVerticalScroll, true);
        assert.ok(zoomLayout.canvasLeft >= zoomLayout.viewportLeft,
          '150% zoom must not create inaccessible negative horizontal overflow');
        assert.ok(zoomLayout.canvasTop >= zoomLayout.viewportTop,
          '150% zoom must not create inaccessible negative vertical overflow');
        await page.click('#btnZoom100');
        assert.equal(await page.locator('#btnZoom100').evaluate(
          element => element.classList.contains('active')), true);
        assert.deepEqual(await page.locator('#canvas').evaluate(element => {
          const rect = element.getBoundingClientRect();
          return [rect.width, rect.height];
        }), [96, 64]);
        await page.click('#btnZoomFit');

        // Frame 0 anchor is immutable but requires explicit athlete confirmation.
        await page.click('#btnConfirmAthlete');
        await page.click('#btnNext');
        assert.match(await page.locator('#frameBadge').innerText(), /Frame 2\/3/);
        await page.click('#btnConfirmFrame');
        assert.match(await page.locator('#msg').innerText(), /incompleto/i);

        // Empty reviewer blocks final export, then incomplete frames block it independently.
        await page.click('#btnSaveGold');
        assert.match(await page.locator('#msg').innerText(), /novo revisor/i);

        // Explicit non-observable state creates no coordinates and still requires confirmation.
        await page.click('#btnOccluded');
        await page.click('#btnConfirmAthlete');

        // A point carries TORSO_CENTER and a separately selected visibility.
        await page.selectOption('#visibilitySelect', 'PARTIAL');
        await page.click('#btnZoom150');
        await page.waitForTimeout(50);
        const canvas = page.locator('#canvas');
        const bounds = await canvas.boundingBox();
        assert.ok(bounds);
        await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        await page.click('#btnConfirmAthlete');

        await page.click('#btnSaveDraft');
        await page.waitForFunction(() => document.querySelector('#msg')?.textContent?.includes('Rascunho local salvo'));
        assert.ok(existsSync(fixture.draftPath));
        await page.reload({waitUntil: 'networkidle'});
        await page.waitForFunction(() => document.querySelector('#msg')?.textContent?.includes('Rascunho retomado'));
        await page.click('#btnNext');
        assert.equal(await page.locator('.athlete .state.confirmed').count(), 2);

        await page.fill('#reviewerInput', 'ui-reviewer');
        await page.click('#btnSaveGold');
        assert.match(await page.locator('#msg').innerText(), /Exportação bloqueada/i);
        assert.equal(existsSync(fixture.outputPath), false);

        const draft = JSON.parse(readFileSync(fixture.draftPath, 'utf8'));
        const occluded = draft.frames[1].records.find((record: any) => record.presence === 'OCCLUDED');
        assert.equal(occluded.center, null); assert.equal(occluded.box, null);
        const point = draft.frames[1].records.find((record: any) => record.annotationType === 'CENTER_POINT');
        assert.equal(point.pointSemantics, 'TORSO_CENTER'); assert.equal(point.visibility, 'PARTIAL');
        assert.deepEqual(point.center, {x: 0.5, y: 0.5},
          '150% display zoom must preserve normalized TORSO_CENTER coordinates');
        const sourceHashAfter = crypto.createHash('sha256').update(readFileSync(fixture.sourceGoldPath)).digest('hex');
        assert.equal(sourceHashAfter, fixture.sourceHash, 'source COACH GOLD must remain byte-identical');
        assert.ok(requests.every(url => url.startsWith('http://127.0.0.1:')), 'interface made a non-local request');
      } finally {
        await browser?.close(); child.kill(); rmSync(directory, {recursive: true, force: true});
      }
    });

  it('opens recovered coordinates as pending UI candidates and never auto-confirms them',
    {skip: !runRealBrowser, timeout: 60000}, async () => {
      const executable = browserExecutable();
      assert.ok(executable, 'Set E2E_BROWSER_EXECUTABLE to a local Chromium/Edge executable');
      const directory = mkdtempSync(path.join(os.tmpdir(), 'vqc-trajectory-recovery-'));
      const fixture = syntheticLocalFixture(directory);
      const python = process.env.VQC_PYTHON_EXECUTABLE || 'python';
      const child = spawn(python, [path.resolve('scripts/annotate-trajectories-offline.py'),
        '--manifest', fixture.manifestPath, '--source-gold', fixture.sourceGoldPath,
        '--out', fixture.outputPath, '--draft', fixture.draftPath,
        '--recover-legacy', fixture.legacyPath, '--recover-legacy-sha256', fixture.legacyHash,
        '--port', '0', '--no-open-browser'], {cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe']});
      let browser;
      try {
        const address = await waitForServer(child);
        browser = await chromium.launch({executablePath: executable, headless: true});
        const page = await browser.newPage({viewport: {width: 1400, height: 900}});
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.click('#btnNext');
        assert.equal(await page.locator('#recoveryPanel').isVisible(), true);
        assert.equal(await page.locator('#btnAdoptRecovery').isDisabled(), true);
        assert.match(await page.locator('#recoveryDescription').innerText(), /nao prova confirmacao/i);
        await page.check('#chkRecoveryReviewed');
        assert.equal(await page.locator('#btnAdoptRecovery').isEnabled(), true);
        await page.click('#btnAdoptRecovery');
        assert.match(await page.locator('#msg').innerText(), /ainda exige confirmacao explicita/i);
        assert.equal(await page.locator('.athlete .state.confirmed').count(), 0);
        await page.click('#btnSaveDraft');
        await page.waitForFunction(() => document.querySelector('#msg')?.textContent?.includes('Rascunho local salvo'));
        const draft = parseTrajectoryDraft(JSON.parse(readFileSync(fixture.draftPath, 'utf8')));
        assert.equal(draft.frames[1].records.length, 1);
        assert.equal(draft.frames[1].records[0].reviewStatus, 'DRAFT');
        assert.equal(draft.frames[1].records[0].annotationType, 'CENTER_POINT');
        assert.deepEqual(draft.frames[1].records[0].center, {x: 0.02, y: 0.31});
        assert.equal(existsSync(fixture.outputPath), false);
        const sourceHashAfter = crypto.createHash('sha256').update(readFileSync(fixture.sourceGoldPath)).digest('hex');
        const legacyHashAfter = crypto.createHash('sha256').update(readFileSync(fixture.legacyPath)).digest('hex');
        assert.equal(sourceHashAfter, fixture.sourceHash);
        assert.equal(legacyHashAfter, fixture.legacyHash);
      } finally {
        await browser?.close(); child.kill(); rmSync(directory, {recursive: true, force: true});
      }
    });

  it('previews the previous TORSO_CENTER without persisting it until explicit human confirmation',
    {skip: !runRealBrowser, timeout: 60000}, async () => {
      const executable = browserExecutable();
      assert.ok(executable, 'Set E2E_BROWSER_EXECUTABLE to a local Chromium/Edge executable');
      const directory = mkdtempSync(path.join(os.tmpdir(), 'vqc-trajectory-repeat-'));
      const fixture = syntheticLocalFixture(directory);
      const python = process.env.VQC_PYTHON_EXECUTABLE || 'python';
      const child = spawn(python, [path.resolve('scripts/annotate-trajectories-offline.py'),
        '--manifest', fixture.manifestPath, '--source-gold', fixture.sourceGoldPath,
        '--out', fixture.outputPath, '--draft', fixture.draftPath, '--port', '0', '--no-open-browser'],
      {cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe']});
      let browser;
      try {
        const address = await waitForServer(child);
        browser = await chromium.launch({executablePath: executable, headless: true});
        const page = await browser.newPage({viewport: {width: 1400, height: 900}});
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.click('#btnNext');

        const canvas = page.locator('#canvas');
        const bounds = await canvas.boundingBox();
        assert.ok(bounds);
        await page.mouse.click(bounds.x + bounds.width * 0.41, bounds.y + bounds.height * 0.47);
        await page.click('#btnConfirmAthlete');
        await page.click('#btnNext');
        await page.locator('.athlete[data-athlete-id="ATH-01"]').click();

        assert.equal(await page.locator('#btnRepeatPrevious').isEnabled(), true);
        await page.click('#btnRepeatPrevious');
        assert.match(await page.locator('#msg').innerText(), /pre-visualizado/i);
        assert.match(await page.locator('#btnConfirmAthlete').innerText(), /centro se manteve/i);
        assert.equal(await page.locator('.athlete[data-athlete-id="ATH-01"] .state').innerText(), 'PREVIA');

        let response = page.waitForResponse(item => item.url().endsWith('/api/draft'));
        await page.click('#btnSaveDraft');
        assert.equal((await response).ok(), true);
        let draft = parseTrajectoryDraft(JSON.parse(readFileSync(fixture.draftPath, 'utf8')));
        assert.equal(draft.frames[2].records.some(record => record.athleteId === 'ATH-01'), false,
          'an unconfirmed repeat preview must not be serialized');

        await page.click('#btnConfirmAthlete');
        response = page.waitForResponse(item => item.url().endsWith('/api/draft'));
        await page.click('#btnSaveDraft');
        assert.equal((await response).ok(), true);
        draft = parseTrajectoryDraft(JSON.parse(readFileSync(fixture.draftPath, 'utf8')));
        const prior = draft.frames[1].records.find(record => record.athleteId === 'ATH-01');
        const repeated = draft.frames[2].records.find(record => record.athleteId === 'ATH-01');
        assert.ok(prior?.center); assert.ok(repeated?.center);
        assert.deepEqual(repeated.center, prior.center);
        assert.equal(repeated.reviewStatus, 'HUMAN_CONFIRMED');
        assert.equal(repeated.observationMethod, 'MANUAL_CONFIRMED_PREVIOUS_CENTER');
        assert.equal(repeated.independentObservation, false);
        assert.equal(repeated.sourceFrameIndex, 1);
        assert.equal(repeated.sourceAnnotationId, null);
        assert.equal(existsSync(fixture.outputPath), false);
      } finally {
        await browser?.close(); child.kill(); rmSync(directory, {recursive: true, force: true});
      }
    });

  it('exports the real 22-athlete x 10-frame browser flow accepted by Python and Zod',
    {skip: !runRealBrowser, timeout: 120000}, async () => {
      const executable = browserExecutable();
      assert.ok(executable, 'Set E2E_BROWSER_EXECUTABLE to a local Chromium/Edge executable');
      const directory = mkdtempSync(path.join(os.tmpdir(), 'vqc-trajectory-export-'));
      const fixture = syntheticLocalFixture(directory, 10);
      const manifestHash = crypto.createHash('sha256').update(readFileSync(fixture.manifestPath)).digest('hex');
      const python = process.env.VQC_PYTHON_EXECUTABLE || 'python';
      const child = spawn(python, [path.resolve('scripts/annotate-trajectories-offline.py'),
        '--manifest', fixture.manifestPath, '--source-gold', fixture.sourceGoldPath,
        '--out', fixture.outputPath, '--draft', fixture.draftPath, '--port', '0', '--no-open-browser'],
      {cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe']});
      let browser;
      try {
        const address = await waitForServer(child);
        browser = await chromium.launch({executablePath: executable, headless: true});
        const page = await browser.newPage({viewport: {width: 1400, height: 900}});
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.locator('.athlete').first().waitFor();

        for (let frameIndex = 0; frameIndex < 10; frameIndex++) {
          if (frameIndex === 0) {
            for (let athleteIndex = 0; athleteIndex < 22; athleteIndex++) {
              await page.click('#btnConfirmAthlete');
            }
          } else if (frameIndex === 1) {
            const canvas = page.locator('#canvas');
            const bounds = await canvas.boundingBox();
            assert.ok(bounds);
            for (let athleteIndex = 0; athleteIndex < 22; athleteIndex++) {
              const fraction = 0.08 + athleteIndex * 0.84 / 21;
              await page.mouse.click(bounds.x + bounds.width * fraction,
                bounds.y + bounds.height * (0.35 + frameIndex * 0.02));
              await page.click('#btnConfirmAthlete');
            }
          } else {
            assert.equal(await page.locator('#btnRepeatAllPrevious').isEnabled(), true);
            await page.click('#btnRepeatAllPrevious');
            assert.equal(await page.locator('.athlete .state').filter({hasText: 'PREVIA'}).count(), 22);
            if (frameIndex === 2) {
              const response = page.waitForResponse(item => item.url().endsWith('/api/draft'));
              await page.click('#btnSaveDraft');
              assert.equal((await response).ok(), true);
              const previewDraft = parseTrajectoryDraft(JSON.parse(readFileSync(fixture.draftPath, 'utf8')));
              assert.equal(previewDraft.frames[2].records.length, 0,
                'bulk previews must not be serialized before human confirmation');
            }
            await page.click('#btnConfirmAllRepeated');
            assert.equal(await page.locator('.athlete .state.confirmed').count(), 22);
          }
          await page.click('#btnConfirmFrame');
          assert.match(await page.locator('#msg').innerText(), /confirmado/i);
          if (frameIndex < 9) await page.click('#btnNext');
        }

        await page.fill('#reviewerInput', 'integration-reviewer');
        await page.click('#btnSaveGold');
        await page.waitForFunction(() => document.querySelector('#msg')?.textContent?.includes('GOLD final salvo'));
        assert.ok(existsSync(fixture.outputPath));
        const raw = JSON.parse(readFileSync(fixture.outputPath, 'utf8'));
        const parsed = parseTrajectoryGold(raw);
        assert.equal(parsed.frames.length, 10);
        assert.equal(parsed.frames.flatMap(frame => frame.records).length, 220);
        assert.ok(parsed.frames[0].records.every(record =>
          record.annotationType === 'BOUNDING_BOX' && record.independentObservation === false));
        assert.ok(parsed.frames[1].records.every(record =>
          record.annotationType === 'CENTER_POINT' && record.pointSemantics === 'TORSO_CENTER' &&
          record.independentObservation === true && record.reviewStatus === 'HUMAN_CONFIRMED'));
        assert.ok(parsed.frames.slice(2).every(frame => frame.records.every(record =>
          record.annotationType === 'CENTER_POINT' && record.pointSemantics === 'TORSO_CENTER' &&
          record.observationMethod === 'MANUAL_CONFIRMED_PREVIOUS_CENTER' &&
          record.independentObservation === false && record.sourceFrameIndex === frame.frameIndex - 1 &&
          record.reviewStatus === 'HUMAN_CONFIRMED')));
        assert.equal(parsed.sourceCoachGoldSha256, fixture.sourceHash);
        assert.equal(parsed.sourceManifestSha256, manifestHash);
        assert.equal(Object.hasOwn(raw, 'sourceGoldDetectionSha256'), false);
        assert.ok(raw.roster.every((entry: Record<string, unknown>) => !Object.hasOwn(entry, 'side')));
        const sourceHashAfter = crypto.createHash('sha256').update(readFileSync(fixture.sourceGoldPath)).digest('hex');
        assert.equal(sourceHashAfter, fixture.sourceHash);
      } finally {
        await browser?.close(); child.kill(); rmSync(directory, {recursive: true, force: true});
      }
    });
});
