import React, { useRef, useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { prepareLogoDataUrl, type LogoPrepareError } from '../utils/logoImage';

/**
 * Optional team logo. `value` is the logo to show (a data URL) or null; `onChange(dataUrl)` hands over a prepared image
 * and `onChange(null)` clears it. The parent decides when to save.
 */
export const TeamLogoField: React.FC<{ value: string | null; onChange: (dataUrl: string | null) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const { t } = useLocale();
  const input = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState('');
  const messages: Record<LogoPrepareError, string> = {
    TYPE: t('Use a PNG, JPEG or WebP image.'),
    INPUT_TOO_LARGE: t('The image is larger than 5 MB.'),
    UNREADABLE: t('Could not read this image.'),
    STILL_TOO_LARGE: t('The image is too detailed. Try a simpler one.')
  };

  const pick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    const result = await prepareLogoDataUrl(file);
    if (result.ok) onChange(result.dataUrl);
    else setError(messages[result.error]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-sm text-slate-300">{t('Team logo')}</span>
        <span className="rounded-full border border-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-slate-400">{t('Optional')}</span>
      </div>
      <div className="flex flex-wrap items-center gap-4 rounded-3xl border border-dashed border-white/20 p-4">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-slate-950">
          {value ? <img src={value} alt={t('Team logo preview')} className="h-12 w-12 object-contain" /> : <span aria-hidden="true" className="text-xs text-slate-500">—</span>}
        </div>
        <div className="min-w-0 flex-1 basis-48 text-xs text-slate-400">
          {value ? t('This logo appears on the start page.') : t('Without a logo, the start page shows the team initials in the team color.')}
          <br />{t('PNG, JPEG or WebP. A transparent background looks best.')}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={(e) => void pick(e)} aria-label={t('Choose the team logo file')} />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="min-h-11 rounded-full border border-white/20 bg-white/5 px-4 text-sm font-medium text-slate-100 hover:bg-white/10 disabled:opacity-50">
            {value ? t('Change logo') : t('Choose a file')}
          </button>
          {value && <button type="button" disabled={disabled} onClick={() => { setError(''); onChange(null); }} className="min-h-11 rounded-full px-4 text-sm text-slate-300 hover:bg-white/10 disabled:opacity-50">{t('Remove')}</button>}
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </div>
  );
};
