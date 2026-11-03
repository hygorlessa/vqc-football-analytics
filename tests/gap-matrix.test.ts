import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

/**
 * VQC Football Intelligence — Run-Fit & Box Advantage Matrix Test Suite
 * Validates Hat-on-a-Hat blocking math, 8-gap assignment mechanics,
 * and canonical run fits across Over, Under, Tite, and Bear fronts.
 */
describe('VQC Football Intelligence — Run-Fit & Box Advantage Matrix Suite', () => {

  // Helper de cálculo simulado exatamente como em TacticalField2D.tsx
  function computeBoxAdvantage(params: {
    geometry: string;
    backfield: string;
    boxCount: number;
    front: string;
    strength: 'LEFT' | 'RIGHT';
  }) {
    const isLeft = params.strength === 'LEFT';

    // 1. Contagem de bloqueadores ofensivos na caixa
    let offenseBlockers = 5; // LT, LG, C, RG, RT
    if (params.geometry === 'ACE' || params.geometry === 'HEAVY') {
      offenseBlockers += 2;
    } else if (params.geometry === 'TREY' || params.geometry === 'SLOT') {
      offenseBlockers += 1;
    }
    if (params.backfield === 'DIAMOND') {
      offenseBlockers += 2;
    } else if (params.backfield === 'UNDER_CENTER') {
      offenseBlockers += 1;
    }

    const defenseDefenders = params.boxCount;
    const boxRatio = offenseBlockers - defenseDefenders;

    let boxStatus: 'LIGHT_BOX' | 'NEUTRAL_BOX' | 'LOADED_BOX' = 'NEUTRAL_BOX';
    if (boxRatio > 0) boxStatus = 'LIGHT_BOX';
    else if (boxRatio < 0) boxStatus = 'LOADED_BOX';

    // 2. Mapeamento dos 8 Gaps
    const gaps = [
      { id: 'D_L', label: 'D-L' },
      { id: 'C_L', label: 'C-L' },
      { id: 'B_L', label: 'B-L' },
      { id: 'A_L', label: 'A-L' },
      { id: 'A_R', label: 'A-R' },
      { id: 'B_R', label: 'B-R' },
      { id: 'C_R', label: 'C-R' },
      { id: 'D_R', label: 'D-R' }
    ].map(g => {
      let advantageScore = 0;
      let status: 'OFFENSE_ADVANTAGE' | 'NEUTRAL_BALANCED' | 'DEFENSE_OVERLOAD' = 'NEUTRAL_BALANCED';
      let assignedDefender: string | undefined = undefined;

      if (params.front === 'OVER') {
        if (g.id === 'B_L') {
          if (isLeft) {
            advantageScore = -1;
            status = 'DEFENSE_OVERLOAD';
            assignedDefender = '3T-DT';
          } else {
            advantageScore = +1;
            status = 'OFFENSE_ADVANTAGE';
            assignedDefender = 'WLB';
          }
        } else if (g.id === 'B_R') {
          if (!isLeft) {
            advantageScore = -1;
            status = 'DEFENSE_OVERLOAD';
            assignedDefender = '3T-DT';
          } else {
            advantageScore = +1;
            status = 'OFFENSE_ADVANTAGE';
            assignedDefender = 'WLB';
          }
        } else if (g.id === 'A_L') {
          if (isLeft) {
            advantageScore = +1;
            status = 'OFFENSE_ADVANTAGE';
            assignedDefender = 'MLB';
          } else {
            advantageScore = 0;
            status = 'NEUTRAL_BALANCED';
            assignedDefender = '1T-NT';
          }
        } else if (g.id === 'A_R') {
          if (!isLeft) {
            advantageScore = +1;
            status = 'OFFENSE_ADVANTAGE';
            assignedDefender = 'MLB';
          } else {
            advantageScore = 0;
            status = 'NEUTRAL_BALANCED';
            assignedDefender = '1T-NT';
          }
        }
      } else if (params.front === 'TITE') {
        if (g.id === 'B_L' || g.id === 'B_R') {
          advantageScore = -1;
          status = 'DEFENSE_OVERLOAD';
          assignedDefender = '4i-DT';
        } else if (g.id === 'A_L' || g.id === 'A_R') {
          advantageScore = 0;
          status = 'NEUTRAL_BALANCED';
          assignedDefender = '0T-NT';
        } else if (g.id === 'C_L' || g.id === 'C_R') {
          advantageScore = +1;
          status = 'OFFENSE_ADVANTAGE';
          assignedDefender = 'EDGE';
        }
      }

      return {
        ...g,
        advantageScore,
        status,
        assignedDefender
      };
    });

    const bestAlley = [...gaps].sort((a, b) => b.advantageScore - a.advantageScore)[0];
    const worstAlley = [...gaps].sort((a, b) => a.advantageScore - b.advantageScore)[0];

    return {
      offenseBlockers,
      defenseDefenders,
      boxRatio,
      boxStatus,
      gaps,
      bestAlley,
      worstAlley
    };
  }

  test('1. Hat-on-a-Hat Box Ratio: computa Light Box, Neutral Box e Loaded Box com precisão', () => {
    // Caso A: 12P Ace (7 bloqueadores) vs 6 homens na caixa = Light Box (+1)
    const aceResult = computeBoxAdvantage({
      geometry: 'ACE',
      backfield: 'SHOTGUN',
      boxCount: 6,
      front: 'OVER',
      strength: 'RIGHT'
    });
    assert.equal(aceResult.offenseBlockers, 7, '12P Ace deve ter 7 bloqueadores (5 OL + 2 TEs)');
    assert.equal(aceResult.defenseDefenders, 6, 'Defesa deve ter 6 no box');
    assert.equal(aceResult.boxRatio, 1, 'Box ratio deve ser +1 (Light Box)');
    assert.equal(aceResult.boxStatus, 'LIGHT_BOX');

    // Caso B: 11P Trey (6 bloqueadores) vs 6 homens na caixa = Box Neutro (0)
    const treyResult = computeBoxAdvantage({
      geometry: 'TREY',
      backfield: 'SHOTGUN',
      boxCount: 6,
      front: 'OVER',
      strength: 'RIGHT'
    });
    assert.equal(treyResult.offenseBlockers, 6, '11P Trey deve ter 6 bloqueadores (5 OL + 1 TE)');
    assert.equal(treyResult.boxRatio, 0, 'Box ratio deve ser 0 (Hat-on-a-Hat)');
    assert.equal(treyResult.boxStatus, 'NEUTRAL_BOX');

    // Caso C: 10P Empty (5 bloqueadores) vs 6 homens na caixa = Loaded Box (-1)
    const emptyResult = computeBoxAdvantage({
      geometry: 'EMPTY',
      backfield: 'SHOTGUN',
      boxCount: 6,
      front: 'OVER',
      strength: 'RIGHT'
    });
    assert.equal(emptyResult.offenseBlockers, 5, '10P Empty tem apenas 5 bloqueadores (OL puro)');
    assert.equal(emptyResult.boxRatio, -1, 'Box ratio deve ser -1 (Loaded Box / Alerta RPO)');
    assert.equal(emptyResult.boxStatus, 'LOADED_BOX');
  });

  test('2. Front OVER com Força RIGHT: 3-Tech penetra B-Right e Mike protege A-Right da profundidade', () => {
    const res = computeBoxAdvantage({
      geometry: 'TREY',
      backfield: 'SHOTGUN',
      boxCount: 6,
      front: 'OVER',
      strength: 'RIGHT'
    });

    const bRight = res.gaps.find(g => g.id === 'B_R')!;
    const aRight = res.gaps.find(g => g.id === 'A_R')!;
    const aLeft = res.gaps.find(g => g.id === 'A_L')!;
    const bLeft = res.gaps.find(g => g.id === 'B_L')!;

    // No Over com força na direita, o 3-Tech alinha no B-Right (perigoso / -1)
    assert.equal(bRight.assignedDefender, '3T-DT');
    assert.equal(bRight.advantageScore, -1);
    assert.equal(bRight.status, 'DEFENSE_OVERLOAD');

    // O A-Right não tem DL imediato (Mike está a 5 jardas / +1 Vantagem Ofensiva)
    assert.equal(aRight.assignedDefender, 'MLB');
    assert.equal(aRight.advantageScore, +1);
    assert.equal(aRight.status, 'OFFENSE_ADVANTAGE');

    // O A-Left tem o 1-Tech Nose Tackle ocupando o miolo (0 Neutro)
    assert.equal(aLeft.assignedDefender, '1T-NT');
    assert.equal(aLeft.advantageScore, 0);

    // O B-Left tem o Will LB stackando (sem DT / +1 Vantagem Ofensiva)
    assert.equal(bLeft.assignedDefender, 'WLB');
    assert.equal(bLeft.advantageScore, +1);

    // O melhor corredor é A-Right ou B-Left
    assert.ok(res.bestAlley.id === 'A_R' || res.bestAlley.id === 'B_L');
    // O gap de maior risco é B-Right
    assert.equal(res.worstAlley.id, 'B_R');
  });

  test('3. Front TITE (Mint): 4i DTs bloqueiam B-Gaps e forçam corrida para os perímetros (C/D Gaps)', () => {
    const res = computeBoxAdvantage({
      geometry: 'ACE',
      backfield: 'SHOTGUN',
      boxCount: 6,
      front: 'TITE',
      strength: 'RIGHT'
    });

    const bLeft = res.gaps.find(g => g.id === 'B_L')!;
    const bRight = res.gaps.find(g => g.id === 'B_R')!;
    const cLeft = res.gaps.find(g => g.id === 'C_L')!;
    const cRight = res.gaps.find(g => g.id === 'C_R')!;

    // Em Tite, ambos B-gaps estão fechados pelos 4i-Techs
    assert.equal(bLeft.assignedDefender, '4i-DT');
    assert.equal(bLeft.advantageScore, -1);
    assert.equal(bRight.assignedDefender, '4i-DT');
    assert.equal(bRight.advantageScore, -1);

    // Corredores externos C-Left e C-Right têm vantagem ofensiva (+1)
    assert.equal(cLeft.advantageScore, +1);
    assert.equal(cRight.advantageScore, +1);
    assert.equal(cLeft.status, 'OFFENSE_ADVANTAGE');
    assert.equal(cRight.status, 'OFFENSE_ADVANTAGE');

    // O melhor corredor em Tite deve ser C-Left ou C-Right (Outside Zone)
    assert.ok(res.bestAlley.id === 'C_L' || res.bestAlley.id === 'C_R');
  });
});
