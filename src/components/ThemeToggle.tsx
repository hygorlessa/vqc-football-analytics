import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useLocale } from '../i18n/LocaleContext';
import { useTheme } from '../theme/ThemeContext';

/** Light or dark panel, chosen by the coach and remembered on this device. */
export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { t } = useLocale();
  const { mode, setMode } = useTheme();
  const option = (value: 'light' | 'dark', label: string, icon: React.ReactNode) => (
    <button
      type="button"
      aria-pressed={mode === value}
      onClick={() => setMode(value)}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
        mode === value ? 'bg-slate-100 text-slate-950' : 'text-slate-400 hover:text-white'
      }`}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={t('Appearance')} className={`inline-flex gap-0.5 rounded-full border border-white/15 bg-white/5 p-1 ${className}`}>
      {option('light', t('Light'), <Sun className="h-3.5 w-3.5" aria-hidden="true" />)}
      {option('dark', t('Dark'), <Moon className="h-3.5 w-3.5" aria-hidden="true" />)}
    </div>
  );
};
