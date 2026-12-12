import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  ArrowDown,
  ArrowUp,
  Dices,
  FlipHorizontal2,
  Ghost,
  MousePointer2,
  Music,
  Pencil,
  Scissors,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { DrumRackDevice, MidiClip, MidiNote, ScaleDevice, Track } from '../../types/daw';
import { midiNoteToName } from '../../utils/audioUtils';
import { uid } from '../../utils/dawDefaults';
import { generateRiffMachineNotes } from '../../utils/generativeMusic';
import { CHORD_PRESETS, NOTE_NAMES, quantizePitchToScale, SCALES } from '../../utils/midiFxUtils';
import { ResizeHandle, useResizableNumber } from '../common/ResizeHandle';

const MIN_PITCH = 24; // C1
const MAX_PITCH = 88; // E6
const ROW_H = 20;
const BEAT_W = 88;

function isBlackKey(midi: number) {
  return [1, 3, 6, 8, 10].includes(midi % 12);
}

export const PianoRoll: React.FC<{ track: Track; clip: MidiClip }> = ({ track, clip }) => {
  const {
    tracks,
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

  // FL Studio Piano Roll Superpowers
  const [ghostNotesEnabled, setGhostNotesEnabled] = useState(true);
  const [scaleHighlight, setScaleHighlight] = useState(true);
  const [scaleSnap, setScaleSnap] = useState(false);
  const [scaleRoot, setScaleRoot] = useState<number>(9); // A
  const [scaleName, setScaleName] = useState<ScaleDevice['params']['scaleName']>('Minor');
  const [stampChord, setStampChord] = useState<string>('Single');
  const [laneMode, setLaneMode] = useState<'velocity' | 'chance' | 'repeats'>('velocity');

  const [keysWidth, setKeysWidth, resetKeysWidth] = useResizableNumber(
    'pianoRoll.keysWidth',
    82,
    60,
    180
  );
  const [laneHeight, setLaneHeight, resetLaneHeight] = useResizableNumber(
    'pianoRoll.laneHeight',
    64,
    44,
    220
  );
  const laneStartHeightRef = useRef(laneHeight);

  const startKeysWidthResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const origW = keysWidth;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      setKeysWidth(Math.max(60, Math.min(180, Math.round(origW + (ev.clientX - startX)))));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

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

  // Ghost Notes from all OTHER overlapping MIDI tracks (FL Studio's signature melody aid!)
  const ghostNotes = useMemo(() => {
    if (!ghostNotesEnabled || drumRack) return [];
    const out: Array<{ id: string; pitch: number; startBeat: number; durationBeats: number; color: string }> = [];
    const clipEnd = clip.startBeat + clip.durationBeats;
    for (const other of tracks) {
      if (other.id === track.id || other.type !== 'midi') continue;
      if (other.devices.some((d) => d.type === 'drumrack')) continue;
      for (const c of other.clips) {
        if (c.type !== 'midi') continue;
        if (c.startBeat + c.durationBeats <= clip.startBeat || c.startBeat >= clipEnd) continue;
        for (const n of c.notes) {
          const relStart = c.startBeat + n.startBeat - clip.startBeat;
          if (relStart + n.durationBeats <= 0 || relStart >= clip.durationBeats) continue;
          out.push({
            id: `${other.id}_${n.id}`,
            pitch: n.pitch,
            startBeat: Math.max(0, relStart),
            durationBeats: Math.min(clip.durationBeats - Math.max(0, relStart), n.durationBeats),
            color: other.color,
          });
        }
      }
    }
    return out;
  }, [ghostNotesEnabled, drumRack, tracks, track.id, clip.startBeat, clip.durationBeats]);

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

  // Auto-scroll vertically to center on clip's notes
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

  // Live 60fps playhead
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
  const scaleIntervals = SCALES[scaleName] || SCALES.Minor;

  const snapVal = (v: number) =>
    snapGrid === 'off' ? Math.max(0, v) : Math.max(0, Math.round(v / snapStep) * snapStep);

  const createNoteAtPointer = (clientX: number, clientY: number) => {
    if (!gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const beat = Math.max(0, Math.floor((x / BEAT_W) / snapStep) * snapStep);
    const row = Math.floor(y / ROW_H);
    let pitch = pitches[row];
    if (pitch === undefined) return;

    if (scaleSnap && !drumRack) {
      pitch = quantizePitchToScale(pitch, scaleRoot, scaleName);
    }

    const clampedStart = Math.min(Math.max(0, clip.durationBeats - 0.125), beat);
    const dur = Math.max(0.25, snapStep);

    // Chord Stamp support (FL Studio Stamp Tool!)
    const offsets = stampChord === 'Single' ? [0] : CHORD_PRESETS[stampChord] || [0];
    for (const off of offsets) {
      const p = Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch + off));
      addMidiNote(track.id, clip.id, {
        pitch: p,
        startBeat: clampedStart,
        durationBeats: dur,
        velocity: 0.85,
      });
      audioEngine.liveNoteOn(track.id, p, 0.82);
      window.setTimeout(() => audioEngine.liveNoteOff(track.id, p), 220);
    }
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
      let nextPitch = pitches[nextRow] ?? drag.origPitch;
      if (scaleSnap && !drumRack) {
        nextPitch = quantizePitchToScale(nextPitch, scaleRoot, scaleName);
      }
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

  // ==================== FL STUDIO MIDI SUPERPOWER TRANSFORMERS ====================

  const handleQuantize = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    const quantized = clip.notes.map((n) => ({
      ...n,
      startBeat: Math.max(0, Math.round(n.startBeat / snapStep) * snapStep),
      durationBeats: Math.max(snapStep, Math.round(n.durationBeats / snapStep) * snapStep),
    }));
    updateClip(track.id, clip.id, { notes: quantized } as Partial<MidiClip>);
    notify(`Quantized ${clip.notes.length} notes`, 'info');
  };

  const handleStrum = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    // Group notes starting within 0.05b of each other and stagger by ascending pitch
    const sorted = [...clip.notes].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
    const out: MidiNote[] = [];
    let i = 0;
    while (i < sorted.length) {
      const chord: MidiNote[] = [sorted[i]];
      let j = i + 1;
      while (j < sorted.length && Math.abs(sorted[j].startBeat - sorted[i].startBeat) < 0.05) {
        chord.push(sorted[j]);
        j++;
      }
      chord.forEach((n, idx) => {
        const shift = idx * 0.045;
        out.push({
          ...n,
          startBeat: Math.min(clip.durationBeats - 0.1, n.startBeat + shift),
          durationBeats: Math.max(0.1, n.durationBeats - shift * 0.5),
        });
      });
      i = j;
    }
    updateClip(track.id, clip.id, { notes: out } as Partial<MidiClip>);
    notify('Applied FL Strumizer to chords', 'success');
  };

  const handleHumanize = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    const out = clip.notes.map((n) => ({
      ...n,
      startBeat: Math.max(0, Math.min(clip.durationBeats - 0.05, n.startBeat + (Math.random() - 0.5) * 0.04)),
      velocity: Math.max(0.25, Math.min(1, n.velocity + (Math.random() - 0.5) * 0.18)),
    }));
    updateClip(track.id, clip.id, { notes: out } as Partial<MidiClip>);
    notify('Humanized note timing & velocity', 'success');
  };

  const handleChop = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    const out: MidiNote[] = [];
    for (const n of clip.notes) {
      if (n.durationBeats >= 0.25) {
        const half = n.durationBeats / 2;
        out.push({ ...n, durationBeats: half * 0.96 });
        out.push({
          ...n,
          id: uid('n'),
          startBeat: n.startBeat + half,
          durationBeats: half * 0.96,
          velocity: Math.max(0.25, n.velocity * 0.9),
        });
      } else {
        out.push(n);
      }
    }
    updateClip(track.id, clip.id, { notes: out } as Partial<MidiClip>);
    notify(`Chopped notes in half (${out.length} notes)`, 'info');
  };

  const handleLegato = () => {
    if (clip.notes.length < 2) return;
    pushHistory();
    const starts = Array.from(new Set(clip.notes.map((n) => Math.round(n.startBeat * 100) / 100))).sort(
      (a, b) => a - b
    );
    const out = clip.notes.map((n) => {
      const s = Math.round(n.startBeat * 100) / 100;
      const nextStart = starts.find((st) => st > s + 0.01) ?? clip.durationBeats;
      return { ...n, durationBeats: Math.max(0.125, nextStart - n.startBeat) };
    });
    updateClip(track.id, clip.id, { notes: out } as Partial<MidiClip>);
    notify('Applied Legato (extended notes to next attack)', 'info');
  };

  const handleFlipHorizontal = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    const out = clip.notes.map((n) => ({
      ...n,
      startBeat: Math.max(0, clip.durationBeats - (n.startBeat + n.durationBeats)),
    }));
    updateClip(track.id, clip.id, { notes: out } as Partial<MidiClip>);
    notify('Flipped / Reversed MIDI pattern horizontally', 'info');
  };

  const handleTranspose = (semitones: number) => {
    if (clip.notes.length === 0) return;
    pushHistory();
    const out = clip.notes.map((n) => ({
      ...n,
      pitch: Math.max(MIN_PITCH, Math.min(MAX_PITCH, n.pitch + semitones)),
    }));
    updateClip(track.id, clip.id, { notes: out } as Partial<MidiClip>);
  };

  const handleClearNotes = () => {
    if (clip.notes.length === 0) return;
    pushHistory();
    updateClip(track.id, clip.id, { notes: [] } as Partial<MidiClip>);
  };

  const handleRiffMachine = (style: 'melody' | 'chords' | 'bassline' | 'arp') => {
    pushHistory();
    const generated = generateRiffMachineNotes(scaleRoot, scaleName, clip.durationBeats, style);
    updateClip(track.id, clip.id, { notes: generated } as Partial<MidiClip>);
    notify(
      `FL Riff Machine: generated ${style} (${generated.length} notes in ${NOTE_NAMES[scaleRoot]} ${scaleName})`,
      'success'
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-[#090d16] overflow-hidden select-none">
      {/* Piano Roll Toolbar (Ableton + FL Studio + Bitwig) */}
      <div className="min-h-8 px-2.5 py-1 bg-[#101625] border-b border-slate-800 flex items-center justify-between gap-2 text-[10px] shrink-0 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: clip.color }} />
          <span className="font-semibold text-slate-100 truncate max-w-[110px]">{clip.name}</span>

          {/* Draw vs Select */}
          <div className="flex rounded overflow-hidden border border-slate-700">
            <button
              onClick={() => setTool('draw')}
              className={`flex items-center gap-0.5 px-1.5 py-0.5 font-semibold ${
                tool === 'draw' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-900 text-slate-400'
              }`}
              title="Pencil Draw Tool"
            >
              <Pencil className="w-2.5 h-2.5" /> Draw
            </button>
            <button
              onClick={() => setTool('select')}
              className={`flex items-center gap-0.5 px-1.5 py-0.5 font-semibold ${
                tool === 'select' ? 'bg-violet-500 text-slate-950' : 'bg-slate-900 text-slate-400'
              }`}
              title="Select Tool"
            >
              <MousePointer2 className="w-2.5 h-2.5" /> Sel
            </button>
          </div>

          {/* FL Chord Stamp Tool */}
          {!drumRack && (
            <label className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-400">
              <Music className="w-2.5 h-2.5 text-violet-400" />
              <select
                value={stampChord}
                onChange={(e) => setStampChord(e.target.value)}
                className="bg-transparent text-violet-200 font-semibold focus:outline-none"
                title="FL Stamp Tool: Click grid to paint Single notes or full Chords"
              >
                <option value="Single">Single Note</option>
                {Object.keys(CHORD_PRESETS).map((k) => (
                  <option key={k} value={k}>
                    Stamp: {k}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* FL Ghost Notes & Scale Highlighting */}
          {!drumRack && (
            <>
              <button
                onClick={() => setGhostNotesEnabled((v) => !v)}
                className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border font-semibold ${
                  ghostNotesEnabled
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-500'
                }`}
                title="FL Studio Ghost Notes: Show notes from other MIDI tracks in background"
              >
                <Ghost className="w-2.5 h-2.5" /> Ghosts
              </button>

              <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-700 rounded px-1 py-0.5">
                <button
                  onClick={() => setScaleHighlight((v) => !v)}
                  className={`px-1 rounded text-[9px] font-bold ${
                    scaleHighlight ? 'bg-indigo-500/30 text-indigo-200' : 'text-slate-500'
                  }`}
                  title="Highlight Scale Rows"
                >
                  Scale
                </button>
                <select
                  value={scaleRoot}
                  onChange={(e) => setScaleRoot(parseInt(e.target.value, 10))}
                  title="Select Musical Root Key for Scale Highlighting, Scale Snap & Riff Machine"
                  className="bg-transparent text-cyan-200 font-bold focus:outline-none"
                >
                  {NOTE_NAMES.map((n, i) => (
                    <option key={n} value={i}>
                      {n}
                    </option>
                  ))}
                </select>
                <select
                  value={scaleName}
                  onChange={(e) => setScaleName(e.target.value as ScaleDevice['params']['scaleName'])}
                  title="Select Musical Scale / Mode for Highlighting, Snap & Riff Machine"
                  className="bg-transparent text-indigo-200 focus:outline-none max-w-[76px]"
                >
                  {Object.keys(SCALES).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => setScaleSnap((v) => !v)}
                  className={`px-1 rounded text-[9px] font-bold ${
                    scaleSnap ? 'bg-emerald-500/30 text-emerald-200' : 'text-slate-500 hover:text-slate-300'
                  }`}
                  title="Snap drawn & dragged notes strictly into selected scale"
                >
                  Snap
                </button>
              </div>
            </>
          )}

          {/* FL / Ableton MIDI Tools */}
          <button
            onClick={() => setFold((v) => !v)}
            title="Ableton Fold: Hide unused piano rows and show only pitches containing notes"
            className={`px-1.5 py-0.5 rounded font-semibold border ${
              fold
                ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            Fold
          </button>
          <button
            onClick={handleQuantize}
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-200"
            title="Quantize to Snap Grid"
          >
            <AlignCenterHorizontal className="w-2.5 h-2.5" /> Qtz
          </button>
          <button
            onClick={handleStrum}
            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-200 hover:border-amber-400/50"
            title="FL Strumizer: Stagger chord notes naturally"
          >
            Strum
          </button>
          <button
            onClick={handleHumanize}
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-200 hover:border-emerald-400/50"
            title="Humanize velocity & micro-timing"
          >
            <Dices className="w-2.5 h-2.5" /> Hum
          </button>
          <button
            onClick={handleChop}
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-pink-200 hover:border-pink-400/50"
            title="FL Chopper: Split notes in half"
          >
            <Scissors className="w-2.5 h-2.5" /> Chop
          </button>
          <button
            onClick={handleLegato}
            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-200 hover:border-sky-400/50"
            title="Legato: Extend every note to next note"
          >
            Legato
          </button>
          <button
            onClick={handleFlipHorizontal}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-200"
            title="Reverse / Flip MIDI Notes"
          >
            <FlipHorizontal2 className="w-2.5 h-2.5" />
          </button>
          <button
            onClick={() => handleTranspose(12)}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-200"
            title="Transpose +1 Octave"
          >
            <ArrowUp className="w-2.5 h-2.5" />
          </button>
          <button
            onClick={() => handleTranspose(-12)}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-200"
            title="Transpose -1 Octave"
          >
            <ArrowDown className="w-2.5 h-2.5" />
          </button>
          <button
            onClick={handleClearNotes}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-300"
            title="Clear All Notes"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>

          {/* FL Studio Riff Machine Generator */}
          {!drumRack && (
            <select
              defaultValue=""
              onChange={(e) => {
                const v = e.target.value as 'melody' | 'chords' | 'bassline' | 'arp' | '';
                if (v) handleRiffMachine(v);
                e.target.value = '';
              }}
              className="bg-amber-500/15 border border-amber-400/50 text-amber-200 rounded px-1.5 py-0.5 font-semibold text-[10px] cursor-pointer focus:outline-none"
              title="FL Studio Riff Machine: Generate instant melodies, chords, basslines or arps in the active scale"
            >
              <option value="" disabled>
                ⚡ Riff Machine...
              </option>
              <option value="melody">Generate Melody</option>
              <option value="chords">Generate Chords</option>
              <option value="bassline">Generate Bassline</option>
              <option value="arp">Generate Arp</option>
            </select>
          )}
        </div>

        <button
          onClick={() => bounceClipToNewTrack(track.id, clip.id)}
          title="Bounce this MIDI clip through its Instrument & full FX chain to a new Audio Track"
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 font-semibold shrink-0"
        >
          <Sparkles className="w-3 h-3" /> Render Clip
        </button>
      </div>

      {/* Main Scrollable Grid */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-auto relative"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div className="flex" style={{ width: totalWidth + keysWidth, height: totalHeight }}>
          {/* Sticky Piano Keys */}
          <div
            style={{ width: keysWidth }}
            className="sticky left-0 z-20 bg-[#0d1320] border-r border-slate-800 shrink-0 relative"
          >
            <div
              onPointerDown={startKeysWidthResize}
              onDoubleClick={(e) => {
                e.stopPropagation();
                resetKeysWidth();
              }}
              title="Drag to resize Piano Keys / Drum Pad column (double-click to reset)"
              className="absolute right-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-30 hover:bg-cyan-400/60 transition-colors"
            />
            {pitches.map((p) => {
              const black = isBlackKey(p);
              const pad = drumRack?.params.pads.find((dp) => dp.note === p);
              const isC = p % 12 === 0;
              const rel = ((p - scaleRoot) % 12 + 12) % 12;
              const inScale = scaleHighlight && !drumRack && scaleIntervals.includes(rel);
              const isRoot = scaleHighlight && !drumRack && rel === 0;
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
                      : isRoot
                        ? 'bg-cyan-950/80 text-cyan-200 font-bold border-l-2 border-l-cyan-400'
                        : black
                          ? 'bg-[#0b101b] text-slate-500 hover:bg-cyan-500/25'
                          : inScale
                            ? 'bg-[#18233a] text-indigo-100 hover:bg-cyan-500/30'
                            : isC
                              ? 'bg-[#1d2840] text-cyan-200 font-bold hover:bg-cyan-500/30'
                              : 'bg-[#151e30] text-slate-300 hover:bg-cyan-500/30'
                  }`}
                >
                  <span className="truncate flex-1 pr-1 text-[9px] font-sans">
                    {pad ? pad.name : isRoot ? `${NOTE_NAMES[scaleRoot]}★` : isC ? midiNoteToName(p) : ''}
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
            {/* Row backgrounds with Scale Highlighting */}
            {pitches.map((p, idx) => {
              const rel = ((p - scaleRoot) % 12 + 12) % 12;
              const inScale = scaleHighlight && !drumRack && scaleIntervals.includes(rel);
              const isRoot = scaleHighlight && !drumRack && rel === 0;
              return (
                <div
                  key={p}
                  style={{ top: idx * ROW_H, height: ROW_H }}
                  className={`absolute left-0 right-0 border-b border-slate-800/45 pointer-events-none ${
                    isRoot
                      ? 'bg-cyan-500/[0.08]'
                      : inScale
                        ? 'bg-indigo-500/[0.05]'
                        : isBlackKey(p)
                          ? 'bg-[#070a11]'
                          : 'bg-[#0b101a]'
                  }`}
                />
              );
            })}

            {/* Vertical beat lines */}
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

            {/* FL Studio Ghost Notes Layer */}
            {ghostNotes.map((gn) => {
              const rowIdx = pitchToRowIdx.get(gn.pitch);
              if (rowIdx === undefined) return null;
              return (
                <div
                  key={gn.id}
                  style={{
                    top: rowIdx * ROW_H + 3,
                    left: gn.startBeat * BEAT_W,
                    width: Math.max(8, gn.durationBeats * BEAT_W - 1),
                    height: ROW_H - 6,
                    backgroundColor: gn.color,
                  }}
                  className="absolute rounded-[2px] opacity-20 border border-white/20 pointer-events-none"
                />
              );
            })}

            {/* Live sweeping Playhead */}
            <div
              ref={playheadRef}
              style={{ display: 'none' }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-cyan-300 shadow-[0_0_8px_#22d3ee] pointer-events-none z-20"
            />

            {/* Active Notes */}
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
                  className="absolute rounded-[3px] border border-white/50 cursor-grab active:cursor-grabbing flex items-center justify-between px-1 overflow-hidden z-10"
                >
                  <span className="text-[9px] font-bold text-slate-950 truncate pointer-events-none">
                    {midiNoteToName(n.pitch)}
                    {(n.repeats ?? 1) > 1 ? ` ×${n.repeats}` : ''}
                    {(n.chance ?? 1) < 0.99 ? ` ${Math.round((n.chance ?? 1) * 100)}%` : ''}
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

      {/* Vertical Resize Handle above Expression Lane */}
      <ResizeHandle
        direction="vertical"
        accent="violet"
        title="Drag to resize Velocity / Chance / Ratchet lane (double-click to reset)"
        onDragStart={() => {
          laneStartHeightRef.current = laneHeight;
        }}
        onDragDelta={(dy) => {
          setLaneHeight(Math.max(44, Math.min(220, laneStartHeightRef.current - dy)));
        }}
        onDoubleClick={resetLaneHeight}
      />

      {/* Bottom Interactive Expression Lane: Velocity / Bitwig Chance % / Bitwig Ratchet Repeats */}
      <div
        style={{ height: laneHeight }}
        className="bg-[#0b101b] border-t border-slate-800 flex items-stretch shrink-0"
      >
        <div
          style={{ width: keysWidth }}
          className="shrink-0 border-r border-slate-800 p-1 flex flex-col justify-center gap-0.5 bg-[#0e1422] relative"
        >
          <div
            onPointerDown={startKeysWidthResize}
            onDoubleClick={(e) => {
              e.stopPropagation();
              resetKeysWidth();
            }}
            title="Drag to resize column width (double-click to reset)"
            className="absolute right-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-20 hover:bg-cyan-400/60 transition-colors"
          />
            {(
              [
                { id: 'velocity', label: 'Velocity', color: 'text-cyan-300', tip: 'Edit per-note MIDI Velocity (loudness / dynamics)' },
                { id: 'chance', label: 'Chance %', color: 'text-emerald-300', tip: 'Bitwig Note Probability: chance (%) each note triggers on playback' },
                { id: 'repeats', label: 'Ratchet ×', color: 'text-amber-300', tip: 'Bitwig Note Repeats: subdivide note into 1x–8x trap/glitch ratchets' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setLaneMode(m.id)}
                title={m.tip}
                className={`text-left px-1.5 py-0.2 rounded text-[8px] font-bold ${
                  laneMode === m.id
                    ? `bg-slate-800 ${m.color}`
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
        </div>

        <div className="flex-1 overflow-x-auto relative">
          <div className="relative h-full" style={{ width: totalWidth }}>
            {clip.notes.map((n) => {
              const norm =
                laneMode === 'velocity'
                  ? n.velocity
                  : laneMode === 'chance'
                    ? n.chance ?? 1
                    : ((n.repeats ?? 1) - 1) / 7;
              const barColor =
                laneMode === 'velocity'
                  ? clip.color
                  : laneMode === 'chance'
                    ? '#34d399'
                    : '#f59e0b';
              return (
                <div
                  key={n.id}
                  style={{ left: n.startBeat * BEAT_W + 2, width: 12 }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const v = Math.max(0.05, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
                    if (laneMode === 'velocity') {
                      updateMidiNote(track.id, clip.id, n.id, { velocity: v });
                    } else if (laneMode === 'chance') {
                      updateMidiNote(track.id, clip.id, n.id, { chance: v });
                    } else {
                      updateMidiNote(track.id, clip.id, n.id, {
                        repeats: Math.max(1, Math.min(8, Math.round(v * 7) + 1)),
                      });
                    }
                  }}
                  className="absolute top-1 bottom-1 flex items-end cursor-ns-resize group"
                  title={`${midiNoteToName(n.pitch)} — Click height to edit ${laneMode}`}
                >
                  <div
                    className="w-2 rounded-t-sm transition-all group-hover:brightness-125"
                    style={{
                      height: `${Math.max(14, Math.round(norm * 100))}%`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
