import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlignCenterHorizontal, MousePointer2, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { DrumRackDevice, MidiClip, MidiNote, Track } from '../../types/daw';
import { midiNoteToName } from '../../utils/audioUtils';

const MIN_PITCH = 24; // C1
const MAX_PITCH = 88; // E6
const ROW_H = 20;
const BEAT_W = 88;

function isBlackKey(midi: number) {
  return [1, 3, 6, 8, 10].includes(midi % 12);
}

export const PianoRoll: React.FC<{ track: Track; clip: MidiClip }> = ({ track, clip }) => {
  const {
    addMidiNote,
    updateMidiNote,
    deleteMidiNote,
    updateClip,
    bounceClipToNewTrack,
    snapGrid,
    pushHistory,
    notify,
  } = useDawStore();

  const [tool, setTool] = useState<'draw' | 'select'>('draw');
  const [fold, setFold] = useState(false);

  const [drag, setDrag] = useState<
    | {
        mode: 'move' | 'resize';
        noteId: string;
        startX: number;
        startY: number;
        origStart: number;
        origDur: number;
        origPitch: number;
      }
    | null
  >(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);

  const drumRack = track.devices.find((d) => d.type === 'drumrack') as DrumRackDevice | undefined;

  const snapStep = useMemo(() => {
    switch (snapGrid) {
      case '1/32':
        return 0.125;
      case '1/16':
        return 0.25;
      case '1/8':
        return 0.5;
      case '1/4':
        return 1;
      case '1/2':
        return 2;
      case '1bar':
        return 4;
      default:
        return 0.25;
    }
  }, [snapGrid]);

  const pitches = useMemo(() => {
    const all: number[] = [];
    for (let p = MAX_PITCH; p >= MIN_PITCH; p--) all.push(p);
    if (!fold) return all;

    const used = new Set<number>(clip.notes.map((n) => n.pitch));
    if (drumRack) {
      drumRack.params.pads.forEach((pad) => used.add(pad.note));
    }
    if (used.size === 0) return all.filter((p) => p >= 48 && p <= 72);
    return all.filter((p) => used.has(p));
  }, [fold, clip.notes, drumRack]);

  const pitchToRowIdx = useMemo(() => {
    const map = new Map<number, number>();
    pitches.forEach((p, idx) => map.set(p, idx));
    return map;
  }, [pitches]);

  // Auto-scroll vertically to center on the clip's notes (or Drum Rack pads / C4) when clip opens!
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || pitches.length === 0) return;

    let targetPitch = drumRack ? 42 : 62;
    if (clip.notes.length > 0) {
      const avg = clip.notes.reduce((sum, n) => sum + n.pitch, 0) / clip.notes.length;
      targetPitch = Math.round(avg);
    }
    const rowIdx = pitches.findIndex((p) => p <= targetPitch);
    const centerY = (rowIdx >= 0 ? rowIdx : Math.floor(pitches.length / 2)) * ROW_H;
    el.scrollTop = Math.max(0, centerY - el.clientHeight / 2 + ROW_H);
  }, [clip.id, fold]);

  // Live 60fps playhead inside the Piano Roll
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = playheadRef.current;
      if (el) {
        const beat = audioEngine.getPlayheadBeat();
        const rel = beat - clip.startBeat;
        if (rel >= 0 && rel <= clip.durationBeats) {
          el.style.display = 'block';
          el.style.transform = `translateX(${rel * BEAT_W}px)`;
        } else {
          el.style.display = 'none';
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [clip.startBeat, clip.durationBeats]);

  const totalWidth = Math.max(4, Math.ceil(clip.durationBeats)) * BEAT_W;
  const totalHeight = pitches.length * ROW_H;

  const snapVal = (v: number) =>
    snapGrid === 'off' ? Math.max(0, v) : Math.max(0, Math.round(v / snapStep) * snapStep);

  const createNoteAtPointer = (clientX: number, clientY: number) => {
    if (!gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const beat = Math.max(0, Math.floor((x / BEAT_W) / snapStep) * snapStep);
    const row = Math.floor(y / ROW_H);
    const pitch = pitches[row];
    if (pitch === undefined) return;

    const clampedStart = Math.min(Math.max(0, clip.durationBeats - 0.125), beat);
    const dur = Math.max(0.25, snapStep);

    addMidiNote(track.id, clip.id, {
      pitch,
      startBeat: clampedStart,
      durationBeats: dur,
      velocity: 0.85,
    });
    audioEngine.liveNoteOn(track.id, pitch, 0.85);
    window.setTimeout(() => audioEngine.liveNoteOff(track.id, pitch), 180);
  };

  const handleGridPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (tool === 'draw') {
      createNoteAtPointer(e.clientX, e.clientY);
    }
  };

  const handleGridDoubleClick = (e: React.MouseEvent) => {
    if (tool === 'select') {
      createNoteAtPointer(e.clientX, e.clientY);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dxBeats = (e.clientX - drag.startX) / BEAT_W;
    const dyRows = Math.round((e.clientY - drag.startY) / ROW_H);

    if (drag.mode === 'move') {
      const nextStart = snapVal(drag.origStart + dxBeats);
      const origRow = pitchToRowIdx.get(drag.origPitch) ?? 0;
      const nextRow = Math.max(0, Math.min(pitches.length - 1, origRow + dyRows));
      const nextPitch = pitches[nextRow] ?? drag.origPitch;
      updateMidiNote(track.id, clip.id, drag.noteId, {
        startBeat: Math.min(clip.durationBeats - 0.125, nextStart),
        pitch: nextPitch,
      });
    } else {
      const nextDur = Math.max(0.125, snapVal(drag.origDur + dxBeats));
      updateMidiNote(track.id, clip.id, drag.noteId, { durationBeats: nextDur });
    }
  };

  const handlePointerUp = () => setDrag(null);

  const handleQuantize = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    const quantized = clip.notes.map((n) => ({
      ...n,
      startBeat: Math.max(0, Math.round(n.startBeat / snapStep) * snapStep),
      durationBeats: Math.max(snapStep, Math.round(n.durationBeats / snapStep) * snapStep),
    }));
    updateClip(track.id, clip.id, { notes: quantized } as Partial<MidiClip>);
    notify(`Quantized ${clip.notes.length} notes to ${snapGrid === 'off' ? '1/16' : snapGrid}`, 'info');
  };

  const handleClearNotes = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    updateClip(track.id, clip.id, { notes: [] } as Partial<MidiClip>);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#090d16] overflow-hidden select-none">
      {/* Piano Roll Toolbar */}
      <div className="h-8 px-3 bg-[#101625] border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: clip.color }} />
          <span className="font-semibold text-slate-100 truncate">{clip.name}</span>
          <span className="text-slate-500 font-mono shrink-0">
            {clip.notes.length} notes • {clip.durationBeats}b
          </span>

          {/* Tool Switcher: Draw vs Select */}
          <div className="flex rounded overflow-hidden border border-slate-700 ml-2">
            <button
              onClick={() => setTool('draw')}
              className={`flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold ${
                tool === 'draw'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
              title="Pencil Draw Tool: Single-click grid to add notes"
            >
              <Pencil className="w-3 h-3" /> Draw
            </button>
            <button
              onClick={() => setTool('select')}
              className={`flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold ${
                tool === 'select'
                  ? 'bg-violet-500 text-slate-950'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
              title="Select Tool: Double-click grid to add notes"
            >
              <MousePointer2 className="w-3 h-3" /> Select
            </button>
          </div>

          <button
            onClick={() => setFold((v) => !v)}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
              fold
                ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title="Fold view to show only rows with notes (or Drum Rack pads)"
          >
            Fold
          </button>

          <button
            onClick={handleQuantize}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200 text-[10px] font-medium"
            title="Quantize notes to active Snap Grid"
          >
            <AlignCenterHorizontal className="w-3 h-3" /> Quantize
          </button>

          <button
            onClick={handleClearNotes}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 text-[10px]"
            title="Clear all notes in this clip"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] text-slate-500 hidden xl:inline">
            Click grid to draw • Drag note to move • Right-click or double-click note to delete
          </span>
          <button
            onClick={() => bounceClipToNewTrack(track.id, clip.id)}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 text-[10px] font-semibold"
          >
            <Sparkles className="w-3 h-3" /> Render Clip
          </button>
        </div>
      </div>

      {/* Main Scrollable Grid */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-auto relative"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div className="flex" style={{ width: totalWidth + 82, height: totalHeight }}>
          {/* Sticky Piano Keys */}
          <div className="w-[82px] sticky left-0 z-20 bg-[#0d1320] border-r border-slate-800 shrink-0">
            {pitches.map((p) => {
              const black = isBlackKey(p);
              const pad = drumRack?.params.pads.find((dp) => dp.note === p);
              const isC = p % 12 === 0;
              return (
                <div
                  key={p}
                  onMouseDown={() => audioEngine.liveNoteOn(track.id, p, 0.85)}
                  onMouseUp={() => audioEngine.liveNoteOff(track.id, p)}
                  onMouseLeave={() => audioEngine.liveNoteOff(track.id, p)}
                  style={{ height: ROW_H }}
                  className={`px-1.5 flex items-center justify-between border-b border-slate-800/70 cursor-pointer text-[9px] font-mono ${
                    pad
                      ? 'bg-[#192136] text-rose-200 hover:bg-rose-500/30'
                      : black
                        ? 'bg-[#0b101b] text-slate-500 hover:bg-cyan-500/25'
                        : isC
                          ? 'bg-[#1d2840] text-cyan-200 font-bold hover:bg-cyan-500/30'
                          : 'bg-[#151e30] text-slate-300 hover:bg-cyan-500/30'
                  }`}
                >
                  <span className="truncate max-w-[48px] text-[9px] font-sans">
                    {pad ? pad.name : isC ? midiNoteToName(p) : ''}
                  </span>
                  <span className="opacity-65">{midiNoteToName(p)}</span>
                </div>
              );
            })}
          </div>

          {/* Note Grid */}
          <div
            ref={gridRef}
            className={`relative ${tool === 'draw' ? 'cursor-crosshair' : 'cursor-default'}`}
            style={{ width: totalWidth, height: totalHeight }}
            onPointerDown={handleGridPointerDown}
            onDoubleClick={handleGridDoubleClick}
          >
            {/* Row backgrounds */}
            {pitches.map((p, idx) => (
              <div
                key={p}
                style={{ top: idx * ROW_H, height: ROW_H }}
                className={`absolute left-0 right-0 border-b border-slate-800/45 pointer-events-none ${
                  p % 12 === 0
                    ? 'bg-[#11192b]'
                    : isBlackKey(p)
                      ? 'bg-[#080b13]'
                      : 'bg-[#0c111d]'
                }`}
              />
            ))}

            {/* Vertical beat/sub-beat lines */}
            {Array.from({ length: Math.ceil(clip.durationBeats) * 4 + 1 }).map((_, stepIdx) => {
              const beat = stepIdx * 0.25;
              const isBar = beat % 4 === 0;
              const isBeat = beat % 1 === 0;
              return (
                <div
                  key={stepIdx}
                  style={{ left: beat * BEAT_W }}
                  className={`absolute top-0 bottom-0 pointer-events-none ${
                    isBar
                      ? 'border-l border-cyan-500/35'
                      : isBeat
                        ? 'border-l border-slate-700/70'
                        : 'border-l border-slate-800/40'
                  }`}
                />
              );
            })}

            {/* Live sweeping Playhead */}
            <div
              ref={playheadRef}
              style={{ display: 'none' }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-cyan-300 shadow-[0_0_8px_#22d3ee] pointer-events-none z-20"
            />

            {/* Notes */}
            {clip.notes.map((n: MidiNote) => {
              const rowIdx = pitchToRowIdx.get(n.pitch);
              if (rowIdx === undefined) return null;
              const top = rowIdx * ROW_H + 1;
              const left = n.startBeat * BEAT_W;
              const width = Math.max(12, n.durationBeats * BEAT_W - 1);
              return (
                <div
                  key={n.id}
                  style={{
                    top,
                    left,
                    width,
                    height: ROW_H - 2,
                    backgroundColor: clip.color,
                    opacity: 0.45 + n.velocity * 0.55,
                    boxShadow: `0 0 8px ${clip.color}66`,
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 2) return;
                    e.stopPropagation();
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    setDrag({
                      mode: 'move',
                      noteId: n.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origStart: n.startBeat,
                      origDur: n.durationBeats,
                      origPitch: n.pitch,
                    });
                    audioEngine.liveNoteOn(track.id, n.pitch, n.velocity);
                    window.setTimeout(() => audioEngine.liveNoteOff(track.id, n.pitch), 140);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    deleteMidiNote(track.id, clip.id, n.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    deleteMidiNote(track.id, clip.id, n.id);
                  }}
                  className="absolute rounded-[3px] border border-white/50 cursor-grab active:cursor-grabbing flex items-center px-1 overflow-hidden z-10"
                >
                  <span className="text-[9px] font-bold text-slate-950 truncate pointer-events-none">
                    {midiNoteToName(n.pitch)}
                  </span>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      setDrag({
                        mode: 'resize',
                        noteId: n.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origStart: n.startBeat,
                        origDur: n.durationBeats,
                        origPitch: n.pitch,
                      });
                    }}
                    className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize hover:bg-white/40"
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Velocity Strip */}
      <div className="h-11 bg-[#0b101b] border-t border-slate-800 flex items-end px-2 gap-1 overflow-x-auto shrink-0">
        <span className="text-[9px] font-mono text-slate-500 self-center w-[70px] shrink-0">
          VELOCITY
        </span>
        <div className="relative flex-1 h-9">
          {clip.notes.map((n) => (
            <div
              key={n.id}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0.15, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
                updateMidiNote(track.id, clip.id, n.id, { velocity: ratio });
              }}
              style={{ left: n.startBeat * BEAT_W, height: '100%' }}
              className="absolute bottom-0 w-3 flex items-end cursor-ns-resize"
              title={`Velocity: ${Math.round(n.velocity * 127)} (Click to adjust)`}
            >
              <div
                className="w-1.5 rounded-t"
                style={{
                  height: `${Math.max(15, n.velocity * 100)}%`,
                  backgroundColor: clip.color,
                }}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
