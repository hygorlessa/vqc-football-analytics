/**
 * VQC Coach Copilot — Tactical Query & Evidence Grounding Engine
 * Synthesizes natural language coaching queries against verified opponent snaps,
 * computed tendencies, and vulnerability records with strict Zero-Fabrication integrity.
 */

import { SnapMaster, TendencyRecord, VulnerabilityRecord } from '../types/football';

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
  mascotMood: 'idle' | 'thinking' | 'talking' | 'celebrating' | 'puzzled';
}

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
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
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
   * Main query resolution method
   */
  public static ask(
    query: string,
    opponent: string,
    snaps: SnapMaster[],
    tendencies: TendencyRecord[] = [],
    vulnerabilities: VulnerabilityRecord[] = []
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
    const isDownDistanceIntent =
      /\b(3a|3rd|terceira|1a|1st|2a|2nd|4a|4th)\b/.test(normQ) ||
      /\b(descida|down|distancia|longa|curta)\b/.test(normQ);
    const isCoverageIntent = /\b(cobertura|coberturas|cover|safety|safeties|shell|secundaria|palms|quarters)\b/.test(normQ);
    const isPressureIntent =
      /\b(pressao|blitz|blitzes|rush|frente|front|tite|mint)\b/.test(normQ) ||
      /(?:^|[^\d])(3-4|4-3)(?:[^\d]|$)/.test(normQ) || normQ.includes('linha defensiva');
    const isFormationIntent =
      /\b(trips|3x1|formacao|formacoes|personnel|empty|bunch)\b/.test(normQ) || /\b11p?\b/.test(normQ);
    const isVulnerabilityIntent = /\b(vulnerabil\w*|atacar|fraqueza|fraquezas|plano|explorar)\b/.test(normQ) || normQ.includes('game plan');
    const hasTopicIntent =
      isDownDistanceIntent || isCoverageIntent || isPressureIntent || isFormationIntent || isVulnerabilityIntent;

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
      const thirdDownSnaps = oppSnaps.filter((s) => s.down === 3 || s.downBucket === '3RD');
      if (thirdDownSnaps.length === 0) {
        return {
          answerText: `Não há snaps validados de **3ª descida** na amostra atual de **${opponent}** (N = 0 em 3rd down).`,
          tacticalBreakdown: [
            `Total de snaps validados em outras descidas: ${oppSnaps.length}.`,
            'Nenhuma tendência de 3ª descida foi projetada sem evidência direta.'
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

      const covMode = computeTopMode(thirdDownSnaps.map((s) => s.coverage));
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
          ? thirdDownSnaps.filter((s) => s.coverage === topCovVal)
          : thirdDownSnaps;
      const snapIds = sanitizeSnaps(matchingSnaps.map((s) => s.snapId));

      const fourManOn3rd = thirdDownSnaps.filter((s) => s.pressureType === '4-MAN').length;
      const blitzOn3rd = thirdDownSnaps.filter(
        (s) =>
          (s.pressureType !== '4-MAN' &&
            s.pressureType !== 'NONE' &&
            s.pressureType !== 'UNKNOWN') ||
          (typeof s.pressureCount === 'number' && s.pressureCount >= 5)
      ).length;

      return {
        answerText:
          topCovVal !== 'UNKNOWN'
            ? `Em **3ª descida**, a defesa de ${opponent} apresenta chamada predominante de **${formatCoverageDisplayName(topCovVal)}** (${(covRate * 100).toFixed(1)}% em N=${covMode!.total} snaps identificáveis).`
            : `Em **3ª descida** (N=${thirdDownSnaps.length}), a cobertura secundária permaneceu **UNKNOWN** por limitação visual.`,
        keyMetric:
          topCovVal !== 'UNKNOWN'
            ? {
                metric: 'Cobertura em 3ª Descida',
                value: topCovVal,
                rate: `${(covRate * 100).toFixed(1)}%`,
                lift: `${computedLift.toFixed(2)}x`,
                sample: covMode!.total
              }
            : undefined,
        tacticalBreakdown: [
          `Amostra de 3ª descida: ${thirdDownSnaps.length} snap(s) auditado(s).`,
          topCovVal !== 'UNKNOWN'
            ? `Cobertura líder em 3ª descida: **${topCovVal}** (${covMode!.count}/${covMode!.total}, lift ${computedLift.toFixed(2)}x sobre a linha de base).`
            : 'Cobertura em 3ª descida não identificável nos ângulos atuais.',
          `Pressão observada em 3ª descida: ${fourManOn3rd} snap(s) com 4-Man Rush e ${blitzOn3rd} snap(s) com pressão de 5+ / Sim Pressure.`
        ],
        supportingSnapIds: snapIds.slice(0, 4),
        suggestedQuestions: [
          `Quais conceitos de passe batem ${topCovVal !== 'UNKNOWN' ? topCovVal : 'essa estrutura'}?`,
          'Eles costumam mandar blitz em 3ª descida?',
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
