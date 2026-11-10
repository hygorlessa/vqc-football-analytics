/**
 * Pure language helpers for the deterministic Coach Copilot: typo-tolerant topic detection, follow-up detection and film-room
 * (game) scope parsing. No I/O, no model. Everything here only decides WHICH verified records the engine reads; it never invents data.
 */
import type { GameRecord } from '../types/football';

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
  DOWN_DISTANCE: ['descida', 'descidas', 'terceira', 'segunda', 'primeira', 'quarta', 'distancia', 'longa', 'curta', 'down', 'downs', 'third', 'situacional'],
  COVERAGE: ['cobertura', 'coberturas', 'cover', 'safety', 'safeties', 'shell', 'secundaria', 'palms', 'quarters'],
  PRESSURE: ['pressao', 'blitz', 'blitzes', 'rush', 'frente', 'front', 'tite', 'mint'],
  FORMATION: ['trips', 'formacao', 'formacoes', 'empty', 'bunch'],
  RUN_PASS: ['corrida', 'corridas', 'correm', 'correr', 'passam', 'passar', 'balanceamento', 'terrestre'],
  PERSONNEL: ['personnel', 'personal'],
  RESULTS: ['explosiva', 'explosivas', 'explosivo', 'turnover', 'turnovers', 'sucesso', 'jardas', 'yards', 'eficiencia', 'eficiente'],
  CONCEPTS: ['conceito', 'conceitos', 'concept', 'concepts', 'protecao', 'protecoes'],
  VULNERABILITY: ['vulnerabilidade', 'vulnerabilidades', 'atacar', 'fraqueza', 'fraquezas', 'fragilidade', 'fraco', 'fraca', 'fracos', 'plano', 'explorar', 'alvo', 'alvos']
};
const COMPARE_WORDS = ['comparar', 'compare', 'compara', 'comparativo', 'comparacao', 'evolucao', 'evoluiu', 'mudou', 'mudaram', 'diferenca', 'diferencas'];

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
  if (/\b(3a|3rd|1a|1st|2a|2nd|4a|4th)\b/.test(normQ) || hit('DOWN_DISTANCE')) found.add('DOWN_DISTANCE');
  if (hit('COVERAGE')) found.add('COVERAGE');
  if (hit('PRESSURE') || /(?:^|[^\d])(3-4|4-3)(?:[^\d]|$)/.test(normQ) || normQ.includes('linha defensiva')) found.add('PRESSURE');
  if (hit('RUN_PASS') || /\b(run pass|passa ou corre|passe ou corrida|corre ou passa)\b/.test(normQ)) found.add('RUN_PASS');
  if (hit('PERSONNEL') || /\b(10|11|12|13|20|21|22)p\b/.test(normQ)) found.add('PERSONNEL');
  if (hit('RESULTS')) found.add('RESULTS');
  if (hit('CONCEPTS')) found.add('CONCEPTS');
  if (hit('FORMATION') || /\b(3x1|1x3|2x2)\b/.test(normQ)) found.add('FORMATION');
  if (hit('VULNERABILITY') || normQ.includes('game plan')) found.add('VULNERABILITY');
  if (tokens.some((t) => COMPARE_WORDS.some((w) => tokenMatches(t, w))) || /\b(jogo a jogo|por jogo|entre os jogos)\b/.test(normQ)) found.add('COMPARE');
  const order: CopilotTopic[] = ['DOWN_DISTANCE', 'COVERAGE', 'PRESSURE', 'FORMATION', 'VULNERABILITY', 'RUN_PASS', 'PERSONNEL', 'RESULTS', 'CONCEPTS', 'COMPARE'];
  return order.filter((t) => found.has(t));
}

export interface DownDistance { down: 1 | 2 | 3 | 4 | null; distance: 'SHORT' | 'MEDIUM' | 'LONG' | null }

/** Which down and distance the question asks about. No number and no distance word means the classic third-down question. */
export function parseDownDistance(normQ: string): { down: 1 | 2 | 3 | 4 | null; distance: 'SHORT' | 'MEDIUM' | 'LONG' | null; label: string; title: string } {
  const downMap: Array<[RegExp, 1 | 2 | 3 | 4]> = [[/\b(1a|1st|primeira)\b/, 1], [/\b(2a|2nd|segunda)\b/, 2], [/\b(3a|3rd|terceira)\b/, 3], [/\b(4a|4th|quarta)\b/, 4]];
  let down: 1 | 2 | 3 | 4 | null = downMap.find(([re]) => re.test(normQ))?.[1] ?? null;
  const distance = /\b(curta|curtas|short)\b/.test(normQ) ? 'SHORT' : /\b(media|medias|medio|medium)\b/.test(normQ) ? 'MEDIUM' : /\b(longa|longas|longo|long)\b/.test(normQ) ? 'LONG' : null;
  if (down === null && distance === null) down = 3;
  const dWord = distance === 'SHORT' ? 'curta' : distance === 'MEDIUM' ? 'média' : distance === 'LONG' ? 'longa' : '';
  const plural = down === null && dWord ? dWord + 's' : dWord;
  const base = down ? `${down}ª descida` : 'descidas';
  const label = plural ? `${base} ${plural}` : base;
  const title = label.replace(/\b\w/g, (c) => c.toUpperCase());
  return { down, distance, label, title };
}

/** A short question that leans on the previous one ("e em 2ª descida?", "e contra Trips?", "também no jogo anterior"). */
export function isFollowUp(normQ: string): boolean {
  const tokens = tokenize(normQ);
  return tokens.length > 0 && tokens.length <= 7 && (tokens[0] === 'e' || tokens[0] === 'tambem' || tokens.includes('tambem') || tokens.includes('ainda') || tokens[0] === 'mas');
}

/** The question talks about which film rooms to read (so a follow-up may keep the previous topic and only change the scope). */
export function hasScopeWording(normQ: string): boolean {
  return /\b(jogos?|film rooms?|partidas?|games?|ultim[oa]s?|primeiro|todos|todas|anterior|recente)\b|\b\d{1,2}\/\d{1,2}\b/.test(normQ);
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

const NUMBER_WORDS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5 };

function gameTime(game: GameRecord): number {
  const t = Date.parse(game.date);
  return Number.isFinite(t) ? t : -Infinity;
}

export function gameLabel(game: GameRecord): string {
  return `${game.date || 'sem data'} vs ${game.opponent}`;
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
export function parseGameScope(normQ: string, opponentGames: GameRecord[], explicitIds?: string[]): GameScope {
  const known = new Set(opponentGames.map((g) => g.gameId));
  if (explicitIds && explicitIds.length > 0) {
    const ids = explicitIds.filter((id) => known.has(id));
    if (ids.length > 0) return { gameIds: ids, reason: ids.length === opponentGames.length ? 'todos os film rooms' : 'film rooms selecionados' };
  }
  const sorted = sortGamesNewestFirst(opponentGames);
  if (/\b(todos os (jogos|film rooms?|filmes|videos|games)|todas as partidas|em todos)\b/.test(normQ)) return { gameIds: null, reason: 'todos os film rooms' };
  const lastN = normQ.match(/\bultimos? (\d+|um|uma|dois|duas|tres|quatro|cinco) (jogos?|film rooms?|partidas?|games?)\b/);
  if (lastN) {
    const n = Number(lastN[1]) || NUMBER_WORDS[lastN[1]] || 1;
    const take = sorted.slice(0, Math.max(1, Math.min(n, sorted.length)));
    if (take.length > 0) return { gameIds: take.map((g) => g.gameId), reason: `últimos ${take.length} jogo(s)` };
  }
  if (/\b(ultimo|ultima|mais recente|recente)\b.*\b(jogo|film room|partida|game)\b|\b(jogo|film room|partida|game)\b.*\b(mais recente|anterior)\b/.test(normQ) && sorted[0]) {
    return { gameIds: [sorted[0].gameId], reason: 'jogo mais recente' };
  }
  if (/\bprimeiro (jogo|film room|partida|game)\b/.test(normQ) && sorted.length > 0) {
    return { gameIds: [sorted[sorted.length - 1].gameId], reason: 'primeiro jogo' };
  }
  const date = normQ.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (date) {
    const matched = opponentGames.filter((g) => matchesDate(g, Number(date[1]), Number(date[2]), date[3] ? Number(date[3]) : undefined));
    if (matched.length > 0) return { gameIds: matched.map((g) => g.gameId), reason: `jogo de ${date[0]}` };
  }
  return { gameIds: null, reason: 'todos os film rooms' };
}
