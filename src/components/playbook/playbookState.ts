import type { FormationTemplate, PlayDiagram, PlayInstall } from '../../../server/playbooks/playDiagram';

export function filterPlayDiagrams(
  diagrams: readonly PlayDiagram[],
  query: string,
  unit: PlayDiagram['unit'],
  includeArchived = false
): PlayDiagram[] {
  const needle = query.trim().toLocaleLowerCase();
  return diagrams.filter((diagram) => {
    if (diagram.unit !== unit || (!includeArchived && diagram.status === 'ARCHIVED')) return false;
    if (!needle) return true;
    const haystack = [
      diagram.name, diagram.notes, ...diagram.tags,
      diagram.own.formationName || '', diagram.opponent.formationName || ''
    ].join(' ').toLocaleLowerCase();
    return haystack.includes(needle);
  });
}

export function addPlayToInstall(
  install: PlayInstall,
  diagram: PlayDiagram,
  sectionId: string,
  createId: () => string
): PlayInstall | null {
  if (diagram.teamId !== install.teamId || diagram.status !== 'READY' ||
      !install.sections.some((section) => section.sectionId === sectionId) ||
      install.items.some((item) => item.diagramId === diagram.diagramId)) return null;
  return {
    ...install,
    items: [...install.items, {
      itemId: createId(),
      diagramId: diagram.diagramId,
      diagramRevision: diagram.revision,
      sectionId,
      position: install.items.filter((item) => item.sectionId === sectionId).length
    }]
  };
}

export function moveInstallItem(
  install: PlayInstall,
  itemId: string,
  destinationIndex: number,
  sectionId: string
): PlayInstall | null {
  const item = install.items.find((candidate) => candidate.itemId === itemId);
  if (!item || !install.sections.some((section) => section.sectionId === sectionId) ||
      !Number.isInteger(destinationIndex) || destinationIndex < 0) return null;
  const ordered = install.items.filter((candidate) => candidate.sectionId === sectionId && candidate.itemId !== itemId);
  if (destinationIndex > ordered.length) return null;
  const moved = { ...item, sectionId };
  ordered.splice(destinationIndex, 0, moved);
  const otherSections = install.items.filter((candidate) =>
    candidate.sectionId !== sectionId && candidate.itemId !== itemId
  );
  const items = [
    ...otherSections,
    ...ordered.map((candidate, position) => ({ ...candidate, position }))
  ];
  return { ...install, items };
}

export function createDraftInstall(teamId: string, installId: string): PlayInstall {
  return {
    installId,
    teamId,
    name: '',
    description: '',
    sections: [{ sectionId: 'openers', name: 'Openers' }],
    items: [],
    status: 'DRAFT',
    revision: 0
  };
}

export function duplicateInstall(install: PlayInstall, createId: () => string): PlayInstall {
  const sectionMap = new Map(install.sections.map((section) => [section.sectionId, createId()]));
  return {
    ...install,
    installId: createId(),
    name: install.name ? `${install.name} copy` : '',
    sections: install.sections.map((section) => ({
      ...section,
      sectionId: sectionMap.get(section.sectionId)!
    })),
    items: install.items.map((item) => ({
      ...item,
      itemId: createId(),
      sectionId: sectionMap.get(item.sectionId)!
    })),
    status: 'DRAFT',
    revision: 0,
    createdAt: undefined,
    updatedAt: undefined,
    authorId: undefined
  };
}

export function copyTemplateSide(template: FormationTemplate, createId: () => string) {
  return {
    ...template.side,
    players: template.side.players.map((player) => ({
      ...player,
      playerId: createId(),
      x: player.x === null ? null : template.orientation === 'MIRRORED' ? 1 - player.x : player.x
    })),
    classificationEvidence: {
      ...template.side.classificationEvidence,
      source: 'COACH_AUTHORED' as const,
      status: 'COACH_REVIEWED' as const,
      note: `Modelo revisado: ${template.name}`
    }
  };
}
