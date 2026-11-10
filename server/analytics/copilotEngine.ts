/**
 * VQC Coach Copilot — Tactical Query & Evidence Grounding Engine
 * Synthesizes natural language coaching queries against verified opponent snaps,
 * computed tendencies, and vulnerability records with strict Zero-Fabrication integrity.
 */

import { GameRecord, SnapMaster, TendencyRecord, VulnerabilityRecord } from '../types/football';
import {
  detectTopics,
  gameLabel,
  hasScopeWording,
  inferOpponent,
  isFollowUp,
  normalizeText,
  parseDownDistance,
  parseGameScope,
  sortGamesNewestFirst,
  DATA_TOPICS,
  type CopilotTopic
} from './copilotLanguage';
import { countTermInSnaps, findGlossaryEntries, isExplainerQuestion, localizedDefinition } from './copilotGlossary';
import type { VqcLocale } from '../../shared/i18n';
import { makeTranslate, type MsgKey, type Translate } from './copilotText';
import { answerConcepts, answerPersonnel, answerResults, answerRunPass } from './copilotAnswers';

export interface CopilotScope {
  reason: string;
  gameCount: number;
  snapCount: number;
  labels: string[];
}

export interface CopilotAskOptions {
  /** The caller's games (film rooms); used to resolve "último jogo", dates and to combine several film rooms. */
  games?: GameRecord[];
  /** Explicit film-room selection from the UI; wins over the wording of the question. */
  gameIds?: string[];
  /** The previous question of the same conversation, used only for short follow-ups such as "e em 2ª descida?". */
  previousQuestion?: string;
  /** Language of the explanations (glossary); defaults to Portuguese like the rest of the answers. */
  locale?: VqcLocale;
}

export interface KeyMetricSummary {
  metric: string;
  value: string;
  rate: string;
  lift: string;
  sample: number;
}

export interface CopilotResponse {
  answerText: string;
  keyMetric?: KeyMetricSummary;
  tacticalBreakdown: string[];
  supportingSnapIds: string[];
  suggestedQuestions: string[];
  mascotMood: 'idle' | 'thinking' | 'talking' | 'celebrating' | 'puzzled' | 'writing';
  /** Which film rooms the numbers come from (present whenever the caller's games are known). */
  scope?: CopilotScope;
}

const TOPIC_QUESTION: Record<Exclude<CopilotTopic, 'COMPARE'>, MsgKey> = {
  DOWN_DISTANCE: 'q_cov3rd',
  COVERAGE: 'q_cov',
  PRESSURE: 'q_blitz',
  FORMATION: 'q_trips',
  VULNERABILITY: 'q_vuln',
  RUN_PASS: 'q_runpass',
  PERSONNEL: 'q_personnel',
  RESULTS: 'q_results',
  CONCEPTS: 'q_concepts'
};
const TOPIC_NAME: Record<Exclude<CopilotTopic, 'COMPARE'>, MsgKey> = {
  DOWN_DISTANCE: 'tn_DOWN_DISTANCE',
  COVERAGE: 'tn_COVERAGE',
  PRESSURE: 'tn_PRESSURE',
  FORMATION: 'tn_FORMATION',
  VULNERABILITY: 'tn_VULNERABILITY',
  RUN_PASS: 'tn_RUN_PASS',
  PERSONNEL: 'tn_PERSONNEL',
  RESULTS: 'tn_RESULTS',
  CONCEPTS: 'tn_CONCEPTS'
};

function computeTopMode(values: string[]): { value: string; count: number; total: number; rate: number } | null {
  const valid = values.filter((v) => v && v !== 'UNKNOWN' && v !== 'NONE');
  if (valid.length === 0) return null;
  const counts = new Map<string, number>();
  for (const val of valid) {
    counts.set(val, (counts.get(val) || 0) + 1);
  }
  let bestVal = valid[0];
  let bestCount = 0;
  for (const [val, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      bestVal = val;
      bestCount = cnt;
    }
  }
  return {
    value: bestVal,
    count: bestCount,
    total: valid.length,
    rate: bestCount / valid.length
  };
}

function formatCoverageDisplayName(cov: string): string {
  if (cov === 'COVER 3 SKY') return 'Cover 3 Sky';
  if (cov === 'COVER 3 CLOUD') return 'Cover 3 Cloud';
  if (cov === 'COVER 3 BUZZ') return 'Cover 3 Buzz';
  return cov;
}

export class CopilotEngine {
  /**
   * Normalizes text for intent matching (removes accents, lowercase, trim)
   */
  public static normalize(text: string): string {
    return normalizeText(text);
  }

  /**
   * Filters input snaps strictly belonging to the requested opponent and validated in analytics.
   * Same bar as the formation counter-matrix: a snap counts only once its evidence is audited and QC validated or
   * reclassified, so AI-pending or review-required snaps never reach a percentage the coach reads as validated.
   */
  public static getEligibleSnaps(snaps: SnapMaster[], opponent: string): SnapMaster[] {
    const normOpp = CopilotEngine.normalize(opponent);
    return snaps.filter(
      (s) =>
        CopilotEngine.normalize(s.opponent) === normOpp &&
        s.auditVerified === true &&
        ['VALIDATED', 'RECLASSIFIED'].includes(s.qcStatus || '') &&
        s.useInAnalytics !== 'NO'
    );
  }

  /**
   * Main query resolution. Understands incomplete or misspelled questions, short follow-ups, a missing opponent, and can
   * read several film rooms (games) of the same opponent at once. Every number still comes from audited, validated snaps.
   */
  public static ask(
    query: string,
    opponent: string,
    snaps: SnapMaster[],
    tendencies: TendencyRecord[] = [],
    vulnerabilities: VulnerabilityRecord[] = [],
    options: CopilotAskOptions = {}
  ): CopilotResponse {
    const loc: VqcLocale = options.locale ?? 'pt-BR';
    const t = makeTranslate(loc);
    let opp = opponent.trim();
    const known = Array.from(new Set(snaps.map((s) => s.opponent).filter(Boolean)));
    let effectiveQuery = query;
    const normOriginal = CopilotEngine.normalize(query);
    if (detectTopics(normOriginal).length === 0 && options.previousQuestion && isFollowUp(normOriginal) && hasScopeWording(normOriginal)) {
      effectiveQuery = `${options.previousQuestion} ${query}`;
    }
    const normQ = CopilotEngine.normalize(effectiveQuery);
    if (!opp) {
      opp = inferOpponent(normQ, known) ?? (known.length === 1 ? known[0] : '');
      if (!opp) {
        return {
          answerText: known.length === 0 ? t('noSnapsBase') : t('whichOpponent'),
          tacticalBreakdown: known.length ? [t('opponentsWithSnaps', { list: known.join(', ') })] : [t('sendClipsFirst')],
          supportingSnapIds: [],
          suggestedQuestions: known.slice(0, 4).map((o) => t('q_trendsOf', { opponent: o })),
          mascotMood: 'puzzled'
        };
      }
    }
    const normOpp = CopilotEngine.normalize(opp);
    const oppGames = (options.games ?? []).filter((g) => CopilotEngine.normalize(g.opponent) === normOpp);
    const scopeSel = parseGameScope(normQ, oppGames, options.gameIds, loc);
    const partial = scopeSel.gameIds !== null && scopeSel.gameIds.length < oppGames.length;
    const idSet = new Set(scopeSel.gameIds ?? []);
    const scopedSnaps = scopeSel.gameIds === null
      ? snaps
      : snaps.filter((s) => CopilotEngine.normalize(s.opponent) !== normOpp || idSet.has(s.gameId));
    const scopedSnapIds = new Set(scopedSnaps.map((s) => s.snapId));
    // Tendencies and vulnerabilities are computed over every game; for a partial scope keep only records fully backed by in-scope snaps.
    const inScope = (r: { supportingSnapIds?: string[] }) =>
      Array.isArray(r.supportingSnapIds) && r.supportingSnapIds.length > 0 && r.supportingSnapIds.every((id) => scopedSnapIds.has(id));
    const scopedTendencies = partial ? tendencies.filter(inScope) : tendencies;
    const scopedVulns = partial ? vulnerabilities.filter(inScope) : vulnerabilities;

    const topics = detectTopics(normQ);
    const eligible = CopilotEngine.getEligibleSnaps(scopedSnaps, opp);
    const scopeGames = scopeSel.gameIds === null ? oppGames : oppGames.filter((g) => idSet.has(g.gameId));
    const perGame = sortGamesNewestFirst(scopeGames).map((g) => ({ game: g, snaps: eligible.filter((s) => s.gameId === g.gameId) }));

    // "O que é Tite?" / "explique MOD": answered from the VQC curriculum glossary, with how often the term shows in this opponent's snaps.
    const glossaryHits = isExplainerQuestion(normQ) ? findGlossaryEntries(normQ) : [];

    let response: CopilotResponse;
    if (glossaryHits.length > 0) {
      response = CopilotEngine.explainTerms(glossaryHits, opp, eligible, loc, t);
    } else if (topics.includes('COMPARE')) {
      response = CopilotEngine.compareGames(opp, perGame, scopeSel.reason, loc, t);
    } else {
      response = CopilotEngine.answer(effectiveQuery, opp, scopedSnaps, scopedTendencies, scopedVulns, loc, t);
      // Named data topics (passe/corrida, personnel, resultados, conceitos) are answered first, then the older topics.
      const ordered = [...topics.filter((t) => DATA_TOPICS.includes(t)), ...topics.filter((t) => !DATA_TOPICS.includes(t) && t !== 'COMPARE')];
      const coveredByPrimary = ordered[0] === 'DOWN_DISTANCE' ? new Set<CopilotTopic>(['COVERAGE', 'PRESSURE']) : new Set<CopilotTopic>();
      const extras = ordered.filter((t): t is Exclude<CopilotTopic, 'COMPARE'> => t !== 'COMPARE' && !coveredByPrimary.has(t)).slice(1);
      if (extras.length > 0) {
        response = {
          ...response,
          tacticalBreakdown: [...response.tacticalBreakdown, t('alsoTalked', { topics: extras.map((x) => t(TOPIC_NAME[x])).join(t('and')) })],
          suggestedQuestions: [...extras.map((x) => t(TOPIC_QUESTION[x])), ...response.suggestedQuestions].slice(0, 4)
        };
      }
    }

    if (oppGames.length > 0) {
      const used = perGame.filter((p) => p.snaps.length > 0);
      const lines = [...response.tacticalBreakdown];
      if (partial || used.length > 1) {
        lines.push(t('scopeLine', { reason: scopeSel.reason, n: used.length, list: used.map((p) => `${gameLabel(p.game, loc)} (${p.snaps.length})`).join('; ') || t('scopeNone') }));
      }
      if (partial) lines.push(t('scopePartial'));
      response = {
        ...response,
        tacticalBreakdown: lines,
        scope: { reason: scopeSel.reason, gameCount: used.length, snapCount: eligible.length, labels: used.map((p) => gameLabel(p.game, loc)) }
      };
    }
    return response;
  }

  /** Explains curriculum terms in the library's own words and counts how often each is a label in this opponent's validated snaps. */
  private static explainTerms(
    entries: ReturnType<typeof findGlossaryEntries>,
    opponent: string,
    snaps: SnapMaster[],
    locale: VqcLocale,
    t: Translate
  ): CopilotResponse {
    const lines: string[] = [];
    for (const e of entries) {
      const c = countTermInSnaps(e, snaps);
      lines.push(
        c === null
          ? `**${e.term}**: ${t('exConcept', { opponent })}`
          : `**${e.term}** ${t('exCounted', { opponent })}: ${c.count}/${c.total}${c.total ? ` (${((c.count / c.total) * 100).toFixed(1)}%)` : ''}.`
      );
    }
    const first = entries[0];
    return {
      answerText: `**${first.term}**: ${localizedDefinition(first, locale)}`,
      tacticalBreakdown: [
        ...entries.slice(1).map((e) => `**${e.term}**: ${localizedDefinition(e, locale)}`),
        ...lines,
        t('exFooter')
      ],
      supportingSnapIds: [],
      suggestedQuestions: [t('q_cov'), t('q_front'), t('q_trips')],
      mascotMood: 'talking'
    };
  }

  /** Game-by-game comparison of the same opponent: descriptive, with each film room's own sample size. */
  private static compareGames(
    opponent: string,
    perGame: Array<{ game: GameRecord; snaps: SnapMaster[] }>,
    reason: string,
    loc: VqcLocale,
    t: Translate
  ): CopilotResponse {
    const withSnaps = perGame.filter((p) => p.snaps.length > 0);
    if (withSnaps.length < 2) {
      return {
        answerText: t('cmpNeed', { opponent, n: withSnaps.length }),
        tacticalBreakdown: [t('cmpNone')],
        supportingSnapIds: [],
        suggestedQuestions: [t('q_trends'), t('q_cov')],
        mascotMood: 'puzzled'
      };
    }
    const lines = withSnaps.map(({ game, snaps }) => {
      const cov = computeTopMode(snaps.map((s) => s.coverage));
      const front = computeTopMode(snaps.map((s) => s.front));
      const idPress = snaps.filter((s) => s.pressureType && s.pressureType !== 'UNKNOWN');
      const blitz = idPress.filter((s) => (s.pressureType !== '4-MAN' && s.pressureType !== 'NONE') || (typeof s.pressureCount === 'number' && s.pressureCount >= 5));
      return t('cmpLine', {
        label: gameLabel(game, loc), n: snaps.length,
        cov: cov ? `${cov.value} ${(cov.rate * 100).toFixed(0)}% (${cov.count}/${cov.total})` : 'UNKNOWN',
        front: front ? `${front.value} (${front.count}/${front.total})` : 'UNKNOWN',
        press: idPress.length ? `${((blitz.length / idPress.length) * 100).toFixed(0)}% (${blitz.length}/${idPress.length})` : t('cmpNoPress')
      });
    });
    const supporting = withSnaps.flatMap((p) => p.snaps.slice(0, 1).map((s) => s.snapId)).slice(0, 4);
    return {
      answerText: t('cmpTitle', { opponent, n: withSnaps.length, reason }),
      tacticalBreakdown: [...lines, t('cmpNote')],
      supportingSnapIds: supporting,
      suggestedQuestions: [t('q_cov3rd'), t('q_blitz'), t('q_vuln')],
      mascotMood: 'talking'
    };
  }

  /** Answers one question over the snaps it is given (already scoped to the film rooms the coach asked for). */
  private static answer(
    query: string,
    opponent: string,
    snaps: SnapMaster[],
    tendencies: TendencyRecord[],
    vulnerabilities: VulnerabilityRecord[],
    loc: VqcLocale,
    t: Translate
  ): CopilotResponse {
    const normQ = CopilotEngine.normalize(query);
    const normOpp = CopilotEngine.normalize(opponent);
    const tr = t; // alias: the tendency callbacks below shadow `t`
    const oppSnaps = CopilotEngine.getEligibleSnaps(snaps, opponent);
    const validSnapIds = new Set(oppSnaps.map((s) => s.snapId));
    const distinctOpponentsInPool = new Set(
      snaps.map((s) => CopilotEngine.normalize(s.opponent)).filter(Boolean)
    ).size;

    // Filter tendencies and vulnerabilities strictly to this opponent (prevent cross-opponent leakage in multi-team stores)
    const oppTendencies = tendencies.filter((t) => {
      if (t.actionable !== 'YES') return false;
      if (t.opponent) return CopilotEngine.normalize(t.opponent) === normOpp;
      if (Array.isArray(t.supportingSnapIds) && t.supportingSnapIds.length > 0) {
        return t.supportingSnapIds.every((id) => validSnapIds.has(id));
      }
      return distinctOpponentsInPool <= 1;
    });
    const oppVulnerabilities = vulnerabilities.filter((v) => {
      if (v.opponent) return CopilotEngine.normalize(v.opponent) === normOpp;
      if (Array.isArray(v.supportingSnapIds) && v.supportingSnapIds.length > 0) {
        return v.supportingSnapIds.every((id) => validSnapIds.has(id));
      }
      return distinctOpponentsInPool <= 1;
    });

    const sanitizeSnaps = (ids: string[]): string[] => {
      return Array.from(new Set(ids.filter((id) => validSnapIds.has(id))));
    };

    // ZERO-FABRICATION EMPTY SAMPLE GUARD: Never invent coverages, fronts, rates, or targets when 0 snaps exist
    if (oppSnaps.length === 0) {
      return {
        answerText: t('zeroText', { opponent }),
        tacticalBreakdown: [t('zero1'), t('zero2')],
        supportingSnapIds: [],
        suggestedQuestions: [t('q_trends'), t('q_cov3rd'), t('q_vuln')],
        mascotMood: 'idle'
      };
    }

    // Topic intents are resolved first so a topical question that also says "tendência" ("tendência em 3ª descida",
    // "tendência de blitz") reaches its topic and is not swallowed by the generic summary below.
    // Typo-tolerant topic detection (copilotLanguage.ts): "cobertua", "blits", "vulnerab", "3a e longa" still land on their topic.
    const topics = detectTopics(normQ);
    const isDownDistanceIntent = topics.includes('DOWN_DISTANCE');
    const isCoverageIntent = topics.includes('COVERAGE');
    const isPressureIntent = topics.includes('PRESSURE');
    const isFormationIntent = topics.includes('FORMATION');
    const isVulnerabilityIntent = topics.includes('VULNERABILITY');
    const hasTopicIntent =
      isDownDistanceIntent || isCoverageIntent || isPressureIntent || isFormationIntent || isVulnerabilityIntent;

    // Named data topics first (passe/corrida, personnel, resultados, conceitos); a down/distance wording narrows the snaps they read.
    const dataTopic = topics.find((t) => DATA_TOPICS.includes(t));
    if (dataTopic) {
      let pool = oppSnaps;
      let situation = '';
      if (isDownDistanceIntent) {
        const sit = parseDownDistance(normQ, loc);
        const bucket: Record<number, string> = { 1: '1ST', 2: '2ND', 3: '3RD', 4: '4TH' };
        pool = oppSnaps.filter((s) => {
          if (sit.down !== null && s.down !== sit.down && s.downBucket !== bucket[sit.down]) return false;
          if (sit.distance === null) return true;
          const b = String(s.distanceBucket || '').toUpperCase();
          return sit.distance === 'LONG' ? b.startsWith('LONG') || b.startsWith('VERY LONG') : b.startsWith(sit.distance);
        });
        situation = sit.label;
      }
      if (dataTopic === 'RUN_PASS') return answerRunPass(t, opponent, pool, situation);
      if (dataTopic === 'PERSONNEL') {
        const code = normQ.match(/\b(10|11|12|13|20|21|22)p\b/)?.[0].toUpperCase() ?? null;
        return answerPersonnel(t, opponent, pool, code, situation);
      }
      if (dataTopic === 'RESULTS') return answerResults(t, opponent, pool, situation, /\b(defensiv\w*|defesa|defensive|defense|defensa)\b/.test(normQ));
      return answerConcepts(t, opponent, pool, situation);
    }

    // 1. INTENT: Tendências Gerais / Principais Tendências / Identidade (only when no topic was asked)
    if (
      !hasTopicIntent &&
      (/\b(tendencia|tendencias|tendencia\w*|tendency|tendencies|trend|trends|tendencias)\b/.test(normQ) ||
        normQ.includes('principais') ||
        normQ.includes('principales') ||
        /\bmain\b/.test(normQ) ||
        normQ.includes('resumo') ||
        normQ.includes('resumen') ||
        normQ.includes('summary') ||
        normQ.includes('identidade') ||
        normQ.includes('o que eles fazem') ||
        normQ.includes('perfil') ||
        normQ.includes('profile'))
    ) {
      const topTendency = oppTendencies[0];
      const allActionableSnapIds = oppTendencies.flatMap((t) => t.supportingSnapIds || []);
      const fallbackSnapIds = oppSnaps.map((s) => s.snapId);
      const supportingSnapIds = sanitizeSnaps(
        allActionableSnapIds.length > 0 ? allActionableSnapIds : fallbackSnapIds
      ).slice(0, 5);

      const breakdowns: string[] = [];
      oppTendencies.slice(0, 4).forEach((t) => {
        const cond = t.condition1 ? `${t.condition1}: ${t.condition1Value}` : '';
        const cond2 = t.condition2 ? ` & ${t.condition2}: ${t.condition2Value}` : '';
        const fullCond = cond || cond2 ? ` (${cond}${cond2})` : '';
        breakdowns.push(
          tr('trendLine', { dim: t.primaryDimension, cond: fullCond, value: t.primaryValue, rate: (t.rate * 100).toFixed(1), lift: t.lift.toFixed(2), n: t.denominatorN })
        );
      });

      const baseFrontMode = computeTopMode(oppSnaps.map((s) => s.front));
      const baseCovMode = computeTopMode(oppSnaps.map((s) => s.coverage));

      if (breakdowns.length === 0) {
        breakdowns.push(
          tr('trendNoSig', { n: oppSnaps.length })
        );
        if (baseFrontMode) {
          breakdowns.push(
            tr('trendFront', { v: baseFrontMode.value, c: baseFrontMode.count, t: baseFrontMode.total })
          );
        }
        if (baseCovMode) {
          breakdowns.push(
            tr('trendCov', { v: baseCovMode.value, c: baseCovMode.count, t: baseCovMode.total })
          );
        }
      }

      return {
        answerText: tr('trendAnswer', { opponent, n: oppSnaps.length, front: baseFrontMode?.value || 'UNKNOWN', cov: baseCovMode?.value || 'UNKNOWN' }),
        keyMetric: topTendency
          ? {
              metric: `${topTendency.primaryDimension}`,
              value: topTendency.primaryValue,
              rate: `${(topTendency.rate * 100).toFixed(1)}%`,
              lift: `${topTendency.lift.toFixed(2)}x`,
              sample: topTendency.denominatorN || 0
            }
          : undefined,
        tacticalBreakdown: breakdowns,
        supportingSnapIds,
        suggestedQuestions: [t('q_covLong3rd'), t('q_tripsForm'), t('q_blitzFreq')],
        mascotMood: oppTendencies.length > 0 ? 'celebrating' : 'talking'
      };
    }

    // 2. INTENT: 3ª Descida / Down & Distance (strict boundary so "Cover 3" or "3-4" never collide!)
    if (isDownDistanceIntent) {
      // Honors the down and distance the coach asked for (1ª..4ª, curta/média/longa); the classic question stays 3rd down.
      const sit = parseDownDistance(normQ, loc);
      const DOWN_BUCKET: Record<number, string> = { 1: '1ST', 2: '2ND', 3: '3RD', 4: '4TH' };
      const sitSnaps = oppSnaps.filter((s) => {
        if (sit.down !== null && s.down !== sit.down && s.downBucket !== DOWN_BUCKET[sit.down]) return false;
        if (sit.distance === null) return true;
        const b = String(s.distanceBucket || '').toUpperCase();
        return sit.distance === 'LONG' ? b.startsWith('LONG') || b.startsWith('VERY LONG') : b.startsWith(sit.distance);
      });
      const sitLabel = sit.label;
      const sitTitle = sit.title;
      if (sitSnaps.length === 0) {
        return {
          answerText: t('dn0Answer', { sit: sitLabel, opponent }),
          tacticalBreakdown: [t('dn0a', { n: oppSnaps.length }), t('dn0b', { sit: sitLabel })],
          supportingSnapIds: [],
          suggestedQuestions: [t('q_trends'), t('q_covGeneral'), t('q_blitz')],
          mascotMood: 'idle'
        };
      }

      const covMode = computeTopMode(sitSnaps.map((s) => s.coverage));
      const topCovVal = covMode?.value || 'UNKNOWN';
      const covRate = covMode ? covMode.rate : 0;

      const allIdentifiableCov = oppSnaps.filter((s) => s.coverage && s.coverage !== 'UNKNOWN');
      const baselineRate =
        topCovVal !== 'UNKNOWN' && allIdentifiableCov.length > 0
          ? allIdentifiableCov.filter((s) => s.coverage === topCovVal).length /
            allIdentifiableCov.length
          : 0;
      const computedLift = baselineRate > 0 ? covRate / baselineRate : 1.0;

      const matchingSnaps =
        topCovVal !== 'UNKNOWN'
          ? sitSnaps.filter((s) => s.coverage === topCovVal)
          : sitSnaps;
      const snapIds = sanitizeSnaps(matchingSnaps.map((s) => s.snapId));

      const fourManOn3rd = sitSnaps.filter((s) => s.pressureType === '4-MAN').length;
      const blitzOn3rd = sitSnaps.filter(
        (s) =>
          (s.pressureType !== '4-MAN' &&
            s.pressureType !== 'NONE' &&
            s.pressureType !== 'UNKNOWN') ||
          (typeof s.pressureCount === 'number' && s.pressureCount >= 5)
      ).length;

      return {
        answerText:
          topCovVal !== 'UNKNOWN'
            ? t('dnAnswer', { sit: sitLabel, opponent, cov: formatCoverageDisplayName(topCovVal), rate: (covRate * 100).toFixed(1), n: covMode!.total })
            : t('dnAnswerUnk', { sit: sitLabel, n: sitSnaps.length }),
        keyMetric:
          topCovVal !== 'UNKNOWN'
            ? {
                metric: t('dnMetric', { title: sitTitle }),
                value: topCovVal,
                rate: `${(covRate * 100).toFixed(1)}%`,
                lift: `${computedLift.toFixed(2)}x`,
                sample: covMode!.total
              }
            : undefined,
        tacticalBreakdown: [
          t('dnSample', { sit: sitLabel, n: sitSnaps.length }),
          topCovVal !== 'UNKNOWN'
            ? t('dnLead', { sit: sitLabel, cov: topCovVal, c: covMode!.count, t: covMode!.total, lift: computedLift.toFixed(2) })
            : t('dnLeadUnk', { sit: sitLabel }),
          t('dnPressure', { sit: sitLabel, four: fourManOn3rd, blitz: blitzOn3rd })
        ],
        supportingSnapIds: snapIds.slice(0, 4),
        suggestedQuestions: [
          t('q_conceptsBeat', { what: topCovVal !== 'UNKNOWN' ? topCovVal : t('q_thisStructure') }),
          t('q_blitzIn', { sit: sitLabel }),
          t('q_trips')
        ],
        mascotMood: 'talking'
      };
    }

    // 3. INTENT: Coberturas / Pass Coverage / Shells
    if (isCoverageIntent) {
      const coverageTendencies = oppTendencies.filter((t) =>
        t.primaryDimension.includes('Coverage')
      );
      const topCov = coverageTendencies[0];
      const covMode = computeTopMode(oppSnaps.map((s) => s.coverage));
      const shellMode = computeTopMode(oppSnaps.map((s) => s.shellPre));
      const resolvedCov = covMode?.value || topCov?.primaryValue || 'UNKNOWN';
      const resolvedRate = covMode ? covMode.rate : topCov ? topCov.rate : 0;
      const resolvedLift = topCov && topCov.primaryValue === resolvedCov ? topCov.lift : 1.0;
      const resolvedSample = covMode ? covMode.total : topCov ? topCov.denominatorN : 0;

      const matchingCovSnaps = sanitizeSnaps(
        oppSnaps.filter((s) => s.coverage === resolvedCov).map((s) => s.snapId)
      );
      const covSnaps =
        matchingCovSnaps.length > 0
          ? matchingCovSnaps
          : sanitizeSnaps(
              oppSnaps.filter((s) => s.coverage && s.coverage !== 'UNKNOWN').map((s) => s.snapId)
            );

      const breakdownLines = [
        t('cvShell', { v: shellMode?.value || 'UNKNOWN', n: shellMode ? `${shellMode.count}/${shellMode.total}` : '0' }),
        resolvedCov !== 'UNKNOWN'
          ? t('cvPost', { v: resolvedCov, n: covMode ? `${covMode.count}/${covMode.total}` : `${matchingCovSnaps.length}` })
          : t('cvAngle')
      ];
      if (topCov) {
        breakdownLines.push(t('cvTend', { s: topCov.scoutStatement }));
      }

      return {
        answerText:
          resolvedCov !== 'UNKNOWN'
            ? t('cvAnswer', { opponent, cov: resolvedCov, rate: (resolvedRate * 100).toFixed(1), n: resolvedSample })
            : t('cvUnk', { opponent }),
        keyMetric:
          resolvedCov !== 'UNKNOWN'
            ? {
                metric: t('cvMetric'),
                value: resolvedCov,
                rate: `${(resolvedRate * 100).toFixed(1)}%`,
                lift: `${resolvedLift.toFixed(2)}x`,
                sample: resolvedSample
              }
            : undefined,
        tacticalBreakdown: breakdownLines,
        supportingSnapIds: covSnaps.slice(0, 4),
        suggestedQuestions: [t('q_cov3rd'), t('q_trips'), t('q_blitz')],
        mascotMood: 'talking'
      };
    }

    // 4. INTENT: Pressão / Blitz / Front / Rush
    if (isPressureIntent) {
      const identifiablePressure = oppSnaps.filter(
        (s) => s.pressureType && s.pressureType !== 'UNKNOWN'
      );
      const fourManSnaps = identifiablePressure.filter(
        (s) => s.pressureType === '4-MAN' || s.pressureType === 'NONE'
      );
      const blitzSnaps = identifiablePressure.filter(
        (s) =>
          (s.pressureType !== '4-MAN' &&
            s.pressureType !== 'NONE' &&
            s.pressureType !== 'UNKNOWN') ||
          (typeof s.pressureCount === 'number' && s.pressureCount >= 5)
      );
      const frontMode = computeTopMode(oppSnaps.map((s) => s.front));
      const denom = identifiablePressure.length || oppSnaps.length;
      const fourManRate = denom > 0 ? fourManSnaps.length / denom : 0;
      const blitzRate = denom > 0 ? blitzSnaps.length / denom : 0;

      const isBlitzHeavy = blitzSnaps.length > fourManSnaps.length;
      const primarySnaps = isBlitzHeavy ? blitzSnaps : fourManSnaps;
      const supportingSnapIds = sanitizeSnaps(
        (primarySnaps.length > 0 ? primarySnaps : oppSnaps).map((s) => s.snapId)
      ).slice(0, 4);

      return {
        answerText: isBlitzHeavy
          ? t('prAgg', { opponent, rate: (blitzRate * 100).toFixed(1), b: blitzSnaps.length, d: denom, front: frontMode?.value || 'UNKNOWN' })
          : t('prFour', { opponent, rate: (fourManRate * 100).toFixed(1), f: fourManSnaps.length, d: denom, brate: (blitzRate * 100).toFixed(1), front: frontMode?.value || 'UNKNOWN' }),
        keyMetric: {
          metric: isBlitzHeavy ? t('prMetricBlitz') : t('prMetricFour'),
          value: isBlitzHeavy ? 'BLITZ / SIM PRESSURE' : '4-MAN PASS RUSH',
          rate: `${((isBlitzHeavy ? blitzRate : fourManRate) * 100).toFixed(1)}%`,
          lift: '1.00x',
          sample: denom
        },
        tacticalBreakdown: [
          t('prFront', { v: frontMode?.value || 'UNKNOWN', n: frontMode ? `${frontMode.count}/${frontMode.total}` : '0' }),
          t('prStd', { f: fourManSnaps.length, d: denom, rate: (fourManRate * 100).toFixed(1) }),
          t('pr5', { b: blitzSnaps.length, d: denom, rate: (blitzRate * 100).toFixed(1) })
        ],
        supportingSnapIds,
        suggestedQuestions: [t('q_cov3rd'), t('q_trips'), t('q_vuln')],
        mascotMood: 'talking'
      };
    }

    // 5. INTENT: Formações / Pessoal Ofensivo (Trips, 3x1, 11P, Empty, Bunch)
    if (isFormationIntent) {
      const tripsSnaps = oppSnaps.filter(
        (s) =>
          s.formationFamily === '3x1' ||
          s.formationFamily === 'TRIPS' ||
          s.formationFamily === 'BUNCH' ||
          s.formationFamily === 'STACK' ||
          s.formation?.toLowerCase().includes('trips') ||
          s.formation?.toLowerCase().includes('trey')
      );

      if (tripsSnaps.length === 0) {
        return {
          answerText: t('fm0', { opponent }),
          tacticalBreakdown: [t('fm0a', { n: oppSnaps.length }), t('fm0b')],
          supportingSnapIds: [],
          suggestedQuestions: [t('q_trends'), t('q_cov'), t('q_blitz')],
          mascotMood: 'idle'
        };
      }

      const tripsCovMode = computeTopMode(tripsSnaps.map((s) => s.coverage));
      const supportingSnapIds = sanitizeSnaps(tripsSnaps.map((s) => s.snapId)).slice(0, 4);
      const topTripsCov = tripsCovMode?.value || 'UNKNOWN';
      const topTripsRate = tripsCovMode ? tripsCovMode.rate : 0;

      return {
        answerText:
          topTripsCov !== 'UNKNOWN'
            ? t('fmAnswer', { n: tripsSnaps.length, opponent, cov: topTripsCov, rate: (topTripsRate * 100).toFixed(1) })
            : t('fmUnk', { n: tripsSnaps.length, opponent }),
        keyMetric:
          topTripsCov !== 'UNKNOWN'
            ? {
                metric: t('fmMetric'),
                value: topTripsCov,
                rate: `${(topTripsRate * 100).toFixed(1)}%`,
                lift: '1.00x',
                sample: tripsCovMode!.total
              }
            : undefined,
        tacticalBreakdown: [
          t('fmCount', { n: tripsSnaps.length }),
          topTripsCov !== 'UNKNOWN'
            ? t('fmAdj', { cov: topTripsCov, c: tripsCovMode!.count, t: tripsCovMode!.total })
            : t('fmNoSec')
        ],
        supportingSnapIds,
        suggestedQuestions: [t('q_cov3rd'), t('q_blitz'), t('q_vuln')],
        mascotMood: 'talking'
      };
    }

    // 6. INTENT: Vulnerabilidades / Onde Atacar / Plano de Jogo
    if (isVulnerabilityIntent) {
      const topVuln = oppVulnerabilities[0];
      if (!topVuln) {
        const breakdownSnaps = sanitizeSnaps(
          oppSnaps
            .filter((s) => s.breakdownType && s.breakdownType !== 'NONE' && s.breakdownType !== 'UNKNOWN')
            .map((s) => s.snapId)
        ).slice(0, 4);

        return {
          answerText: t('vuNone', { opponent, n: oppSnaps.length }),
          tacticalBreakdown: [t('vuBreak', { n: breakdownSnaps.length }), t('vuInv')],
          supportingSnapIds: breakdownSnaps,
          suggestedQuestions: [t('q_trends'), t('q_cov3rd'), t('q_blitz')],
          mascotMood: 'talking'
        };
      }

      const vulnSnaps = sanitizeSnaps(topVuln.supportingSnapIds || []).slice(0, 4);
      return {
        answerText: t('vuAnswer', { opponent, target: topVuln.playerOrStructure, vps: (topVuln.vps || 0).toFixed(0), priority: topVuln.priority }),
        keyMetric: {
          metric: t('vuMetric'),
          value: topVuln.playerOrStructure,
          rate: `${(topVuln.vps || 0).toFixed(0)} PTS`,
          lift: `${topVuln.priority}`,
          sample: vulnSnaps.length
        },
        tacticalBreakdown: [
          t('vuTrigger', { x: topVuln.triggerContext || topVuln.observedBehavior || t('vuTriggerDefault') }),
          t('vuConcept', { x: topVuln.primaryAttack || t('vuConceptDefault') }),
          t('vuEvidence', { n: vulnSnaps.length })
        ],
        supportingSnapIds: vulnSnaps,
        suggestedQuestions: [t('q_cov3rd'), t('q_trips'), t('q_blitz')],
        mascotMood: 'celebrating'
      };
    }

    // DEFAULT FALLBACK: Grounded Synthesis strictly from oppSnaps
    const sampleSnaps = sanitizeSnaps(oppSnaps.map((s) => s.snapId)).slice(0, 3);
    const frontMode = computeTopMode(oppSnaps.map((s) => s.front));
    const covMode = computeTopMode(oppSnaps.map((s) => s.coverage));
    return {
      answerText: t('fbAnswer', { query, opponent, n: oppSnaps.length, front: frontMode?.value || 'UNKNOWN', cov: covMode?.value || 'UNKNOWN' }),
      tacticalBreakdown: [
        t('fbCan'),
        t('fbFront', { v: frontMode?.value || 'UNKNOWN', n: frontMode ? `${frontMode.count}/${frontMode.total}` : '0' }),
        t('fbCov', { v: covMode?.value || 'UNKNOWN', n: covMode ? `${covMode.count}/${covMode.total}` : '0' })
      ],
      supportingSnapIds: sampleSnaps,
      suggestedQuestions: [t('q_trends'), t('q_cov3rd'), t('q_trips'), t('q_vuln')],
      mascotMood: 'puzzled'
    };
  }
}
