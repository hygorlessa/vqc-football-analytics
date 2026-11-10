/**
 * Glossary for the deterministic Coach Copilot, built at load time from the VQC pro coaching curriculum (server/prompts/nflProCoachingCurriculum.ts),
 * so "o que é Tite?" or "explique MOD" is answered from the project's own library. Pure; no model. Definitions are the curriculum's own wording.
 * It only explains terms; any "in your data" line comes from audited snaps counted by the engine.
 */
import { VQC_PRO_COACHING_CURRICULUM } from '../prompts/nflProCoachingCurriculum';
import type { SnapMaster } from '../types/football';
import { editDistance, normalizeText } from './copilotLanguage';
import { GLOSSARY_TRANSLATIONS } from '../../shared/copilotGlossaryI18n';
import type { VqcLocale } from '../../shared/i18n';

export interface GlossaryEntry {
  term: string;
  aliases: string[]; // normalized: lower-case, accents removed, non-alphanumerics as single spaces
  definition: string;
}

const NOT_FOOTBALL_TERMS = new Set(['invariant', 'zero tolerance invariant', 'post snap truth', 'pre snap key', 'tactical win loss', 'game plan exploitation', 'offense identification', 'defense identification', 'direction of play', 'line of scrimimage', 'line of scrimmage', 'offensive left', 'offensive right', 'at the snap', 'run play', 'pass play', 'backfield']);

const squash = (s: string) => normalizeText(s).replace(/[^a-z0-9]+/g, ' ').trim();

function upperRatio(s: string): number {
  const letters = s.replace(/[^A-Za-z]/g, '');
  return letters.length === 0 ? 0 : letters.replace(/[^A-Z]/g, '').length / letters.length;
}

export function buildGlossary(source: string): GlossaryEntry[] {
  const out = new Map<string, GlossaryEntry>();
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^\s*[-*]\s+([^:]{2,70}?):\s+(.{20,600})$/);
    if (!m) continue;
    const [, rawTerm, firstDef] = m;
    // A definition can continue on deeper-indented bullets that are not TERM: entries themselves (e.g. the two PALMS reads).
    const indent = (line.match(/^\s*/) ?? [''])[0].length;
    let rawDef = firstDef;
    for (let j = i + 1; j < lines.length && j <= i + 4; j++) {
      const next = lines[j].match(/^(\s*)[-*]\s+(.+)$/);
      if (!next || next[1].length <= indent) break;
      const asEntry = next[2].match(/^([^:]{2,70}?):\s+/);
      if (asEntry && upperRatio(asEntry[1].replace(/\([^)]*\)/g, ' ')) >= 0.6) break;
      rawDef = (rawDef + ' ' + next[2]).slice(0, 700);
    }
    const headOnly = rawTerm.replace(/\([^)]*\)/g, ' ');
    if (upperRatio(headOnly) < 0.6 || headOnly.replace(/[^A-Za-z]/g, '').length < 2) continue; // only the TERM: definition entries
    if (NOT_FOOTBALL_TERMS.has(squash(headOnly))) continue; // method/instruction lines of the agent prompts, not football concepts
    const aliases = new Set<string>();
    const add = (s: string) => { const q = squash(s); if (q.length >= 3) aliases.add(q); };
    const paren = rawTerm.match(/\(([^)]*)\)/);
    const head = rawTerm.replace(/\([^)]*\)/g, ' ');
    for (const part of head.split('/')) {
      add(part);
      add(part.replace(/\b(front|defender)\b/gi, ' '));
    }
    if (paren && /^[A-Za-z ]+$/.test(paren[1]) && paren[1].trim().split(/\s+/).length >= 2) add(paren[1]);
    const key = squash(head);
    if (!aliases.size || out.has(key)) continue;
    out.set(key, { term: head.replace(/\s+/g, ' ').trim(), aliases: [...aliases], definition: rawDef.trim() });
  }
  return [...out.values()];
}

export const GLOSSARY: GlossaryEntry[] = buildGlossary(VQC_PRO_COACHING_CURRICULUM);

const EXPLAINER = /\b(o que (e|sao|significa|quer dizer)|significa|significado|defin\w*|expli[cq]\w*|conceito de|como funciona\w*|me (fale|conte) sobre|what (is|are|does|do)|what s|meaning of|tell me about|how does .{1,40} work|que (es|son|significa|quiere decir)|significado de|cuentame sobre|como funciona\w*)\b/;

export function isExplainerQuestion(normQ: string): boolean {
  return EXPLAINER.test(normQ);
}

/** Entries named in the question (whole-phrase match, longest first; a single-word alias also matches within one typo for 6+ letters). */
export function findGlossaryEntries(normQ: string, glossary: GlossaryEntry[] = GLOSSARY): GlossaryEntry[] {
  const q = squash(normQ);
  const padded = ` ${q} `;
  const tokens = q.split(' ').filter(Boolean);
  const hits: Array<{ entry: GlossaryEntry; len: number }> = [];
  for (const entry of glossary) {
    let best = 0;
    for (const alias of entry.aliases) {
      const single = !alias.includes(' ');
      if (padded.includes(` ${alias} `)) best = Math.max(best, alias.length);
      else if (single && alias.length >= 6 && tokens.some((t) => t.length >= 5 && Math.abs(t.length - alias.length) <= 1 && editDistance(t, alias) <= 1)) best = Math.max(best, alias.length - 1);
    }
    if (best > 0) hits.push({ entry, len: best });
  }
  hits.sort((a, b) => b.len - a.len);
  // drop an entry whose every matched alias sits inside a longer matched phrase of another entry
  const kept: GlossaryEntry[] = [];
  for (const h of hits) {
    const coveredByLonger = kept.some((k) => k.aliases.some((ka) => h.entry.aliases.every((ha) => ka.includes(ha) && ka !== ha)));
    if (!coveredByLonger) kept.push(h.entry);
  }
  return kept.slice(0, 3);
}

const FIELDS: Array<keyof SnapMaster> = ['coverage', 'coverageFamily', 'front', 'shellPre', 'formation', 'formationFamily', 'pressureType', 'passConcept', 'runFamily', 'protection', 'defensivePersonnel', 'rotation'];

/** How many validated snaps carry the term in their own labels (whole-word), or null when the term is not a label we store. */
export function countTermInSnaps(entry: GlossaryEntry, snaps: SnapMaster[]): { count: number; total: number } | null {
  const key = entry.aliases[0];
  const shell = key === 'mofc' ? '1-HIGH' : key === 'mofo' ? '2-HIGH' : null;
  const matchers = entry.aliases.filter((a) => a.length >= 3 && !/^\d/.test(a));
  const labelled = (s: SnapMaster) => ` ${FIELDS.map((f) => squash(String(s[f] ?? ''))).join(' | ')} `;
  const hasLabelUse = shell !== null || snaps.some((s) => matchers.some((a) => labelled(s).includes(` ${a} `)));
  if (!hasLabelUse) return null;
  const count = snaps.filter((s) => (shell !== null ? s.shellPre === shell : matchers.some((a) => labelled(s).includes(` ${a} `)))).length;
  return { count, total: snaps.length };
}

/** The explanation in the requested language; English is the curriculum text, pt-BR and es-MX come from shared/copilotGlossaryI18n.ts. */
export function localizedDefinition(entry: GlossaryEntry, locale: VqcLocale): string {
  const tr = GLOSSARY_TRANSLATIONS[entry.aliases[0]];
  if (!tr || locale === 'en-US') return entry.definition;
  return locale === 'pt-BR' ? tr.pt : tr.es;
}
