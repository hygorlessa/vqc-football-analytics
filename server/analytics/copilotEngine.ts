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

const TOPIC_QUESTION: Record<Exclude<CopilotTopic, 'COMPARE'>, string> = {
  DOWN_DISTANCE: 'Qual a cobertura em 3ª descida?',
  COVERAGE: 'Qual a cobertura predominante?',
  PRESSURE: 'Eles costumam mandar blitz?',
  FORMATION: 'Como eles reagem contra Trips (3x1)?',
  VULNERABILITY: 'Onde estão as maiores vulnerabilidades?',
  RUN_PASS: 'Eles passam ou correm mais?',
  PERSONNEL: 'Qual o personnel mais usado?',
  RESULTS: 'Como foi o sucesso das jogadas?',
  CONCEPTS: 'Quais conceitos de passe eles enfrentaram?'
};
const TOPIC_NAME: Record<Exclude<CopilotTopic, 'COMPARE'>, string> = {
  DOWN_DISTANCE: 'descida e distância',
  COVERAGE: 'cobertura',
  PRESSURE: 'pressão',
  FORMATION: 'formação',
  VULNERABILITY: 'vulnerabilidades',
  RUN_PASS: 'passe e corrida',
  PERSONNEL: 'personnel',
  RESULTS: 'resultados',
  CONCEPTS: 'conceitos'
};

const EXPLAIN_TEXT: Record<VqcLocale, { concept: (o: string) => string; counted: (o: string) => string; footer: string; suggestions: string[] }> = {
  'pt-BR': {
    concept: (o) => `conceito do currículo; não é um rótulo que o VQC guarda nos snaps, então não há contagem nos dados de ${o}.`,
    counted: (o) => `nos snaps validados de ${o}`,
    footer: 'Definição do currículo de coaching do VQC; a contagem é só de rótulos auditados.',
    suggestions: ['Qual a cobertura predominante?', 'Qual a frente predominante?', 'Como eles reagem contra Trips (3x1)?']
  },
  'en-US': {
    concept: (o) => `curriculum concept; it is not a label VQC stores on snaps, so there is no count in ${o}'s data.`,
    counted: (o) => `in ${o}'s validated snaps`,
    footer: 'Definition from the VQC coaching curriculum; the count covers audited labels only.',
    suggestions: ['What is the predominant coverage?', 'What is the predominant front?', 'How do they react against Trips (3x1)?']
  },
  'es-MX': {
    concept: (o) => `concepto del currículo; no es una etiqueta que VQC guarde en los snaps, así que no hay conteo en los datos de ${o}.`,
    counted: (o) => `en los snaps validados de ${o}`,
    footer: 'Definición del currículo de coaching de VQC; el conteo solo incluye etiquetas auditadas.',
    suggestions: ['¿Cuál es la cobertura predominante?', '¿Cuál es el frente predominante?', '¿Cómo reaccionan contra Trips (3x1)?']
  }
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
          answerText: known.length === 0
            ? 'Ainda não há snaps na sua base para eu consultar.'
            : 'Sobre qual adversário? Escolha um deles para eu responder com os dados certos.',
          tacticalBreakdown: known.length ? [`Adversários com snaps: ${known.join(', ')}.`] : ['Envie e valide clipes no Film Room primeiro.'],
          supportingSnapIds: [],
          suggestedQuestions: known.slice(0, 4).map((o) => `Quais as principais tendências de ${o}?`),
          mascotMood: 'puzzled'
        };
      }
    }
    const normOpp = CopilotEngine.normalize(opp);
    const oppGames = (options.games ?? []).filter((g) => CopilotEngine.normalize(g.opponent) === normOpp);
    const scopeSel = parseGameScope(normQ, oppGames, options.gameIds);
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
      response = CopilotEngine.explainTerms(glossaryHits, opp, eligible, options.locale ?? 'pt-BR');
    } else if (topics.includes('COMPARE')) {
      response = CopilotEngine.compareGames(opp, perGame, scopeSel.gameIds === null ? 'todos os film rooms' : scopeSel.reason);
    } else {
      response = CopilotEngine.answer(effectiveQuery, opp, scopedSnaps, scopedTendencies, scopedVulns);
      // Named data topics (passe/corrida, personnel, resultados, conceitos) are answered first, then the older topics.
      const ordered = [...topics.filter((t) => DATA_TOPICS.includes(t)), ...topics.filter((t) => !DATA_TOPICS.includes(t) && t !== 'COMPARE')];
      const coveredByPrimary = ordered[0] === 'DOWN_DISTANCE' ? new Set<CopilotTopic>(['COVERAGE', 'PRESSURE']) : new Set<CopilotTopic>();
      const extras = ordered.filter((t): t is Exclude<CopilotTopic, 'COMPARE'> => t !== 'COMPARE' && !coveredByPrimary.has(t)).slice(1);
      if (extras.length > 0) {
        response = {
          ...response,
          tacticalBreakdown: [...response.tacticalBreakdown, `Você também falou de ${extras.map((t) => TOPIC_NAME[t]).join(' e ')}; pergunte separadamente para eu detalhar cada um.`],
          suggestedQuestions: [...extras.map((t) => TOPIC_QUESTION[t]), ...response.suggestedQuestions].slice(0, 4)
        };
      }
    }

    if (oppGames.length > 0) {
      const used = perGame.filter((p) => p.snaps.length > 0);
      const lines = [...response.tacticalBreakdown];
      if (partial || used.length > 1) {
        lines.push(`Escopo (${scopeSel.reason}): ${used.length} film room(s) com snaps validados — ${used.map((p) => `${gameLabel(p.game)} (${p.snaps.length})`).join('; ') || 'nenhum'}.`);
      }
      if (partial) lines.push('Tendências e vulnerabilidades pré-calculadas cobrem todos os jogos; com um recorte, só as que se apoiam inteiramente nesses snaps são usadas.');
      response = {
        ...response,
        tacticalBreakdown: lines,
        scope: { reason: scopeSel.reason, gameCount: used.length, snapCount: eligible.length, labels: used.map((p) => gameLabel(p.game)) }
      };
    }
    return response;
  }

  /** Explains curriculum terms in the library's own words and counts how often each is a label in this opponent's validated snaps. */
  private static explainTerms(
    entries: ReturnType<typeof findGlossaryEntries>,
    opponent: string,
    snaps: SnapMaster[],
    locale: VqcLocale
  ): CopilotResponse {
    const L = EXPLAIN_TEXT[locale];
    const lines: string[] = [];
    for (const e of entries) {
      const c = countTermInSnaps(e, snaps);
      lines.push(
        c === null
          ? `**${e.term}**: ${L.concept(opponent)}`
          : `**${e.term}** ${L.counted(opponent)}: ${c.count}/${c.total}${c.total ? ` (${((c.count / c.total) * 100).toFixed(1)}%)` : ''}.`
      );
    }
    const first = entries[0];
    return {
      answerText: `**${first.term}**: ${localizedDefinition(first, locale)}`,
      tacticalBreakdown: [
        ...entries.slice(1).map((e) => `**${e.term}**: ${localizedDefinition(e, locale)}`),
        ...lines,
        L.footer
      ],
      supportingSnapIds: [],
      suggestedQuestions: L.suggestions,
      mascotMood: 'talking'
    };
  }

  /** Game-by-game comparison of the same opponent: descriptive, with each film room's own sample size. */
  private static compareGames(
    opponent: string,
    perGame: Array<{ game: GameRecord; snaps: SnapMaster[] }>,
    reason: string
  ): CopilotResponse {
    const withSnaps = perGame.filter((p) => p.snaps.length > 0);
    if (withSnaps.length < 2) {
      return {
        answerText: `Para comparar film rooms de **${opponent}** preciso de pelo menos 2 jogos com snaps validados; no recorte atual há ${withSnaps.length}.`,
        tacticalBreakdown: ['Nenhuma comparação foi estimada sem dados nos dois lados.'],
        supportingSnapIds: [],
        suggestedQuestions: ['Quais as principais tendências observadas?', 'Qual a cobertura predominante?'],
        mascotMood: 'puzzled'
      };
    }
    const lines = withSnaps.map(({ game, snaps }) => {
      const cov = computeTopMode(snaps.map((s) => s.coverage));
      const front = computeTopMode(snaps.map((s) => s.front));
      const idPress = snaps.filter((s) => s.pressureType && s.pressureType !== 'UNKNOWN');
      const blitz = idPress.filter((s) => (s.pressureType !== '4-MAN' && s.pressureType !== 'NONE') || (typeof s.pressureCount === 'number' && s.pressureCount >= 5));
      return `**${gameLabel(game)}** (N=${snaps.length}): cobertura ${cov ? `${cov.value} ${(cov.rate * 100).toFixed(0)}% (${cov.count}/${cov.total})` : 'UNKNOWN'}; frente ${front ? `${front.value} (${front.count}/${front.total})` : 'UNKNOWN'}; pressão 5+ ${idPress.length ? `${((blitz.length / idPress.length) * 100).toFixed(0)}% (${blitz.length}/${idPress.length})` : 'sem snaps identificáveis'}.`;
    });
    const supporting = withSnaps.flatMap((p) => p.snaps.slice(0, 1).map((s) => s.snapId)).slice(0, 4);
    return {
      answerText: `Comparativo de **${opponent}** entre ${withSnaps.length} film rooms (${reason}), jogo a jogo, cada um com a sua amostra.`,
      tacticalBreakdown: [...lines, 'Amostras pequenas por jogo são descritivas: uma diferença entre jogos não prova mudança de plano.'],
      supportingSnapIds: supporting,
      suggestedQuestions: ['Qual a cobertura em 3ª descida?', 'Eles costumam mandar blitz?', 'Onde estão as maiores vulnerabilidades?'],
      mascotMood: 'talking'
    };
  }

  /** Answers one question over the snaps it is given (already scoped to the film rooms the coach asked for). */
  private static answer(
    query: string,
    opponent: string,
    snaps: SnapMaster[],
    tendencies: TendencyRecord[],
    vulnerabilities: VulnerabilityRecord[]
  ): CopilotResponse {
    const normQ = CopilotEngine.normalize(query);
    const normOpp = CopilotEngine.normalize(opponent);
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
        answerText: `Ainda não há snaps validados para **${opponent}** (amostra N = 0). Nenhuma estatística, cobertura ou vulnerabilidade foi inferida para preservar o invariante Zero-Fabrication.`,
        tacticalBreakdown: [
          'Amostra verificada: 0 snaps elegíveis para estatísticas.',
          'Envie e valide clipes no Film Room antes de consultar tendências situacionais ou alvos de Game Plan.'
        ],
        supportingSnapIds: [],
        suggestedQuestions: [
          'Quais as principais tendências observadas?',
          'Qual a cobertura em 3ª descida?',
          'Onde estão as maiores vulnerabilidades?'
        ],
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
        const sit = parseDownDistance(normQ);
        const bucket: Record<number, string> = { 1: '1ST', 2: '2ND', 3: '3RD', 4: '4TH' };
        pool = oppSnaps.filter((s) => {
          if (sit.down !== null && s.down !== sit.down && s.downBucket !== bucket[sit.down]) return false;
          if (sit.distance === null) return true;
          const b = String(s.distanceBucket || '').toUpperCase();
          return sit.distance === 'LONG' ? b.startsWith('LONG') || b.startsWith('VERY LONG') : b.startsWith(sit.distance);
        });
        situation = sit.label;
      }
      if (dataTopic === 'RUN_PASS') return answerRunPass(opponent, pool, situation);
      if (dataTopic === 'PERSONNEL') {
        const code = normQ.match(/\b(10|11|12|13|20|21|22)p\b/)?.[0].toUpperCase() ?? null;
        return answerPersonnel(opponent, pool, code, situation);
      }
      if (dataTopic === 'RESULTS') return answerResults(opponent, pool, situation, /\b(defensiv\w*|defesa)\b/.test(normQ));
      return answerConcepts(opponent, pool, situation);
    }

    // 1. INTENT: Tendências Gerais / Principais Tendências / Identidade (only when no topic was asked)
    if (
      !hasTopicIntent &&
      (normQ.includes('tendencia') ||
        normQ.includes('principais') ||
        normQ.includes('resumo') ||
        normQ.includes('identidade') ||
        normQ.includes('o que eles fazem') ||
        normQ.includes('perfil'))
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
          `**${t.primaryDimension}${fullCond}:** Chamada predominante de **${t.primaryValue}** com ${(t.rate * 100).toFixed(1)}% de frequência (${t.lift.toFixed(2)}x lift, N=${t.denominatorN}).`
        );
      });

      const baseFrontMode = computeTopMode(oppSnaps.map((s) => s.front));
      const baseCovMode = computeTopMode(oppSnaps.map((s) => s.coverage));

      if (breakdowns.length === 0) {
        breakdowns.push(
          `Amostra atual conta com ${oppSnaps.length} snaps validados. Nenhuma tendência atingiu o limiar mínimo de significância estatística.`
        );
        if (baseFrontMode) {
          breakdowns.push(
            `Frente mais observada na amostra: **${baseFrontMode.value}** (${baseFrontMode.count}/${baseFrontMode.total} snaps identificáveis).`
          );
        }
        if (baseCovMode) {
          breakdowns.push(
            `Cobertura mais observada na amostra: **${baseCovMode.value}** (${baseCovMode.count}/${baseCovMode.total} snaps identificáveis).`
          );
        }
      }

      return {
        answerText: `Análise do dossiê defensivo de **${opponent}** (${oppSnaps.length} snaps validados): frente predominante **${baseFrontMode?.value || 'UNKNOWN'}** e cobertura base **${baseCovMode?.value || 'UNKNOWN'}**.`,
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
        suggestedQuestions: [
          'Qual a cobertura em 3ª descida longa?',
          'Como eles reagem contra formações Trips?',
          'Eles mandam blitz com frequência?'
        ],
        mascotMood: oppTendencies.length > 0 ? 'celebrating' : 'talking'
      };
    }

    // 2. INTENT: 3ª Descida / Down & Distance (strict boundary so "Cover 3" or "3-4" never collide!)
    if (isDownDistanceIntent) {
      // Honors the down and distance the coach asked for (1ª..4ª, curta/média/longa); the classic question stays 3rd down.
      const sit = parseDownDistance(normQ);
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
          answerText: `Não há snaps validados de **${sitLabel}** na amostra atual de **${opponent}** (N = 0).`,
          tacticalBreakdown: [
            `Total de snaps validados em outras descidas: ${oppSnaps.length}.`,
            `Nenhuma tendência de ${sitLabel} foi projetada sem evidência direta.`
          ],
          supportingSnapIds: [],
          suggestedQuestions: [
            'Quais as principais tendências observadas?',
            'Qual a cobertura predominante geral?',
            'Eles costumam mandar blitz?'
          ],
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
            ? `Em **${sitLabel}**, a defesa de ${opponent} apresenta chamada predominante de **${formatCoverageDisplayName(topCovVal)}** (${(covRate * 100).toFixed(1)}% em N=${covMode!.total} snaps identificáveis).`
            : `Em **${sitLabel}** (N=${sitSnaps.length}), a cobertura secundária permaneceu **UNKNOWN** por limitação visual.`,
        keyMetric:
          topCovVal !== 'UNKNOWN'
            ? {
                metric: `Cobertura em ${sitTitle}`,
                value: topCovVal,
                rate: `${(covRate * 100).toFixed(1)}%`,
                lift: `${computedLift.toFixed(2)}x`,
                sample: covMode!.total
              }
            : undefined,
        tacticalBreakdown: [
          `Amostra de ${sitLabel}: ${sitSnaps.length} snap(s) auditado(s).`,
          topCovVal !== 'UNKNOWN'
            ? `Cobertura líder em ${sitLabel}: **${topCovVal}** (${covMode!.count}/${covMode!.total}, lift ${computedLift.toFixed(2)}x sobre a linha de base).`
            : `Cobertura em ${sitLabel} não identificável nos ângulos atuais.`,
          `Pressão observada em ${sitLabel}: ${fourManOn3rd} snap(s) com 4-Man Rush e ${blitzOn3rd} snap(s) com pressão de 5+ / Sim Pressure.`
        ],
        supportingSnapIds: snapIds.slice(0, 4),
        suggestedQuestions: [
          `Quais conceitos de passe batem ${topCovVal !== 'UNKNOWN' ? topCovVal : 'essa estrutura'}?`,
          `Eles costumam mandar blitz em ${sitLabel}?`,
          'Como eles reagem contra Trips (3x1)?'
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
        `Casca Pré-Snap predominante: **${shellMode?.value || 'UNKNOWN'}** (${shellMode ? `${shellMode.count}/${shellMode.total}` : '0'} snaps).`,
        resolvedCov !== 'UNKNOWN'
          ? `Cobertura Pós-Snap predominante: **${resolvedCov}** (${covMode ? `${covMode.count}/${covMode.total}` : `${matchingCovSnaps.length}`} snaps identificáveis).`
          : 'Ângulo de câmera (ex.: Endzone/Cropped) impediu confirmação de cobertura profunda.'
      ];
      if (topCov) {
        breakdownLines.push(`Tendência situacional verificada: ${topCov.scoutStatement}`);
      }

      return {
        answerText:
          resolvedCov !== 'UNKNOWN'
            ? `A cobertura primária verificada de **${opponent}** é **${resolvedCov}** (${(resolvedRate * 100).toFixed(1)}% em N=${resolvedSample} snaps com secundária identificável).`
            : `Não há snaps com cobertura secundária identificável (todos marcados como **UNKNOWN**) na amostra atual de **${opponent}**.`,
        keyMetric:
          resolvedCov !== 'UNKNOWN'
            ? {
                metric: 'Cobertura Predominante',
                value: resolvedCov,
                rate: `${(resolvedRate * 100).toFixed(1)}%`,
                lift: `${resolvedLift.toFixed(2)}x`,
                sample: resolvedSample
              }
            : undefined,
        tacticalBreakdown: breakdownLines,
        supportingSnapIds: covSnaps.slice(0, 4),
        suggestedQuestions: [
          'Qual a cobertura em 3ª descida?',
          'Como eles reagem contra Trips (3x1)?',
          'Eles costumam mandar blitz?'
        ],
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
          ? `A defesa de **${opponent}** apresenta perfil agressivo de pressão/blitz em **${(blitzRate * 100).toFixed(1)}%** dos snaps identificáveis (${blitzSnaps.length}/${denom}), frente base **${frontMode?.value || 'UNKNOWN'}**.`
          : `A defesa de **${opponent}** prioriza **4-Man Rush** (${(fourManRate * 100).toFixed(1)}% em ${fourManSnaps.length}/${denom} snaps identificáveis; blitz em ${(blitzRate * 100).toFixed(1)}%), frente base **${frontMode?.value || 'UNKNOWN'}**.`,
        keyMetric: {
          metric: isBlitzHeavy ? 'Taxa de Pressão / Blitz' : 'Taxa de 4-Man Rush',
          value: isBlitzHeavy ? 'BLITZ / SIM PRESSURE' : '4-MAN PASS RUSH',
          rate: `${((isBlitzHeavy ? blitzRate : fourManRate) * 100).toFixed(1)}%`,
          lift: '1.00x',
          sample: denom
        },
        tacticalBreakdown: [
          `Frente Defensiva Predominante: **${frontMode?.value || 'UNKNOWN'}** (${frontMode ? `${frontMode.count}/${frontMode.total}` : '0'} snaps).`,
          `Rush Padrão (4-Man / Sem Blitz): ${fourManSnaps.length}/${denom} snaps (${(fourManRate * 100).toFixed(1)}%).`,
          `Pressão 5+ / Blitz / Sim Pressure: ${blitzSnaps.length}/${denom} snaps (${(blitzRate * 100).toFixed(1)}%).`
        ],
        supportingSnapIds,
        suggestedQuestions: [
          'Qual a cobertura em 3ª descida?',
          'Como eles reagem contra Trips (3x1)?',
          'Onde estão as maiores vulnerabilidades?'
        ],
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
          answerText: `Não há snaps validados contra formações **Trips (3x1)** na amostra atual de **${opponent}** (N = 0).`,
          tacticalBreakdown: [
            `Amostra total do adversário: ${oppSnaps.length} snap(s), nenhum em estrutura 3x1/Trips.`,
            'Nenhum percentual de ajuste contra Trips foi estimado sem evidência observada.'
          ],
          supportingSnapIds: [],
          suggestedQuestions: [
            'Quais as principais tendências observadas?',
            'Qual a cobertura predominante?',
            'Eles costumam mandar blitz?'
          ],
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
            ? `Contra formações **TRIPS (3x1)** (N=${tripsSnaps.length}), **${opponent}** respondeu predominantemente com **${topTripsCov}** (${(topTripsRate * 100).toFixed(1)}%).`
            : `Foram registrados ${tripsSnaps.length} snap(s) em **TRIPS (3x1)** contra **${opponent}**, com cobertura secundária marcada como **UNKNOWN**.`,
        keyMetric:
          topTripsCov !== 'UNKNOWN'
            ? {
                metric: 'Resposta vs TRIPS (3x1)',
                value: topTripsCov,
                rate: `${(topTripsRate * 100).toFixed(1)}%`,
                lift: '1.00x',
                sample: tripsCovMode!.total
              }
            : undefined,
        tacticalBreakdown: [
          `Snaps verificados em 3x1 / Trips: ${tripsSnaps.length}.`,
          topTripsCov !== 'UNKNOWN'
            ? `Ajuste de cobertura predominante: **${topTripsCov}** (${tripsCovMode!.count}/${tripsCovMode!.total} snaps identificáveis).`
            : 'Secundária não visível para confirmar rotação contra Trips.'
        ],
        supportingSnapIds,
        suggestedQuestions: [
          'Qual a cobertura em 3ª descida?',
          'Eles costumam mandar blitz?',
          'Onde estão as maiores vulnerabilidades?'
        ],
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
          answerText: `Nenhuma vulnerabilidade estrutural atingiu o limiar confirmado de **Game Plan Target** para **${opponent}** na amostra atual (${oppSnaps.length} snaps).`,
          tacticalBreakdown: [
            `Snaps com quebra técnica/alavanca individual registrada: ${breakdownSnaps.length}.`,
            'Pelo invariante de evidência VQC, alvos PRIMARY TARGET nunca são declarados sem quebras recorrentes verificadas.'
          ],
          supportingSnapIds: breakdownSnaps,
          suggestedQuestions: [
            'Quais as principais tendências observadas?',
            'Qual a cobertura em 3ª descida?',
            'Eles costumam mandar blitz?'
          ],
          mascotMood: 'talking'
        };
      }

      const vulnSnaps = sanitizeSnaps(topVuln.supportingSnapIds || []).slice(0, 4);
      return {
        answerText: `Vulnerabilidade prioritária identificada contra **${opponent}**: **${topVuln.playerOrStructure}** (VPS ${(topVuln.vps || 0).toFixed(0)} — ${topVuln.priority}).`,
        keyMetric: {
          metric: 'Vulnerabilidade Verificada (VPS)',
          value: topVuln.playerOrStructure,
          rate: `${(topVuln.vps || 0).toFixed(0)} PTS`,
          lift: `${topVuln.priority}`,
          sample: vulnSnaps.length
        },
        tacticalBreakdown: [
          `Gatilho / Padrão: ${topVuln.triggerContext || topVuln.observedBehavior || 'Estresse estrutural verificado'}.`,
          `Conceito Recomendado: ${topVuln.primaryAttack || 'Consultar quadro de Game Plan'}.`,
          `Evidência Direta: ${vulnSnaps.length} snap(s) auditado(s) sustentam este alvo.`
        ],
        supportingSnapIds: vulnSnaps,
        suggestedQuestions: [
          'Qual a cobertura em 3ª descida?',
          'Como eles reagem contra Trips (3x1)?',
          'Eles costumam mandar blitz?'
        ],
        mascotMood: 'celebrating'
      };
    }

    // DEFAULT FALLBACK: Grounded Synthesis strictly from oppSnaps
    const sampleSnaps = sanitizeSnaps(oppSnaps.map((s) => s.snapId)).slice(0, 3);
    const frontMode = computeTopMode(oppSnaps.map((s) => s.front));
    const covMode = computeTopMode(oppSnaps.map((s) => s.coverage));
    return {
      answerText: `Não consegui ligar "${query}" a um tema que eu saiba responder com os dados de **${opponent}**. Em vez de chutar, deixo o panorama verificado: **${oppSnaps.length} snaps**, frente mais frequente **${frontMode?.value || 'UNKNOWN'}**, cobertura mais frequente **${covMode?.value || 'UNKNOWN'}**.`,
      tacticalBreakdown: [
        'Posso responder sobre: tendências gerais, descida e distância, coberturas, pressão/frente, formações (Trips, Empty, Bunch) e vulnerabilidades.',
        `Frente Base observada: **${frontMode?.value || 'UNKNOWN'}** (${frontMode ? `${frontMode.count}/${frontMode.total}` : '0'} snaps).`,
        `Cobertura observada: **${covMode?.value || 'UNKNOWN'}** (${covMode ? `${covMode.count}/${covMode.total}` : '0'} snaps).`
      ],
      supportingSnapIds: sampleSnaps,
      suggestedQuestions: [
        'Quais as principais tendências observadas?',
        'Qual a cobertura em 3ª descida?',
        'Como eles reagem contra Trips (3x1)?',
        'Onde estão as maiores vulnerabilidades?'
      ],
      mascotMood: 'puzzled'
    };
  }
}
