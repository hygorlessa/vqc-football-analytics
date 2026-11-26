import React, { useState } from 'react';
import { api } from '../api/client';
import type { SnapMaster } from '../../server/types/football';

type Label = '1-HIGH' | '2-HIGH' | 'UNKNOWN';
const field = 'rounded-lg border border-white/15 bg-slate-950/60 px-2 py-1 text-sm text-white';

/** Coach review of the pre-snap shell. Appends to the current execution's record; the agents' readings are never rewritten. */
export const ShellReviewPanel: React.FC<{ snap: SnapMaster; videoTime: number | null; onSaved: (snap: SnapMaster) => void }> = ({ snap, videoTime, onSaved }) => {
  const record = snap.shellReviews?.find(r => r.analysisRunId === snap.currentAnalysisRunId && r.evidenceVersion === (snap.evidenceVersion ?? 1));
  const last = record?.humanDecisions.at(-1);
  const [label, setLabel] = useState<Label>('2-HIGH');
  const [frame, setFrame] = useState('');
  const [lastFrame, setLastFrame] = useState('');
  const [why, setWhy] = useState('');
  const [enough, setEnough] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const useVideoTime = (set: (v: string) => void) => { if (videoTime !== null) set(videoTime.toFixed(3)); };
  const save = async () => {
    setBusy(true); setError('');
    try {
      const frameSeconds = Number(frame);
      const lastFrameSeconds = record ? record.observation_window.lastFrameSeconds : Number(lastFrame);
      const { snap: updated } = await api.addShellReview(snap.snapId, { label, lastFrameSeconds, frameSeconds, justification: why, evidenceSufficient: enough });
      onSaved(updated); setWhy('');
    } catch (e: any) { setError(e?.message || 'Não foi possível salvar a revisão.'); }
    finally { setBusy(false); }
  };
  if (!snap.currentAnalysisRunId) return null;
  return (
    <div data-testid="vqc-shell-review" className="mx-2 mb-3 space-y-2 rounded-xl border border-white/10 bg-slate-900/50 p-3 text-sm text-slate-200 sm:mx-3">
      <h4 className="font-semibold text-white">Revisão do shell pré-snap (treinador)</h4>
      {last
        ? <p data-testid="vqc-shell-review-last">Última decisão desta execução: <strong>{last.label}</strong> por {last.reviewer} no quadro {last.frameSeconds.toFixed(3)} s. As leituras do Film Tagger e do Analista Tático permanecem no histórico.</p>
        : <p>Sem revisão humana nesta execução. Regra: classifique no último quadro antes da bola mexer; escolha UNKNOWN se a linha de scrimmage ou a visibilidade não permitirem contar.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Shell" className={field} value={label} onChange={e => setLabel(e.target.value as Label)}>
          <option value="1-HIGH">1-HIGH</option><option value="2-HIGH">2-HIGH</option><option value="UNKNOWN">UNKNOWN</option>
        </select>
        <input aria-label="Quadro observado (s)" placeholder="Quadro observado (s)" className={`${field} w-40`} inputMode="decimal" value={frame} onChange={e => setFrame(e.target.value)} />
        <button type="button" className={field} onClick={() => useVideoTime(setFrame)} disabled={videoTime === null}>Usar tempo do vídeo</button>
        {!record && <>
          <input aria-label="Último quadro antes da bola mexer (s)" placeholder="Último quadro pré-snap (s)" className={`${field} w-48`} inputMode="decimal" value={lastFrame} onChange={e => setLastFrame(e.target.value)} />
          <button type="button" className={field} onClick={() => useVideoTime(setLastFrame)} disabled={videoTime === null}>Usar tempo do vídeo</button>
        </>}
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={enough} onChange={e => setEnough(e.target.checked)} /> Evidência suficiente (LOS e profundidade visíveis)</label>
      <textarea aria-label="Justificativa" placeholder="Justificativa (o que você viu no quadro)" className={`${field} w-full`} rows={2} value={why} onChange={e => setWhy(e.target.value)} />
      {error && <p role="alert" className="text-amber-300">{error}</p>}
      <button type="button" className="rounded-lg bg-lime-300 px-3 py-1 font-semibold text-slate-900 disabled:opacity-50" disabled={busy || !why.trim() || !frame || (!record && !lastFrame)} onClick={save}>Registrar revisão</button>
    </div>
  );
};
