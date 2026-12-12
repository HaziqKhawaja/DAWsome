import React, { useRef, useState } from 'react';
import { AutomationTarget, Track } from '../../types/daw';
import { getAutomationMeta } from '../../utils/automationUtils';

interface AutomationOverlayProps {
  track: Track;
  pixelsPerBeat: number;
  totalWidth: number;
  height: number;
  snapBeat: (b: number) => number;
  onUpsertPoint: (
    trackId: string,
    target: AutomationTarget,
    beat: number,
    value: number,
    pointId?: string
  ) => void;
  onDeletePoint: (trackId: string, target: AutomationTarget, pointId: string) => void;
}

export const AutomationOverlay: React.FC<AutomationOverlayProps> = ({
  track,
  pixelsPerBeat,
  totalWidth,
  height,
  snapBeat,
  onUpsertPoint,
  onDeletePoint,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragPointId, setDragPointId] = useState<string | null>(null);
  const [hoverVal, setHoverVal] = useState<{ x: number; y: number; text: string } | null>(null);

  const target: AutomationTarget = track.activeAutomationTarget || 'volume';
  const meta = getAutomationMeta(target);
  const lane = track.automationLanes?.find((l) => l.target === target);
  const points = lane ? [...lane.points].sort((a, b) => a.beat - b.beat) : [];
  const enabled = lane ? lane.enabled : true;

  const padY = 8;
  const usableH = Math.max(16, height - padY * 2);

  const valToY = (v: number) => padY + (1 - Math.max(0, Math.min(1, v))) * usableH;
  const yToVal = (y: number) => Math.max(0, Math.min(1, 1 - (y - padY) / usableH));

  const getCoords = (e: React.MouseEvent | React.PointerEvent) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { beat: 0, value: 0.5, x: 0, y: 0 };
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rawBeat = x / pixelsPerBeat;
    const beat = e.shiftKey ? Math.max(0, rawBeat) : snapBeat(rawBeat);
    const value = yToVal(y);
    return { beat, value, x, y };
  };

  // Build SVG path
  let linePath = '';
  let areaPath = '';
  if (points.length === 0) {
    const defY = valToY(meta.defaultNorm);
    linePath = `M 0 ${defY} L ${totalWidth} ${defY}`;
  } else {
    const first = points[0];
    const last = points[points.length - 1];
    const segs: string[] = [
      `M 0 ${valToY(first.value)}`,
      `L ${first.beat * pixelsPerBeat} ${valToY(first.value)}`,
    ];
    for (let i = 1; i < points.length; i++) {
      segs.push(`L ${points[i].beat * pixelsPerBeat} ${valToY(points[i].value)}`);
    }
    segs.push(`L ${totalWidth} ${valToY(last.value)}`);
    linePath = segs.join(' ');
    areaPath = `${linePath} L ${totalWidth} ${height} L 0 ${height} Z`;
  }

  return (
    <svg
      ref={svgRef}
      width={totalWidth}
      height={height}
      onClick={(e) => {
        e.stopPropagation();
        if (dragPointId) return;
        const { beat, value } = getCoords(e);
        onUpsertPoint(track.id, target, beat, value);
      }}
      onPointerMove={(e) => {
        const { beat, value, x, y } = getCoords(e);
        if (dragPointId) {
          onUpsertPoint(track.id, target, beat, value, dragPointId);
          setHoverVal({ x, y, text: meta.formatValue(value) });
        } else {
          setHoverVal(null);
        }
      }}
      onPointerUp={() => {
        if (dragPointId) {
          setDragPointId(null);
          setHoverVal(null);
        }
      }}
      onPointerLeave={() => {
        setDragPointId(null);
        setHoverVal(null);
      }}
      className="absolute inset-0 z-10 cursor-crosshair"
      style={{ backgroundColor: 'rgba(6, 10, 20, 0.42)' }}
    >
      {/* Subtle 50% center guide */}
      <line
        x1={0}
        y1={height / 2}
        x2={totalWidth}
        y2={height / 2}
        stroke="rgba(148,163,184,0.16)"
        strokeDasharray="4 4"
      />

      {/* Area fill */}
      {areaPath && (
        <path
          d={areaPath}
          fill={meta.color}
          fillOpacity={enabled ? 0.14 : 0.04}
          className="pointer-events-none"
        />
      )}

      {/* Envelope Curve */}
      <path
        d={linePath}
        fill="none"
        stroke={meta.color}
        strokeWidth={enabled ? 2 : 1.5}
        strokeDasharray={points.length === 0 || !enabled ? '6 4' : undefined}
        strokeOpacity={enabled ? 0.95 : 0.4}
        className="pointer-events-none"
      />

      {/* Breakpoints */}
      {points.map((pt) => {
        const cx = pt.beat * pixelsPerBeat;
        const cy = valToY(pt.value);
        const isDragging = dragPointId === pt.id;
        return (
          <g key={pt.id}>
            <circle
              cx={cx}
              cy={cy}
              r={isDragging ? 6 : 4.5}
              fill={isDragging ? '#ffffff' : meta.color}
              stroke="#090c14"
              strokeWidth={1.5}
              className="cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                setDragPointId(pt.id);
              }}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDeletePoint(track.id, target, pt.id);
              }}
            />
          </g>
        );
      })}

      {/* Live Drag Readout Tooltip */}
      {hoverVal && (
        <g transform={`translate(${Math.min(totalWidth - 74, hoverVal.x + 10)}, ${Math.max(14, hoverVal.y - 10)})`}>
          <rect x={0} y={-11} width={64} height={16} rx={3} fill="#0b1222" stroke={meta.color} strokeWidth={1} />
          <text x={32} y={0} textAnchor="middle" fill="#f8fafc" fontSize={9} fontFamily="monospace">
            {hoverVal.text}
          </text>
        </g>
      )}
    </svg>
  );
};
