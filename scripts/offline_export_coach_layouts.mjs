// Local-only export of coach-marked field layouts from the Firestore EMULATOR for offline evaluation.
//
// Reads snaps that have a coachFieldLayout and writes <snapId>.layout.json = { snapId, framePath, layout }
// into --out. Refuses to run unless FIRESTORE_EMULATOR_HOST is set (never reads a real Firestore), reads
// only (no writes anywhere but the output folder) and skips layouts that are stale for their snap
// (evidenceVersion / T=0 changed). Export DEVELOPMENT plays only; never HOLDOUT.
//
// usage: node scripts/offline_export_coach_layouts.mjs --out <dir> [--owner <uid>]
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST is not set: refusing to read a real Firestore.');
  process.exit(2);
}
const mediaRoot = process.env.VQC_LOCAL_MEDIA_ROOT?.trim();
if (!mediaRoot) { console.error('VQC_LOCAL_MEDIA_ROOT is not set.'); process.exit(2); }
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const out = arg('--out');
if (!out) { console.error('--out <dir> is required'); process.exit(2); }
const owner = arg('--owner');

initializeApp({ projectId: process.env.GCP_PROJECT_ID || 'demo-vqc-offline-runner' });
const snaps = await getFirestore().collection('snaps').get();
fs.mkdirSync(out, { recursive: true });
let written = 0, stale = 0;
for (const doc of snaps.docs) {
  const snap = doc.data();
  if (!snap.coachFieldLayout || (owner && snap.ownerId !== owner)) continue;
  const layout = snap.coachFieldLayout;
  const current = layout.evidenceVersion === (snap.evidenceVersion ?? 1) &&
    Math.abs(layout.snapMomentSeconds - snap.snapMomentSeconds) <= 0.05;
  if (!current) { stale++; continue; }
  const frame = (snap.extractedFrames || []).find((f) => f.index === layout.frameIndex);
  if (!frame?.storageObjectPath) { console.error(`skip ${snap.snapId}: frame ${layout.frameIndex} missing`); continue; }
  const framePath = path.resolve(mediaRoot, frame.storageObjectPath);
  if (!framePath.startsWith(path.resolve(mediaRoot) + path.sep)) { console.error(`skip ${snap.snapId}: path outside media root`); continue; }
  fs.writeFileSync(path.join(out, `${snap.snapId}.layout.json`), JSON.stringify({ snapId: snap.snapId, clipId: snap.clipId ?? null, snapMomentSeconds: snap.snapMomentSeconds, framePath, layout }, null, 1));
  written++;
}
console.log(JSON.stringify({ written, staleSkipped: stale }));
