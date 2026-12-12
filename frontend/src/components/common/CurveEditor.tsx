import React, { useEffect, useRef, useState } from 'react';
import { CurvePoint } from '../../types/daw';
import { evaluateCurve } from '../../utils/dawDefaults';

interface CurveEditorProps {
  points: CurvePoint[];
  onChange: (points: CurvePoint[]) => void;
  secondaryPoints?: CurvePoint[];
  color?: string;
  secondaryColor?: string;
  width?: number;
  height?: number;
  gridDivisionsX?: number;
  gridDivisionsY?: number;
  snap?: boolean;
  getPhase?: () => number;
  label?: string;
}

export const CurveEditor: React.FC<CurveEditorProps> = ({
  points,
  onChange,
  secondaryPoints,
  color = '#22d3ee',
  secondaryColor = '#f59e0b',
  width = 300,
  height = 132,
  gridDivisionsX = 8,
  gridDivisionsY = 4,
  snap = true,
  getPhase,
  label,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragState, setDragState] = useState<
    | { kind: 'point'; idx: number }
    | { kind: 'tension'; idx: number; startY: number; startTension: number }
    | null
  >(null);

  const sorted = [...points].sort((a, b) => a.x - b.x);
  const pad = 8;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  const toCanvas = (x: number, y: number) => ({
    cx: pad + x * innerW,
    cy: pad + (1 - y) * innerH,
  });

  const fromCanvas = (cx: number, cy: number) => {
    let x = Math.max(0, Math.min(1, (cx - pad) / innerW));
    let y = Math.max(0, Math.min(1, 1 - (cy - pad) / innerH));
    if (snap) {
      x = Math.round(x * 16) / 16;
      y = Math.round(y * 16) / 16;
    }
    return { x, y };
  };

  // 60fps canvas draw loop for live playhead indicator & crisp neon glow
  useEffect(() => {
    let raf = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
            canvas.width = width * dpr;
            canvas.height = height * dpr;
          }
          ctx.save();
          ctx.scale(dpr, dpr);

          // Background
          ctx.fillStyle = '#090d16';
          ctx.fillRect(0, 0, width, height);

          // Grid lines
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
          ctx.lineWidth = 1;
          for (let i = 0; i <= gridDivisionsX; i++) {
            const x = pad + (i / gridDivisionsX) * innerW;
            ctx.beginPath();
            ctx.moveTo(x, pad);
            ctx.lineTo(x, height - pad);
            ctx.stroke();
          }
          for (let j = 0; j <= gridDivisionsY; j++) {
            const y = pad + (j / gridDivisionsY) * innerH;
            ctx.beginPath();
            ctx.moveTo(pad, y);
            ctx.lineTo(width - pad, y);
            ctx.stroke();
          }

          // Optional secondary ghost curve (e.g. Gross Beat volume curve while editing time)
          if (secondaryPoints && secondaryPoints.length >= 2) {
            ctx.beginPath();
            for (let s = 0; s <= 120; s++) {
              const ph = s / 120;
              const v = evaluateCurve(secondaryPoints, ph);
              const pt = toCanvas(ph, v);
              if (s === 0) ctx.moveTo(pt.cx, pt.cy);
              else ctx.lineTo(pt.cx, pt.cy);
            }
            ctx.strokeStyle = `${secondaryColor}55`;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Primary filled gradient area
          if (sorted.length >= 2) {
            ctx.beginPath();
            const firstPt = toCanvas(0, evaluateCurve(sorted, 0));
            ctx.moveTo(pad, height - pad);
            ctx.lineTo(firstPt.cx, firstPt.cy);
            for (let s = 1; s <= 180; s++) {
              const ph = s / 180;
              const v = evaluateCurve(sorted, ph);
              const pt = toCanvas(ph, v);
              ctx.lineTo(pt.cx, pt.cy);
            }
            ctx.lineTo(width - pad, height - pad);
            ctx.closePath();

            const grad = ctx.createLinearGradient(0, pad, 0, height - pad);
            grad.addColorStop(0, `${color}3d`);
            grad.addColorStop(1, `${color}05`);
            ctx.fillStyle = grad;
            ctx.fill();

            // Primary neon stroke
            ctx.beginPath();
            for (let s = 0; s <= 180; s++) {
              const ph = s / 180;
              const v = evaluateCurve(sorted, ph);
              const pt = toCanvas(ph, v);
              if (s === 0) ctx.moveTo(pt.cx, pt.cy);
              else ctx.lineTo(pt.cx, pt.cy);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.shadowColor = color;
            ctx.shadowBlur = 7;
            ctx.stroke();
            ctx.shadowBlur = 0;
          }

          // Tension midpoint handles
          for (let i = 0; i < sorted.length - 1; i++) {
            const a = sorted[i];
            const b = sorted[i + 1];
            if (b.x - a.x < 0.04) continue;
            const midX = (a.x + b.x) / 2;
            const midY = evaluateCurve([a, b], midX);
            const pt = toCanvas(midX, midY);
            ctx.beginPath();
            ctx.arc(pt.cx, pt.cy, 3, 0, Math.PI * 2);
            ctx.fillStyle = '#0f172a';
            ctx.strokeStyle = `${color}aa`;
            ctx.lineWidth = 1.2;
            ctx.fill();
            ctx.stroke();
          }

          // Control point handles
          sorted.forEach((p, idx) => {
            const pt = toCanvas(p.x, p.y);
            ctx.beginPath();
            ctx.arc(pt.cx, pt.cy, dragState?.kind === 'point' && dragState.idx === idx ? 5.5 : 4.2, 0, Math.PI * 2);
            ctx.fillStyle = '#f8fafc';
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.fill();
            ctx.stroke();
          });

          // Live sweeping playhead dot
          if (getPhase) {
            const ph = getPhase();
            if (Number.isFinite(ph)) {
              const val = evaluateCurve(sorted, ph);
              const pt = toCanvas(ph, val);
              ctx.beginPath();
              ctx.moveTo(pt.cx, pad);
              ctx.lineTo(pt.cx, height - pad);
              ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
              ctx.lineWidth = 1;
              ctx.stroke();

              ctx.beginPath();
              ctx.arc(pt.cx, pt.cy, 4.5, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.shadowColor = color;
              ctx.shadowBlur = 10;
              ctx.fill();
              ctx.shadowBlur = 0;
            }
          }

          if (label) {
            ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
            ctx.font = '600 9px ui-monospace, monospace';
            ctx.fillText(label, pad + 4, pad + 11);
          }

          ctx.restore();
        }
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [sorted, secondaryPoints, color, secondaryColor, width, height, dragState, getPhase, label]);

  const getLocalPos = (e: React.PointerEvent | React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      cx: ((e.clientX - rect.left) / rect.width) * width,
      cy: ((e.clientY - rect.top) / rect.height) * height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    const { cx, cy } = getLocalPos(e);

    // 1. Check control points
    for (let i = 0; i < sorted.length; i++) {
      const pt = toCanvas(sorted[i].x, sorted[i].y);
      if (Math.hypot(cx - pt.cx, cy - pt.cy) <= 9) {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDragState({ kind: 'point', idx: i });
        return;
      }
    }

    // 2. Check tension midpoints
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      const midX = (a.x + b.x) / 2;
      const midY = evaluateCurve([a, b], midX);
      const pt = toCanvas(midX, midY);
      if (Math.hypot(cx - pt.cx, cy - pt.cy) <= 8) {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDragState({
          kind: 'tension',
          idx: i,
          startY: cy,
          startTension: a.tension ?? 0,
        });
        return;
      }
    }

    // 3. Click empty space => add new point
    const { x, y } = fromCanvas(cx, cy);
    const next = [...sorted, { x, y, tension: 0 }].sort((a, b) => a.x - b.x);
    const newIdx = next.findIndex((p) => p.x === x && p.y === y);
    onChange(next);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({ kind: 'point', idx: Math.max(0, newIdx) });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const { cx, cy } = getLocalPos(e);

    if (dragState.kind === 'point') {
      const { x, y } = fromCanvas(cx, cy);
      const next = sorted.map((p) => ({ ...p }));
      const idx = dragState.idx;
      if (idx === 0) {
        next[0].x = 0;
        next[0].y = y;
      } else if (idx === next.length - 1) {
        next[idx].x = 1;
        next[idx].y = y;
      } else {
        const minX = next[idx - 1].x + 0.005;
        const maxX = next[idx + 1].x - 0.005;
        next[idx].x = Math.max(minX, Math.min(maxX, x));
        next[idx].y = y;
      }
      onChange(next);
    } else if (dragState.kind === 'tension') {
      const dy = cy - dragState.startY;
      const nextTension = Math.max(-0.95, Math.min(0.95, dragState.startTension + dy / 75));
      const next = sorted.map((p, i) =>
        i === dragState.idx ? { ...p, tension: nextTension } : p
      );
      onChange(next);
    }
  };

  const handlePointerUp = () => {
    setDragState(null);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const { cx, cy } = getLocalPos(e);
    for (let i = 1; i < sorted.length - 1; i++) {
      const pt = toCanvas(sorted[i].x, sorted[i].y);
      if (Math.hypot(cx - pt.cx, cy - pt.cy) <= 10) {
        const next = sorted.filter((_, idx) => idx !== i);
        onChange(next);
        return;
      }
    }
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="rounded-md border border-slate-700/70 cursor-crosshair block shrink-0"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={handleContextMenu}
      title="Click to add point • Drag points • Drag midpoint dots to bend curve • Right-click point to delete"
    />
  );
};
