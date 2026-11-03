import type { PlayDiagram, PlayPlayer } from '../../../server/playbooks/playDiagram';

export interface LegacyPlayDesign {
  id: string;
  name: string;
  formation?: string;
  positions?: Record<string, { x: number; y: number }>;
  routes?: Record<string, { x: number; y: number }>;
  notes?: string;
  playType?: string;
}

export interface LegacyParseResult {
  designs: LegacyPlayDesign[];
  error: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function parseLegacyDesigns(raw: string): LegacyParseResult {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { designs: [], error: 'O arquivo legado não contém uma lista de jogadas.' };
    const designs = parsed.filter((value): value is LegacyPlayDesign =>
      isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
    );
    return { designs, error: null };
  } catch {
    return { designs: [], error: 'Não foi possível ler o arquivo de jogadas antigas.' };
  }
}

export function fingerprintLegacySource(raw: string): string {
  let hash = 2166136261;
  for (let index = 0; index < raw.length; index++) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function convertLegacyDesign(source: LegacyPlayDesign, teamId: string): PlayDiagram {
  const players: PlayPlayer[] = [];
  let invalidPositionCount = 0;
  const entries = Object.entries(source.positions || {});
  for (const [index, [label, point]] of entries.entries()) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
        point.x < 35 || point.x > 685 || point.y < 30 || point.y > 350) {
      invalidPositionCount++;
      continue;
    }
    players.push({
      playerId: `legacy-${fingerprintLegacySource(source.id + label)}-${index}`,
      label: label.slice(0, 40),
      position: label.slice(0, 32),
      x: (point.x - 35) / 650,
      y: (point.y - 30) / 320
    });
  }
  const notes = [typeof source.notes === 'string' ? source.notes : '']
    .concat(invalidPositionCount ? [`Posições sem coordenadas válidas omitidas: ${invalidPositionCount}.`] : [])
    .concat(Object.keys(source.routes || {}).length ? ['Rotas antigas não foram copiadas porque não têm trajetória completa revisável.'] : [])
    .filter(Boolean).join(' ');
  const side = {
    players,
    formationName: typeof source.formation === 'string' ? source.formation.slice(0, 128) : null,
    receiverDistribution: null,
    classificationEvidence: {
      source: 'COACH_AUTHORED' as const,
      status: 'UNKNOWN' as const,
      note: 'Importada de jogada local antiga; alinhamento pendente de revisão.'
    }
  };
  return {
    diagramId: '',
    teamId,
    unit: source.playType?.toUpperCase().includes('PUNT') ? 'SPECIAL_TEAMS' : 'OFFENSE',
    name: source.name.slice(0, 128),
    tags: [],
    notes: notes.slice(0, 4000),
    own: side,
    opponent: {
      players: [],
      formationName: null,
      receiverDistribution: null,
      classificationEvidence: { source: 'COACH_AUTHORED', status: 'UNKNOWN' }
    },
    routes: [],
    status: 'DRAFT',
    revision: 0
  };
}
