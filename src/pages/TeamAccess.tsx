import React, { useState } from 'react';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { extractInviteToken, useTeamContext } from '../teams/TeamContext';
import { TeamLogoField } from '../components/TeamLogoField';

function clearInviteFromUrl(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('invite');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

export const TeamAccess: React.FC<{ onContinue?: () => void }> = ({ onContinue }) => {
  const { t: tr } = useLocale();
  const { teams, reloadTeams, selectTeam } = useTeamContext();
  const inviteToken = extractInviteToken(typeof window === 'undefined' ? '' : window.location.search);
  const [name, setName] = useState('');
  const [primaryColor, setPrimaryColor] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const createTeam = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !primaryColor) return;
    setBusy(true);
    setError('');
    try {
      const team = await api.createTeam({ name: name.trim(), primaryColor, ...(logo ? { logoDataUrl: logo } : {}) });
      selectTeam(team.teamId);
      await reloadTeams();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Não foi possível criar a equipe.'));
    } finally {
      setBusy(false);
    }
  };

  const acceptInvite = async () => {
    if (!inviteToken) return;
    setBusy(true);
    setError('');
    try {
      const { team } = await api.acceptTeamInvitation(inviteToken);
      selectTeam(team.teamId);
      clearInviteFromUrl();
      await reloadTeams();
      if (teams.length) onContinue?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('O convite expirou ou não é válido.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#060D1F] px-4 py-12 text-slate-100">
      <div className="mx-auto max-w-4xl">
        <p className="font-mono text-xs uppercase tracking-[0.22em] text-cyan-300">VQC · Playbook Studio</p>
        <h1 className="mt-3 text-3xl font-bold">{tr('Acesse sua comissão técnica')}</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400">
          {tr('Crie a equipe do programa e defina sua identidade, ou entre usando o convite recebido de outro coach.')}
        </p>

        {error && <div role="alert" className="mt-6 rounded-lg border border-rose-800 bg-rose-950/60 p-3 text-sm text-rose-200">{error}</div>}

        {inviteToken && (
          <section className="mt-8 rounded-2xl border border-cyan-500/40 bg-slate-900 p-6">
            <h2 className="text-lg font-semibold">{tr('Convite para uma comissão')}</h2>
            <p className="mt-1 text-sm text-slate-400">{tr('O link foi preservado até sua autenticação. Ao aceitar, sua conta entrará como coach colaborador.')}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button disabled={busy} onClick={() => void acceptInvite()} className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{busy ? tr('Processando…') : tr('Aceitar convite')}</button>
              {teams.length > 0 && <button onClick={() => { clearInviteFromUrl(); onContinue?.(); }} className="rounded-lg border border-slate-700 px-4 py-2 text-sm">{tr('Continuar com minha equipe atual')}</button>}
            </div>
          </section>
        )}

        {teams.length > 0 && (
          <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
            <h2 className="text-lg font-semibold">{tr('Equipes desta conta')}</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {teams.map(({ team, membership }) => (
                <button key={team.teamId} onClick={() => { selectTeam(team.teamId); onContinue?.(); }} className="flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 p-4 text-left hover:border-cyan-400">
                  <span className="h-8 w-8 shrink-0 rounded-lg border border-white/10" style={{ backgroundColor: team.primaryColor ?? '#1e293b' }} aria-hidden="true" />
                  <span><span className="block font-semibold">{team.name}</span><span className="text-xs text-slate-400">{membership.role.replace('_', ' ').toLowerCase()}</span></span>
                </button>
              ))}
            </div>
          </section>
        )}

        {teams.length === 0 && !inviteToken && (
          <section className="mt-8 grid gap-5 md:grid-cols-2">
            <form onSubmit={(event) => void createTeam(event)} className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
              <h2 className="text-lg font-semibold">{tr('Criar equipe')}</h2>
              <p className="mt-1 text-sm text-slate-400">{tr('Você será o usuário master e poderá convidar a comissão.')}</p>
              <label className="mt-5 block text-sm text-slate-300">{tr('Nome do programa')}
                <input required maxLength={128} value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
              </label>
              <label className="mt-4 block text-sm text-slate-300">{tr('Cor principal da equipe')}
                <span className="mt-1 flex items-center gap-3">
                  <input required type="color" value={primaryColor || '#000000'} onChange={(event) => setPrimaryColor(event.target.value)} className="h-10 w-14 cursor-pointer rounded border border-slate-700 bg-slate-950 p-1" />
                  <span className="font-mono text-sm">{primaryColor || tr('Escolha uma cor')}</span>
                </span>
              </label>
              <div className="mt-4"><TeamLogoField value={logo} onChange={setLogo} disabled={busy} /></div>
              <button disabled={busy || !name.trim() || !primaryColor} className="mt-6 w-full rounded-lg bg-cyan-400 px-4 py-2.5 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40">{busy ? tr('Criando…') : tr('Criar equipe')}</button>
            </form>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
              <h2 className="text-lg font-semibold">{tr('Entrar por convite')}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">{tr('Peça ao usuário master da equipe um link de convite. Abra-o depois de entrar na sua conta VQC; o vínculo será criado somente após sua confirmação.')}</p>
            </div>
          </section>
        )}
      </div>
    </main>
  );
};
