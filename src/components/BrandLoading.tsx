import React, { useEffect, useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { PixelFootballMascot } from './copilot/PixelFootballMascot';
import { sceneElapsed, sceneSeconds } from './loadingScene';

/** The scoreboard text for the seconds left, e.g. "0:05". */
export const gameClockLabel = (seconds: number): string => `0:${String(Math.max(0, Math.min(59, seconds))).padStart(2, '0')}`;

const prefersReducedMotion = (): boolean => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * The wait as a game: the clock runs down from 0:05, and at 0:00 Coach Pigskin calls a timeout with the coach's "T",
 * then the clock resets. The scene follows the time since the first loading screen (see loadingScene), so it continues
 * across the app's successive loading screens. With reduced motion it stays on the timeout pose and 0:00.
 */
const TimeoutScene: React.FC = () => {
  const [now, setNow] = useState(() => Date.now());
  const [still, setStill] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setStill(true);
      return;
    }
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);

  const seconds = still ? 0 : sceneSeconds(sceneElapsed(now));
  const calling = seconds === 0;
  return (
    <span aria-hidden="true" className="flex flex-col items-center gap-2">
      {/* Fixed colors: a scoreboard looks the same in both themes */}
      <span className="flex flex-col items-center rounded-lg border px-3 py-1.5 shadow-md" style={{ background: '#0b0b0b', borderColor: '#3f3f46' }}>
        <span className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: '#a1a1aa' }}>Game clock</span>
        <span className="font-code text-2xl font-black leading-none tracking-widest" style={{ color: calling ? '#ff3b30' : '#ffd60a', textShadow: '0 0 8px currentColor' }}>
          {gameClockLabel(seconds)}
        </span>
      </span>
      <PixelFootballMascot size="xl" mood={calling ? 'timeout' : 'idle'} className="pointer-events-none" />
      <span className="h-4 text-xs font-black uppercase tracking-[0.25em]" style={{ color: calling ? '#ff3b30' : 'transparent' }}>Timeout</span>
    </span>
  );
};

/** Full-screen waiting state with the brand, used before the app knows who is signed in or which team is active. */
export const BrandLoading: React.FC<{ message: string }> = ({ message }) => (
  <div role="status" aria-live="polite" className="flex min-h-screen w-screen flex-col items-center justify-center gap-5 bg-[#060D1F] px-6 text-center">
    <TimeoutScene />
    <span aria-hidden="true" className="h-1 w-40 overflow-hidden rounded-full bg-white/10">
      <span className="block h-full w-1/3 animate-[vqc-load_1.4s_ease-in-out_infinite] rounded-full bg-cyan-400" />
    </span>
    <span className="text-sm text-slate-300">{message}</span>
    <span className="text-xs text-slate-500">Virtual Quality Control &amp; Advance Scout</span>
  </div>
);

/** The same screen with the message already in the coach's language. */
export const TranslatedBrandLoading: React.FC<{ messageKey: string }> = ({ messageKey }) => {
  const { t } = useLocale();
  return <BrandLoading message={t(messageKey)} />;
};
