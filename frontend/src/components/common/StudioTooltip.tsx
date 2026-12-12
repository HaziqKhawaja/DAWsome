import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface ActiveTooltip {
  text: string;
  shortcut?: string;
  targetRect: DOMRect;
}

const SHORTCUT_RE = /\s*\(((?:Cmd|Ctrl|Shift|Alt|Opt)\+[^)]+|Space|Tab|Esc|Enter|Delete|Backspace|Press [A-Z0-9])\)\s*$/i;

function splitShortcut(raw: string, explicitShortcut?: string | null): { text: string; shortcut?: string } {
  if (explicitShortcut) {
    return { text: raw.trim(), shortcut: explicitShortcut.trim() };
  }
  const m = raw.match(SHORTCUT_RE);
  if (m) {
    const cleaned = raw.slice(0, m.index).trim().replace(/[—–-]\s*$/, '').trim();
    const sc = m[1].replace(/^Press\s+/i, '');
    return { text: cleaned || raw.trim(), shortcut: sc };
  }
  return { text: raw.trim() };
}

function claimTooltipText(el: HTMLElement): { text: string; shortcut?: string } | null {
  const nativeTitle = el.getAttribute('title');
  if (nativeTitle && nativeTitle.trim()) {
    el.setAttribute('data-tooltip', nativeTitle);
    el.removeAttribute('title');
  }
  const raw = el.getAttribute('data-tooltip');
  if (!raw || !raw.trim()) return null;
  return splitShortcut(raw, el.getAttribute('data-shortcut'));
}

export const StudioTooltip: React.FC = () => {
  const [tip, setTip] = useState<ActiveTooltip | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; placement: 'top' | 'bottom' } | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const hoveredElRef = useRef<HTMLElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const lastHiddenAtRef = useRef<number>(0);

  useEffect(() => {
    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const hideNow = () => {
      clearTimer();
      if (hoveredElRef.current) {
        hoveredElRef.current = null;
      }
      setTip((curr) => {
        if (curr) lastHiddenAtRef.current = performance.now();
        return null;
      });
    };

    const onPointerOver = (e: PointerEvent) => {
      // Never show tooltips while dragging a knob, clip, or resize handle
      if (e.buttons !== 0) {
        hideNow();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;

      const el = target.closest('[data-tooltip], [title]') as HTMLElement | null;
      if (!el) {
        hideNow();
        return;
      }

      const parsed = claimTooltipText(el);
      if (!parsed) {
        hideNow();
        return;
      }

      if (hoveredElRef.current === el) {
        // Keep text synced if React updated dynamic title
        setTip((curr) =>
          curr && (curr.text !== parsed.text || curr.shortcut !== parsed.shortcut)
            ? { ...curr, text: parsed.text, shortcut: parsed.shortcut }
            : curr
        );
        return;
      }

      clearTimer();
      hoveredElRef.current = el;

      // Warm-hover fast path: if user just moved between neighboring toolbar buttons, show nearly instantly
      const warm = performance.now() - lastHiddenAtRef.current < 380;
      const delay = warm ? 55 : 220;

      showTimerRef.current = window.setTimeout(() => {
        if (hoveredElRef.current !== el || !el.isConnected) return;
        const fresh = claimTooltipText(el);
        if (!fresh) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        setTip({
          text: fresh.text,
          shortcut: fresh.shortcut,
          targetRect: rect,
        });
      }, delay);
    };

    const onPointerOut = (e: PointerEvent) => {
      const el = hoveredElRef.current;
      if (!el) return;
      const related = e.relatedTarget as Node | null;
      if (related && el.contains(related)) return;
      hideNow();
    };

    const onImmediateDismiss = () => hideNow();

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', onImmediateDismiss, true);
    document.addEventListener('wheel', onImmediateDismiss, { capture: true, passive: true });
    document.addEventListener('scroll', onImmediateDismiss, { capture: true, passive: true });
    window.addEventListener('blur', onImmediateDismiss);
    document.addEventListener('keydown', onImmediateDismiss, true);

    return () => {
      clearTimer();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', onImmediateDismiss, true);
      document.removeEventListener('wheel', onImmediateDismiss, true);
      document.removeEventListener('scroll', onImmediateDismiss, true);
      window.removeEventListener('blur', onImmediateDismiss);
      document.removeEventListener('keydown', onImmediateDismiss, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !boxRef.current) {
      setPos(null);
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bw = boxRef.current.offsetWidth;
    const bh = boxRef.current.offsetHeight;
    const r = tip.targetRect;
    const gap = 8;

    // Prefer below for top-bar elements; above when near bottom of viewport
    let placement: 'top' | 'bottom' = r.top < 72 ? 'bottom' : 'top';
    let top = placement === 'top' ? r.top - bh - gap : r.bottom + gap;

    if (placement === 'top' && top < 8) {
      placement = 'bottom';
      top = r.bottom + gap;
    } else if (placement === 'bottom' && top + bh > vh - 8) {
      placement = 'top';
      top = Math.max(8, r.top - bh - gap);
    }

    const centerX = r.left + r.width / 2;
    const left = Math.max(8, Math.min(vw - bw - 8, centerX - bw / 2));

    setPos({ left, top, placement });
  }, [tip]);

  if (!tip) return null;

  return createPortal(
    <div
      ref={boxRef}
      role="tooltip"
      style={{
        left: pos ? `${Math.round(pos.left)}px` : '-9999px',
        top: pos ? `${Math.round(pos.top)}px` : '-9999px',
        opacity: pos ? 1 : 0,
      }}
      className="fixed z-[9999] pointer-events-none max-w-[290px] px-2.5 py-1.5 rounded-md bg-[#0b1220]/96 border border-cyan-400/45 shadow-[0_8px_24px_rgba(0,0,0,0.65),0_0_12px_rgba(34,211,238,0.18)] backdrop-blur-md text-[11px] leading-snug text-slate-100 flex items-center gap-2 transition-opacity duration-75"
    >
      <span className="font-medium">{tip.text}</span>
      {tip.shortcut && (
        <kbd className="shrink-0 px-1.5 py-0.5 rounded bg-slate-900 border border-cyan-400/35 font-mono text-[9px] font-bold text-cyan-300">
          {tip.shortcut}
        </kbd>
      )}
    </div>,
    document.body
  );
};
