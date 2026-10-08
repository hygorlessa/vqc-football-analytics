/** Offline VQC film-label agreement benchmark, NEVER benchmarks accuracy without real gold data. */
import fs from 'node:fs';
function opt(n: string) { const i=process.argv.indexOf('--'+n); return i<0 ? '' : (process.argv[i+1] || ''); }
function read(file: string): Map<string, Record<string, any>> {
  const entries=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map((line)=>JSON.parse(line));
  const map=new Map<string,Record<string,any>>();
  for (const e of entries) {
    if (typeof e.snapId !== 'string' || !e.snapId) throw new Error('Missing snapId');
    if (map.has(e.snapId)) throw new Error('Duplicate snapId '+e.snapId);
    map.set(e.snapId,e);
  } return map;
}
export function evaluate(gold: Map<string,any>,pred: Map<string,any>,fields: string[]) {
  const results: Record<string, unknown>={};
  for (const field of fields) {
    let eligible=0,predicted=0,correct=0,wrong=0;
    const errors: Record<string,number> = {};
    for (const [id,truth] of gold) {
      const expected=truth[field];
      if (expected==null || expected==='UNKNOWN') continue;
      eligible++;
      const value=pred.get(id)?.[field];
      if (value==null || value==='UNKNOWN') continue;
      predicted++;
      if (String(value).toUpperCase()===String(expected).toUpperCase()) correct++;
      else { wrong++; const key=`${String(expected)} => ${String(value)}`; errors[key]=(errors[key]||0)+1; }
    }
    results[field]={ eligible,predicted,correct,wrong,abstained:eligible-predicted,
      coverage: eligible ? predicted/eligible : null, accuracyOnPredictions: predicted ? correct/predicted : null,
      correctOverGold:eligible ? correct/eligible : null, confusions:errors };
  }return results;
}
function main() {
  const goldPath=opt('gold'),baselinePath=opt('baseline'),candidatePath=opt('candidate');
  if (!goldPath||!baselinePath||!candidatePath) throw new Error('Required: --gold GOLD.jsonl --baseline BEFORE.jsonl --candidate AFTER.jsonl');
  const gold=read(goldPath),base=read(baselinePath),candidate=read(candidatePath);
  const fields=(opt('fields') || 'formationFamily,coverage,runFamily,playType').split(',').map((s)=>s.trim());
  const report={ goldN:gold.size, baselineN:base.size,candidateN:candidate.size, fields,
    baseline:evaluate(gold,base,fields),candidate:evaluate(gold,candidate,fields),
    caveat:'Scores only measure supplied human-labeled film cases; synthetic fixtures are pipeline tests, not accuracy proof.' };
  if(opt('out')) fs.writeFileSync(opt('out'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
}
if (process.argv[1]?.includes('evaluate-curriculum-benchmark')) {
  try { main(); } catch(e) { console.error(e); process.exitCode=1; }
}
