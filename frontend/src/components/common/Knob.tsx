import React, { useRef } from 'react';

interface KnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue?: number;
  step?: number;
  unit?: string;
  color?: string;
  size?: number;
  log?: boolean;
  tooltip?: string;
  format?: (v: number) => string;
  onChange: (val: number) => void;
}

export const Knob: React.FC<KnobProps> = ({
  label,
  value,
  min,
  max,
  defaultValue,
  unit = '',
  color = '#22d3ee',
  size = 38,
  log = false,
  tooltip,
  format,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startNorm: number } | null>(null);

  const toNorm = (v: number) => {
    const clamped = Math.max(min, Math.min(max, v));
    if (log && min > 0) {
      return Math.log(clamped / min) / Math.log(max / min);
    }
    return (clamped - min) / Math.max(1e-9, max - min);
  };

  const fromNorm = (n: number) => {
    const c = Math.max(0, Math.min(1, n));
    if (log && min > 0) {
      return min * Math.pow(max / min, c);
    }
    return min + c * (max - min);
  };

  const norm = toNorm(value);
  const startAngle = -135;
  const sweep = 270;
  const angle = startAngle + norm * sweep;

  const r = size / 2 - 4;
  const cx = size / 2;
  const cy = size / 2;

  const polarToCartesian = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const describeArc = (a0: number, a1: number) => {
    const p0 = polarToCartesian(a0);
    const p1 = polarToCartesian(a1);
    const largeArc = Math.abs(a1 - a0) > 180 ? 1 : 0;
    return `M ${p0.x} ${p0.y} A ${r} ${r} 0 ${largeArc} 1 ${p1.x} ${p1.y}`;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startNorm: norm };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const sens = e.shiftKey ? 450 : 140;
    const dy = dragRef.current.startY - e.clientY;
    const nextNorm = Math.max(0, Math.min(1, dragRef.current.startNorm + dy / sens));
    onChange(fromNorm(nextNorm));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const displayVal = format
    ? format(value)
    : Math.abs(value) >= 1000
      ? `${(value / 1000).toFixed(1)}k${unit}`
      : Math.abs(value) >= 10
        ? `${Math.round(value)}${unit}`
        : `${value.toFixed(2)}${unit}`;

  const tip = polarToCartesian(angle);

  return (
    <div className="flex flex-col items-center gap-0.5 select-none">
      <div
        className="relative cursor-ns-resize touch-none"
        style={{ width: size, height: size }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => {
          if (defaultValue !== undefined) onChange(defaultValue);
        }}
        title={
          tooltip
            ? `${label}: ${displayVal} — ${tooltip} (Drag vertically, Shift=fine, Dbl-click=reset)`
            : `${label}: ${displayVal} — Drag vertically · Shift for fine · Double-click to reset`
        }
      >
        <svg width={size} height={size}>
          <path
            d={describeArc(startAngle, startAngle + sweep)}
            fill="none"
            stroke="#232f48"
            strokeWidth={3}
            strokeLinecap="round"
          />
          {norm > 0.005 && (
            <path
              d={describeArc(startAngle, angle)}
              fill="none"
              stroke={color}
              strokeWidth={3}
              strokeLinecap="round"
              style={{ filter: `drop-shadow(0 0 3px ${color}88)` }}
            />
          )}
          <circle cx={cx} cy={cy} r={r - 4} fill="#111827" stroke="#2c3a57" strokeWidth={1} />
          <line
            x1={cx}
            y1={cy}
            x2={cx + (tip.x - cx) * 0.62}
            y2={cy + (tip.y - cy) * 0.62}
            stroke="#e2e8f0"
            strokeWidth={2}
            strokeLinecap="round"
          />
        </svg>
      </div>
      <span className="text-[10px] font-medium text-slate-400 leading-none truncate max-w-[54px]">
        {label}
      </span>
      <span className="text-[9px] font-mono text-slate-300 leading-none">{displayVal}</span>
    </div>
  );
};
