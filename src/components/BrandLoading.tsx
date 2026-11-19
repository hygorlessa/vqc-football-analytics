import React from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { PixelFootballMascot } from './copilot/PixelFootballMascot';

/** Full-screen waiting state with the brand, used before the app knows who is signed in or which team is active. */
export const BrandLoading: React.FC<{ message: string }> = ({ message }) => (
  <div role="status" aria-live="polite" className="flex min-h-screen w-screen flex-col items-center justify-center gap-5 bg-[#060D1F] px-6 text-center">
    <span aria-hidden="true" className="flex items-center justify-center"><PixelFootballMascot size="xl" mood="idle" className="pointer-events-none" /></span>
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
