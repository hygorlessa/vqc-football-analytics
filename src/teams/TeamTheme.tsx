import React, { type CSSProperties } from 'react';
import type { Team } from '../../server/types/football';
import { getTeamColorText } from '../components/playbook/playFieldViewport';
import { useTeamContext } from './TeamContext';

const DEFAULT_PRIMARY = '#22d3ee';
const HEX_COLOR = /^#[\da-f]{6}$/i;

function validColor(value: string | undefined, fallback: string): string {
  return value && HEX_COLOR.test(value) ? value : fallback;
}

/** Hue (0-360), saturation and lightness (0-1) of a #rrggbb color. */
export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

/**
 * True for a team color that reads as red (crimson, scarlet, maroon...). Error and danger messages use red, so on a red
 * team they would look like the team's own color; the theme gives them the opposite color (cyan) instead.
 * Grays, near-black/white and orange-reds (hue above 20) are not red.
 */
export function isRedTeamColor(hex: string | undefined): boolean {
  if (!hex || !HEX_COLOR.test(hex)) return false;
  const { h, s, l } = hexToHsl(hex);
  return s >= 0.4 && l >= 0.2 && l <= 0.8 && (h <= 20 || h >= 340);
}

/** Attribute that switches the error colors on when the team's primary color is red. */
export function getTeamThemeAttrs(team: Team | null): { 'data-team-red'?: 'true' } {
  return isRedTeamColor(validColor(team?.primaryColor, DEFAULT_PRIMARY)) ? { 'data-team-red': 'true' } : {};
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
    '--team-secondary-contrast': getTeamColorText(secondary),
    '--team-accent-contrast': getTeamColorText(accent)
  } as CSSProperties;
}

export const TeamThemeScope: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeTeam } = useTeamContext();
  return <div className="team-themed contents" style={getTeamThemeStyle(activeTeam)} {...getTeamThemeAttrs(activeTeam)}>{children}</div>;
};
