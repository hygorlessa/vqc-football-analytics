import { DefensiveFront } from '../types/football';

export interface GapDefender {
  id: string;
  position: string;
  label: string;
  technique: string;
  x?: number;
  y?: number;
}

export interface GapTelemetry {
  id: 'D_L' | 'C_L' | 'B_L' | 'A_L' | 'A_R' | 'B_R' | 'C_R' | 'D_R';
  label: string;
  name: string;
  x?: number;
  assignedDefender?: GapDefender;
  assignedBlockers: string[];
  advantageScore: number; // +1 offense advantage, 0 neutral, -1 defense overload
  status: 'OFFENSE_ADVANTAGE' | 'NEUTRAL_BALANCED' | 'DEFENSE_OVERLOAD';
  color?: string;
  recommendedRun: string;
  coachingKey: string;
}

export interface BoxAdvantageAnalysis {
  offenseBlockers: number;
  defenseDefenders: number;
  boxRatio: number; // offenseBlockers - defenseDefenders
  status: 'LIGHT_BOX' | 'NEUTRAL_BOX' | 'LOADED_BOX';
  statusBadge: string;
  bestAlley: GapTelemetry;
  worstAlley: GapTelemetry;
  gaps: GapTelemetry[];
  overallAdvice: string;
  hasUnassignedGapConflict?: boolean;
  unassignedGapNotes?: string;
}

export interface ComputeBoxAdvantageParams {
  personnel?: string;
  geometry?: string;
  formationFamily?: string;
  backfield?: string;
  boxCount?: number;
  front?: DefensiveFront | string;
  strength?: 'LEFT' | 'RIGHT' | 'FIELD' | 'BOUNDARY' | string;
  attachedSide?: 'LEFT' | 'RIGHT' | 'BOTH' | 'NONE';
}

/**
 * Deterministic Hat-on-a-Hat and 8-Gap Run-Fit Solver.
 * Evaluates offensive box blockers vs. defensive box count and maps gap leverages
 * across Over, Under, Tite, Bear, and Odd fronts.
 */
export function computeBoxAdvantage(params: ComputeBoxAdvantageParams): BoxAdvantageAnalysis {
  const isLeft = (params.strength || 'RIGHT').toUpperCase() === 'LEFT';
  const front = (params.front || 'OVER').toUpperCase();
  const personnel = (params.personnel || '11P').toUpperCase();
  const geometry = (params.geometry || params.formationFamily || '').toUpperCase();
  const backfield = (params.backfield || 'SHOTGUN').toUpperCase();

  // 1. Offense Blocker Census (Hat-on-a-Hat)
  // Base 5 Offensive Linemen (LT, LG, C, RG, RT)
  let offenseBlockers = 5;

  // Add attached TEs based on personnel or geometry
  if (personnel === '12P' || personnel === '22P' || geometry === 'ACE' || geometry === 'HEAVY') {
    offenseBlockers += 2;
  } else if (personnel === '13P') {
    offenseBlockers += 3;
  } else if (
    personnel === '11P' ||
    personnel === '21P' ||
    geometry === 'TREY' ||
    geometry === 'SLOT' ||
    geometry === 'TRIPS'
  ) {
    offenseBlockers += 1;
  }

  // Add Backfield Lead Blockers (strictly excludes Shotgun QB)
  if (backfield === 'DIAMOND') {
    offenseBlockers += 2;
  } else if (
    backfield === 'UNDER_CENTER' ||
    backfield.includes('I-FORM') ||
    backfield.includes('PISTOL_TWO_BACK') ||
    personnel === '21P' ||
    personnel === '22P'
  ) {
    if (backfield !== 'EMPTY') {
      offenseBlockers += 1;
    }
  }

  const defenseDefenders = typeof params.boxCount === 'number' && !isNaN(params.boxCount)
    ? params.boxCount
    : 6;

  const boxRatio = offenseBlockers - defenseDefenders;

  let boxStatus: 'LIGHT_BOX' | 'NEUTRAL_BOX' | 'LOADED_BOX' = 'NEUTRAL_BOX';
  let statusBadge = 'Hat-on-a-Hat (0) — Box Neutro Equilibrado';
  if (boxRatio > 0) {
    boxStatus = 'LIGHT_BOX';
    statusBadge = `Light Box (+${boxRatio} Bloqueador) — Corrida Altamente Favorável`;
  } else if (boxRatio < 0) {
    boxStatus = 'LOADED_BOX';
    statusBadge = `Loaded Box (${boxRatio} Bloqueador) — Desvantagem Numérica / Alerta RPO`;
  }

  // 2. 8-Gap Telemetry Map
  const gaps: GapTelemetry[] = [
    {
      id: 'D_L',
      label: 'D-L',
      name: 'D-Gap Esquerdo',
      x: 240,
      assignedBlockers: isLeft && (geometry === 'TREY' || geometry === 'SLOT' || geometry === 'ACE') ? ['TE (Y)'] : ['WR Crack/Stalk'],
      assignedDefender: front === 'UNDER'
        ? (isLeft ? { id: 'SAM', position: 'SAM', label: 'SAM', technique: 'Sam Edge Force (Line)', x: 220, y: 194 } : undefined)
        : front === 'TITE'
        ? { id: 'EDGE_L', position: 'ED', label: 'EDGE-L', technique: '9-Tech Edge Rusher', x: 250, y: 188 }
        : (isLeft ? { id: 'NCK', position: 'NCK', label: 'NCK', technique: 'Apex / Force Defender', x: 185, y: 180 } : undefined),
      advantageScore: front === 'TITE' ? +1 : (isLeft ? 0 : +1),
      status: front === 'TITE' ? 'OFFENSE_ADVANTAGE' : (isLeft ? 'NEUTRAL_BALANCED' : 'OFFENSE_ADVANTAGE'),
      color: front === 'TITE' ? '#10b981' : (isLeft ? '#f59e0b' : '#10b981'),
      recommendedRun: isLeft ? 'Outside Zone / Pin & Pull' : 'Naked Bootleg / Reverse',
      coachingKey: isLeft ? 'Ataque o perímetro com bloqueio de alcance no apex.' : 'Backside limpo; excelente para leitura de QB keeper.'
    },
    {
      id: 'C_L',
      label: 'C-L',
      name: 'C-Gap Esquerdo',
      x: 270,
      assignedBlockers: ['LT', ...(isLeft && (geometry === 'TREY' || geometry === 'ACE') ? ['TE (Y)'] : [])],
      assignedDefender: front === 'UNDER'
        ? (isLeft ? { id: 'DE_S', position: '5T', label: '5T-DE', technique: '5-Tech Big End (Strong)', x: 250, y: 194 } : { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 260, y: 194 })
        : front === 'TITE'
        ? { id: 'EDGE_L', position: 'ED', label: 'EDGE-L', technique: 'C-Gap Spill', x: 250, y: 188 }
        : (isLeft ? { id: 'DE_S', position: 'DE', label: 'S-DE', technique: '6/7-Tech Edge Setter', x: 250, y: 194 } : { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 265, y: 194 }),
      advantageScore: front === 'TITE' ? +1 : 0,
      status: front === 'TITE' ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
      color: front === 'TITE' ? '#10b981' : '#f59e0b',
      recommendedRun: front === 'TITE' ? 'Outside Zone Stretch' : (isLeft ? 'Power G (Pull RG)' : 'Split Zone (TE Kickout)'),
      coachingKey: front === 'TITE' ? 'Tite fecha o miolo: escape para a borda no C-gap com vantagem!' : 'Kickout físico no DE para abrir o corredor off-tackle.'
    },
    {
      id: 'B_L',
      label: 'B-L',
      name: 'B-Gap Esquerdo',
      x: 306,
      assignedBlockers: ['LT', 'LG'],
      assignedDefender: front === 'OVER'
        ? (isLeft
          ? { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle (Penetrator)', x: 306, y: 194 }
          : { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack / Scrape', x: 320, y: 164 })
        : front === 'UNDER'
        ? (isLeft
          ? { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack', x: 320, y: 164 }
          : { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle', x: 306, y: 194 })
        : { id: 'DT_L', position: '4i', label: '4i-DT', technique: '4i-Tech Inside Tackle', x: 310, y: 194 },
      advantageScore: (front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft) || front === 'TITE' ? -1 : +1,
      status: ((front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft) || front === 'TITE') ? 'DEFENSE_OVERLOAD' : 'OFFENSE_ADVANTAGE',
      color: ((front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft) || front === 'TITE') ? '#ef4444' : '#10b981',
      recommendedRun: ((front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft)) ? 'Trap / Wham no 3T' : 'Inside Zone B-Gap (Cutback)',
      coachingKey: ((front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft))
        ? 'ALERTA DE PENETRAÇÃO: 3-Tech penetrador perigoso. Evite bater direto; use Guard Trap oposto.'
        : 'B-GAP ABERTO: Sem DT no B-gap! LG sobe livre no Will LB. Ponto ideal de corrida.'
    },
    {
      id: 'A_L',
      label: 'A-L',
      name: 'A-Gap Esquerdo',
      x: 342,
      assignedBlockers: ['LG', 'C'],
      assignedDefender: front === 'OVER'
        ? (isLeft
          ? { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB Stack / A-Gap Flow', x: 335, y: 164 }
          : { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Shade Nose', x: 342, y: 194 })
        : front === 'UNDER'
        ? (isLeft
          ? { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Strong Shade', x: 342, y: 194 }
          : { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB A-Gap Fit', x: 342, y: 164 })
        : { id: 'NT', position: '0T', label: 'NT', technique: '0-Tech Nose (Two-Gap)', x: 360, y: 194 },
      advantageScore: (front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft) ? +1 : 0,
      status: (front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft) ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
      color: (front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft) ? '#10b981' : '#f59e0b',
      recommendedRun: (front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft) ? 'Inside Zone A-Gap / Iso' : 'Duo (Double Team C+LG)',
      coachingKey: (front === 'OVER' && isLeft) || (front === 'UNDER' && !isLeft)
        ? 'A-GAP LIVRE DE DL: O Mike LB alinha a 5 jardas. Center e LG dobram e sobem com facilidade.'
        : '1-Tech ocupa o A-gap: exige double team vigoroso entre Center e Guard.'
    },
    {
      id: 'A_R',
      label: 'A-R',
      name: 'A-Gap Direito',
      x: 378,
      assignedBlockers: ['C', 'RG'],
      assignedDefender: front === 'OVER'
        ? (isLeft
          ? { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Shade Nose', x: 378, y: 194 }
          : { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB Stack / A-Gap Flow', x: 380, y: 164 })
        : front === 'UNDER'
        ? (isLeft
          ? { id: 'MIKE', position: 'MIKE', label: 'MLB', technique: 'Mike LB A-Gap Fit', x: 380, y: 164 }
          : { id: 'NT_1', position: '1T', label: '1T-NT', technique: '1-Tech Strong Shade', x: 378, y: 194 })
        : { id: 'NT', position: '0T', label: 'NT', technique: '0-Tech Nose (Two-Gap)', x: 360, y: 194 },
      advantageScore: (!isLeft && front === 'OVER') || (isLeft && front === 'UNDER') ? +1 : 0,
      status: (!isLeft && front === 'OVER') || (isLeft && front === 'UNDER') ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
      color: (!isLeft && front === 'OVER') || (isLeft && front === 'UNDER') ? '#10b981' : '#f59e0b',
      recommendedRun: (!isLeft && front === 'OVER') || (isLeft && front === 'UNDER') ? 'Inside Zone A-Gap / Iso' : 'Duo (Double Team C+RG)',
      coachingKey: (!isLeft && front === 'OVER') || (isLeft && front === 'UNDER')
        ? 'A-GAP DIREITO DESIMPEDIDO: Center e RG sobem limpos ao segundo nível no Mike LB.'
        : 'Nose Tackle alinhado em shade: bloqueio duplo no miolo para mover o ponto zero.'
    },
    {
      id: 'B_R',
      label: 'B-R',
      name: 'B-Gap Direito',
      x: 414,
      assignedBlockers: ['RG', 'RT'],
      assignedDefender: front === 'OVER'
        ? (isLeft
          ? { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack / Scrape', x: 385, y: 164 }
          : { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle (Penetrator)', x: 414, y: 194 })
        : front === 'UNDER'
        ? (isLeft
          ? { id: 'DT_3', position: '3T', label: '3T-DT', technique: '3-Tech Under Tackle', x: 414, y: 194 }
          : { id: 'WILL', position: 'WILL', label: 'WLB', technique: 'Will LB Stack', x: 395, y: 164 })
        : { id: 'DT_R', position: '4i', label: '4i-DT', technique: '4i-Tech Inside Tackle', x: 410, y: 194 },
      advantageScore: (!isLeft && front === 'OVER') || (isLeft && front === 'UNDER') || front === 'TITE' ? -1 : +1,
      status: ((!isLeft && front === 'OVER') || (isLeft && front === 'UNDER') || front === 'TITE') ? 'DEFENSE_OVERLOAD' : 'OFFENSE_ADVANTAGE',
      color: ((!isLeft && front === 'OVER') || (isLeft && front === 'UNDER') || front === 'TITE') ? '#ef4444' : '#10b981',
      recommendedRun: ((!isLeft && front === 'OVER') || (isLeft && front === 'UNDER')) ? 'Trap / Wham no 3T' : 'Inside Zone B-Gap (Cutback)',
      coachingKey: ((!isLeft && front === 'OVER') || (isLeft && front === 'UNDER'))
        ? 'ALERTA DE PENETRAÇÃO: 3-Tech penetrador agressivo no B-gap forte. Use Trap ou Outside Bounce.'
        : 'B-GAP DIREITO ABERTO: RG e RT selam facilmente; ausência de 3-Tech no lado fraco.'
    },
    {
      id: 'C_R',
      label: 'C-R',
      name: 'C-Gap Direito',
      x: 450,
      assignedBlockers: ['RT', ...(!isLeft && (geometry === 'TREY' || geometry === 'ACE') ? ['TE (Y)'] : [])],
      assignedDefender: front === 'UNDER'
        ? (isLeft ? { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 490, y: 194 } : { id: 'DE_S', position: '5T', label: '5T-DE', technique: '5-Tech Strong End', x: 450, y: 194 })
        : front === 'TITE'
        ? { id: 'EDGE_R', position: 'SAM', label: 'EDGE-R', technique: 'C-Gap Spill', x: 495, y: 188 }
        : (isLeft ? { id: 'DE_W', position: 'DE', label: 'W-DE', technique: '5-Tech Weak End', x: 455, y: 194 } : { id: 'DE_S', position: 'DE', label: 'S-DE', technique: '6/7-Tech Edge Setter', x: 490, y: 194 }),
      advantageScore: front === 'TITE' ? +1 : 0,
      status: front === 'TITE' ? 'OFFENSE_ADVANTAGE' : 'NEUTRAL_BALANCED',
      color: front === 'TITE' ? '#10b981' : '#f59e0b',
      recommendedRun: front === 'TITE' ? 'Outside Zone Stretch' : (!isLeft ? 'Power G (Pull LG)' : 'Split Zone (TE Kickout)'),
      coachingKey: front === 'TITE' ? 'Tite fecha o miolo: escape pelo C-gap com Outside Zone!' : 'Controle do Strong End com bloqueio de RT + TE acoplado.'
    },
    {
      id: 'D_R',
      label: 'D-R',
      name: 'D-Gap Direito',
      x: 480,
      assignedBlockers: !isLeft && (geometry === 'TREY' || geometry === 'SLOT' || geometry === 'ACE') ? ['TE (Y)'] : ['WR Crack/Stalk'],
      assignedDefender: front === 'UNDER'
        ? (!isLeft ? { id: 'SAM', position: 'SAM', label: 'SAM', technique: 'Sam Edge Force (Line)', x: 495, y: 194 } : undefined)
        : front === 'TITE'
        ? { id: 'EDGE_R', position: 'SAM', label: 'EDGE-R', technique: '7-Tech Edge Setter', x: 495, y: 188 }
        : (!isLeft ? { id: 'NCK', position: 'NCK', label: 'NCK', technique: 'Apex / Force Defender', x: 535, y: 180 } : undefined),
      advantageScore: front === 'TITE' ? +1 : (!isLeft ? 0 : +1),
      status: front === 'TITE' ? 'OFFENSE_ADVANTAGE' : (!isLeft ? 'NEUTRAL_BALANCED' : 'OFFENSE_ADVANTAGE'),
      color: front === 'TITE' ? '#10b981' : (!isLeft ? '#f59e0b' : '#10b981'),
      recommendedRun: !isLeft ? 'Outside Zone / Toss' : 'Naked Bootleg / Reverse',
      coachingKey: !isLeft ? 'Ataque o perímetro com bloqueio no apex defender.' : 'Backside livre para rolamento do quarterback.'
    }
  ];

  const bestAlley = [...gaps].sort((a, b) => b.advantageScore - a.advantageScore)[0];
  const worstAlley = [...gaps].sort((a, b) => a.advantageScore - b.advantageScore)[0];

  const overallAdvice = boxRatio > 0
    ? `VANTAGEM NUMÉRICA NO BOX: A defesa cedeu uma caixa leve com apenas ${defenseDefenders} homens contra ${offenseBlockers} bloqueadores ofensivos. Ataque imediatamente o ${bestAlley.name} (${bestAlley.label}) com ${bestAlley.recommendedRun}.`
    : boxRatio === 0
    ? `EQUILÍBRIO NUMÉRICO (HAT-ON-A-HAT): Box equilibrado 6x6/7x7. Vantagem decidida pelo isolamento do ${bestAlley.label} contra o ${worstAlley.label}. Recomendado: ${bestAlley.recommendedRun}.`
    : `DEFESA CARREGADA (LOADED BOX): ${defenseDefenders} defensores contra ${offenseBlockers} bloqueadores no box. Alto risco para corridas interiores. Priorize RPO, Play-Action ou passes rápidos para explorar a cobertura desprotegida no fundo.`;

  // 3. Unassigned D-Gap Conflict Check
  let hasUnassignedGapConflict = false;
  let unassignedGapNotes: string | undefined;

  const leftAttached = params.attachedSide === 'LEFT' || params.attachedSide === 'BOTH' || (isLeft && (personnel === '11P' || personnel === '12P'));
  const rightAttached = params.attachedSide === 'RIGHT' || params.attachedSide === 'BOTH' || (!isLeft && (personnel === '11P' || personnel === '12P'));

  const dLeft = gaps.find((g) => g.id === 'D_L');
  const dRight = gaps.find((g) => g.id === 'D_R');

  if (leftAttached && !dLeft?.assignedDefender) {
    hasUnassignedGapConflict = true;
    unassignedGapNotes = 'Tight End acoplado à esquerda cria um D-Gap não protegido por nenhum defensor na linha ou apex.';
  } else if (rightAttached && !dRight?.assignedDefender) {
    hasUnassignedGapConflict = true;
    unassignedGapNotes = 'Tight End acoplado à direita cria um D-Gap não protegido por nenhum defensor na linha ou apex.';
  }

  return {
    offenseBlockers,
    defenseDefenders,
    boxRatio,
    status: boxStatus,
    statusBadge,
    bestAlley,
    worstAlley,
    gaps,
    overallAdvice,
    hasUnassignedGapConflict,
    unassignedGapNotes
  };
}

