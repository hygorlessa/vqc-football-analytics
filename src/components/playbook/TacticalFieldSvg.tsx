import React, { useState } from 'react';
import type { PlayDiagram, PlayRoute, PlayRouteEnd, PlayRoutePattern } from '../../../server/playbooks/playDiagram';
import type { PlayEditorAction } from './playDiagramState';
import { buildZigzagPoints, type RouteDraft } from './playDiagramTools';
import { getZoneAnchoredFieldPosition, getFieldHashPositions, getFieldNumberLabel, getYardLineOffsets, isMajorYardLine } from './playFieldMarkings';
import { getTacticalFieldViewport, getTeamColorText, projectPlayY, transformClientPoint, unprojectPlayY } from './playFieldViewport';

interface Props {
  diagram: PlayDiagram;
  dispatch: React.Dispatch<PlayEditorAction>;
  editable?: boolean;
  expanded?: boolean;
  teamColor?: string;
  pendingPlacement?: { side: 'own' | 'opponent'; playerId: string } | null;
  selectedPlayerId?: string | null;
  selectedRouteId?: string | null;
  routeToolArmed?: boolean;
  routeDraft?: RouteDraft | null;
  onPlacementDone?: () => void;
  onSelectPlayer?: (playerId: string) => void;
  onSelectRoute?: (routeId: string) => void;
  onDraftPoint?: (point: { x: number; y: number }, modifiers: { shiftKey: boolean; altKey: boolean }) => void;
}

type Dragging =
  | { kind: 'player'; side: 'own' | 'opponent'; playerId: string }
  | { kind: 'route-point'; routeId: string; pointIndex: number };

const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 460;

export const TacticalFieldSvg: React.FC<Props> = ({
  diagram, dispatch, editable = true, expanded = false, teamColor, pendingPlacement = null, selectedPlayerId = null,
  selectedRouteId = null, routeToolArmed = false, routeDraft = null, onPlacementDone, onSelectPlayer, onSelectRoute, onDraftPoint
}) => {
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const fieldPosition = diagram.fieldPosition ?? getZoneAnchoredFieldPosition(diagram.fieldZone ?? 'UNKNOWN');
  const viewport = getTacticalFieldViewport(fieldPosition);
  const fieldPoint = (event: React.MouseEvent<SVGSVGElement>) => {
    const screenTransform = event.currentTarget.getScreenCTM()?.inverse();
    let svgX: number;
    let svgY: number;
    if (screenTransform) {
      const localPoint = transformClientPoint(event.clientX, event.clientY, screenTransform);
      svgX = localPoint.x;
      svgY = localPoint.y;
    } else {
      const rect = event.currentTarget.getBoundingClientRect();
      svgX = ((event.clientX - rect.left) / rect.width) * VIEW_WIDTH;
      svgY = ((event.clientY - rect.top) / rect.height) * VIEW_HEIGHT;
    }
    return {
      x: Math.max(0, Math.min(1, svgX / VIEW_WIDTH)),
      y: Math.max(0, Math.min(1, unprojectPlayY(svgY, viewport)))
    };
  };
  const move = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || !editable) return;
    const point = fieldPoint(event);
    if (dragging.kind === 'player') dispatch({ type: 'MOVE_PLAYER', side: dragging.side, playerId: dragging.playerId, ...point });
    else dispatch({ type: 'MOVE_ROUTE_POINT', routeId: dragging.routeId, pointIndex: dragging.pointIndex, ...point });
  };
  const drawRoute = (route: PlayRoute, side: 'own' | 'opponent') => {
    const stroke = route.style === 'MOTION' ? '#fbbf24' : route.style === 'BLOCK' ? '#a5b4fc' : side === 'own' ? '#22d3ee' : '#fb7185';
    const pattern: PlayRoutePattern = route.linePattern ?? (route.style === 'MOTION' ? 'DASHED' : 'SOLID');
    const lineEnd: PlayRouteEnd = route.lineEnd ?? (route.style === 'BLOCK' ? 'BLOCK' : 'ARROW');
    const visualPoints = route.points.map((point) => ({ x: point.x * VIEW_WIDTH, y: projectPlayY(point.y, viewport) }));
    const points = (pattern === 'ZIGZAG' ? buildZigzagPoints(visualPoints) : visualPoints).map((point) => `${point.x},${point.y}`).join(' ');
    const marker = lineEnd === 'NONE' ? undefined
      : lineEnd === 'BLOCK'
        ? route.style === 'MOTION' ? 'url(#block-cap-motion)' : route.style === 'BLOCK' ? 'url(#block-cap-block)' : side === 'own' ? 'url(#block-cap-own)' : 'url(#block-cap-opponent)'
        : route.style === 'MOTION' ? 'url(#arrow-motion)'
          : side === 'own' ? 'url(#arrow-route-own)' : 'url(#arrow-route-opponent)';
    return (
      <g key={route.routeId} data-stop-drawing="true" onClick={() => onSelectRoute?.(route.routeId)}>
        <polyline points={points} fill="none" stroke={stroke} strokeWidth={selectedRouteId === route.routeId ? 7 : 5}
          strokeLinecap="round" strokeLinejoin="round" strokeDasharray={pattern === 'DASHED' ? '14 10' : undefined}
          markerEnd={marker} />
        <polyline points={points} fill="none" stroke="transparent" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round"
          className="cursor-pointer" onClick={() => onSelectRoute?.(route.routeId)} />
        {selectedRouteId === route.routeId && route.points.slice(1).map((point, index) => (
          <circle key={index + 1} cx={point.x * VIEW_WIDTH} cy={projectPlayY(point.y, viewport)} r="8" fill="#07111f" stroke={stroke} strokeWidth="4"
            className="cursor-move" onPointerDown={(event) => {
              event.stopPropagation();
              event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
              setDragging({ kind: 'route-point', routeId: route.routeId, pointIndex: index + 1 });
            }} />
        ))}
      </g>
    );
  };

  const yardLines = getYardLineOffsets(viewport.topDepthYards, viewport.bottomDepthYards)
    .map((offset) => ({ offset, y: viewport.losY - offset * viewport.pixelsPerYard }));
  const [leftHashX, rightHashX] = getFieldHashPositions(diagram.fieldHashProfile ?? 'NCAA').map((position) => position * VIEW_WIDTH);
  const draftStroke = !routeDraft ? '#67e8f9'
    : routeDraft.style === 'MOTION' ? '#fbbf24'
      : routeDraft.style === 'BLOCK' ? '#a5b4fc'
        : routeDraft.side === 'own' ? '#67e8f9' : '#fda4af';
  const draftMarker = !routeDraft || routeDraft.lineEnd === 'NONE' ? undefined
    : routeDraft.lineEnd === 'BLOCK'
      ? routeDraft.style === 'MOTION' ? 'url(#block-cap-motion)' : routeDraft.style === 'BLOCK' ? 'url(#block-cap-block)' : routeDraft.side === 'own' ? 'url(#block-cap-own)' : 'url(#block-cap-opponent)'
      : routeDraft.style === 'MOTION' ? 'url(#arrow-motion)'
        : routeDraft.side === 'own' ? 'url(#arrow-route-own)' : 'url(#arrow-route-opponent)';
  const baseFieldLabels = diagram.unit === 'OFFENSE'
    ? [
      { text: 'DEFESA · ADVERSÁRIO', y: 30, fill: '#fda4af' },
      { text: 'ATAQUE · NOSSA EQUIPE', y: 448, fill: '#67e8f9' }
    ]
    : diagram.unit === 'DEFENSE'
      ? [
        { text: 'DEFESA · NOSSA EQUIPE', y: 30, fill: '#67e8f9' },
        { text: 'ATAQUE · ADVERSÁRIO', y: 448, fill: '#fda4af' }
      ]
      : [
        { text: 'SPECIAL TEAMS · ADVERSÁRIO', y: 30, fill: '#fda4af' },
        { text: 'SPECIAL TEAMS · NOSSA EQUIPE', y: 448, fill: '#67e8f9' }
      ];
  const endZoneLabelColor = teamColor ? getTeamColorText(teamColor) : '#e2e8f0';

  return (
    <svg
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`} preserveAspectRatio="xMidYMid meet" role="img" data-playbook-field="true" aria-label="Campo tático com marcações por jarda, linhas cheias a cada 5 jardas, hashes e as duas formações"
      className={`block w-full touch-none rounded-xl border border-slate-600 bg-[#123326] ${expanded ? 'h-[65vh] aspect-auto' : 'aspect-[50/23]'}`}
      onPointerDown={(event) => {
        if (!editable || !pendingPlacement) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const point = fieldPoint(event);
        dispatch({ type: 'MOVE_PLAYER', ...pendingPlacement, ...point });
        onPlacementDone?.();
      }}
      onClick={(event) => {
        if (!editable) return;
        if (routeDraft) {
          if ((event.target as SVGElement).closest?.('[data-stop-drawing="true"]')) return;
          if (event.shiftKey || event.altKey) event.preventDefault();
          onDraftPoint?.(fieldPoint(event), { shiftKey: event.shiftKey, altKey: event.altKey });
          return;
        }
        if (!(event.target as SVGElement).closest?.('[data-stop-drawing="true"]')) onSelectRoute?.('');
      }}
      onPointerMove={move} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}
    >
      <defs>
        <pattern id="turf-stripes" width="1000" height={viewport.pixelsPerYard * 10} patternUnits="userSpaceOnUse">
          <rect width="1000" height={viewport.pixelsPerYard * 5} fill="#173c2e" />
          <rect y={viewport.pixelsPerYard * 5} width="1000" height={viewport.pixelsPerYard * 5} fill="#143729" />
        </pattern>
        <marker id="arrow-route-own" markerWidth="16" markerHeight="16" refX="13" refY="8" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0,0 L12,8 L0,16 z" fill="#22d3ee" />
        </marker>
        <marker id="arrow-route-opponent" markerWidth="16" markerHeight="16" refX="13" refY="8" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0,0 L12,8 L0,16 z" fill="#fb7185" />
        </marker>
        <marker id="arrow-motion" markerWidth="16" markerHeight="16" refX="13" refY="8" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0,0 L12,8 L0,16 z" fill="#fbbf24" />
        </marker>
        <marker id="block-cap-own" markerWidth="14" markerHeight="14" refX="10" refY="7" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M10,1 L10,13" stroke="#22d3ee" strokeWidth="2.5" />
        </marker>
        <marker id="block-cap-opponent" markerWidth="14" markerHeight="14" refX="10" refY="7" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M10,1 L10,13" stroke="#fb7185" strokeWidth="2.5" />
        </marker>
        <marker id="block-cap-motion" markerWidth="14" markerHeight="14" refX="10" refY="7" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M10,1 L10,13" stroke="#fbbf24" strokeWidth="2.5" />
        </marker>
        <marker id="block-cap-block" markerWidth="14" markerHeight="14" refX="10" refY="7" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M10,1 L10,13" stroke="#a5b4fc" strokeWidth="2.5" />
        </marker>
      </defs>
      <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="url(#turf-stripes)" />
      {viewport.endZones.map((zone, index) => {
        const y1 = projectPlayY(0.5 - zone.startOffset / 26, viewport);
        const y2 = projectPlayY(0.5 - zone.endOffset / 26, viewport);
        const goalLineY = zone.startOffset > 0 ? y1 : y2;
        return <g key={`end-zone-${index}`} data-end-zone="true">
          <rect x="8" y={Math.min(y1, y2)} width={VIEW_WIDTH - 16} height={Math.abs(y2 - y1)} fill={teamColor ?? '#173c2e'} opacity={teamColor ? 0.92 : 0.55} />
          <line x1="8" x2={VIEW_WIDTH - 8} y1={goalLineY} y2={goalLineY} stroke={teamColor ? getTeamColorText(teamColor) : '#e2e8f0'} strokeWidth="4" />
          <text x={VIEW_WIDTH / 2} y={(y1 + y2) / 2} textAnchor="middle" dominantBaseline="central" fill={endZoneLabelColor} opacity="0.75" fontSize="24" fontWeight="800" letterSpacing="4">END ZONE</text>
        </g>;
      })}
      {yardLines.filter(({ offset }) => isMajorYardLine(offset)).map(({ offset, y }) => (
        <line key={`yard-${offset}`} x1="8" x2={VIEW_WIDTH - 8} y1={y} y2={y} stroke="#dbe7dd"
          strokeWidth={offset % 10 === 0 ? 2.2 : 1.5} opacity={offset % 10 === 0 ? 0.38 : 0.26} />
      ))}
      <line x1="8" x2="8" y1="0" y2={VIEW_HEIGHT} stroke="#f1f5f9" strokeWidth="3" opacity="0.78" />
      <line x1={VIEW_WIDTH - 8} x2={VIEW_WIDTH - 8} y1="0" y2={VIEW_HEIGHT} stroke="#f1f5f9" strokeWidth="3" opacity="0.78" />
      {yardLines.map(({ offset, y }) => (
        <g key={`hash-${offset}`} opacity="0.48">
          {[24, leftHashX, rightHashX, VIEW_WIDTH - 24].map((x) => (
            <line key={`${offset}-${x}`} x1={x} x2={x} y1={y - viewport.pixelsPerYard / 3} y2={y + viewport.pixelsPerYard / 3}
              stroke="#e2e8f0" strokeWidth="1.6" />
          ))}
        </g>
      ))}
      {yardLines.flatMap(({ offset, y }) => {
        const label = getFieldNumberLabel(fieldPosition, offset, diagram.fieldZone ?? 'UNKNOWN');
        if (!label || y < 28 || y > VIEW_HEIGHT - 28) return [];
        return [62, VIEW_WIDTH - 62].map((x, index) => (
          <text key={`yard-number-${offset}-${index}`} x={x} y={y} transform={`rotate(${index === 0 ? -90 : 90} ${x} ${y})`}
            textAnchor="middle" dominantBaseline="central" fill="none" stroke="#dbe7dd" strokeWidth="1.2" paintOrder="stroke"
            fontSize="32" fontWeight="700" opacity="0.42">{label}</text>
        ));
      })}
      <line x1="0" x2={VIEW_WIDTH} y1={viewport.losY} y2={viewport.losY} stroke="#22d3ee" strokeDasharray="11 7" strokeWidth="3" opacity="0.9" />
      {baseFieldLabels.map((label) => <text key={label.text} x="18" y={label.y} fill={label.fill} fontSize="15" fontWeight="700">{label.text}</text>)}
      {diagram.routes.map((route) => drawRoute(route, diagram.opponent.players.some((player) => player.playerId === route.playerId) ? 'opponent' : 'own'))}
      {routeDraft && <polyline points={(routeDraft.linePattern === 'ZIGZAG'
        ? buildZigzagPoints(routeDraft.points.map((point) => ({ x: point.x * VIEW_WIDTH, y: projectPlayY(point.y, viewport) })))
        : routeDraft.points.map((point) => ({ x: point.x * VIEW_WIDTH, y: projectPlayY(point.y, viewport) })))
        .map((point) => `${point.x},${point.y}`).join(' ')}
        fill="none" stroke={draftStroke}
        strokeWidth="5" strokeDasharray={routeDraft.linePattern === 'DASHED' ? '14 10' : undefined}
        markerEnd={draftMarker}
        strokeLinecap="round" strokeLinejoin="round" opacity="0.86" />}
      {(['own', 'opponent'] as const).map((side) => diagram[side].players.map((player) => (
        player.x === null || player.y === null ? null : (
          <g
            key={player.playerId}
            data-stop-drawing="true"
            transform={`translate(${player.x * VIEW_WIDTH} ${projectPlayY(player.y, viewport)})`}
            onPointerDown={(event) => {
              if (!editable || pendingPlacement || routeDraft) return;
              event.stopPropagation();
              if (routeToolArmed) {
                onSelectPlayer?.(player.playerId);
                return;
              }
              event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
              setDragging({ kind: 'player', side, playerId: player.playerId });
              onSelectPlayer?.(player.playerId);
            }}
            onClick={(event) => { event.stopPropagation(); onSelectPlayer?.(player.playerId); }}
            style={{ cursor: editable ? 'grab' : 'default' }}
          >
            <circle r="19" fill={side === 'own' ? '#0e7490' : '#be123c'}
              stroke={selectedPlayerId === player.playerId ? '#f8fafc' : side === 'own' ? '#67e8f9' : '#fda4af'} strokeWidth={selectedPlayerId === player.playerId ? 4 : 3} />
            <text textAnchor="middle" dominantBaseline="central" fill="white" fontSize="13" fontWeight="800">{player.label || player.position || '?'}</text>
          </g>
        )
      )))}
    </svg>
  );
};
