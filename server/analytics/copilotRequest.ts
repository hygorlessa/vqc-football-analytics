/**
 * Pure request handler for POST /api/copilot/ask (no I/O): validates the body, runs the deterministic Copilot engine and,
 * when the caller supplies computer-vision candidates, attaches a read-only `cvEvidence` block.
 *
 * Trust boundary: candidates in the request are CLIENT-SUPPLIED hypotheses. Their declared provenance is validated for shape
 * and consistency (cvCandidateContract) but not authenticated by the server. They never change the engine's statistics or answer,
 * are never persisted, and are only echoed back as cautious lines for snaps that belong to the caller's own eligible opponent snaps.
 */
import { CopilotEngine, type CopilotResponse } from './copilotEngine';
import { digestCvCandidates, type CvCandidateRecord } from './cvCandidateContract';
import type { GameRecord, SnapMaster, TendencyRecord, VulnerabilityRecord } from '../types/football';

import { MAX_CV_CANDIDATES, MAX_CV_PAYLOAD_CHARS } from './cvCandidateLimits';
import { resolveLocale } from '../../shared/i18n';
export { MAX_CV_CANDIDATES, MAX_CV_PAYLOAD_CHARS };

export interface CopilotCvEvidence {
  origin: 'REQUEST_SUPPLIED';
  note: string;
  acceptedCount: number;
  rejectedCount: number;
  rejectedReasons: Record<string, number>;
  lines: string[];
}

export type CopilotAnswer = CopilotResponse & { cvEvidence?: CopilotCvEvidence };

export type CopilotAskResult =
  | { status: 200; payload: CopilotAnswer }
  | { status: 400; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function handleCopilotAsk(
  body: unknown,
  snaps: SnapMaster[],
  tendencies: TendencyRecord[],
  vulnerabilities: VulnerabilityRecord[],
  games: GameRecord[] = []
): CopilotAskResult {
  const b = isPlainObject(body) ? body : {};
  const question = typeof b.question === 'string' ? b.question.trim() : '';
  const opponent = typeof b.opponent === 'string' ? b.opponent.trim() : '';
  if (!question || question.length > 500 || opponent.length > 120) {
    return { status: 400, error: 'Invalid copilot question or opponent' };
  }

  const rawIds = b.gameIds;
  if (rawIds !== undefined && (!Array.isArray(rawIds) || rawIds.length > 100 || !rawIds.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 200))) {
    return { status: 400, error: 'gameIds must be an array of at most 100 game ids' };
  }
  const previousQuestion = typeof b.previousQuestion === 'string' && b.previousQuestion.length <= 500 ? b.previousQuestion.trim() : undefined;
  const rawCv = b.cvCandidates;
  let candidates: CvCandidateRecord[] | null = null;
  if (rawCv !== undefined) {
    if (!Array.isArray(rawCv) || rawCv.length > MAX_CV_CANDIDATES || !rawCv.every(isPlainObject)) {
      return { status: 400, error: `cvCandidates must be an array of at most ${MAX_CV_CANDIDATES} objects` };
    }
    let size = 0;
    try { size = JSON.stringify(rawCv).length; } catch { return { status: 400, error: 'cvCandidates is not serializable' }; }
    if (size > MAX_CV_PAYLOAD_CHARS) return { status: 400, error: 'cvCandidates payload is too large' };
    candidates = rawCv as unknown as CvCandidateRecord[];
  }

  const answer: CopilotAnswer = { ...CopilotEngine.ask(question, opponent, snaps, tendencies, vulnerabilities, { games, gameIds: rawIds as string[] | undefined, previousQuestion, locale: b.locale === undefined ? undefined : resolveLocale(b.locale) }) };
  if (candidates) {
    const eligible = new Set(CopilotEngine.getEligibleSnaps(snaps, opponent).map((s) => s.snapId));
    const digest = digestCvCandidates(candidates, eligible);
    const reasons: Record<string, number> = {};
    for (const r of digest.rejected) {
      const codes = r.issues.length ? r.issues.map((i) => i.code) : ['SNAP_NOT_ELIGIBLE'];
      for (const code of codes) reasons[code] = (reasons[code] ?? 0) + 1;
    }
    answer.cvEvidence = {
      origin: 'REQUEST_SUPPLIED',
      note: 'Candidatos de visão computacional enviados pelo cliente: proveniência declarada e não verificada pelo servidor; nunca alteram estatísticas ou tendências.',
      acceptedCount: digest.accepted.length,
      rejectedCount: digest.rejected.length,
      rejectedReasons: reasons,
      lines: digest.lines
    };
  }
  return { status: 200, payload: answer };
}
