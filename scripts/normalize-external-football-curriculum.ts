/** Offline: convert lawfully obtained metadata/annotations; never copy third-party media. */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { normalizeBigDataBowlPlay, normalizeVideoNetRow, normalizeSportRRecord,
  normalizeAuxiliaryRecord, validateCurriculumRecord, ExternalCurriculumRecord } from '../server/curriculum/normalizedCurriculum';
function option(name: string): string | null { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i+1] || null : null; }
async function* jsonl(file: string): AsyncGenerator<Record<string, unknown>> {
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) if (line.trim()) {
    try { yield JSON.parse(line); }
    catch (e) { yield { __vqcParseError: e instanceof Error ? e.message : String(e) }; }
  }
}
async function* csv(file: string): AsyncGenerator<Record<string, unknown>> {
  // RFC4180-compatible multiline quoted cells, BOM removal, escaped quotes.
  const stream = fs.createReadStream(file, 'utf8');
  let buf = '', quoted = false, field = '', fields: string[] = [], header: string[] | null = null;
  for await (const chunk of stream) {
    buf += chunk;
    let i = 0;
    while (i < buf.length) {
      const ch = buf[i];
      if (ch === '"') {
        if (quoted && i + 1 === buf.length) break;
        if (quoted && buf[i+1] === '"') { field += '"'; i += 2; continue; }
        quoted = !quoted; i++; continue;
      }
      if (!quoted && (ch === ',' || ch === '\n')) {
        fields.push(field.replace(/\r$/, '')); field = ''; i++;
        if (ch === '\n') {
          if (!header) header = fields.map((s) => s.replace(/^\uFEFF/, '').trim());
          else if (fields.some((s) => s.trim())) yield Object.fromEntries(header.map((h, j) => [h, fields[j] ?? '']));
          fields = [];
        }
        continue;
      }
      field += ch; i++;
    }
    buf = buf.slice(i);
  }
  if (quoted) throw new Error('Unclosed quoted CSV cell');
  if (buf) field += buf;
  if (field || fields.length) { fields.push(field); if (header) yield Object.fromEntries(header.map((h,j) => [h, fields[j] ?? ''])); }
}
async function main(): Promise<void> {
  const sources = [
    ['big-data-bowl-plays', csv, normalizeBigDataBowlPlay],
    ['videonet-jsonl', jsonl, normalizeVideoNetRow],
    ['sportr-jsonl', jsonl, normalizeSportRRecord],
    ['football-tracking-jsonl', jsonl, (r: Record<string, unknown>) => normalizeAuxiliaryRecord('FOOTBALL_PLAYER_TRACKING',r)],
    ['muvy-jsonl', jsonl, (r: Record<string, unknown>) => normalizeAuxiliaryRecord('MUVY',r)],
    ['sports1m-jsonl', jsonl, (r: Record<string, unknown>) => normalizeAuxiliaryRecord('SPORTS_1M',r)],
  ] as const;
  const out = path.resolve(option('out') || 'external-football-curriculum.normalized.jsonl');
  const reportPath = path.resolve(option('report') || `${out}.report.json`);
  const stats: Record<string, { accepted: number; filtered: number; rejected: number; errors: string[] }> = {};
  const seen = new Set<string>(); const accepted: ExternalCurriculumRecord[] = [];
  for (const [name, reader, transform] of sources) {
    const file = option(name); if (!file) continue;
    const s: { accepted: number; filtered: number; rejected: number; errors: string[] } = (stats[name] = { accepted: 0, filtered: 0, rejected: 0, errors: [] });
    let index = 0;
    for await (const row of reader(file) as AsyncGenerator<Record<string, unknown>>) {
      index++;
      try {
        if (typeof row.__vqcParseError === 'string') throw new Error(`Invalid JSONL: ${row.__vqcParseError}`);
        const record = transform(row);
        if (!record) { s.filtered++; continue; }
        const checked = validateCurriculumRecord(record);
        if (!checked.valid) throw new Error(checked.errors.join('; '));
        if (seen.has(record.recordId)) throw new Error(`duplicate record ID: ${record.recordId}`);
        seen.add(record.recordId); accepted.push(record); s.accepted++;
      } catch (e) { s.rejected++; if (s.errors.length < 50) s.errors.push(`row ${index}: ${e instanceof Error ? e.message : String(e)}`); }
    }
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, accepted.map((r) => JSON.stringify(r)).join('\n') + (accepted.length ? '\n' : ''));
  const report = { generatedAt: new Date().toISOString(), sourceCount: Object.keys(stats).length,
    accepted: accepted.length, stats, policy: 'Metadata-only, no third-party raw media; not opponent ground truth.' };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (Object.values(stats).some((s) => s.rejected > 0) && option('strict') !== 'false') process.exitCode = 2;
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
