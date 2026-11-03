import React, { type CSSProperties } from 'react';
import type { Team } from '../../server/types/football';
import { getTeamColorText } from '../components/playbook/playFieldViewport';
import { useTeamContext } from './TeamContext';

const DEFAULT_PRIMARY = '#22d3ee';
const HEX_COLOR = /^#[\da-f]{6}$/i;

function validColor(value: string | undefined, fallback: string): string {
  return value && HEX_COLOR.test(value) ? value : fallback;
}

export function getTeamThemeStyle(team: Team | null): CSSProperties {
  const primary = validColor(team?.primaryColor, DEFAULT_PRIMARY);
  const secondary = validColor(team?.secondaryColor, primary);
  const accent = validColor(team?.accentColor, primary);
  return {
    '--team-primary': primary,
    '--team-secondary': secondary,
    '--team-accent': accent,
    '--team-primary-contrast': getTeamColorText(primary),
    '--team-secondary-contrast': getTeamColorText(secondary)
  } as CSSProperties;
}

export const TeamThemeScope: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeTeam } = useTeamContext();
  return <div className="team-themed contents" style={getTeamThemeStyle(activeTeam)}>{children}</div>;
};
