/** Operational Scout and Special Teams readouts derived ONLY from VQC evidence. */
import { SnapMaster, STSnapRecord } from '../types/football';
import { ADVANCE_SCOUT_SYSTEM_PROMPT, SPECIAL_TEAMS_SYSTEM_PROMPT } from '../prompts/advanceScout';
import { runtimeCurriculumContext } from './knowledgeRetrieval';
import { shellExcludedFromDefinitiveUse, reconciledShellForSnap } from '../analytics/shellReconciliation';

function usable(s: SnapMaster, requiresDefinitiveShell = false): boolean {
  return s.useInAnalytics !== 'NO' && s.analyticsWeight > 0 && (s.qcStatus === 'VALIDATED' || s.qcStatus === 'RECLASSIFIED') &&
    s.auditVerified === true && !s.isInconsistent && (!requiresDefinitiveShell || !shellExcludedFromDefinitiveUse(s));
}

/** Filter for curriculum/training batches whose target label explicitly includes pre-snap shell. */
export const usableForShellTraining = (s: SnapMaster): boolean => usable(s, true);

/** Offline batch preparation only; no fitting, upload or persistence. Require a validated reconciliation target. */
export function prepareShellTrainingExamples(snaps: SnapMaster[]) {
  return snaps.filter(usableForShellTraining).flatMap(s => {
    const result = reconciledShellForSnap(s);
    if (!result || result.excludeFromDefinitiveMetrics) return [];
    return [{snapId:s.snapId,analysisRunId:s.currentAnalysisRunId!,evidenceVersion:s.evidenceVersion??1,label:result.label,state:result.state}];
  });
}
export function buildAdvanceScoutBrief(snaps: SnapMaster[], opponent?: string) {
  const filtered = snaps.filter((s) => (!opponent || s.opponent === opponent) && usable(s));
  const bins = new Map<string, { key: string; n: number; snapIds: string[]; runs: number; passes: number; unknown: number }>();
  for (const s of filtered) {
    const key = `${s.down ?? '?'}:${s.distanceBucket || 'UNKNOWN'}:${s.formationFamily || 'UNKNOWN'}`;
    const b = bins.get(key) || { key, n: 0, snapIds: [], runs: 0, passes: 0, unknown: 0 };
    b.n++; b.snapIds.push(s.snapId);
    if (s.playType === 'RUN') b.runs++;
    else if (s.playType === 'PASS') b.passes++;
    else b.unknown++;
    bins.set(key, b);
  }
  const patterns = [...bins.values()].map((b) => ({ ...b,
    runRate: b.runs / b.n, passRate: b.passes / b.n,
    isRepeatable: b.n >= 5, caveat: b.n < 5 ? 'Insufficient sample; no tendency claim' : 'Requires context and film review' }))
    .sort((a,b) => b.n - a.n);
  return { agent: 'ADVANCE_SCOUT', opponent: opponent || null, eligibleSnaps: filtered.length,
    excludedSnaps: snaps.length - filtered.length, patterns,
    systemPromptVersion: ADVANCE_SCOUT_SYSTEM_PROMPT.match(/Version VQC-[^)]*/)?.[0] || 'unknown',
    curriculumReference: runtimeCurriculumContext('SCOUT'),
    note: 'All counts from validated VQC snaps only. External curriculum is NOT counted in samples.' };
}
export function buildSpecialTeamsBrief(records: STSnapRecord[]) {
  const eligible = records.filter((r) => (r.qcStatus === 'VALIDATED' || r.qcStatus === 'RECLASSIFIED') && ['CONFIRMED','HIGH','MEDIUM'].includes(r.confidence));
  const groups = new Map<string, STSnapRecord[]>();
  for (const r of eligible) groups.set(r.stType, [...(groups.get(r.stType) || []), r]);
  const units = [...groups.entries()].map(([stType, group]) => {
    const hangs = group.map((r) => r.hangTimeSeconds).filter((n): n is number => n != null && Number.isFinite(n) && n >= 0);
    const snapToKick = group.map((r) => r.snapHoldKickSeconds ?? r.snapToPuntSeconds).filter((n): n is number => n != null && Number.isFinite(n) && n >= 0);
    return { stType, n: group.length, recordIds: group.map((r) => r.stRecordId),
      hangTimeSeconds: hangs.length ? { n: hangs.length, average: hangs.reduce((a,b) => a+b, 0)/hangs.length } : null,
      operationSeconds: snapToKick.length ? { n: snapToKick.length, average: snapToKick.reduce((a,b) => a+b, 0)/snapToKick.length } : null,
      repeatable: group.length >= 5, caution: group.length < 5 ? 'Too few observations for a tendency' : 'Review film and field context' };
  });
  return { agent: 'SPECIAL_TEAMS', eligibleN: eligible.length, excludedN: records.length - eligible.length, units,
    systemPromptVersion: SPECIAL_TEAMS_SYSTEM_PROMPT.match(/Version VQC-[^)]*/)?.[0] || 'unknown',
    curriculumReference: runtimeCurriculumContext('SPECIAL_TEAMS'), note: 'Measurements only from VQC ST records; missing timings stay unknown.' };
}
