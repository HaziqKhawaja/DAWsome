import React, { useCallback, useEffect, useState } from 'react';

export function useResizableNumber(
  storageKey: string,
  defaultValue: number,
  min: number,
  max: number
): [number, React.Dispatch<React.SetStateAction<number>>, () => void] {
  const [value, setValue] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(`dawsome.layout.${storageKey}`);
      if (raw !== null) {
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed)) {
          return Math.max(min, Math.min(max, parsed));
        }
      }
    } catch {
      // Ignore storage errors (e.g., private browsing)
    }
    return defaultValue;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(`dawsome.layout.${storageKey}`, String(Math.round(value)));
    } catch {
      // Ignore storage errors
    }
  }, [storageKey, value]);

  const reset = useCallback(() => setValue(defaultValue), [defaultValue]);

  return [value, setValue, reset];
}

interface ResizeHandleProps {
  /** 'horizontal' drags left/right (changes width, col-resize); 'vertical' drags up/down (changes height, row-resize) */
  direction: 'horizontal' | 'vertical';
  /** Called on every pointer move with delta pixels from drag start (dx for horizontal, dy for vertical) */
  onDragDelta: (deltaPx: number) => void;
  /** Called once when dragging begins so parent can capture starting size */
  onDragStart?: () => void;
  /** Called when dragging ends */
  onDragEnd?: () => void;
  /** Double-click to reset panel to its default size */
  onDoubleClick?: () => void;
  /** Optional tooltip */
  title?: string;
  /** Optional extra positioning/styling classes */
  className?: string;
  /** Accent color variant */
  accent?: 'cyan' | 'amber' | 'violet' | 'emerald';
}

const ACCENT_LINE: Record<NonNullable<ResizeHandleProps['accent']>, string> = {
  cyan: 'group-hover:bg-cyan-400/80 data-[dragging=true]:bg-cyan-400 data-[dragging=true]:shadow-[0_0_10px_rgba(34,211,238,0.85)]',
  amber: 'group-hover:bg-amber-400/80 data-[dragging=true]:bg-amber-400 data-[dragging=true]:shadow-[0_0_10px_rgba(245,158,11,0.85)]',
  violet: 'group-hover:bg-violet-400/80 data-[dragging=true]:bg-violet-400 data-[dragging=true]:shadow-[0_0_10px_rgba(168,85,247,0.85)]',
  emerald: 'group-hover:bg-emerald-400/80 data-[dragging=true]:bg-emerald-400 data-[dragging=true]:shadow-[0_0_10px_rgba(52,211,153,0.85)]',
};

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  direction,
  onDragDelta,
  onDragStart,
  onDragEnd,
  onDoubleClick,
  title,
  className = '',
  accent = 'cyan',
}) => {
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const startCoord = direction === 'horizontal' ? e.clientX : e.clientY;
    setDragging(true);
    onDragStart?.();

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const curr = direction === 'horizontal' ? ev.clientX : ev.clientY;
      onDragDelta(curr - startCoord);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      setDragging(false);
      onDragEnd?.();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isHorizontal = direction === 'horizontal';
  const defaultTitle =
    title ||
    (isHorizontal
      ? 'Drag to resize width (double-click to reset)'
      : 'Drag to resize height (double-click to reset)');

  return (
    <div
      role="separator"
      aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
      title={defaultTitle}
      onPointerDown={handlePointerDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClick?.();
      }}
      data-dragging={dragging ? 'true' : 'false'}
      className={`group relative shrink-0 select-none touch-none flex items-center justify-center z-30 ${
        isHorizontal
          ? 'w-[6px] -mx-[2px] cursor-col-resize'
          : 'h-[6px] -my-[2px] cursor-row-resize'
      } ${className}`}
    >
      {/* Crisp divider line that lights up on hover/drag */}
      <div
        data-dragging={dragging ? 'true' : 'false'}
        className={`transition-colors duration-100 rounded-full ${
          isHorizontal
            ? 'w-[2px] h-full bg-slate-800/80'
            : 'h-[2px] w-full bg-slate-800/80'
        } ${ACCENT_LINE[accent]}`}
      />
      {/* Subtle center grip pill */}
      <div
        data-dragging={dragging ? 'true' : 'false'}
        className={`pointer-events-none absolute rounded-full bg-slate-600/60 group-hover:bg-cyan-300 data-[dragging=true]:bg-cyan-300 transition-all ${
          isHorizontal ? 'w-[3px] h-7' : 'h-[3px] w-9'
        }`}
      />
    </div>
  );
};
