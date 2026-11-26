import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { fill } from '../../shared/i18n';
import { useLocale } from '../i18n/LocaleContext';
import { PageSkeleton } from '../components/ui';
import { TeamLogoField } from '../components/TeamLogoField';
import { canClaimTeamMaster, canManageTeamIdentity, useTeamContext } from '../teams/TeamContext';
import { getTeamColorText } from '../components/playbook/playFieldViewport';
import type { Team, TeamMembership, TeamPlaybook, TeamStaffRole, TeamOwnershipTransfer } from '../../server/types/football';

type InvitationMetadata = { invitationId: string; createdAt: string; expiresAt: string; useCount: number };

export const TeamSettings: React.FC = () => {
  const { t: tr } = useLocale();
  const { user } = useAuth();
  const { teams, activeTeam, activeMembership, selectTeam, reloadTeams } = useTeamContext();
  const [memberships, setMemberships] = useState<TeamMembership[]>([]);
  const [playbooks, setPlaybooks] = useState<TeamPlaybook[]>([]);
  const [invitation, setInvitation] = useState<InvitationMetadata | null>(null);
  const [inviteUrl, setInviteUrl] = useState('');
  const [transfers, setTransfers] = useState<Array<{ transfer: TeamOwnershipTransfer; team: Team }>>([]);
  const [transferTarget, setTransferTarget] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamColor, setTeamColor] = useState('');
  const [secondaryColor, setSecondaryColor] = useState('');
  const [accentColor, setAccentColor] = useState('');
  /** undefined = the stored logo is unchanged; null = remove it; a data URL = replace it. */
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const teamId = activeTeam?.teamId ?? '';
  const isMaster = Boolean(activeTeam && activeMembership && canManageTeamIdentity(activeTeam, activeMembership));
  const canClaimMaster = Boolean(activeTeam && activeMembership && canClaimTeamMaster(activeTeam, activeMembership));

  useEffect(() => {
    setTeamName(activeTeam?.name ?? '');
    setTeamColor(activeTeam?.primaryColor ?? '');
    setSecondaryColor(activeTeam?.secondaryColor ?? '');
    setAccentColor(activeTeam?.accentColor ?? '');
    setLogo(undefined);
  }, [activeTeam?.teamId, activeTeam?.logoDataUrl, activeTeam?.name, activeTeam?.primaryColor, activeTeam?.secondaryColor, activeTeam?.accentColor]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!teamId) { setLoading(false); return; }
      setLoading(true);
      setError('');
      try {
        const [members, calls, invite, pendingTransfers] = await Promise.all([
          api.getTeamMemberships(teamId),
          api.getTeamPlaybooks(teamId),
          isMaster ? api.getTeamInvitation(teamId) : Promise.resolve(null),
          api.getMyOwnershipTransfers()
        ]);
        if (cancelled) return;
        setMemberships(members.filter((member) => member.status === 'ACTIVE'));
        setPlaybooks(calls);
        setInvitation(invite);
        setTransfers(pendingTransfers);
        setTransferTarget(members.find((member) => member.status === 'ACTIVE' && member.userId !== user?.uid)?.userId ?? '');
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : tr('Falha ao carregar configurações da equipe.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [teamId, isMaster, user?.uid]);

  const updateIdentity = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isMaster || !teamId || !teamColor) return;
    setBusy(true);
    setError(''); setMessage('');
    try {
      await api.updateTeam(teamId, {
        name: teamName.trim(),
        primaryColor: teamColor,
        secondaryColor: secondaryColor || undefined,
        accentColor: accentColor || undefined,
        ...(logo !== undefined ? { logoDataUrl: logo } : {})
      });
      await reloadTeams();
      setMessage(tr('Identidade e paleta da equipe atualizadas.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Não foi possível salvar a identidade da equipe.'));
    } finally { setBusy(false); }
  };

  const claimMaster = async () => {
    if (!canClaimMaster || !teamId) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await api.claimTeamMaster(teamId);
      await reloadTeams();
      setMessage(tr('Você assumiu a função de usuário master desta equipe.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Outro coach pode ter reivindicado a equipe primeiro.'));
    } finally { setBusy(false); }
  };

  const createInvitation = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await api.createTeamInvitation(teamId);
      const fullUrl = `${window.location.origin}${result.invitePath}`;
      setInviteUrl(fullUrl);
      setInvitation({ invitationId: '', createdAt: result.createdAt, expiresAt: result.expiresAt, useCount: 0 });
      await navigator.clipboard.writeText(fullUrl);
      setMessage(tr('Novo link criado e copiado. Ele pode ser usado por toda a comissão por sete dias.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Não foi possível criar ou copiar o convite.'));
    } finally { setBusy(false); }
  };

  const revokeInvitation = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      await api.revokeTeamInvitation(teamId);
      setInvitation(null); setInviteUrl('');
      setMessage(tr('Link de convite revogado.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Não foi possível revogar o convite.'));
    } finally { setBusy(false); }
  };

  const updateRole = async (targetUserId: string, role: TeamStaffRole) => {
    setBusy(true); setError(''); setMessage('');
    try {
      await api.updateTeamStaffRole(teamId, { targetUserId, role });
      setMemberships((current) => current.map((member) => member.userId === targetUserId ? { ...member, role } : member));
      setMessage(tr('Permissão atualizada.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Falha ao atualizar a função.'));
    } finally { setBusy(false); }
  };

  const requestTransfer = async () => {
    if (!transferTarget) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await api.createOwnershipTransfer(teamId, transferTarget);
      setMessage(tr('Transferência solicitada. Ela só será concluída depois do aceite do membro indicado.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('Não foi possível solicitar a transferência.'));
    } finally { setBusy(false); }
  };

  const acceptTransfer = async (transferId: string) => {
    setBusy(true); setError(''); setMessage('');
    try {
      const team = await api.acceptOwnershipTransfer(transferId);
      selectTeam(team.teamId);
      await reloadTeams();
      setTransfers((current) => current.filter((item) => item.transfer.transferId !== transferId));
      setMessage(fill(tr('Agora você é o usuário master de {name}.'), { name: team.name }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('A transferência não está mais disponível.'));
    } finally { setBusy(false); }
  };

  if (loading) return <PageSkeleton label={tr('Carregando configurações da equipe…')} variant="form" />;
  if (!activeTeam || !activeMembership) return <div className="p-8 text-sm text-slate-400">{tr('Selecione uma equipe para continuar.')}</div>;

  return (
    <div className="h-full overflow-y-auto bg-[#060D1F] px-4 py-8 text-slate-100 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div><p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">{tr('Equipe · Comissão técnica')}</p><h1 className="mt-2 text-3xl font-bold">{tr('Identidade e acesso')}</h1></div>
          {teams.length > 1 && <label className="text-xs text-slate-400">{tr('Equipe ativa')}<select value={teamId} onChange={(event) => selectTeam(event.target.value)} className="mt-1 block rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white">{teams.map(({ team }) => <option key={team.teamId} value={team.teamId}>{team.name}</option>)}</select></label>}
        </header>

        {error && <div role="alert" className="mb-4 rounded-lg border border-rose-800 bg-rose-950/60 p-3 text-sm text-rose-200">{error}</div>}
        {message && <div role="status" className="mb-4 rounded-lg border border-emerald-800 bg-emerald-950/50 p-3 text-sm text-emerald-200">{message}</div>}

        {transfers.filter(({ transfer }) => transfer.toUserId === user?.uid).map(({ transfer, team }) => (
          <section key={transfer.transferId} className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-700/60 bg-amber-950/20 p-4">
            <p className="text-sm">{tr('Você foi indicado para assumir')} <strong>{team.name}</strong>. {tr('A transferência só acontece com seu aceite.')}</p>
            <button disabled={busy} onClick={() => void acceptTransfer(transfer.transferId)} className="min-h-11 sm:min-h-10 rounded-lg bg-amber-300 px-4 py-2 text-sm font-semibold text-slate-950">{tr('Aceitar transferência')}</button>
          </section>
        ))}

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <h2 className="text-lg font-semibold">{tr('Identidade do programa')}</h2>
            {isMaster ? (
              <form onSubmit={(event) => void updateIdentity(event)} className="mt-4 space-y-4">
                <label className="block text-sm text-slate-300">{tr('Nome da equipe')}<input required maxLength={128} value={teamName} onChange={(event) => setTeamName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" /></label>
                <label className="block text-sm text-slate-300">{tr('Cor principal')}
                  <span className="mt-1 flex items-center gap-3"><input required type="color" value={teamColor || '#000000'} onChange={(event) => setTeamColor(event.target.value)} className="h-10 w-14 rounded border border-slate-700 bg-slate-950 p-1" /><span className="font-mono">{teamColor || tr('Escolha uma cor')}</span></span>
                </label>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <h3 className="text-sm font-semibold">{tr('Paleta da interface')}</h3>
                  <p className="mt-1 text-xs text-slate-400">{tr('A cor principal permanece vinculada à cor da equipe. Escolha cores secundárias para os destaques das páginas.')}</p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm text-slate-300">{tr('Cor secundária')}
                      <span className="mt-1 flex flex-wrap items-center gap-3"><input type="color" value={secondaryColor || teamColor || '#22d3ee'} onChange={(event) => setSecondaryColor(event.target.value)} className="h-10 w-14 rounded border border-slate-700 bg-slate-950 p-1" /><span className="font-mono text-xs">{secondaryColor || tr('Usando a cor principal')}</span>{secondaryColor && <button type="button" onClick={() => setSecondaryColor('')} className="text-xs text-slate-400 underline">{tr('Usar principal')}</button>}</span>
                    </label>
                    <label className="block text-sm text-slate-300">{tr('Cor de destaque')}
                      <span className="mt-1 flex flex-wrap items-center gap-3"><input type="color" value={accentColor || teamColor || '#22d3ee'} onChange={(event) => setAccentColor(event.target.value)} className="h-10 w-14 rounded border border-slate-700 bg-slate-950 p-1" /><span className="font-mono text-xs">{accentColor || tr('Usando a cor principal')}</span>{accentColor && <button type="button" onClick={() => setAccentColor('')} className="text-xs text-slate-400 underline">{tr('Usar principal')}</button>}</span>
                    </label>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2" aria-label={tr('Prévia da paleta da equipe')}>
                    <span className="rounded-full px-3 py-1 text-xs font-semibold" style={{ backgroundColor: teamColor || '#22d3ee', color: getTeamColorText(teamColor || '#22d3ee') }}>{tr('Principal')}</span>
                    <span className="rounded-full px-3 py-1 text-xs font-semibold" style={{ backgroundColor: secondaryColor || teamColor || '#22d3ee', color: getTeamColorText(secondaryColor || teamColor || '#22d3ee') }}>{tr('Secundária')}</span>
                    <span className="rounded-full px-3 py-1 text-xs font-semibold" style={{ backgroundColor: accentColor || teamColor || '#22d3ee', color: getTeamColorText(accentColor || teamColor || '#22d3ee') }}>{tr('Destaque')}</span>
                  </div>
                </div>
                <TeamLogoField value={logo === undefined ? activeTeam.logoDataUrl ?? null : logo} onChange={setLogo} disabled={busy} />
                <button disabled={busy || !teamName.trim() || !teamColor} className="min-h-11 sm:min-h-10 rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{tr('Salvar identidade')}</button>
              </form>
            ) : canClaimMaster ? (
              <div className="mt-4 space-y-3 text-sm text-slate-300"><p>{tr('Esta equipe ainda não tem um usuário master. Como coach principal atual, você pode reivindicar essa função uma única vez.')}</p><button disabled={busy} onClick={() => void claimMaster()} className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950">{tr('Assumir como master')}</button></div>
            ) : (
              <div className="mt-4 space-y-4 text-sm"><div><span className="block text-xs uppercase text-slate-500">{tr('Nome da equipe')}</span>{activeTeam.name}</div><div><span className="block text-xs uppercase text-slate-500">{tr('Paleta da interface')}</span><div className="mt-2 flex flex-wrap gap-2">{[
                { label: tr('Principal'), color: activeTeam.primaryColor },
                { label: tr('Secundária'), color: activeTeam.secondaryColor },
                { label: tr('Destaque'), color: activeTeam.accentColor }
              ].map(({ label, color }) => <span key={label} className="inline-flex items-center gap-2 rounded-full border border-slate-700 px-2.5 py-1 text-xs"><span className="h-4 w-4 rounded-full border border-white/20" style={{ backgroundColor: color ?? activeTeam.primaryColor ?? '#22d3ee' }} />{label}: {color ?? activeTeam.primaryColor ?? tr('não definida')}</span>)}</div></div><p className="text-xs text-slate-500">{tr('Somente o usuário master pode alterar a identidade e a paleta da equipe.')}</p></div>
            )}
            <p className="mt-4 text-xs text-slate-500">{fill(tr('Nível {level} · Temporada {season} · Sua função: {role}'), { level: activeTeam.programLevel, season: activeTeam.season, role: activeMembership.role })}</p>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <h2 className="text-lg font-semibold">{tr('Convite da comissão')}</h2>
            {isMaster ? <>
              {invitation && <p className="mt-2 text-sm text-slate-400">{fill(tr('Expira em {date} · {count} aceitações'), { date: new Date(invitation.expiresAt).toLocaleDateString(), count: invitation.useCount })}</p>}
              {inviteUrl && <div className="mt-3 break-all rounded-lg border border-cyan-900 bg-slate-950 p-3 font-mono text-xs text-cyan-200">{inviteUrl}</div>}
              <div className="mt-4 flex flex-wrap gap-2"><button disabled={busy} onClick={() => void createInvitation()} className="min-h-11 sm:min-h-10 rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950">{invitation ? tr('Gerar novo link') : tr('Gerar link de convite')}</button>{invitation && <button disabled={busy} onClick={() => void revokeInvitation()} className="rounded-lg border border-rose-800 px-4 py-2 text-sm text-rose-200">{tr('Revogar')}</button>}</div>
              <p className="mt-3 text-xs text-slate-500">{tr('O link é compartilhável, expira em sete dias e cada coach precisa entrar na própria conta VQC para aceitá-lo.')}</p>
            </> : <p className="mt-2 text-sm text-slate-400">{tr('O usuário master administra os convites. Você pode editar jogadas, formações e installs compartilhados.')}</p>}
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-2">
            <div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="text-lg font-semibold">{tr('Membros da comissão')}</h2><p className="mt-1 text-xs text-slate-500">{tr('Membros veem a identidade compartilhada; somente o master administra funções.')}</p></div>{isMaster && memberships.some((member) => member.userId !== user?.uid) && <div className="flex gap-2"><select value={transferTarget} onChange={(event) => setTransferTarget(event.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">{memberships.filter((member) => member.userId !== user?.uid).map((member) => <option key={member.userId} value={member.userId}>{member.email || member.userId}</option>)}</select><button disabled={busy || !transferTarget} onClick={() => void requestTransfer()} className="rounded-lg border border-amber-700 px-3 py-2 text-sm text-amber-200">{tr('Solicitar transferência')}</button></div>}</div>
            <div className="mt-5 divide-y divide-slate-800">{memberships.map((member) => <div key={member.membershipId} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{member.email || member.userId}</p><p className="text-xs text-slate-500">{member.userId}{member.userId === activeTeam.masterUserId ? ` · ${tr('Usuário master')}` : ''}</p></div>{isMaster && member.userId !== activeTeam.masterUserId ? <select disabled={busy} value={member.role} onChange={(event) => void updateRole(member.userId, event.target.value as TeamStaffRole)} className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">{member.role === 'HEAD_COACH' && <option value="HEAD_COACH" disabled>HEAD_COACH</option>}{(['COORDINATOR', 'POSITION_COACH', 'SCOUT', 'PLAYER'] as TeamStaffRole[]).map((role) => <option key={role} value={role}>{role}</option>)}</select> : <span className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-300">{member.role}</span>}</div>)}</div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-2">
            <h2 className="text-lg font-semibold">{tr('Playbooks instalados')}</h2>
            {playbooks.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2">{playbooks.map((playbook) => <div key={playbook.playbookId} className="rounded-lg border border-slate-800 bg-slate-950 p-3"><p className="text-sm font-semibold">{playbook.name}</p><p className="mt-1 text-xs text-slate-500">{fill(tr('{unit} · {count} chamadas'), { unit: playbook.unit, count: playbook.calls?.length ?? 0 })}</p></div>)}</div> : <p className="mt-2 text-sm text-slate-500">{tr('Nenhum playbook instalado.')}</p>}
          </section>
        </div>
      </div>
    </div>
  );
};
