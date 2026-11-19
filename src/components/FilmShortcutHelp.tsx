import React from 'react';
import { X } from 'lucide-react';
import { PixelFootballMascot } from './copilot/PixelFootballMascot';
import { FILM_SHORTCUT_HELP } from './filmShortcuts';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Coach Pigskin as a reminder of the Film Room keys: a small launcher (or the ? key) opens the list. No AI here, only the key map. */
export const FilmShortcutHelp: React.FC<Props> = ({ open, onOpenChange }) => (
  <>
    {!open && (
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        className="fixed bottom-[calc(var(--vqc-mobile-tabbar-height)+env(safe-area-inset-bottom)+1rem)] right-4 z-40 lg:bottom-6 lg:right-6 flex items-center gap-2 rounded-2xl border-2 border-cyan-500 bg-slate-900/95 p-2 pr-3 shadow-[0_0_24px_rgba(6,182,212,0.35)] backdrop-blur-md transition hover:scale-105 hover:border-cyan-400 active:scale-95"
        title="Atalhos de teclado do Film Room (tecla /)"
        aria-label="Abrir os atalhos de teclado do Film Room"
      >
        <PixelFootballMascot size="sm" mood="idle" />
        <span className="hidden text-left sm:block">
          <span className="block text-[10px] font-black uppercase tracking-wider text-white">Coach Pigskin</span>
          <span className="mt-0.5 flex items-center gap-1 text-xs font-bold text-cyan-400">Atalhos <kbd className="rounded border border-slate-500 bg-slate-800 px-1.5 font-mono text-[11px] text-white">/</kbd></span>
        </span>
      </button>
    )}
    {open && (
      <div
        role="dialog"
        aria-label="Atalhos de teclado do Film Room"
        className="fixed bottom-[calc(var(--vqc-mobile-tabbar-height)+env(safe-area-inset-bottom)+1rem)] right-4 z-40 lg:bottom-6 lg:right-6 w-[min(92vw,400px)] rounded-2xl border-2 border-cyan-500 bg-slate-900/98 p-3 text-slate-200 shadow-[0_0_30px_rgba(6,182,212,0.4)] backdrop-blur-md"
      >
        <div className="mb-2 flex items-center gap-2">
          <PixelFootballMascot size="sm" mood="talking" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-black uppercase tracking-wider text-white">Coach Pigskin</div>
            <div className="text-[11px] text-cyan-400">Atalhos do Film Room</div>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Fechar a ajuda de atalhos"
            title="Fechar (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <dl className="space-y-1.5">
          {FILM_SHORTCUT_HELP.map((item) => (
            <div key={item.keys} className="flex items-start gap-2 text-[12px]">
              <dt className="w-[88px] shrink-0">
                <kbd className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200">{item.keys}</kbd>
              </dt>
              <dd className="text-slate-300">{item.action}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[10px] text-slate-500">Os atalhos não agem enquanto você digita num campo, lista ou barra, nem quando um botão está em foco (Espaço e Enter).</p>
      </div>
    )}
  </>
);
