import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Team, TeamMembership } from '../../server/types/football';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';

export interface TeamEntry {
  team: Team;
  membership: TeamMembership;
}

export interface TeamContextValue {
  teams: TeamEntry[];
  activeTeam: Team | null;
  activeMembership: TeamMembership | null;
  loading: boolean;
  error: string;
  selectTeam: (teamId: string) => void;
  reloadTeams: () => Promise<void>;
}

const TeamContext = createContext<TeamContextValue | null>(null);

export function extractInviteToken(search: string): string | null {
  const token = new URLSearchParams(search).get('invite');
  return token?.trim() ? token : null;
}

export function resolveActiveTeam(teams: TeamEntry[], requestedTeamId: string | null): TeamEntry | null {
  return teams.find(({ team }) => team.teamId === requestedTeamId) ?? teams[0] ?? null;
}

export function canManageTeamIdentity(team: Team, membership: TeamMembership): boolean {
  return membership.status === 'ACTIVE' && membership.role === 'HEAD_COACH' && team.masterUserId === membership.userId;
}

export function canClaimTeamMaster(team: Team, membership: TeamMembership): boolean {
  return membership.status === 'ACTIVE' && membership.role === 'HEAD_COACH' && !team.masterUserId;
}

export const TeamContextProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [teams, setTeams] = useState<TeamEntry[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reloadTeams = useCallback(async () => {
    if (!user) { setTeams([]); setSelectedTeamId(null); setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      const next = await api.getMyTeams();
      setTeams(next);
      const stored = window.localStorage.getItem(`vqc.activeTeam.${user.uid}`);
      const selected = resolveActiveTeam(next, stored);
      setSelectedTeamId(selected?.team.teamId ?? null);
      if (selected) window.localStorage.setItem(`vqc.activeTeam.${user.uid}`, selected.team.teamId);
      else window.localStorage.removeItem(`vqc.activeTeam.${user.uid}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as equipes desta conta.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void reloadTeams(); }, [reloadTeams]);

  const selectTeam = useCallback((teamId: string) => {
    setSelectedTeamId(teamId);
    if (user) window.localStorage.setItem(`vqc.activeTeam.${user.uid}`, teamId);
  }, [user]);

  const selected = resolveActiveTeam(teams, selectedTeamId);
  const value = useMemo<TeamContextValue>(() => ({
    teams,
    activeTeam: selected?.team ?? null,
    activeMembership: selected?.membership ?? null,
    loading,
    error,
    selectTeam,
    reloadTeams
  }), [teams, selected, loading, error, selectTeam, reloadTeams]);

  return <TeamContext.Provider value={value}>{children}</TeamContext.Provider>;
};

/** For presentational components that can render without a team (test harnesses, previews): null outside the provider. */
export function useOptionalTeamContext(): TeamContextValue | null {
  return useContext(TeamContext);
}

export function useTeamContext(): TeamContextValue {
  const value = useContext(TeamContext);
  if (!value) throw new Error('useTeamContext must be used inside TeamContextProvider.');
  return value;
}
