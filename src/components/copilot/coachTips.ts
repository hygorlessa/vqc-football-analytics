/** Contextual tips from Coach Pigskin. Pure data and selection; no AI, no network. Dismissals live only in this browser. */

export type TipPage = 'games' | 'filmRoom' | 'qc';
export interface CoachTipItem {
  id: string;
  text: string;
}

export const COACH_TIPS: Record<TipPage, CoachTipItem[]> = {
  games: [
    { id: 'games-upload', text: 'Arraste vários vídeos de uma vez para a área de upload; o botão "Aplicar a todos" copia o contexto para todos eles.' },
    { id: 'games-delete', text: 'Para remover um Film Room inteiro, use o botão "Apagar" no cartão do jogo. Ele pede confirmação e apaga os clipes junto.' },
    { id: 'games-t0', text: 'A precisão tática depende de um T=0 confirmado por você. Abra o Film Room e marque o snap com a tecla T.' }
  ],
  qc: [
    { id: 'qc-weights', text: 'Validar conta com peso total (1,0); limitar conta metade (0,5); excluir tira a jogada das estatísticas.' },
    { id: 'qc-human', text: 'A decisão de QC é sua: o Coach Pigskin explica, mas nunca valida, limita nem exclui jogadas por você.' }
  ],
  filmRoom: [
    { id: 'film-t0-agents', text: 'Marque o T=0 antes de rodar os agentes visuais: o censo de formação, o primeiro passo da linha e o tempo da pressão dependem dele.' },
    { id: 'film-qc-active', text: 'Na aba QC, vale o resultado da execução ativa; relatórios históricos ficam recolhidos e não substituem a execução atual.' },
    { id: 'film-keys', text: 'Aperte / (ou ?) para ver todos os atalhos do Film Room.' },
    { id: 'film-frame', text: 'Seta para os lados avança um quadro; segure para passar em câmera lenta e, depois de um instante, em 4x.' },
    { id: 'film-space', text: 'Espaço pausa e toca; Enter confirma o T=0 do snap atual.' }
  ]
};

const STORAGE_KEY = 'vqc-coach-tips-dismissed';

export interface TipStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readDismissed(storage: TipStorage | null): Set<string> {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeDismissed(storage: TipStorage | null, dismissed: Set<string>): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify([...dismissed]));
  } catch {
    /* private window or blocked storage: the tip simply comes back next time */
  }
}

/** The tip at `cursor` among the page's tips that were not dismissed, wrapping around; null when none is left. */
export function pickTip(page: TipPage, dismissed: ReadonlySet<string>, cursor: number): CoachTipItem | null {
  const left = COACH_TIPS[page].filter((tip) => !dismissed.has(tip.id));
  if (left.length === 0) return null;
  return left[((cursor % left.length) + left.length) % left.length];
}
