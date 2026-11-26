import React from 'react';
import { LogOut, UserCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useLocale } from '../i18n/LocaleContext';
import { ThemeToggle } from './ThemeToggle';

/** The signed-in coach at the top of the page, with sign out. Replaces the user card that used to sit at the bottom of the side menu. */
export const UserTopBar: React.FC = () => {
  const { user, signOut } = useAuth();
  const { t } = useLocale();
  if (!user) return null;
  const name = user.displayName || user.email || 'Coach';
  return (
    <div role="region" aria-label={t('Signed-in user')} className="hidden h-14 shrink-0 items-center justify-end gap-3 border-b border-slate-800 bg-[#0B132B] px-3 text-xs lg:flex">
      <span className="flex min-w-0 items-center gap-2 text-cyan-300">
        <UserCheck className="h-4 w-4 shrink-0" />
        <span className="truncate font-medium">{name}</span>
        {user.email && user.email !== name && <span className="hidden truncate text-[10px] text-slate-500 sm:inline">{user.email}</span>}
      </span>
      <ThemeToggle />
      <button
        type="button"
        onClick={() => { void signOut(); }}
        className="flex h-8 items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3 text-slate-300 transition hover:border-cyan-600 hover:text-white"
        aria-label={t('Sign out')}
        title={t('Sign out')}
      >
        <LogOut className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{t('Sign out')}</span>
      </button>
    </div>
  );
};
