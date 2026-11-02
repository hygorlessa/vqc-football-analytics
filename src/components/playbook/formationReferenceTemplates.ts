import type { PlaySide, PlayUnit } from '../../../server/playbooks/playDiagram';

export interface FormationReferenceTemplate {
  templateId: string;
  name: string;
  unit: PlayUnit;
  formationName: string;
  receiverDistribution: PlaySide['receiverDistribution'];
  side: PlaySide;
  source: string;
}

type FormationPlayer = { label: string; position: string; x: number; y: number };
const center = 0.5;
const y = (rawY: number) => 0.5 + (rawY - 226) / 460;
const x = (rawX: number) => rawX / 720;

function makeSide(templateId: string, formationName: string, receiverDistribution: PlaySide['receiverDistribution'], players: FormationPlayer[]): PlaySide {
  if (players.length !== 11) throw new Error(`Reference formation ${templateId} must contain eleven players`);
  return {
    players: players.map((player, index) => ({
      playerId: `${templateId}-${index + 1}`,
      ...player
    })),
    formationName,
    receiverDistribution,
    classificationEvidence: {
      source: 'VQC_REFERENCE',
      status: 'REVIEW_REQUIRED',
      note: 'Alinhamento estrutural sugerido a partir das referências do VQC. Ajuste e revise com a comissão técnica antes de usar.'
    }
  };
}

function offense(templateId: string, name: string, formationName: string, distribution: PlaySide['receiverDistribution'], skill: FormationPlayer[], backfield?: FormationPlayer[]): FormationReferenceTemplate {
  const line: FormationPlayer[] = [
    { label: 'LT', position: 'LT', x: x(288), y: 0.5 },
    { label: 'LG', position: 'LG', x: x(324), y: 0.5 },
    { label: 'C', position: 'C', x: center, y: 0.5 },
    { label: 'RG', position: 'RG', x: x(396), y: 0.5 },
    { label: 'RT', position: 'RT', x: x(432), y: 0.5 }
  ];
  const standardBackfield: FormationPlayer[] = [
    { label: 'QB', position: 'QB', x: center, y: y(270) },
    { label: 'RB', position: 'RB', x: x(326), y: y(286) }
  ];
  const players = [...line, ...(backfield || standardBackfield), ...skill];
  if (players.length !== 11) throw new Error(`Reference formation ${name} must contain eleven players`);
  return {
    templateId, name, unit: 'OFFENSE', formationName, receiverDistribution: distribution,
    side: makeSide(templateId, formationName, distribution, players),
    source: 'VQC: TacticalField2D offensive presets; foundational football reference and formation taxonomy. Review required.'
  };
}

function defense(templateId: string, name: string, front: string, labels: string[], lineCount: number, linebackerCount: number, source: string): FormationReferenceTemplate {
  const lineX = lineCount === 3 ? [0.34, 0.5, 0.66] : [0.27, 0.42, 0.58, 0.73];
  const linebackerX = linebackerCount === 2 ? [0.4, 0.6] : linebackerCount === 3 ? [0.32, 0.5, 0.68] : [0.24, 0.41, 0.59, 0.76];
  const secondary = labels.slice(lineCount + linebackerCount);
  const secondaryIndex = new Map<string, number>();
  const players: FormationPlayer[] = labels.map((position, index) => {
    if (index < lineCount) return { label: position, position, x: lineX[index], y: 0.44 };
    if (index < lineCount + linebackerCount) {
      return { label: position, position, x: linebackerX[index - lineCount], y: 0.35 };
    }
    const roleIndex = secondaryIndex.get(position) || 0;
    secondaryIndex.set(position, roleIndex + 1);
    if (position === 'CB') return { label: position, position, x: roleIndex === 0 ? 0.12 : 0.88, y: 0.38 };
    if (position === 'NB') return { label: position, position, x: 0.5, y: 0.38 };
    return { label: position, position, x: position === 'FS' ? 0.62 : 0.38, y: 0.25 };
  });
  return {
    templateId, name, unit: 'DEFENSE', formationName: front, receiverDistribution: null,
    side: makeSide(templateId, front, null, players),
    source
  };
}

export function getFormationReferenceTemplates(unit: PlayUnit): FormationReferenceTemplate[] {
  if (unit === 'OFFENSE') {
    return [
      offense('vqc-doubles-2x2', '2 Spread / Doubles 2×2', '2 SPREAD', '2X2', [
        { label: 'X', position: 'X', x: x(95), y: 0.5 },
        { label: 'H', position: 'H', x: x(205), y: y(236) },
        { label: 'Y', position: 'Y', x: x(515), y: 0.5 },
        { label: 'Z', position: 'Z', x: x(625), y: 0.5 }
      ]),
      offense('vqc-trips-right', 'Trips Right', 'TRIPS RIGHT', '1X3', [
        { label: 'X', position: 'X', x: x(105), y: 0.5 },
        { label: 'Y', position: 'Y', x: x(468), y: 0.5 },
        { label: 'H', position: 'H', x: x(535), y: y(236) },
        { label: 'Z', position: 'Z', x: x(625), y: y(236) }
      ]),
      offense('vqc-trips-left', 'Trips Left', 'TRIPS LEFT', '3X1', [
        { label: 'X', position: 'X', x: x(95), y: 0.5 },
        { label: 'H', position: 'H', x: x(185), y: y(236) },
        { label: 'Y', position: 'Y', x: x(252), y: 0.5 },
        { label: 'Z', position: 'Z', x: x(620), y: 0.5 }
      ]),
      offense('vqc-bunch-right', 'Bunch Right', 'BUNCH RIGHT', '1X3', [
        { label: 'X', position: 'X', x: x(105), y: 0.5 },
        { label: 'Y', position: 'Y', x: x(520), y: 0.5 },
        { label: 'H', position: 'H', x: x(548), y: y(242) },
        { label: 'Z', position: 'Z', x: x(576), y: y(242) }
      ]),
      offense('vqc-stack-right', 'Stack Right', 'STACK RIGHT', '1X3', [
        { label: 'X', position: 'X', x: x(95), y: 0.5 },
        { label: 'Y', position: 'Y', x: x(520), y: 0.5 },
        { label: 'H', position: 'H', x: x(545), y: y(238) },
        { label: 'Z', position: 'Z', x: x(545), y: y(254) }
      ]),
      offense('vqc-empty-3x2', 'Empty 3×2', 'EMPTY 3X2', '3X2', [
        { label: 'X', position: 'X', x: x(95), y: 0.5 },
        { label: 'H', position: 'H', x: x(190), y: y(236) },
        { label: 'Y', position: 'Y', x: x(275), y: 0.5 },
        { label: 'Z', position: 'Z', x: x(535), y: 0.5 },
        { label: 'RB', position: 'RB', x: x(625), y: 0.5 }
      ], [{ label: 'QB', position: 'QB', x: center, y: y(270) }]),
      offense('vqc-i-form-pro', 'I-Formation Pro', 'I-FORM PRO', '1X1', [
        { label: 'X', position: 'X', x: x(95), y: 0.5 },
        { label: 'Y', position: 'Y', x: x(252), y: 0.5 },
        { label: 'Z', position: 'Z', x: x(625), y: 0.5 }
      ], [
        { label: 'QB', position: 'QB', x: center, y: y(236) },
        { label: 'FB', position: 'FB', x: center, y: y(264) },
        { label: 'TB', position: 'RB', x: center, y: y(294) }
      ])
    ];
  }
  if (unit === 'DEFENSE') {
    return [
      defense('vqc-4-3', '4–3 Base', '4-3 BASE', ['DE', 'DT', 'DT', 'DE', 'SAM', 'MIKE', 'WILL', 'CB', 'CB', 'FS', 'SS'], 4, 3,
        'VQC: TacticalField2D defensive roles and front taxonomy. Spacing is a reference layout; coach review required.'),
      defense('vqc-4-2-5', '4–2–5 Nickel', '4-2-5 NICKEL', ['DE', 'DT', 'DT', 'DE', 'MIKE', 'WILL', 'CB', 'CB', 'NB', 'FS', 'SS'], 4, 2,
        'VQC defensive front taxonomy. Spacing is a reference layout; coach review required.'),
      defense('vqc-3-4', '3–4 Odd', '3-4 ODD', ['DE', 'NT', 'DE', 'OLB', 'SAM', 'MIKE', 'WILL', 'CB', 'CB', 'FS', 'SS'], 3, 4,
        'VQC defensive front taxonomy and TacticalField2D roles. Spacing is a reference layout; coach review required.'),
      defense('vqc-4-4', '4–4 Reference', '4-4', ['DE', 'DT', 'DT', 'DE', 'OLB', 'OLB', 'MIKE', 'WILL', 'CB', 'FS', 'SS'], 4, 4,
        '4–4 entry is shown in the Hudl screenshot supplied for this task. This VQC diagram is an editable reference and requires coach review.')
    ];
  }
  return [];
}
