/**
 * Extra data topics for the deterministic Coach Copilot: run/pass split, offensive personnel faced, results (success, explosives, turnovers) and
 * concepts. Every figure is a count over the audited, validated snaps it is given, with its own denominator; nothing is inferred beyond that.
 * `situation` is a human label such as "3ª descida longa" when the coach narrowed the question, and is only echoed.
 */
import type { SnapMaster } from '../types/football';
import type { CopilotResponse } from './copilotEngine';

const KNOWN = (v: unknown) => typeof v === 'string' && v !== '' && v !== 'UNKNOWN' && v !== 'NONE';
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : 'n/d');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const small = (n: number) => (n < 10 ? ' Amostra pequena: leia como descrição, não como tendência.' : '');

function top(values: string[], limit = 3): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  for (const v of values) if (KNOWN(v)) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([value, count]) => ({ value, count }));
}

const none = (what: string, opponent: string, situation: string): CopilotResponse => ({
  answerText: `Não há snaps validados ${situation ? `em **${situation}** ` : ''}de **${opponent}** para responder sobre ${what} (N = 0).`,
  tacticalBreakdown: ['Nenhuma estatística foi inferida sem evidência direta.'],
  supportingSnapIds: [],
  suggestedQuestions: ['Quais as principais tendências observadas?', 'Qual a cobertura predominante?'],
  mascotMood: 'idle'
});

const ids = (snaps: SnapMaster[]) => snaps.map((s) => s.snapId).slice(0, 4);

export function answerRunPass(opponent: string, snaps: SnapMaster[], situation: string): CopilotResponse {
  const plays = snaps.filter((s) => s.playType === 'PASS' || s.playType === 'RUN');
  if (plays.length === 0) return none('passe e corrida', opponent, situation);
  const pass = plays.filter((s) => s.playType === 'PASS');
  const run = plays.filter((s) => s.playType === 'RUN');
  const covOf = (xs: SnapMaster[]) => top(xs.map((s) => s.coverage), 1)[0];
  const covPass = covOf(pass), covRun = covOf(run);
  const byDown = [1, 2, 3, 4].map((d) => ({ d, xs: plays.filter((s) => s.down === d) })).filter((x) => x.xs.length > 0);
  return {
    answerText: `Contra a defesa de **${opponent}**${situation ? ` em **${situation}**` : ''}, nos ${plays.length} snaps validados: **${pass.length} passes (${pct(pass.length, plays.length)})** e **${run.length} corridas (${pct(run.length, plays.length)})**.`,
    keyMetric: { metric: 'Passe vs corrida', value: pass.length >= run.length ? 'PASS' : 'RUN', rate: pct(Math.max(pass.length, run.length), plays.length), lift: '1.00x', sample: plays.length },
    tacticalBreakdown: [
      ...byDown.map(({ d, xs }) => `${d}ª descida: ${plural(xs.filter((s) => s.playType === 'PASS').length, 'passe', 'passes')} / ${plural(xs.filter((s) => s.playType === 'RUN').length, 'corrida', 'corridas')} (N=${xs.length}).`),
      covPass ? `Cobertura mais vista contra passe: **${covPass.value}** (${covPass.count}/${pass.length}).` : 'Cobertura contra passe não identificável.',
      covRun ? `Cobertura mais vista contra corrida: **${covRun.value}** (${covRun.count}/${run.length}).` : 'Cobertura contra corrida não identificável.',
      `Esta é a proporção das nossas jogadas contra essa defesa, não uma tendência da defesa.${small(plays.length)}`
    ],
    supportingSnapIds: ids(plays),
    suggestedQuestions: ['Qual a cobertura em 3ª descida?', 'Como foi o sucesso das jogadas?', 'Quais conceitos de passe eles enfrentaram?'],
    mascotMood: 'talking'
  };
}

export function answerPersonnel(opponent: string, snaps: SnapMaster[], code: string | null, situation: string): CopilotResponse {
  const known = snaps.filter((s) => KNOWN(s.offensivePersonnel));
  if (known.length === 0) return none('personnel', opponent, situation);
  if (!code) {
    const dist = top(known.map((s) => s.offensivePersonnel), 5);
    return {
      answerText: `O personnel ofensivo mais visto contra **${opponent}** é **${dist[0].value}** (${pct(dist[0].count, known.length)} em N=${known.length} snaps com personnel identificado).`,
      keyMetric: { metric: 'Personnel mais usado', value: dist[0].value, rate: pct(dist[0].count, known.length), lift: '1.00x', sample: known.length },
      tacticalBreakdown: [...dist.map((d) => `${d.value}: ${d.count}/${known.length} (${pct(d.count, known.length)}).`), `Personnel = RBs e TEs em campo; não é alinhamento.${small(known.length)}`],
      supportingSnapIds: ids(known.filter((s) => s.offensivePersonnel === dist[0].value)),
      suggestedQuestions: ['Como eles reagem contra 11P?', 'Qual a cobertura predominante?', 'Eles costumam mandar blitz?'],
      mascotMood: 'talking'
    };
  }
  const vs = known.filter((s) => s.offensivePersonnel === code);
  if (vs.length === 0) {
    return { ...none(`o personnel ${code}`, opponent, situation), answerText: `Não há snaps validados contra **${code}** de **${opponent}** (N = 0). Personnel vistos: ${top(known.map((s) => s.offensivePersonnel), 5).map((d) => d.value).join(', ')}.` };
  }
  const cov = top(vs.map((s) => s.coverage), 1)[0], front = top(vs.map((s) => s.front), 1)[0], dp = top(vs.map((s) => s.defensivePersonnel), 1)[0];
  const idPress = vs.filter((s) => KNOWN(s.pressureType));
  const blitz = idPress.filter((s) => (s.pressureType !== '4-MAN' && s.pressureType !== 'NONE') || (typeof s.pressureCount === 'number' && s.pressureCount >= 5));
  return {
    answerText: `Contra **${code}** (N=${vs.length}), **${opponent}** ${dp ? `respondeu mais com **${dp.value}**` : 'não teve personnel defensivo identificado'}${cov ? ` e cobertura **${cov.value}** (${cov.count}/${vs.length})` : ''}.`,
    keyMetric: dp ? { metric: `Defesa vs ${code}`, value: dp.value, rate: pct(dp.count, vs.length), lift: '1.00x', sample: vs.length } : undefined,
    tacticalBreakdown: [
      cov ? `Cobertura mais vista: **${cov.value}** (${cov.count}/${vs.length}).` : 'Cobertura não identificável.',
      front ? `Frente mais vista: **${front.value}** (${front.count}/${vs.length}).` : 'Frente não identificável.',
      idPress.length ? `Pressão 5+: ${blitz.length}/${idPress.length} (${pct(blitz.length, idPress.length)}).` : 'Pressão não identificável.',
      small(vs.length).trim() || 'Amostra suficiente para descrição.'
    ],
    supportingSnapIds: ids(vs),
    suggestedQuestions: ['Qual o personnel mais usado?', 'Qual a cobertura em 3ª descida?', 'Onde estão as maiores vulnerabilidades?'],
    mascotMood: 'talking'
  };
}

export function answerResults(opponent: string, snaps: SnapMaster[], situation: string, defensive = false): CopilotResponse {
  if (snaps.length === 0) return none('resultados', opponent, situation);
  const withSuccess = snaps.filter((s) => typeof s.success === 'boolean');
  const ok = withSuccess.filter((s) => s.success === true).length;
  const withExp = snaps.filter((s) => typeof s.explosive === 'boolean');
  const exp = withExp.filter((s) => s.explosive === true).length;
  const withTo = snaps.filter((s) => typeof s.turnover === 'boolean');
  const to = withTo.filter((s) => s.turnover === true).length;
  const yds = snaps.map((s) => s.yardsGained).filter((y): y is number => typeof y === 'number');
  const avg = yds.length ? (yds.reduce((a, b) => a + b, 0) / yds.length).toFixed(1) : null;
  const byCov = top(snaps.map((s) => s.coverage), 3).map(({ value }) => {
    const xs = snaps.filter((s) => s.coverage === value && typeof s.success === 'boolean');
    return { value, n: xs.length, ok: xs.filter((s) => s.success === true).length };
  }).filter((c) => c.n >= 3);
  const held = withSuccess.length - ok;
  return {
    answerText: defensive && withSuccess.length
      ? `Do ponto de vista defensivo, **${opponent}**${situation ? ` em **${situation}**` : ''} segurou a nossa ofensiva (jogada sem sucesso) em **${pct(held, withSuccess.length)}** dos snaps com resultado registrado (${held}/${withSuccess.length}).`
      : `Contra **${opponent}**${situation ? ` em **${situation}**` : ''}, a nossa ofensiva teve sucesso em **${pct(ok, withSuccess.length)}** dos snaps com resultado registrado (${ok}/${withSuccess.length}).`,
    keyMetric: withSuccess.length ? { metric: 'Taxa de sucesso da ofensiva', value: `${ok}/${withSuccess.length}`, rate: pct(ok, withSuccess.length), lift: '1.00x', sample: withSuccess.length } : undefined,
    tacticalBreakdown: [
      `Sucesso da ofensiva: ${ok}/${withSuccess.length} (${pct(ok, withSuccess.length)}); sucesso defensivo (jogada sem sucesso da ofensiva): ${held}/${withSuccess.length} (${pct(held, withSuccess.length)}).`,
      `Jogadas explosivas: ${exp}/${withExp.length} (${pct(exp, withExp.length)}).`,
      `Turnovers: ${to}/${withTo.length}.`,
      avg !== null ? `Jardas por snap (onde registradas): ${avg} em ${yds.length} snaps.` : 'Jardas não registradas.',
      ...byCov.map((c) => `Contra **${c.value}**: sucesso ${c.ok}/${c.n} (${pct(c.ok, c.n)}).`),
      `Resultado registrado no snap, sem causa tática atribuída.${small(withSuccess.length)}`
    ],
    supportingSnapIds: ids(withSuccess),
    suggestedQuestions: ['Eles passam ou correm mais?', 'Qual a cobertura predominante?', 'Onde estão as maiores vulnerabilidades?'],
    mascotMood: 'talking'
  };
}

export function answerConcepts(opponent: string, snaps: SnapMaster[], situation: string): CopilotResponse {
  const pass = snaps.filter((s) => s.playType === 'PASS');
  const run = snaps.filter((s) => s.playType === 'RUN');
  const pc = top(pass.map((s) => String(s.passConcept)), 3);
  const rf = top(run.map((s) => String(s.runFamily)), 3);
  const pr = top(pass.map((s) => String(s.protection)), 2);
  if (pc.length === 0 && rf.length === 0) return none('conceitos', opponent, situation);
  const succ = (xs: SnapMaster[]) => {
    const k = xs.filter((s) => typeof s.success === 'boolean');
    return k.length >= 3 ? ` — sucesso ${k.filter((s) => s.success === true).length}/${k.length}` : '';
  };
  const lead = pc[0] ?? rf[0];
  return {
    answerText: `Contra **${opponent}**${situation ? ` em **${situation}**` : ''}, o conceito mais visto foi **${lead.value}** (${lead.count} snaps).`,
    keyMetric: { metric: pc[0] ? 'Conceito de passe mais visto' : 'Família de corrida mais vista', value: lead.value, rate: pct(lead.count, pc[0] ? pass.length : run.length), lift: '1.00x', sample: pc[0] ? pass.length : run.length },
    tacticalBreakdown: [
      ...pc.map((c) => `Passe **${c.value}**: ${c.count}/${pass.length}${succ(pass.filter((s) => s.passConcept === c.value))}.`),
      ...rf.map((c) => `Corrida **${c.value}**: ${c.count}/${run.length}${succ(run.filter((s) => s.runFamily === c.value))}.`),
      ...pr.map((c) => `Proteção **${c.value}**: ${c.count}/${pass.length}.`),
      `Conceitos como rotulados no snap; contagem, não confirmação de esquema.${small(snaps.length)}`
    ],
    supportingSnapIds: ids(pc[0] ? pass.filter((s) => s.passConcept === pc[0].value) : run),
    suggestedQuestions: ['Eles passam ou correm mais?', 'Como foi o sucesso das jogadas?', 'Qual a cobertura predominante?'],
    mascotMood: 'talking'
  };
}
