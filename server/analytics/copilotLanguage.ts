/**
 * Pure language helpers for the deterministic Coach Copilot: typo-tolerant topic detection, follow-up detection and film-room
 * (game) scope parsing. No I/O, no model. Everything here only decides WHICH verified records the engine reads; it never invents data.
 */
import type { GameRecord } from '../types/football';
import type { VqcLocale } from '../../shared/i18n';

export type CopilotTopic = 'DOWN_DISTANCE' | 'COVERAGE' | 'PRESSURE' | 'FORMATION' | 'VULNERABILITY' | 'RUN_PASS' | 'PERSONNEL' | 'RESULTS' | 'CONCEPTS' | 'COMPARE';
/** Data topics that are explicit enough to take precedence over the older ones when named. */
export const DATA_TOPICS: ReadonlyArray<CopilotTopic> = ['RUN_PASS', 'PERSONNEL', 'RESULTS', 'CONCEPTS'];

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ª/g, 'a')
    .replace(/º/g, 'o')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

const LEXICON: Record<Exclude<CopilotTopic, 'COMPARE'>, string[]> = {
  DOWN_DISTANCE: ['descida', 'descidas', 'terceira', 'segunda', 'primeira', 'quarta', 'cuarta', 'tercer', 'tercera', 'distancia', 'longa', 'curta', 'larga', 'corta', 'largo', 'corto', 'down', 'downs', 'third', 'situacional', 'oportunidad', 'oportunidades'],
  COVERAGE: ['cobertura', 'coberturas', 'coverage', 'coverages', 'cover', 'safety', 'safeties', 'shell', 'secundaria', 'secondary', 'palms', 'quarters'],
  PRESSURE: ['pressao', 'presion', 'presiones', 'pressure', 'blitz', 'blitzes', 'rush', 'frente', 'front', 'tite', 'mint'],
  FORMATION: ['trips', 'formacao', 'formacoes', 'formacion', 'formaciones', 'formation', 'formations', 'empty', 'bunch'],
  RUN_PASS: ['corrida', 'corridas', 'correm', 'correr', 'passam', 'passar', 'corren', 'pasan', 'pasar', 'carrera', 'carreras', 'balanceamento', 'terrestre'],
  PERSONNEL: ['personnel', 'personal'],
  RESULTS: ['explosiva', 'explosivas', 'explosivo', 'explosive', 'explosives', 'turnover', 'turnovers', 'sucesso', 'success', 'successful', 'exito', 'exitos', 'jardas', 'yards', 'yardas', 'eficiencia', 'eficiente', 'efficiency', 'efficient'],
  CONCEPTS: ['conceito', 'conceitos', 'concepto', 'conceptos', 'concept', 'concepts', 'protecao', 'protecoes', 'proteccion', 'protecciones', 'protection', 'protections'],
  VULNERABILITY: ['vulnerabilidade', 'vulnerabilidades', 'vulnerabilidad', 'vulnerability', 'vulnerabilities', 'atacar', 'fraqueza', 'fraquezas', 'fragilidade', 'fraco', 'fraca', 'fracos', 'debilidad', 'debilidades', 'debil', 'weakness', 'weaknesses', 'weak', 'attack', 'exploit', 'explotar', 'plano', 'plan', 'explorar', 'alvo', 'alvos', 'objetivo', 'objetivos', 'target', 'targets']
};
const COMPARE_WORDS = ['comparar', 'compare', 'compara', 'comparativo', 'comparacao', 'comparacion', 'comparison', 'evolucao', 'evolucion', 'evolution', 'evoluiu', 'mudou', 'mudaram', 'cambio', 'cambios', 'cambiaron', 'changed', 'diferenca', 'diferencas', 'diferencia', 'diferencias', 'difference', 'differences'];

/** A token matches a keyword exactly, by a long prefix ("vulnerab", "formac") or, for words of 6+ letters (and blitz), within a small typo distance. */
function tokenMatches(token: string, word: string): boolean {
  if (token === word) return true;
  if (token.length >= 6 && word.startsWith(token) && word.length - token.length <= 9) return true;
  const fuzzable = word.length >= 6 || word === 'blitz';
  if (!fuzzable || token.length < 5) return false;
  const limit = word.length >= 9 ? 2 : 1;
  return Math.abs(token.length - word.length) <= limit && editDistance(token, word) <= limit;
}

export function tokenize(normalized: string): string[] {
  return normalized.split(/[^a-z0-9]+/).filter(Boolean);
}

/** Topics found in the question, in a fixed priority order (down/distance, coverage, pressure, formation, vulnerability). */
export function detectTopics(normQ: string): CopilotTopic[] {
  const tokens = tokenize(normQ);
  const found = new Set<CopilotTopic>();
  const hit = (topic: Exclude<CopilotTopic, 'COMPARE'>) => tokens.some((t) => LEXICON[topic].some((w) => tokenMatches(t, w)));
  if (/\b([1-4])\.?(a|st|nd|rd|th|er|ra|ro|do|to)\b/.test(normQ) || /\b(first|second|third|fourth|primer|segundo|tercer|cuarto) down\b/.test(normQ) || hit('DOWN_DISTANCE')) found.add('DOWN_DISTANCE');
  if (hit('COVERAGE')) found.add('COVERAGE');
  if (hit('PRESSURE') || /(?:^|[^\d])(3-4|4-3)(?:[^\d]|$)/.test(normQ) || normQ.includes('linha defensiva') || /\b(defensive line|linea defensiva)\b/.test(normQ)) found.add('PRESSURE');
  if (hit('RUN_PASS') || /\b(run pass|run or pass|pass or run|runs? vs pass|pass vs runs?|run\/pass|pass\/run|passing vs running|do they (run|pass)|run more|pass more|passa ou corre|passe ou corrida|corre ou passa|pasan o corren|corren o pasan|pase o carrera|carrera o pase)\b/.test(normQ)) found.add('RUN_PASS');
  if (hit('PERSONNEL') || /\b(10|11|12|13|20|21|22)p\b/.test(normQ)) found.add('PERSONNEL');
  if (hit('RESULTS')) found.add('RESULTS');
  if (hit('CONCEPTS')) found.add('CONCEPTS');
  if (hit('FORMATION') || /\b(3x1|1x3|2x2)\b/.test(normQ)) found.add('FORMATION');
  if (hit('VULNERABILITY') || normQ.includes('game plan')) found.add('VULNERABILITY');
  if (tokens.some((t) => COMPARE_WORDS.some((w) => tokenMatches(t, w))) || /\b(jogo a jogo|por jogo|entre os jogos|game by game|between (the )?games|juego por juego|entre los juegos)\b/.test(normQ)) found.add('COMPARE');
  // A question about run or pass CONCEPTS is a concepts question, not the run/pass split.
  if (found.has('CONCEPTS')) found.delete('RUN_PASS');
  const order: CopilotTopic[] = ['DOWN_DISTANCE', 'COVERAGE', 'PRESSURE', 'FORMATION', 'VULNERABILITY', 'RUN_PASS', 'PERSONNEL', 'RESULTS', 'CONCEPTS', 'COMPARE'];
  return order.filter((t) => found.has(t));
}

export interface DownDistance { down: 1 | 2 | 3 | 4 | null; distance: 'SHORT' | 'MEDIUM' | 'LONG' | null }

/** Which down and distance the question asks about. No number and no distance word means the classic third-down question. */
export function parseDownDistance(normQ: string, locale: VqcLocale = 'pt-BR'): { down: 1 | 2 | 3 | 4 | null; distance: 'SHORT' | 'MEDIUM' | 'LONG' | null; label: string; title: string } {
  const downMap: Array<[RegExp, 1 | 2 | 3 | 4]> = [
    [/\b(1a|1st|primeira|1\.?er|primer|first)\b/, 1],
    [/\b(2a|2nd|segunda|2\.?do|segundo|second)\b/, 2],
    [/\b(3a|3rd|terceira|3\.?er|tercer|tercera|third)\b/, 3],
    [/\b(4a|4th|quarta|cuarta|4\.?to|cuarto|fourth)\b/, 4]
  ];
  let down: 1 | 2 | 3 | 4 | null = downMap.find(([re]) => re.test(normQ))?.[1] ?? null;
  const distance = /\b(curta|curtas|short|corta|cortas|corto|cortos)\b/.test(normQ) ? 'SHORT'
    : /\b(media|medias|medio|medios|medium|mediana|mediano)\b/.test(normQ) ? 'MEDIUM'
    : /\b(longa|longas|longo|long|larga|largas|largo|largos)\b/.test(normQ) ? 'LONG' : null;
  if (down === null && distance === null) down = 3;
  const label = downLabel(down, distance, locale);
  const title = locale === 'pt-BR' ? label.replace(/\b\w/g, (c) => c.toUpperCase()) : label.charAt(0).toUpperCase() + label.slice(1);
  return { down, distance, label, title };
}

const ORD_EN = ['', '1st', '2nd', '3rd', '4th'];
const ORD_ES = ['', '1er', '2do', '3er', '4to'];

/** "3ª descida longa" / "3rd and long" / "3er down largo", or the plural form when no down was named. */
export function downLabel(down: 1 | 2 | 3 | 4 | null, distance: 'SHORT' | 'MEDIUM' | 'LONG' | null, locale: VqcLocale): string {
  if (locale === 'en-US') {
    const d = distance === 'SHORT' ? 'short' : distance === 'MEDIUM' ? 'medium' : distance === 'LONG' ? 'long' : '';
    return down ? (d ? `${ORD_EN[down]} and ${d}` : `${ORD_EN[down]} down`) : (d ? `${d}-distance downs` : 'downs');
  }
  if (locale === 'es-MX') {
    const m = distance === 'SHORT' ? 'corto' : distance === 'MEDIUM' ? 'medio' : distance === 'LONG' ? 'largo' : '';
    return down ? `${ORD_ES[down]} down${m ? ' ' + m : ''}` : (m ? `downs ${m}s` : 'downs');
  }
  const dWord = distance === 'SHORT' ? 'curta' : distance === 'MEDIUM' ? 'média' : distance === 'LONG' ? 'longa' : '';
  const plural = down === null && dWord ? dWord + 's' : dWord;
  const base = down ? `${down}ª descida` : 'descidas';
  return plural ? `${base} ${plural}` : base;
}

/** A short question that leans on the previous one ("e em 2ª descida?", "e contra Trips?", "também no jogo anterior"). */
export function isFollowUp(normQ: string): boolean {
  const tokens = tokenize(normQ);
  return tokens.length > 0 && tokens.length <= 7 && (tokens[0] === 'e' || tokens[0] === 'and' || tokens[0] === 'y' || tokens[0] === 'tambem' || tokens.includes('tambem') || tokens.includes('tambien') || tokens.includes('also') || tokens.includes('ainda') || tokens[0] === 'mas' || tokens[0] === 'but' || tokens[0] === 'pero');
}

/** The question talks about which film rooms to read (so a follow-up may keep the previous topic and only change the scope). */
export function hasScopeWording(normQ: string): boolean {
  return /\b(jogos?|film rooms?|partidas?|games?|juegos?|partidos?|matches|ultim[oa]s?|primeiro|primer|todos|todas|anterior|recente|reciente|last|latest|first|previous|all)\b|\b\d{1,2}\/\d{1,2}\b/.test(normQ);
}

/** Opponent named in the question, matched on whole normalized names; null if none or ambiguous. */
export function inferOpponent(normQ: string, knownOpponents: string[]): string | null {
  const hits = knownOpponents.filter((o) => {
    const n = normalizeText(o);
    return n.length >= 3 && (` ${normQ} `).includes(` ${n} `);
  });
  return hits.length === 1 ? hits[0] : null;
}

export interface GameScope {
  /** null = every game of the opponent. */
  gameIds: string[] | null;
  /** Human reason shown to the coach, e.g. "último jogo". */
  reason: string;
}

const NUMBER_WORDS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, one: 1, two: 2, three: 3, four: 4, five: 5, un: 1, uno: 1, cuatro: 4 };

const SCOPE_TEXT: Record<VqcLocale, { all: string; selected: string; lastN: (n: number) => string; latest: string; first: string; date: (d: string) => string; noDate: string }> = {
  'pt-BR': { all: 'todos os film rooms', selected: 'film rooms selecionados', lastN: (n) => `últimos ${n} jogo(s)`, latest: 'jogo mais recente', first: 'primeiro jogo', date: (d) => `jogo de ${d}`, noDate: 'sem data' },
  'en-US': { all: 'all film rooms', selected: 'selected film rooms', lastN: (n) => `last ${n} game(s)`, latest: 'most recent game', first: 'first game', date: (d) => `game of ${d}`, noDate: 'no date' },
  'es-MX': { all: 'todos los film rooms', selected: 'film rooms seleccionados', lastN: (n) => `últimos ${n} juego(s)`, latest: 'juego más reciente', first: 'primer juego', date: (d) => `juego del ${d}`, noDate: 'sin fecha' }
};

function gameTime(game: GameRecord): number {
  const t = Date.parse(game.date);
  return Number.isFinite(t) ? t : -Infinity;
}

export function gameLabel(game: GameRecord, locale: VqcLocale = 'pt-BR'): string {
  return `${game.date || SCOPE_TEXT[locale].noDate} vs ${game.opponent}`;
}

/** Newest first; games without a parseable date go last. */
export function sortGamesNewestFirst(games: GameRecord[]): GameRecord[] {
  return [...games].sort((a, b) => gameTime(b) - gameTime(a));
}

function matchesDate(game: GameRecord, day: number, month: number, year?: number): boolean {
  const d = new Date(Date.parse(game.date));
  if (!Number.isFinite(d.getTime())) return false;
  const y = year === undefined ? undefined : year < 100 ? 2000 + year : year;
  return d.getUTCDate() === day && d.getUTCMonth() + 1 === month && (y === undefined || d.getUTCFullYear() === y);
}

/**
 * Which film rooms (games) of the opponent the question refers to. An explicit selection from the UI wins; otherwise the wording
 * ("último jogo", "últimos 2 jogos", "primeiro jogo", "jogo de 12/10", "todos os jogos"); default is every game of the opponent.
 */
export function parseGameScope(normQ: string, opponentGames: GameRecord[], explicitIds?: string[], locale: VqcLocale = 'pt-BR'): GameScope {
  const S = SCOPE_TEXT[locale];
  const known = new Set(opponentGames.map((g) => g.gameId));
  if (explicitIds && explicitIds.length > 0) {
    const ids = explicitIds.filter((id) => known.has(id));
    if (ids.length > 0) return { gameIds: ids, reason: ids.length === opponentGames.length ? S.all : S.selected };
  }
  const sorted = sortGamesNewestFirst(opponentGames);
  if (/\b(todos os (jogos|film rooms?|filmes|videos|games)|todas as partidas|em todos|all (the )?(games|film rooms?|matches)|every game|todos los (juegos|film rooms?|partidos|videos)|en todos)\b/.test(normQ)) return { gameIds: null, reason: S.all };
  const lastN = normQ.match(/\bultimos? (\d+|um|uma|dois|duas|tres|quatro|cinco|un|uno|cuatro) (jogos?|film rooms?|partidas?|games?|juegos?|partidos?)\b/) ?? normQ.match(/\blast (\d+|one|two|three|four|five) (games?|film rooms?|matches)\b/);
  if (lastN) {
    const n = Number(lastN[1]) || NUMBER_WORDS[lastN[1]] || 1;
    const take = sorted.slice(0, Math.max(1, Math.min(n, sorted.length)));
    if (take.length > 0) return { gameIds: take.map((g) => g.gameId), reason: S.lastN(take.length) };
  }
  if ((/\b(ultimo|ultima|mais recente|recente)\b.*\b(jogo|film room|partida|game)\b|\b(jogo|film room|partida|game)\b.*\b(mais recente|anterior)\b/.test(normQ) || /\b(last|latest|most recent|previous) (game|film room|match)\b|\b(game|film room|match) (before|prior)\b/.test(normQ) || /\b(ultimo|ultima|mas reciente|reciente) (juego|film room|partido)\b|\b(juego|film room|partido) (mas reciente|anterior)\b/.test(normQ)) && sorted[0]) {
    return { gameIds: [sorted[0].gameId], reason: S.latest };
  }
  if (/\b(primeiro (jogo|film room|partida|game)|first (game|film room|match)|primer (juego|film room|partido))\b/.test(normQ) && sorted.length > 0) {
    return { gameIds: [sorted[sorted.length - 1].gameId], reason: S.first };
  }
  const date = normQ.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (date) {
    const matched = opponentGames.filter((g) => matchesDate(g, Number(date[1]), Number(date[2]), date[3] ? Number(date[3]) : undefined));
    if (matched.length > 0) return { gameIds: matched.map((g) => g.gameId), reason: S.date(date[0]) };
  }
  return { gameIds: null, reason: S.all };
}
