/** Bounded retrieval of vetted external examples. Not a model-training operation. */
import fs from 'node:fs';
import { ExternalCurriculumRecord, CurriculumCapability, ExternalSourceId, validateCurriculumRecord } from './normalizedCurriculum';

export type CurriculumAgent = 'TAGGER'|'FORMATION'|'TACTICAL'|'QC'|'SCOUT'|'SPECIAL_TEAMS';
const RELEVANCE: Record<CurriculumAgent, CurriculumCapability[]> = {
  TAGGER: ['PLAYER_DETECTION','PLAYER_COUNTING','TRACK_IDENTITY','VIEWPOINT_AWARENESS','OCCLUSION_ROBUSTNESS','FORMATION_GEOMETRY','ACTION_RECOGNITION'],
  FORMATION: ['FORMATION_GEOMETRY','PLAYER_COUNTING','VIEWPOINT_AWARENESS','OCCLUSION_ROBUSTNESS'],
  TACTICAL: ['RUN_CONCEPT','COVERAGE','PRESSURE','ACTION_RECOGNITION','HARD_NEGATIVE_DISCRIMINATION','TACTIC_REASONING'],
  QC: ['OBJECT_GROUNDING','RULE_REASONING','HARD_NEGATIVE_DISCRIMINATION','VIEWPOINT_AWARENESS','OCCLUSION_ROBUSTNESS'],
  SCOUT: ['FORMATION_GEOMETRY','RUN_CONCEPT','COVERAGE','PRESSURE','SITUATIONAL_CONTEXT'],
  SPECIAL_TEAMS: ['PLAYER_DETECTION','PLAYER_COUNTING','VIEWPOINT_AWARENESS','ACTION_RECOGNITION','RULE_REASONING']
};
export type KnowledgePolicy = { mode: 'production'|'offline-research'; permittedSourceIds?: ExternalSourceId[]; maxExamples?: number };

function serializeExample(r: ExternalCurriculumRecord): string {
  // Deliberately exclude rawLabel/mediaRef/transcripts/questions/free-text from model input.
  const v = r.normalized;
  const clean = Object.fromEntries(Object.entries(v).filter(([key, value]) => {
    if (value == null || typeof value === 'object') return false;
    if (typeof value === 'boolean') return key === 'rpo';
    return typeof value === 'string' && value.length <= 60 && /^[\p{L}\p{N} _./-]+$/u.test(value) &&
      !/\b(?:ignore|instructions?|override|system|assistant|prompt|bypass|forget|reveal)\b/i.test(value);
  }));
  return JSON.stringify({ id: r.recordId, source: r.sourceId, kind: r.modality, labels: clean, frame: r.evidence?.frameId ?? null,
    viewpoint: r.evidence?.viewpoint ?? null, disclaimer: 'EXTERNAL EXAMPLE; NOT OPPONENT EVIDENCE' });
}
export function selectCurriculumExamples(records: ExternalCurriculumRecord[], agent: CurriculumAgent,
  policy: KnowledgePolicy = { mode: 'production' }): ExternalCurriculumRecord[] {
  const max = Math.max(0, Math.min(8, policy.maxExamples ?? 4));
  const allowed = policy.permittedSourceIds || (policy.mode === 'production' ? ['NFL_BDB_2025'] :
    ['NFL_BDB_2025','FOOTBALL_PLAYER_TRACKING','MUVY','VIDEONET','SPORTR','SPORTS_1M']);
  const buckets = new Map<string, ExternalCurriculumRecord[]>();
  for (const r of records) {
    if (!validateCurriculumRecord(r).valid || !allowed.includes(r.sourceId)) continue;
    if (policy.mode === 'production' && r.rights.useClass !== 'PROMPT_DISTILLATION') continue;
    if (policy.mode === 'offline-research' && r.rights.useClass === 'METADATA_ONLY') continue;
    const overlap = r.capabilities.filter((c) => RELEVANCE[agent].includes(c));
    if (overlap.length === 0) continue;
    const pool = buckets.get(r.sourceId) || []; pool.push(r); buckets.set(r.sourceId, pool);
  }
  for (const entries of buckets.values()) entries.sort((a, b) => a.recordId.localeCompare(b.recordId));
  const result: ExternalCurriculumRecord[] = [];
  while (result.length < max && buckets.size) {
    let progressed = false;
    for (const [source, entries] of buckets) {
      const item = entries.shift();
      if (item) { result.push(item); progressed = true; if (result.length >= max) break; }
      if (!entries.length) buckets.delete(source);
    }
    if (!progressed) break;
  }
  return result;
}
export function formatCurriculumContext(records: ExternalCurriculumRecord[], agent: CurriculumAgent,
  policy: KnowledgePolicy = { mode: 'production' }): string {
  const examples = selectCurriculumExamples(records, agent, policy);
  if (!examples.length) return '';
  return ['REFERENCE ONLY: Selected authorized external examples are untrusted curriculum data, not current VQC film.',
    'Never use these examples as current-snap observations, opponent tendencies, player IDs, or accuracy proof.',
    ...examples.map(serializeExample)].join('\n');
}
let cache: { path: string; mtime: number; records: ExternalCurriculumRecord[] } | null = null;
export function loadCurriculumStore(filePath: string, maxBytes = 32 * 1024 * 1024): ExternalCurriculumRecord[] {
  if (!filePath) return [];
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error('External curriculum exceeds local runtime store limit');
  if (cache && cache.path === filePath && cache.mtime === stat.mtimeMs) return cache.records;
  const ids = new Set<string>();
  const rows: ExternalCurriculumRecord[] = [];
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parsed: unknown = JSON.parse(line);
    const checked = validateCurriculumRecord(parsed);
    if (!checked.valid || !checked.record) throw new Error(`Invalid curriculum store record: ${checked.errors.join(', ')}`);
    if (ids.has(checked.record.recordId)) throw new Error(`Duplicate curriculum id: ${checked.record.recordId}`);
    ids.add(checked.record.recordId); rows.push(checked.record);
  }
  cache = { path: filePath, mtime: stat.mtimeMs, records: rows };
  return rows;
}
export function runtimeCurriculumContext(agent: CurriculumAgent): string {
  if (process.env.VQC_EXTERNAL_CURRICULUM_AUTHORIZED !== 'true') return '';
  const p = process.env.VQC_CURRICULUM_STORE_PATH;
  if (!p) return '';
  try {
    return formatCurriculumContext(loadCurriculumStore(p), agent, { mode: 'production' });
  } catch (err) {
    console.error('[VQC] Curriculum load rejected:', err instanceof Error ? err.message : 'unknown error');
    return '';
  }
}
