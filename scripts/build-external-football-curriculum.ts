/**
 * VQC 7.2.0 external-curriculum manifest builder.
 *
 * This script does NOT download third-party datasets. It inventories lawfully
 * obtained local copies/exports and creates a provenance manifest that VQC can
 * use for offline benchmark construction. Raw media is never copied into the
 * release package.
 */
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { EXTERNAL_SOURCE_REGISTRY } from '../server/prompts/externalFootballCurriculum';

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      out.push(cur); cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

async function summarizeBigDataBowl(playsCsv: string) {
  const stream = fs.createReadStream(playsCsv, 'utf8');
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let headers: string[] = [];
  let rows = 0;
  const counts: Record<string, Record<string, number>> = {};
  const fields = ['receiverAlignment', 'offenseFormation', 'pff_runConceptPrimary', 'pff_runConceptSecondary', 'pff_passCoverage', 'pff_manZone', 'dropbackType', 'rushLocationType'];
  for await (const line of rl) {
    if (!headers.length) { headers = parseCsvLine(line); for (const f of fields) counts[f] = {}; continue; }
    const cols = parseCsvLine(line); rows++;
    for (const f of fields) {
      const idx = headers.indexOf(f);
      if (idx < 0) continue;
      const v = (cols[idx] || 'UNKNOWN').trim() || 'UNKNOWN';
      counts[f][v] = (counts[f][v] || 0) + 1;
    }
  }
  return { path: playsCsv, rows, availableFields: headers, categoryCounts: counts };
}

function inventoryTree(root: string) {
  let files = 0;
  let bytes = 0;
  const extensions: Record<string, number> = {};
  const footballNamed: string[] = [];
  const walk = (p: string) => {
    for (const ent of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, ent.name);
      if (ent.isDirectory()) walk(full);
      else {
        files++;
        const st = fs.statSync(full); bytes += st.size;
        const ext = path.extname(ent.name).toLowerCase() || '(none)';
        extensions[ext] = (extensions[ext] || 0) + 1;
        const rel = path.relative(root, full).replace(/\\/g, '/');
        if (/american.?football|\bfootball\b|nfl/i.test(rel) && footballNamed.length < 500) footballNamed.push(rel);
      }
    }
  };
  walk(root);
  return { path: root, files, bytes, extensions, footballNamedFiles: footballNamed };
}

async function summarizeJsonLines(file: string, matcher: RegExp) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  let rows = 0, matches = 0;
  const samples: unknown[] = [];
  for await (const line of rl) {
    if (!line.trim()) continue;
    rows++;
    if (matcher.test(line)) {
      matches++;
      if (samples.length < 20) {
        try { samples.push(JSON.parse(line)); } catch { samples.push(line.slice(0, 1000)); }
      }
    }
  }
  return { path: file, rows, footballMatches: matches, sampleRecords: samples };
}

async function main() {
  const outPath = arg('out') || path.resolve('external-football-curriculum-manifest.json');
  const manifest: any = {
    version: '7.2.0',
    createdAt: new Date().toISOString(),
    policy: 'Inventory/benchmark provenance only. No third-party raw media is copied.',
    sources: EXTERNAL_SOURCE_REGISTRY,
    inventories: {},
  };

  const bdb = arg('big-data-bowl-plays');
  if (bdb) manifest.inventories.NFL_BDB_2025 = await summarizeBigDataBowl(path.resolve(bdb));

  const tracking = arg('football-tracking-root');
  if (tracking) manifest.inventories.FOOTBALL_PLAYER_TRACKING = inventoryTree(path.resolve(tracking));

  const muvy = arg('muvy-root');
  if (muvy) manifest.inventories.MUVY = inventoryTree(path.resolve(muvy));

  const videonet = arg('videonet-jsonl');
  if (videonet) manifest.inventories.VIDEONET = await summarizeJsonLines(path.resolve(videonet), /american football|football/i);

  const sportr = arg('sportr-jsonl');
  if (sportr) manifest.inventories.SPORTR = await summarizeJsonLines(path.resolve(sportr), /american football|football/i);

  const sports1m = arg('sports1m-labels');
  if (sports1m) manifest.inventories.SPORTS_1M = await summarizeJsonLines(path.resolve(sports1m), /american football|football/i);

  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2));
  console.log(`Wrote ${outPath}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
