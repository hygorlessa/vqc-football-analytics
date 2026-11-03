import type { PlayFieldPosition } from '../../../server/playbooks/playDiagram';

const VIEW_HEIGHT = 460;
const AUTHORED_DEPTH_YARDS = 13;

export interface TacticalFieldViewport {
  topDepthYards: number;
  bottomDepthYards: number;
  losY: number;
  pixelsPerYard: number;
  endZones: Array<{ startOffset: number; endOffset: number }>;
}

export interface SvgAffineTransform {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export function transformClientPoint(clientX: number, clientY: number, transform: SvgAffineTransform): { x: number; y: number } {
  return {
    x: transform.a * clientX + transform.c * clientY + transform.e,
    y: transform.b * clientX + transform.d * clientY + transform.f
  };
}

export function getTacticalFieldViewport(position: PlayFieldPosition | null): TacticalFieldViewport {
  let topDepthYards = AUTHORED_DEPTH_YARDS;
  let bottomDepthYards = AUTHORED_DEPTH_YARDS;
  const endZones: TacticalFieldViewport['endZones'] = [];

  if (position?.side === 'DEFENSE' && position.yardline >= 1 && position.yardline <= 20) {
    topDepthYards = position.yardline + 10;
    endZones.push({ startOffset: position.yardline, endOffset: position.yardline + 10 });
  } else if (position?.side === 'ATTACK' && position.yardline >= 1 && position.yardline <= 13) {
    bottomDepthYards = position.yardline + 10;
    endZones.push({ startOffset: -position.yardline - 10, endOffset: -position.yardline });
  }

  const pixelsPerYard = VIEW_HEIGHT / (topDepthYards + bottomDepthYards);
  return { topDepthYards, bottomDepthYards, losY: topDepthYards * pixelsPerYard, pixelsPerYard, endZones };
}

export function projectPlayY(normalizedY: number, viewport: TacticalFieldViewport): number {
  const yardsTowardOpponent = (0.5 - normalizedY) * AUTHORED_DEPTH_YARDS * 2;
  return viewport.losY - yardsTowardOpponent * viewport.pixelsPerYard;
}

export function unprojectPlayY(svgY: number, viewport: TacticalFieldViewport): number {
  const yardsTowardOpponent = (viewport.losY - svgY) / viewport.pixelsPerYard;
  return 0.5 - yardsTowardOpponent / (AUTHORED_DEPTH_YARDS * 2);
}

export function getTeamColorText(hex: string): '#FFFFFF' | '#07111F' {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return '#FFFFFF';
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const [red, green, blue] = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.179 ? '#07111F' : '#FFFFFF';
}
