import React from 'react';
import { ConfidenceLevel } from '../../server/types/football';

interface Props {
  level: ConfidenceLevel;
  showLabel?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const ConfidenceBadge: React.FC<Props> = ({ level, showLabel = true, size = 'sm' }) => {
  let symbol = '?';
  let colorClasses = 'bg-slate-800 text-slate-400 border-slate-700';

  switch (level) {
    case 'CONFIRMED':
      symbol = '✓';
      colorClasses = 'bg-emerald-950/80 text-emerald-400 border-emerald-600/50';
      break;
    case 'HIGH':
      symbol = '●';
      colorClasses = 'bg-cyan-950/80 text-cyan-400 border-cyan-600/50';
      break;
    case 'MEDIUM':
      symbol = '▲';
      colorClasses = 'bg-amber-950/80 text-amber-400 border-amber-600/50';
      break;
    case 'LOW':
      symbol = '!';
      colorClasses = 'bg-rose-950/80 text-rose-400 border-rose-600/50';
      break;
    case 'UNKNOWN':
    default:
      symbol = '?';
      colorClasses = 'bg-slate-800/80 text-slate-400 border-slate-600/40';
      break;
  }

  const sizeClasses =
    size === 'lg'
      ? 'px-2.5 py-1 text-xs'
      : size === 'md'
      ? 'px-2 py-0.5 text-[11px]'
      : 'px-1.5 py-0.5 text-[10px]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono font-medium rounded border ${sizeClasses} ${colorClasses}`}
      title={`Confidence: ${level}`}
    >
      <span className="font-bold">{symbol}</span>
      {showLabel && <span>{level}</span>}
    </span>
  );
};
