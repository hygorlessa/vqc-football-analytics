/**
 * Extra data topics for the deterministic Coach Copilot: run/pass split, offensive personnel faced, results (success, explosives, turnovers) and
 * concepts. Every figure is a count over the audited, validated snaps it is given, with its own denominator; nothing is inferred beyond that.
 * `situation` is a human label such as "3ª descida longa" when the coach narrowed the question, and is only echoed. Wording comes from copilotText.ts.
 */
import type { SnapMaster } from '../types/football';
import type { CopilotResponse } from './copilotEngine';
import { plural, type MsgKey, type Translate } from './copilotText';

const KNOWN = (v: unknown) => typeof v === 'string' && v !== '' && v !== 'UNKNOWN' && v !== 'NONE';
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : 'n/d');

function top(values: string[], limit = 3): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  for (const v of values) if (KNOWN(v)) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([value, count]) => ({ value, count }));
}

const none = (t: Translate, what: MsgKey, opponent: string, situation: string): CopilotResponse => ({
  answerText: t('rpNone', { where: situation ? t('rpNoneWhere', { sit: situation }) : '', opponent, what: t(what) }),
  tacticalBreakdown: [t('noneNoStat')],
  supportingSnapIds: [],
  suggestedQuestions: [t('q_trends'), t('q_cov')],
  mascotMood: 'idle'
});

const ids = (snaps: SnapMaster[]) => snaps.map((s) => s.snapId).slice(0, 4);
const inSit = (t: Translate, situation: string) => (situation ? t('inSituation', { sit: situation }) : '');

export function answerRunPass(t: Translate, opponent: string, snaps: SnapMaster[], situation: string): CopilotResponse {
  const plays = snaps.filter((s) => s.playType === 'PASS' || s.playType === 'RUN');
  if (plays.length === 0) return none(t, 'what_runpass', opponent, situation);
  const pass = plays.filter((s) => s.playType === 'PASS');
  const run = plays.filter((s) => s.playType === 'RUN');
  const covOf = (xs: SnapMaster[]) => top(xs.map((s) => s.coverage), 1)[0];
  const covPass = covOf(pass), covRun = covOf(run);
  const byDown = [1, 2, 3, 4].map((d) => ({ d, xs: plays.filter((s) => s.down === d) })).filter((x) => x.xs.length > 0);
  return {
    answerText: t('rpAnswer', {
      opponent, situation: inSit(t, situation), n: plays.length,
      pass: plural(t, 'pass', pass.length), prate: pct(pass.length, plays.length), run: plural(t, 'run', run.length), rrate: pct(run.length, plays.length)
    }),
    keyMetric: { metric: t('rpMetric'), value: pass.length >= run.length ? 'PASS' : 'RUN', rate: pct(Math.max(pass.length, run.length), plays.length), lift: '1.00x', sample: plays.length },
    tacticalBreakdown: [
      ...byDown.map(({ d, xs }) => t('rpDown', { d, pass: plural(t, 'pass', xs.filter((s) => s.playType === 'PASS').length), run: plural(t, 'run', xs.filter((s) => s.playType === 'RUN').length), n: xs.length })),
      covPass ? t('rpCovPass', { v: covPass.value, c: covPass.count, t: pass.length }) : t('rpCovPassNone'),
      covRun ? t('rpCovRun', { v: covRun.value, c: covRun.count, t: run.length }) : t('rpCovRunNone'),
      `${t('rpNote')}${plays.length < 10 ? t('smallSample') : ''}`
    ],
    supportingSnapIds: ids(plays),
    suggestedQuestions: [t('q_cov3rd'), t('q_results'), t('q_concepts')],
    mascotMood: 'talking'
  };
}

export function answerPersonnel(t: Translate, opponent: string, snaps: SnapMaster[], code: string | null, situation: string): CopilotResponse {
  const known = snaps.filter((s) => KNOWN(s.offensivePersonnel));
  if (known.length === 0) return none(t, 'what_personnel', opponent, situation);
  if (!code) {
    const dist = top(known.map((s) => s.offensivePersonnel), 5);
    return {
      answerText: t('peMost', { opponent, v: dist[0].value, rate: pct(dist[0].count, known.length), n: known.length }),
      keyMetric: { metric: t('peMetric'), value: dist[0].value, rate: pct(dist[0].count, known.length), lift: '1.00x', sample: known.length },
      tacticalBreakdown: [...dist.map((d) => `${d.value}: ${d.count}/${known.length} (${pct(d.count, known.length)}).`), `${t('peNote')}${known.length < 10 ? t('smallSample') : ''}`],
      supportingSnapIds: ids(known.filter((s) => s.offensivePersonnel === dist[0].value)),
      suggestedQuestions: [t('q_personnel11'), t('q_cov'), t('q_blitz')],
      mascotMood: 'talking'
    };
  }
  const vs = known.filter((s) => s.offensivePersonnel === code);
  if (vs.length === 0) {
    return {
      answerText: t('peNoCode', { code, opponent, seen: top(known.map((s) => s.offensivePersonnel), 5).map((d) => d.value).join(', ') }),
      tacticalBreakdown: [t('noneNoStat')],
      supportingSnapIds: [],
      suggestedQuestions: [t('q_trends'), t('q_cov')],
      mascotMood: 'idle'
    };
  }
  const cov = top(vs.map((s) => s.coverage), 1)[0], front = top(vs.map((s) => s.front), 1)[0], dp = top(vs.map((s) => s.defensivePersonnel), 1)[0];
  const idPress = vs.filter((s) => KNOWN(s.pressureType));
  const blitz = idPress.filter((s) => (s.pressureType !== '4-MAN' && s.pressureType !== 'NONE') || (typeof s.pressureCount === 'number' && s.pressureCount >= 5));
  return {
    answerText: t('peAnswer', {
      code, n: vs.length, opponent,
      dp: dp ? t('peDp', { v: dp.value }) : t('peNoDp'),
      cov: cov ? t('peCov', { v: cov.value, c: cov.count, n: vs.length }) : ''
    }),
    keyMetric: dp ? { metric: t('peMetricVs', { code }), value: dp.value, rate: pct(dp.count, vs.length), lift: '1.00x', sample: vs.length } : undefined,
    tacticalBreakdown: [
      cov ? t('peCovLine', { v: cov.value, c: cov.count, n: vs.length }) : t('peCovNone'),
      front ? t('peFrontLine', { v: front.value, c: front.count, n: vs.length }) : t('peFrontNone'),
      idPress.length ? t('pePress', { b: blitz.length, d: idPress.length, rate: pct(blitz.length, idPress.length) }) : t('pePressNone'),
      vs.length < 10 ? t('smallSample').trim() : t('peEnough')
    ],
    supportingSnapIds: ids(vs),
    suggestedQuestions: [t('q_personnel'), t('q_cov3rd'), t('q_vuln')],
    mascotMood: 'talking'
  };
}

export function answerResults(t: Translate, opponent: string, snaps: SnapMaster[], situation: string, defensive = false): CopilotResponse {
  if (snaps.length === 0) return none(t, 'what_results', opponent, situation);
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
  const sit = inSit(t, situation);
  return {
    answerText: defensive && withSuccess.length
      ? t('reDefensive', { opponent, situation: sit, rate: pct(held, withSuccess.length), n: held, t: withSuccess.length })
      : t('reOffensive', { opponent, situation: sit, rate: pct(ok, withSuccess.length), n: ok, t: withSuccess.length }),
    keyMetric: withSuccess.length ? { metric: t('reMetric'), value: `${ok}/${withSuccess.length}`, rate: pct(ok, withSuccess.length), lift: '1.00x', sample: withSuccess.length } : undefined,
    tacticalBreakdown: [
      t('reBoth', { ok, t: withSuccess.length, okr: pct(ok, withSuccess.length), held, heldr: pct(held, withSuccess.length) }),
      t('reExplosive', { n: exp, t: withExp.length, rate: pct(exp, withExp.length) }),
      t('reTurnovers', { n: to, t: withTo.length }),
      avg !== null ? t('reYards', { avg, n: yds.length }) : t('reYardsNone'),
      ...byCov.map((c) => t('reVsCov', { cov: c.value, ok: c.ok, n: c.n, rate: pct(c.ok, c.n) })),
      `${t('reNote')}${withSuccess.length < 10 ? t('smallSample') : ''}`
    ],
    supportingSnapIds: ids(withSuccess),
    suggestedQuestions: [t('q_runpass'), t('q_cov'), t('q_vuln')],
    mascotMood: 'talking'
  };
}

export function answerConcepts(t: Translate, opponent: string, snaps: SnapMaster[], situation: string): CopilotResponse {
  const pass = snaps.filter((s) => s.playType === 'PASS');
  const run = snaps.filter((s) => s.playType === 'RUN');
  const pc = top(pass.map((s) => String(s.passConcept)), 3);
  const rf = top(run.map((s) => String(s.runFamily)), 3);
  const pr = top(pass.map((s) => String(s.protection)), 2);
  if (pc.length === 0 && rf.length === 0) return none(t, 'what_concepts', opponent, situation);
  const succ = (xs: SnapMaster[]) => {
    const k = xs.filter((s) => typeof s.success === 'boolean');
    return k.length >= 3 ? t('coSucc', { ok: k.filter((s) => s.success === true).length, n: k.length }) : '';
  };
  const lead = pc[0] ?? rf[0];
  return {
    answerText: t('coAnswer', { opponent, situation: inSit(t, situation), value: lead.value, count: lead.count }),
    keyMetric: { metric: pc[0] ? t('coMetricPass') : t('coMetricRun'), value: lead.value, rate: pct(lead.count, pc[0] ? pass.length : run.length), lift: '1.00x', sample: pc[0] ? pass.length : run.length },
    tacticalBreakdown: [
      ...pc.map((c) => t('coPass', { v: c.value, c: c.count, t: pass.length, succ: succ(pass.filter((s) => s.passConcept === c.value)) })),
      ...rf.map((c) => t('coRun', { v: c.value, c: c.count, t: run.length, succ: succ(run.filter((s) => s.runFamily === c.value)) })),
      ...pr.map((c) => t('coProt', { v: c.value, c: c.count, t: pass.length })),
      `${t('coNote')}${snaps.length < 10 ? t('smallSample') : ''}`
    ],
    supportingSnapIds: ids(pc[0] ? pass.filter((s) => s.passConcept === pc[0].value) : run),
    suggestedQuestions: [t('q_runpass'), t('q_results'), t('q_cov')],
    mascotMood: 'talking'
  };
}
