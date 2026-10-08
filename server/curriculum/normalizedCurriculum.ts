/** External research curriculum. No external record may populate opponent SnapMaster. */
import crypto from 'node:crypto';

export type ExternalSourceId = 'NFL_BDB_2025' | 'FOOTBALL_PLAYER_TRACKING' | 'MUVY' | 'VIDEONET' | 'SPORTR' | 'SPORTS_1M';
export type CurriculumCapability = 'BROAD_DOMAIN_RECOGNITION' | 'PLAYER_DETECTION' | 'PLAYER_COUNTING' | 'TRACK_IDENTITY' | 'VIEWPOINT_AWARENESS' | 'OCCLUSION_ROBUSTNESS' | 'OBJECT_GROUNDING' | 'FORMATION_GEOMETRY' | 'RUN_CONCEPT' | 'COVERAGE' | 'PRESSURE' | 'ACTION_RECOGNITION' | 'HARD_NEGATIVE_DISCRIMINATION' | 'TACTIC_REASONING' | 'RULE_REASONING' | 'SITUATIONAL_CONTEXT';
export type NormalizedFootballLabels = {
  receiverDistribution?: string | null; formationFamily?: string | null; formation?: string | null;
  runConcept?: string | null; runConceptSecondary?: string | null; rpo?: boolean | null;
  coverage?: string | null; manZone?: string | null; action?: string | null;
  pressureRole?: string | null;
  situation?: { down?: number | null; distance?: number | null; yardLine?: number | null; clock?: string | null };
};
export type ExternalCurriculumRecord = {
  recordId: string; sourceId: ExternalSourceId; sourceRecordKey?: string | null;
  modality: 'TRACKING' | 'VIDEO' | 'IMAGE' | 'ANNOTATION' | 'METADATA';
  domain: 'AMERICAN_FOOTBALL' | 'SPORTS_GENERAL'; capabilities: CurriculumCapability[];
  mediaRef?: string | null; split?: string | null; rawLabel?: unknown;
  normalized: NormalizedFootballLabels; positiveAction?: string | null; negativeActions?: string[];
  evidence?: { frameId?: number | null; frameType?: string | null; x?: number | null; y?: number | null;
    bbox?: [number, number, number, number] | null; viewpoint?: string | null };
  rights: { rawMediaBundled: false; useClass: 'PROMPT_DISTILLATION' | 'OFFLINE_RESEARCH_BENCHMARK' | 'METADATA_ONLY'; note: string };
  provenance: { sourceUrl: string; importedAt?: string; sourceVersion?: string | null };
};

export const SOURCE_CAPABILITIES: Record<ExternalSourceId, ReadonlySet<CurriculumCapability>> = {
  NFL_BDB_2025: new Set(['FORMATION_GEOMETRY', 'RUN_CONCEPT', 'COVERAGE', 'PRESSURE', 'SITUATIONAL_CONTEXT']),
  FOOTBALL_PLAYER_TRACKING: new Set(['PLAYER_DETECTION', 'PLAYER_COUNTING', 'TRACK_IDENTITY']),
  MUVY: new Set(['PLAYER_DETECTION', 'VIEWPOINT_AWARENESS', 'OCCLUSION_ROBUSTNESS', 'OBJECT_GROUNDING']),
  VIDEONET: new Set(['ACTION_RECOGNITION', 'HARD_NEGATIVE_DISCRIMINATION']),
  SPORTR: new Set(['OBJECT_GROUNDING', 'TACTIC_REASONING', 'RULE_REASONING']),
  SPORTS_1M: new Set(['BROAD_DOMAIN_RECOGNITION']),
};
export function sourceAllowsCapability(sourceId: ExternalSourceId, capability: CurriculumCapability): boolean {
  return Boolean(SOURCE_CAPABILITIES[sourceId]?.has(capability));
}
const SOURCES = new Set(Object.keys(SOURCE_CAPABILITIES));
const MODALITIES = new Set(['TRACKING', 'VIDEO', 'IMAGE', 'ANNOTATION', 'METADATA']);
const USE_CLASSES = new Set(['PROMPT_DISTILLATION', 'OFFLINE_RESEARCH_BENCHMARK', 'METADATA_ONLY']);
const DISTRIBUTION = /^(?:[0-5]x[0-5]|EMPTY)$/i;
const VALID_COVERAGE = /^(?:COVER\s*[0-9]+(?:\s*(?:MAN|ZONE|BUZZ|ROB|CLOUD|SKY|PALMS|MATCH))?|TAMPA\s*2|QUARTERS|QUARTER[- ]QUARTER[- ]HALF|TWO[- ]MAN|ZERO|MAN[- ]FREE)$/i;
const VALID_MAN_ZONE = /^(MAN|ZONE|MATCH)$/i;
const SCHEMATIC_LABELS: (keyof NormalizedFootballLabels)[] = ['receiverDistribution', 'formationFamily', 'formation', 'runConcept', 'runConceptSecondary', 'coverage', 'manZone', 'action', 'pressureRole'];
const hasText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const str = (v: unknown): string | null => hasText(v) ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : null;
const num = (v: unknown): number | null => (typeof v === 'number' || hasText(v)) && Number.isFinite(Number(v)) ? Number(v) : null;
const flag = (v: unknown): boolean | null => ['Y', '1', 'TRUE', 'YES'].includes(String(v).toUpperCase()) ? true : ['N','0','FALSE','NO'].includes(String(v).toUpperCase()) ? false : null;
const fingerprint = (value: unknown): string => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 20);
const baseRights = (useClass: ExternalCurriculumRecord['rights']['useClass'], note: string) => ({ rawMediaBundled: false as const, useClass, note });
/** Never persist embedded third-party media, transcripts or private free-form answers in JSONL. */
function safeRawMetadata(row: Record<string, unknown>): Record<string, unknown> {
  const keep = ['id','key','sport','sports','domain','category','class','frame_id','viewpoint','x','y','bbox',
    'action','annotation_type','camera_id','track_id','player_id','split','label','start','end'];
  const result: Record<string, unknown> = {};
  for (const key of keep) {
    const v = row[key];
    if (typeof v === 'number' && Number.isFinite(v)) result[key] = v;
    else if (typeof v === 'boolean') result[key] = v;
    else if (typeof v === 'string' && v.length <= 120 && !/^(?:data:|[A-Za-z0-9+/]{160,})/.test(v)) result[key] = v;
    else if (key === 'bbox' && Array.isArray(v) && v.length === 4 && v.every((x) => Number.isFinite(Number(x)))) result[key] = v.map(Number);
  }
  return result;
}


/** Strict runtime gate: rejects schema errors, bogus labels, invalid evidence and source-capability escalation. */
export function validateCurriculumRecord(value: unknown): { valid: boolean; errors: string[]; record?: ExternalCurriculumRecord } {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { valid: false, errors: ['record must be object'] };
  const r = value as Partial<ExternalCurriculumRecord>;
  if (!hasText(r.sourceId) || !SOURCES.has(r.sourceId)) errors.push('unknown sourceId');
  if (!hasText(r.recordId) || r.recordId.length > 250 || !r.recordId.startsWith(`${r.sourceId}:`) || /:($|UNKNOWN(?:_|$))/.test(r.recordId)) errors.push('invalid recordId');
  if (!MODALITIES.has(String(r.modality))) errors.push('invalid modality');
  if (!['AMERICAN_FOOTBALL','SPORTS_GENERAL'].includes(String(r.domain))) errors.push('invalid domain');
  if (!Array.isArray(r.capabilities) || !r.capabilities.length || r.capabilities.some((c) => !sourceAllowsCapability(r.sourceId as ExternalSourceId, c))) errors.push('disallowed capabilities');
  if (r.sourceId === 'SPORTS_1M' && (r.domain !== 'SPORTS_GENERAL' || r.capabilities?.some((c) => c !== 'BROAD_DOMAIN_RECOGNITION'))) errors.push('Sports-1M broad domain only');
  if (!r.normalized || typeof r.normalized !== 'object' || Array.isArray(r.normalized)) errors.push('missing normalized labels');
  const labels = r.normalized || {};
  for (const k of SCHEMATIC_LABELS) {
    const val = labels[k];
    if (val !== undefined && val !== null && (!hasText(val) || val.length > 160)) errors.push(`invalid label ${k}`);
  }
  if (labels.receiverDistribution && !DISTRIBUTION.test(labels.receiverDistribution)) errors.push('invalid receiverDistribution');
  if (labels.coverage && !VALID_COVERAGE.test(labels.coverage)) errors.push('invalid coverage');
  if (labels.manZone && !VALID_MAN_ZONE.test(labels.manZone)) errors.push('invalid manZone');
  if (labels.rpo != null && typeof labels.rpo !== 'boolean') errors.push('invalid rpo');
  if (labels.situation) {
    const { down, distance, yardLine, clock } = labels.situation;
    if (down != null && (!Number.isInteger(down) || down < 1 || down > 4)) errors.push('invalid down');
    if (distance != null && (!Number.isFinite(distance) || distance < 0 || distance > 100)) errors.push('invalid distance');
    if (yardLine != null && (!Number.isFinite(yardLine) || yardLine < 0 || yardLine > 100)) errors.push('invalid yardLine');
    if (clock != null && (!hasText(clock) || !/^\d{1,2}:\d{2}$/.test(clock))) errors.push('invalid clock');
  }
  if (r.sourceId === 'FOOTBALL_PLAYER_TRACKING' || r.sourceId === 'MUVY' || r.sourceId === 'SPORTS_1M') {
    if (labels.coverage || labels.receiverDistribution || labels.formationFamily || labels.runConcept) errors.push('tactical labels not authorized for this source');
  }
  if (r.negativeActions && (!Array.isArray(r.negativeActions) || r.negativeActions.some((s) => !hasText(s) || s.length > 120 || /[?\n]/.test(s)))) errors.push('negativeActions must be short labels, not questions');
  if (r.evidence?.bbox && (r.evidence.bbox.length !== 4 || r.evidence.bbox.some((n) => !Number.isFinite(n)))) errors.push('invalid bbox');
  if (!r.rights || r.rights.rawMediaBundled !== false || !USE_CLASSES.has(String(r.rights.useClass)) || !hasText(r.rights.note)) errors.push('invalid rights metadata');
  if ((r.sourceId === 'SPORTR' || r.sourceId === 'VIDEONET') && r.rights?.useClass !== 'OFFLINE_RESEARCH_BENCHMARK') errors.push('restricted sources must stay offline research');
  if (!r.provenance || !hasText(r.provenance.sourceUrl) || !/^https:\/\//.test(r.provenance.sourceUrl)) errors.push('missing provenance URL');
  return errors.length ? { valid: false, errors } : { valid: true, errors, record: r as ExternalCurriculumRecord };
}

export function normalizeBigDataBowlPlay(row: Record<string, unknown>): ExternalCurriculumRecord {
  const gameId = str(row.gameId), playId = str(row.playId);
  if (!gameId || !playId || !/^\d+$/.test(gameId) || !/^\d+$/.test(playId)) throw new Error('Big Data Bowl requires numeric gameId and playId');
  const distribution = str(row.receiverAlignment);
  if (distribution && !DISTRIBUTION.test(distribution)) throw new Error(`invalid receiverAlignment: ${distribution}`);
  const coverage = str(row.pff_passCoverage);
  if (coverage && !VALID_COVERAGE.test(coverage)) throw new Error(`unrecognized coverage label: ${coverage}`);
  const manZone = str(row.pff_manZone);
  if (manZone && !VALID_MAN_ZONE.test(manZone)) throw new Error(`unrecognized manZone: ${manZone}`);
  const r: ExternalCurriculumRecord = {
    recordId: `NFL_BDB_2025:${gameId}:${playId}`, sourceId: 'NFL_BDB_2025', sourceRecordKey: `${gameId}:${playId}`,
    modality: 'METADATA', domain: 'AMERICAN_FOOTBALL', capabilities: ['FORMATION_GEOMETRY','RUN_CONCEPT','COVERAGE','PRESSURE','SITUATIONAL_CONTEXT'],
    rawLabel: Object.fromEntries(['receiverAlignment','offenseFormation','pff_runConceptPrimary','pff_runConceptSecondary','pff_runPassOption','pff_passCoverage','pff_manZone'].map((k) => [k, row[k] ?? null])),
    normalized: { receiverDistribution: distribution, formationFamily: str(row.offenseFormation), runConcept: str(row.pff_runConceptPrimary), runConceptSecondary: str(row.pff_runConceptSecondary), rpo: flag(row.pff_runPassOption), coverage, manZone,
      situation: { down: num(row.down), distance: num(row.yardsToGo), yardLine: num(row.yardlineNumber), clock: str(row.gameClock) } },
    rights: baseRights('PROMPT_DISTILLATION','Authorized competition data; local-only, no redistribution.'),
    provenance: { sourceUrl: 'https://www.kaggle.com/competitions/nfl-big-data-bowl-2025/data' }
  };
  const result = validateCurriculumRecord(r); if (!result.valid) throw new Error(result.errors.join('; ')); return r;
}

export function normalizeVideoNetRow(row: Record<string, any>): ExternalCurriculumRecord | null {
  if (!/^(?:american[ _-]?)?football$/i.test(String(row.domain ?? '').trim())) return null;
  const key = str(row.key) || (str(row.yt_id) ? `${row.yt_id}:${row.start ?? ''}:${row.end ?? ''}` : fingerprint(row));
  // Questions are stored in rawLabel for offline evaluation only; never mistaken for negative action names.
  const candidates = Array.isArray(row.negative_actions) ? row.negative_actions : [];
  const neg = candidates.filter((v: unknown): v is string => hasText(v) && v.length <= 120 && !/[?\n]/.test(v));
  const r: ExternalCurriculumRecord = {
    recordId: `VIDEONET:${key}`, sourceId: 'VIDEONET', sourceRecordKey: key, modality: 'VIDEO', domain: 'AMERICAN_FOOTBALL',
    capabilities: ['ACTION_RECOGNITION','HARD_NEGATIVE_DISCRIMINATION'], mediaRef: str(row.yt_id) ? `youtube:${row.yt_id}` : null,
    split: str(row.split), rawLabel: { action: row.action ?? null, binary_pos: row.binary_pos ?? null, binary_neg: row.binary_neg ?? null, mcq: row.mcq ?? null },
    normalized: { action: str(row.action) }, positiveAction: str(row.action), negativeActions: neg,
    rights: baseRights('OFFLINE_RESEARCH_BENCHMARK','VideoNet is gated and limited by research/education and source media rights.'),
    provenance: { sourceUrl: 'https://huggingface.co/datasets/raivn/VideoNet' }
  };
  const result = validateCurriculumRecord(r); if (!result.valid) throw new Error(result.errors.join('; ')); return r;
}

export function normalizeSportRRecord(row: Record<string, any>): ExternalCurriculumRecord | null {
  const pathValue = str(row.path ?? row.video ?? row.image) || '';
  const label = String(row.sport ?? row.sports ?? row.domain ?? row.category ?? '');
  if (!/american[_ -]?football/i.test(`${label} ${pathValue}`)) return null;
  const key = str(row.id) || str(row.key) || pathValue || fingerprint(row);
  const r: ExternalCurriculumRecord = {
    recordId: `SPORTR:${key}`, sourceId: 'SPORTR', sourceRecordKey: key,
    modality: /\.mp4$|\.mov$|video/i.test(pathValue) ? 'VIDEO' : 'IMAGE', domain: 'AMERICAN_FOOTBALL',
    capabilities: ['OBJECT_GROUNDING','TACTIC_REASONING','RULE_REASONING'], mediaRef: pathValue || null,
    rawLabel: safeRawMetadata(row), normalized: {},
    rights: baseRights('OFFLINE_RESEARCH_BENCHMARK','SportR annotations CC BY-NC 4.0; raw media original copyright; non-commercial research only.'),
    provenance: { sourceUrl: 'https://huggingface.co/datasets/haotianxia/SportR' }
  };
  const result = validateCurriculumRecord(r); if (!result.valid) throw new Error(result.errors.join('; ')); return r;
}

/** Generic, source-specific annotation adapter for tracking, MUVY, and Sports-1M metadata. */
export function normalizeAuxiliaryRecord(sourceId: 'FOOTBALL_PLAYER_TRACKING'|'MUVY'|'SPORTS_1M', row: Record<string, unknown>): ExternalCurriculumRecord | null {
  const label = String(row.sport ?? row.domain ?? row.class ?? row.category ?? '');
  if (sourceId === 'SPORTS_1M' && !/^(american football|football)$/i.test(label.trim())) return null;
  if (sourceId === 'MUVY' && !/american[ _-]?football/i.test(label)) return null;
  const key = str(row.id) || str(row.frame_id) || str(row.key) || fingerprint(row);
  const cfg = {
    FOOTBALL_PLAYER_TRACKING: { url: 'https://github.com/trevorfiez/Football-Player-Tracking-Dataset', modality: 'ANNOTATION' as const, caps: ['PLAYER_DETECTION','PLAYER_COUNTING','TRACK_IDENTITY'] as CurriculumCapability[] },
    MUVY: { url: 'https://zenodo.org/records/13883315', modality: 'ANNOTATION' as const, caps: ['PLAYER_DETECTION','VIEWPOINT_AWARENESS','OCCLUSION_ROBUSTNESS','OBJECT_GROUNDING'] as CurriculumCapability[] },
    SPORTS_1M: { url: 'https://cs.stanford.edu/~karpathy/deepvideo/', modality: 'METADATA' as const, caps: ['BROAD_DOMAIN_RECOGNITION'] as CurriculumCapability[] }
  }[sourceId];
  const bbox = Array.isArray(row.bbox) && row.bbox.length === 4 && row.bbox.every((x) => Number.isFinite(Number(x))) ? row.bbox.map(Number) as [number,number,number,number] : null;
  const r: ExternalCurriculumRecord = { recordId: `${sourceId}:${key}`, sourceId, sourceRecordKey: key, modality: cfg.modality,
    domain: sourceId === 'SPORTS_1M' ? 'SPORTS_GENERAL' : 'AMERICAN_FOOTBALL', capabilities: cfg.caps,
    mediaRef: str(row.mediaRef ?? row.path), rawLabel: safeRawMetadata(row), normalized: {}, evidence: {
      frameId: num(row.frame_id), bbox, viewpoint: str(row.viewpoint), x: num(row.x), y: num(row.y) },
    rights: baseRights(sourceId === 'SPORTS_1M' ? 'METADATA_ONLY' : 'OFFLINE_RESEARCH_BENCHMARK', 'Authorized local research metadata only; media and annotations require separate rights checks.'),
    provenance: { sourceUrl: cfg.url } };
  const result = validateCurriculumRecord(r); if (!result.valid) throw new Error(result.errors.join('; ')); return r;
}
