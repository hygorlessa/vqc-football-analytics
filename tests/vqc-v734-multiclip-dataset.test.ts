import assert from 'node:assert/strict';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, it} from 'node:test';
import {chromium} from 'playwright-core';
import {
  computeIntakePayloadSha256,
  computeSplitAssignmentSha256,
  parseMultiClipIntake,
  parseMultiClipIntakeLedger,
  parseMultiClipIntakeWithLedger,
  parseMultiClipDataset,
  parseSealedAccessLedger,
  parseSealedUnsealAuthorization
} from '../server/analytics/multiClipTrackingDatasetSchema';
import {
  parseTrackingClipAnchor,
  parseTrackingClipAnchorForDataset,
  parseTrackingClipAnchorDraft
} from '../server/analytics/trackingClipAnchorSchema';

const sha = (character: string) => character.repeat(64);

function intakeFixture(): {intake: any; ledger: any} {
  const intake: any = {
    version: 'VQC-7.3.4-MULTICLIP-INTAKE-01',
    intakeId: 'intake-synthetic-01',
    purpose: 'ADMINISTRATIVE_PROVENANCE_AND_INTEGRITY_ONLY',
    automaticTacticalApproval: false,
    canUseInTacticalAnalysis: false,
    provisionalVideoId: 'video-synthetic-01',
    provisionalClipId: 'clip-synthetic-01',
    source: {
      authorizedRoot: 'C:\\synthetic-media', relativePath: 'fixture.mp4',
      sourceVideoBytes: 1234, sourceVideoSha256: sha('d'),
      filesystemIdentity: {device: '1', fileId: '2', lastWriteTimeNs: '3', hardlinkCount: 1}
    },
    origin: {status: 'HUMAN_OPERATOR_CONFIRMED', confirmationReference: 'synthetic-confirmation',
      statement: 'Synthetic fixture only.', confirmedBy: 'synthetic-operator',
      confirmedAtUtc: '2026-10-16T12:00:00Z'},
    authorization: {status: 'HUMAN_OPERATOR_CONFIRMED', authorizationId: 'synthetic-auth',
      authorizedBy: 'synthetic-operator', authorizedAtUtc: '2026-10-16T12:00:00Z',
      permittedUse: 'VQC_DEVELOPMENT_ONLY', expiresAtUtc: null,
      restrictions: ['Synthetic tests only']},
    correlation: {correlationGroupId: 'wide-game-group', basis: 'HUMAN_OPERATOR_CONFIRMED',
      declaredRelatedMedia: ['historical-pilot.mp4', 'related-candidate.mp4']},
    intendedSplit: 'POLICY_DEVELOPMENT',
    assignment: {status: 'PRELIMINARY_NOT_FROZEN'},
    lifecycle: {status: 'PENDING_CONTENT_INSPECTION', contentInspectionAuthorized: false,
      canonicalPromotionAuthorized: false},
    unknownContent: {clipStartSeconds: null, clipEndSeconds: null, snapMomentSeconds: null,
      camera: null, resolution: null, frameRate: null, extraction: null, policyHashes: null,
      trackingResults: null, eligibleFor22Athletes: null},
    registeredAtUtc: '2026-10-16T12:00:00Z', registeredBy: 'synthetic-operator'
  };
  const payloadSha256 = computeIntakePayloadSha256(intake);
  const event: any = {sequence: 1, occurredAtUtc: '2026-10-16T12:00:00Z',
    actor: 'synthetic-operator', intakeId: intake.intakeId,
    provisionalVideoId: intake.provisionalVideoId, provisionalClipId: intake.provisionalClipId,
    operation: 'REGISTER_INTAKE', decision: 'RECORDED', intakePayloadSha256: payloadSha256,
    sourceVideoSha256: intake.source.sourceVideoSha256, previousEventSha256: null,
    eventSha256: '', reason: 'Synthetic pre-inspection intake.'};
  event.eventSha256 = createHash('sha256').update(JSON.stringify(Object.fromEntries(
    Object.entries(event).filter(([key]) => key !== 'eventSha256')
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)))).digest('hex');
  const ledger = {version: 'VQC-7.3.4-MULTICLIP-INTAKE-LEDGER-01',
    ledgerId: `${intake.intakeId}-ledger`, events: [event]};
  intake.integrity = {payloadSha256};
  intake.ledgerReference = {version: ledger.version, ledgerId: ledger.ledgerId,
    eventSequence: 1, eventSha256: event.eventSha256};
  return {intake, ledger};
}

function dataset(split = 'POLICY_DEVELOPMENT'): any {
  const value: any = {
    version: 'VQC-7.3.4-MULTICLIP-DATASET-01',
    datasetId: 'synthetic-multiclip',
    datasetSplit: 'DEVELOPMENT',
    purpose: 'OFFLINE_MULTICLIP_TRACKING_VALIDATION_ONLY',
    automaticTacticalApproval: false,
    canUseInTacticalAnalysis: false,
    createdAtUtc: '2026-10-16T12:00:00Z',
    createdBy: 'synthetic-test',
    selectionProtocolVersion: 'selection-01',
    assignment: {status: 'FROZEN', frozenAtUtc: '2026-10-16T12:00:00Z',
      frozenBy: 'synthetic-test', sha256: sha('0')},
    sealedPolicy: {explicitUnsealRequired: true, retuningContaminatesEvaluation: true,
      accessLedgerRequired: true},
    frozenEvaluation: {
      policyVersion: 'policy-01', policySha256: sha('a'),
      thresholdsVersion: 'thresholds-01', thresholdsSha256: sha('b'),
      trackingConfigurationVersion: 'tracking-01', trackingConfigurationSha256: sha('c'),
      frozenAtUtc: '2026-10-16T12:00:00Z', frozenBy: 'synthetic-test'
    },
    videos: [{
      videoId: 'video-01', sourceVideoFile: 'synthetic.mp4', sourceVideoSha256: sha('d'),
      sourceVideoBytes: 1234, recordingSessionId: 'session-01', gameId: null,
      cameraWhenKnown: 'synthetic-wide',
      origin: {sourceType: 'EXPLICITLY_AUTHORIZED', provider: 'synthetic fixture',
        acquisitionId: 'fixture-01', description: 'Generated pixels; no real media.'},
      authorization: {status: 'VERIFIED', authorizationId: 'fixture-only',
        authorizedAtUtc: '2026-10-16T12:00:00Z', authorizedBy: 'synthetic-test',
        permittedUse: 'DEVELOPMENT_OFFLINE_TRACKING', expiresAtUtc: null,
        restrictions: ['Synthetic tests only']}
    }],
    clips: [{
      clipId: 'clip-01', videoId: 'video-01', correlationGroupId: 'group-01', split,
      clipStartSeconds: 1, clipEndSeconds: 2, snapMomentSeconds: 1.8,
      timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS',
      camera: {view: 'SIDELINE_WIDE', motionTags: ['PAN'],
        contentTags: ['STATIC_AND_MOVING_ATHLETES']},
      selectionBasis: 'PRE_TRACKER_HUMAN_CONTENT_STRATIFICATION',
      extraction: {sampledFps: 3, windowSeconds: 1, expectedFrameCount: 3},
      lineage: {sourceVideoSha256: sha('d'), denseManifestSha256: sha('e'),
        frameSetSha256: sha('f')},
      eligibility: 'EVALUATION_READY', completeness: 'GOLD_COMPLETE',
      ineligibilityReasons: []
    }]
  };
  value.assignment.sha256 = computeSplitAssignmentSha256(value);
  return value;
}

function anchor(source: any, final = true): any {
  const athletes = Array.from({length: final ? 22 : 1}, (_, index) => ({
    athleteId: `ATH-${String(index + 1).padStart(2, '0')}`,
    annotationId: `anchor-${index + 1}`,
    observationStatus: 'OBSERVED',
    box: {x: 0.01 + index * 0.04, y: 0.2, width: 0.02, height: 0.08},
    torsoCenter: {x: 0.02 + index * 0.04, y: 0.24},
    pointSemantics: 'TORSO_CENTER', visibility: 'CLEAR',
    annotationMethod: 'MANUAL_DRAW_AND_CLICK',
    reviewStatus: final ? 'HUMAN_CONFIRMED' : 'DRAFT', uncertaintyReason: null
  }));
  return {
    version: final ? 'VQC-7.3.4-TRACKING-CLIP-ANCHOR-01' :
      'VQC-7.3.4-TRACKING-CLIP-ANCHOR-DRAFT-01',
    datasetSplit: 'DEVELOPMENT', purpose: 'HUMAN_FRAME_0_TRACKING_ANCHORS_ONLY',
    automaticTacticalApproval: false, canUseInTacticalAnalysis: false,
    lineage: {datasetId: source.datasetId, videoId: 'video-01', clipId: 'clip-01',
      correlationGroupId: 'group-01', split: source.clips[0].split,
      sourceDatasetRegistrySha256: sha('1'), snapId: 'synthetic-snap', evidenceVersion: 1,
      analysisRunId: 'synthetic-run', sourceVideoSha256: sha('d'),
      sourceManifestSha256: sha('e'), sourceFrame0Sha256: sha('2'),
      frame0TimestampSeconds: 1, timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS',
      width: 640, height: 360},
    reviewerId: final ? 'human-reviewer' : '', createdAtUtc: '2026-10-16T12:00:00Z',
    annotatorSha256: sha('3'),
    completionStatus: final ? 'HUMAN_CONFIRMED_22_OF_22' : 'INCOMPLETE', athletes
  };
}

describe('VQC 7.3.4-E multiclip contracts', () => {
  it('accepts a frozen DEVELOPMENT registry and rejects assignment tampering', () => {
    const valid = dataset();
    assert.equal(parseMultiClipDataset(valid).clips.length, 1);
    const tampered = structuredClone(valid);
    tampered.clips[0].split = 'HISTORICAL_PILOT';
    assert.throws(() => parseMultiClipDataset(tampered));
  });

  it('rejects duplicate video hashes and correlation groups crossing splits', () => {
    const duplicate = dataset();
    duplicate.videos.push({...structuredClone(duplicate.videos[0]), videoId: 'video-02'});
    assert.throws(() => parseMultiClipDataset(duplicate));

    const crossing = dataset();
    crossing.videos.push({...structuredClone(crossing.videos[0]), videoId: 'video-02',
      sourceVideoSha256: sha('4'), recordingSessionId: 'session-02'});
    crossing.clips.push({...structuredClone(crossing.clips[0]), clipId: 'clip-02',
      videoId: 'video-02', split: 'SEALED_DEVELOPMENT_EVALUATION',
      lineage: {...crossing.clips[0].lineage, sourceVideoSha256: sha('4')}});
    crossing.assignment.sha256 = computeSplitAssignmentSha256(crossing);
    assert.throws(() => parseMultiClipDataset(crossing));

    crossing.clips[1].correlationGroupId = 'group-02';
    crossing.videos[1].recordingSessionId = 'session-01';
    crossing.assignment.sha256 = computeSplitAssignmentSha256(crossing);
    assert.throws(() => parseMultiClipDataset(crossing));
  });

  it('requires 22 unique, human-confirmed observable anchors for final export', () => {
    const registry = dataset();
    assert.equal(parseTrackingClipAnchor(anchor(registry)).athletes.length, 22);
    assert.equal(parseTrackingClipAnchorForDataset(anchor(registry),
      parseMultiClipDataset(registry), sha('1')).lineage.clipId, 'clip-01');
    assert.throws(() => parseTrackingClipAnchorForDataset(anchor(registry),
      parseMultiClipDataset(registry), sha('9')));
    assert.equal(parseTrackingClipAnchorDraft(anchor(registry, false)).athletes.length, 1);
    const incomplete = anchor(registry);
    incomplete.athletes[3].observationStatus = 'UNCERTAIN';
    incomplete.athletes[3].box = null;
    incomplete.athletes[3].torsoCenter = null;
    incomplete.athletes[3].pointSemantics = null;
    incomplete.athletes[3].visibility = null;
    incomplete.athletes[3].uncertaintyReason = 'Not observable';
    assert.throws(() => parseTrackingClipAnchor(incomplete));
    const duplicate = anchor(registry);
    duplicate.athletes[1].athleteId = duplicate.athletes[0].athleteId;
    assert.throws(() => parseTrackingClipAnchor(duplicate));
  });

  it('binds an unseal authorization to frozen policy, thresholds and tracker config', () => {
    const registry = parseMultiClipDataset(dataset('SEALED_DEVELOPMENT_EVALUATION'));
    const authorization: any = {
      version: 'VQC-7.3.4-SEALED-UNSEAL-AUTHORIZATION-01', datasetId: registry.datasetId,
      splitAssignmentSha256: registry.assignment.sha256,
      purpose: 'ONE_TIME_SEALED_DEVELOPMENT_EVALUATION', authorizedClipIds: ['clip-01'],
      authorizedBy: 'independent-reviewer', authorizedAtUtc: '2026-10-16T12:00:00Z',
      expiresAtUtc: '2026-10-17T12:00:00Z', policyVersion: 'policy-01',
      policySha256: sha('a'), thresholdsSha256: sha('b'), trackingConfigurationSha256: sha('c'),
      allowGoldEvaluation: true, allowRetuning: false
    };
    assert.equal(parseSealedUnsealAuthorization(authorization, registry).authorizedClipIds[0], 'clip-01');
    authorization.thresholdsSha256 = sha('9');
    assert.throws(() => parseSealedUnsealAuthorization(authorization, registry));
  });

  it('verifies the access-ledger hash chain and frozen dataset binding', () => {
    const registry = parseMultiClipDataset(dataset());
    const event: any = {
      sequence: 1, occurredAtUtc: '2026-10-16T12:00:00+00:00', actor: 'synthetic-test',
      clipId: 'clip-01', split: 'POLICY_DEVELOPMENT', operation: 'RUNNER_INFERENCE',
      decision: 'AUTHORIZED', artifactSha256: null, authorizationSha256: null,
      previousEventSha256: null, eventSha256: '',
      reason: 'Synthetic authorized operation.'
    };
    const canonical = JSON.stringify(Object.fromEntries(Object.entries(event)
      .filter(([key]) => key !== 'eventSha256')
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)));
    event.eventSha256 = createHash('sha256').update(canonical).digest('hex');
    const ledger: any = {version: 'VQC-7.3.4-SEALED-ACCESS-LEDGER-01',
      datasetId: registry.datasetId, splitAssignmentSha256: registry.assignment.sha256,
      independenceStatus: 'SEALED', events: [event]};
    assert.equal(parseSealedAccessLedger(ledger, registry).events.length, 1);
    ledger.events[0].reason = 'Tampered';
    assert.throws(() => parseSealedAccessLedger(ledger, registry));
  });
});

describe('VQC 7.3.4-F pre-inspection intake contract', () => {
  it('accepts an intake without content timestamps or frozen policy hashes', () => {
    const fixture = intakeFixture();
    const parsed = parseMultiClipIntakeWithLedger(fixture.intake, fixture.ledger);
    assert.equal(parsed.intake.lifecycle.status, 'PENDING_CONTENT_INSPECTION');
    assert.equal(parsed.intake.intendedSplit, 'POLICY_DEVELOPMENT');
    assert.ok(Object.values(parsed.intake.unknownContent).every(value => value === null));
    assert.equal(parseMultiClipIntakeLedger(fixture.ledger).events.length, 1);
  });

  it('rejects missing fields, hash changes and premature canonical promotion', () => {
    const missing = intakeFixture();
    delete missing.intake.origin;
    assert.throws(() => parseMultiClipIntake(missing.intake));

    const tampered = intakeFixture();
    tampered.intake.source.sourceVideoSha256 = sha('9');
    tampered.intake.integrity.payloadSha256 = computeIntakePayloadSha256(tampered.intake);
    assert.throws(() => parseMultiClipIntakeWithLedger(tampered.intake, tampered.ledger));

    const promoted = intakeFixture();
    promoted.intake.lifecycle.status = 'EVALUATION_READY';
    promoted.intake.integrity.payloadSha256 = computeIntakePayloadSha256(promoted.intake);
    assert.throws(() => parseMultiClipIntake(promoted.intake));
    assert.throws(() => parseMultiClipDataset(intakeFixture().intake));
  });

  it('keeps intake operations structurally separate from the SEALED ledger', () => {
    const fixture = intakeFixture();
    assert.throws(() => parseSealedAccessLedger(fixture.ledger, parseMultiClipDataset(dataset())));
    const duplicate = structuredClone(fixture.ledger);
    duplicate.events.push({...duplicate.events[0], sequence: 2,
      previousEventSha256: duplicate.events[0].eventSha256});
    assert.throws(() => parseMultiClipIntakeLedger(duplicate));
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

function syntheticAnchorFixture(directory: string): {
  datasetPath: string; manifestPath: string; draftPath: string; outputPath: string;
  ledgerPath: string; datasetHash: string;
} {
  const image = Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCABAAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD7QooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD//Z',
    'base64'
  );
  const frameHash = createHash('sha256').update(image).digest('hex');
  const frames = Array.from({length: 3}, (_, index) => {
    const file = `pre_${String(index).padStart(3, '0')}.jpg`;
    writeFileSync(path.join(directory, file), image);
    return {index, file, timestampSeconds: 1 + index * 0.2,
      timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS', sha256: frameHash,
      phase: 'PRE-SNAP'};
  });
  const manifest = {
    version: 'VQC-7.3.2-DENSE-PRESNAP-01', purpose: 'OFFLINE_REVIEW_ONLY',
    automaticMotionApproval: false, snapId: 'SYNTHETIC-ANCHOR-SNAP', evidenceVersion: 1,
    analysisRunId: 'SYNTHETIC-ANCHOR-RUN', snapMomentSeconds: 1.8,
    clipStartSeconds: 1, clipEndSeconds: 2, sourceVideoFile: 'synthetic-never-opened.mp4',
    sourceVideoSha256: sha('d'), sourceFrameRate: 30, sampledFps: 3, windowSeconds: 1,
    frameCount: 3, frames
  };
  const manifestPath = path.join(directory, 'dense-manifest.json');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const manifestHash = createHash('sha256').update(readFileSync(manifestPath)).digest('hex');
  const frameSetHash = createHash('sha256').update(JSON.stringify(
    frames.map(frame => ({index: frame.index, sha256: frame.sha256})))).digest('hex');
  const registry = dataset();
  registry.videos[0].sourceVideoFile = 'synthetic-never-opened.mp4';
  registry.clips[0].lineage.denseManifestSha256 = manifestHash;
  registry.clips[0].lineage.frameSetSha256 = frameSetHash;
  registry.assignment.sha256 = computeSplitAssignmentSha256(registry);
  const datasetPath = path.join(directory, 'dataset.json');
  writeFileSync(datasetPath, JSON.stringify(registry, null, 2));
  return {
    datasetPath, manifestPath, draftPath: path.join(directory, 'anchor.draft.json'),
    outputPath: path.join(directory, 'anchor.json'),
    ledgerPath: path.join(directory, 'access-ledger.json'),
    datasetHash: createHash('sha256').update(readFileSync(datasetPath)).digest('hex')
  };
}

async function waitForServer(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`anchor server timeout: ${output}`)), 15000);
    assert.ok(child.stdout); assert.ok(child.stderr);
    child.stdout.on('data', chunk => {
      output += chunk.toString();
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.once('exit', code => {
      clearTimeout(timeout);
      reject(new Error(`anchor server exited ${code}: ${output}`));
    });
  });
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
  child.kill();
  await exited;
}

function startAnchorServer(python: string, fixture: ReturnType<typeof syntheticAnchorFixture>): ChildProcess {
  return spawn(python, [path.resolve('scripts/annotate-tracking-clip-anchor-offline.py'),
    '--dataset-registry', fixture.datasetPath, '--clip-id', 'clip-01',
    '--manifest', fixture.manifestPath, '--draft', fixture.draftPath,
    '--out', fixture.outputPath, '--access-ledger', fixture.ledgerPath,
    '--actor', 'synthetic-browser-test', '--port', '0', '--no-browser'],
  {cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe']});
}

const runRealBrowser = process.env.VQC_RUN_LOCAL_BROWSER_TESTS === '1';

describe('VQC 7.3.4-E real unified frame-0 annotation interface', () => {
  it('draws and resumes 22 human box/point pairs, then exports through Python and Zod',
    {skip: !runRealBrowser, timeout: 120000}, async () => {
      const executable = browserExecutable();
      assert.ok(executable, 'Set E2E_BROWSER_EXECUTABLE to a local Chromium/Edge executable');
      const directory = mkdtempSync(path.join(os.tmpdir(), 'vqc-anchor-ui-'));
      const fixture = syntheticAnchorFixture(directory);
      const python = process.env.VQC_PYTHON_EXECUTABLE || 'python';
      let child = startAnchorServer(python, fixture);
      let browser;
      try {
        let address = await waitForServer(child);
        browser = await chromium.launch({executablePath: executable, headless: true});
        let page = await browser.newPage({viewport: {width: 1400, height: 1000}});
        await page.addInitScript(() => {
          const canvasTexts: string[] = [];
          const target = window as typeof window & {__vqcCanvasTexts?: string[]};
          target.__vqcCanvasTexts = canvasTexts;
          const originalFillText = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function(...args) {
            canvasTexts.push(String(args[0]));
            return originalFillText.apply(this, args);
          };
        });
        const requests: string[] = [];
        page.on('request', request => requests.push(request.url()));
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.locator('.athlete').first().waitFor();
        assert.equal(await page.locator('.athlete').count(), 22);
        assert.equal(await page.locator('#canvas').evaluate(
          element => (element as HTMLCanvasElement).width), 96, 'synthetic frame must be displayed');

        await page.click('#btnZoom150');
        const zoomLayout = await page.locator('#canvasWrap').evaluate((wrapElement) => {
          const wrap = wrapElement as HTMLElement;
          const canvas = wrap.querySelector('canvas') as HTMLCanvasElement;
          const wrapRect = wrap.getBoundingClientRect();
          const canvasRect = canvas.getBoundingClientRect();
          return {
            manualZoom: wrap.classList.contains('manual-zoom'),
            activeButton: document.querySelector('#btnZoom150')?.classList.contains('active'),
            canvasLeft: canvasRect.left,
            canvasTop: canvasRect.top,
            viewportLeft: wrapRect.left,
            viewportTop: wrapRect.top,
          };
        });
        assert.equal(zoomLayout.manualZoom, true);
        assert.equal(zoomLayout.activeButton, true);
        assert.ok(zoomLayout.canvasLeft >= zoomLayout.viewportLeft,
          '150% zoom must not create inaccessible negative horizontal overflow');
        assert.ok(zoomLayout.canvasTop >= zoomLayout.viewportTop,
          '150% zoom must not create inaccessible negative vertical overflow');
        await page.click('#btnZoomFit');

        await page.click('#export');
        await page.waitForFunction(() =>
          /bloqueada/i.test(document.querySelector('#msg')?.textContent || ''));
        assert.match(await page.locator('#msg').innerText(), /bloqueada/i);
        assert.equal(existsSync(fixture.outputPath), false);
        await page.fill('#reviewer', 'synthetic-coach');
        // The synthetic frame is only 96x64 pixels. Exercise the real
        // coach-visible 150% zoom before drawing with native mouse events.
        await page.click('#btnZoom150');

        for (let index = 0; index < 22; index++) {
          await page.locator('.athlete').nth(index).locator('[data-act=select]').click();
          const row = page.locator('.athlete').nth(index);
          await row.locator('input').fill(`ATH-${String(index + 1).padStart(2, '0')}`);
          await row.locator('select').selectOption('CLEAR');
          await page.click('#boxMode');
          const canvas = page.locator('#canvas');
          const bounds = await canvas.boundingBox();
          assert.ok(bounds);
          if (index === 0) {
            await page.evaluate(() => {
              const target = window as typeof window & {__vqcPointerTrace?: string[]};
              target.__vqcPointerTrace = [];
              const c = document.querySelector('#canvas') as HTMLCanvasElement;
              for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel',
                'lostpointercapture', 'click']) {
                c.addEventListener(type, (event) => {
                  const r = c.getBoundingClientRect();
                  const p = event as PointerEvent;
                  target.__vqcPointerTrace?.push(
                    type + ' at ' + p.clientX + ',' + p.clientY +
                    ' canvas=' + r.x + ',' + r.y + ',' + r.width + ',' + r.height +
                    ' mode=' + (document.querySelector('#pointMode')?.classList.contains('active') ? 'POINT' : 'BOX') +
                    ' msg=' + document.querySelector('#msg')?.textContent?.slice(0,75));
                });
              }
            });
          }
          const column = index % 11;
          const line = Math.floor(index / 11);
          const x = bounds.x + bounds.width * (0.03 + column * 0.085);
          const y = bounds.y + bounds.height * (0.08 + line * 0.45);
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + bounds.width * 0.045, y + bounds.height * 0.18, {steps: 5});
          await page.mouse.up();
          if (index === 0) {
            const canvasTexts = await page.evaluate(() =>
              (window as typeof window & {__vqcCanvasTexts?: string[]}).__vqcCanvasTexts ?? []);
            assert.deepEqual(canvasTexts.filter(text => /ATH-\d{2}/.test(text)), [],
              'the image must not render athlete tags over other players');
          }
          await page.click('#pointMode');
          // The coach-facing status message may change the responsive canvas
          // position after the box is drawn, so resolve its current bounds
          // before clicking the normalized torso point.
          const pointBounds = await canvas.boundingBox();
          assert.ok(pointBounds);
          await page.mouse.click(
            pointBounds.x + pointBounds.width * (0.0525 + column * 0.085),
            pointBounds.y + pointBounds.height * (0.17 + line * 0.45));
          // The current coach-facing workflow confirms the selected athlete and
          // advances automatically. Exercise that primary control instead of a
          // row button whose DOM is rebuilt during the advance.
          await page.click('#btnConfirmAndNext');
          const actualCount = await page.locator('#count').innerText();
          const pointerTrace = index === 0 ? await page.evaluate(() =>
            (window as typeof window & {__vqcPointerTrace?: string[]}).__vqcPointerTrace ?? []) : [];
          assert.match(actualCount, new RegExp(`^${index + 1}/22 confirmados`),
            `confirmation failed at athlete ${index + 1}: ${await page.locator('#msg').innerText()} / pointerTrace=${JSON.stringify(pointerTrace)}`);
        }
        assert.match(await page.locator('#count').innerText(), /22\/22 confirmados/);
        await page.click('#save');
        await page.waitForFunction(() => document.querySelector('#msg')?.textContent?.includes('Rascunho salvo'));
        assert.ok(existsSync(fixture.draftPath));
        assert.ok(requests.every(url => url.startsWith('http://127.0.0.1:')),
          'unified annotator made a non-local request');

        await page.close();
        await stopServer(child);
        child = startAnchorServer(python, fixture);
        address = await waitForServer(child);
        page = await browser.newPage({viewport: {width: 1400, height: 1000}});
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.locator('.athlete').first().waitFor();
        assert.equal(await page.locator('.athlete.confirmed').count(), 22,
          'all individual confirmations must survive server restart');
        assert.equal(await page.locator('#reviewer').inputValue(), 'synthetic-coach');
        await page.click('#export');
        await page.waitForFunction(() => document.querySelector('#msg')?.textContent?.includes('final salva'));
        assert.ok(existsSync(fixture.outputPath));

        const raw = JSON.parse(readFileSync(fixture.outputPath, 'utf8'));
        const registry = parseMultiClipDataset(JSON.parse(readFileSync(fixture.datasetPath, 'utf8')));
        const parsed = parseTrackingClipAnchorForDataset(
          parseTrackingClipAnchor(raw), registry, fixture.datasetHash);
        assert.equal(parsed.athletes.length, 22);
        parsed.athletes.forEach((athlete, index) => {
          assert.equal(athlete.athleteId, `ATH-${String(index + 1).padStart(2, '0')}`);
          assert.equal(athlete.annotationId, `anchor-${String(index + 1).padStart(2, '0')}`);
          assert.equal(athlete.pointSemantics, 'TORSO_CENTER');
          assert.equal(athlete.annotationMethod, 'MANUAL_DRAW_AND_CLICK');
          assert.equal(athlete.reviewStatus, 'HUMAN_CONFIRMED');
          assert.ok(athlete.box && athlete.torsoCenter);
          assert.ok(athlete.torsoCenter.x >= athlete.box.x &&
            athlete.torsoCenter.x <= athlete.box.x + athlete.box.width &&
            athlete.torsoCenter.y >= athlete.box.y &&
            athlete.torsoCenter.y <= athlete.box.y + athlete.box.height);
          assert.equal(Object.hasOwn(athlete, 'prediction'), false);
        });
        const validation = spawnSync(python, [
          path.resolve('scripts/validate-multiclip-tracking-dataset-offline.py'), 'validate',
          '--dataset', fixture.datasetPath, '--anchor', fixture.outputPath,
          '--clip-id', 'clip-01', '--ledger', fixture.ledgerPath, '--actor', 'synthetic-browser-test'
        ], {cwd: process.cwd(), encoding: 'utf8'});
        assert.equal(validation.status, 0, validation.stderr || validation.stdout);
        assert.match(validation.stdout, /"status": "VALID"/);
      } finally {
        await browser?.close();
        await stopServer(child);
        rmSync(directory, {recursive: true, force: true});
      }
    });

  it('rejects a stale registry in the running real interface',
    {skip: !runRealBrowser, timeout: 45000}, async () => {
      const executable = browserExecutable();
      assert.ok(executable, 'Set E2E_BROWSER_EXECUTABLE to a local Chromium/Edge executable');
      const directory = mkdtempSync(path.join(os.tmpdir(), 'vqc-anchor-stale-'));
      const fixture = syntheticAnchorFixture(directory);
      const python = process.env.VQC_PYTHON_EXECUTABLE || 'python';
      const originalRegistry = readFileSync(fixture.datasetPath);
      const child = startAnchorServer(python, fixture);
      let browser;
      try {
        const address = await waitForServer(child);
        browser = await chromium.launch({executablePath: executable, headless: true});
        const page = await browser.newPage({viewport: {width: 1200, height: 800}});
        await page.goto(address, {waitUntil: 'networkidle'});
        await page.locator('.athlete').first().waitFor();
        writeFileSync(fixture.datasetPath, Buffer.concat([originalRegistry, Buffer.from('\n')]));
        await page.click('#save');
        await page.waitForFunction(() => document.querySelector('#msg')?.textContent?.includes('Dataset registry changed'));
        assert.equal(existsSync(fixture.draftPath), false);
      } finally {
        writeFileSync(fixture.datasetPath, originalRegistry);
        await browser?.close(); await stopServer(child);
        rmSync(directory, {recursive: true, force: true});
      }
    });
});
