import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dices,
  Grid3X3,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { DrumRackDevice, MidiClip, MidiNote } from '../../types/daw';
import { uid } from '../../utils/dawDefaults';
import { generateEuclideanPattern } from '../../utils/generativeMusic';
import { ResizeHandle, useResizableNumber } from '../common/ResizeHandle';

interface StepRow {
  rowKey: string;
  trackId: string;
  clipId: string;
  label: string;
  sublabel: string;
  pitch: number;
  color: string;
  muted: boolean;
  volume: number;
  notes: MidiNote[];
}

export const ChannelRackView: React.FC = () => {
  const {
    tracks,
    swingAmount,
    setSwingAmount,
    updateTrack,
    updateClip,
    addMidiClip,
    addTrack,
    selectTrack,
    pushHistory,
    notify,
  } = useDawStore();

  const [stepCount, setStepCount] = useState<16 | 32>(16);
  const [liveStep, setLiveStep] = useState<number>(-1);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [graphMode, setGraphMode] = useState<'velocity' | 'chance' | 'repeats'>('velocity');
  const [eucPulses, setEucPulses] = useState(5);
  const [eucRotation, setEucRotation] = useState(0);

  const [labelWidth, setLabelWidth, resetLabelWidth] = useResizableNumber(
    'channelRack.labelWidth',
    202,
    148,
    340
  );
  const [graphHeight, setGraphHeight, resetGraphHeight] = useResizableNumber(
    'channelRack.graphHeight',
    76,
    48,
    220
  );
  const graphStartHeightRef = useRef(graphHeight);

  const startLabelWidthResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const origW = labelWidth;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      setLabelWidth(Math.max(148, Math.min(340, Math.round(origW + (ev.clientX - startX)))));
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

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (audioEngine.getIsPlaying()) {
        const beat = audioEngine.getPlayheadBeat();
        const step = Math.floor(beat * 4) % stepCount;
        setLiveStep(step);
      } else {
        setLiveStep(-1);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stepCount]);

  // Build FL-style rows: expand Drum Rack tracks into individual Drum Pad rows + show melodic MIDI tracks
  const rows = useMemo<StepRow[]>(() => {
    const out: StepRow[] = [];
    for (const t of tracks) {
      if (t.type !== 'midi' || t.frozen) continue;
      const firstClip = t.clips.find((c) => c.type === 'midi') as MidiClip | undefined;
      if (!firstClip) continue;

      const drumRack = t.devices.find((d) => d.type === 'drumrack') as DrumRackDevice | undefined;
      if (drumRack) {
        // Expose top 8 main drum pads as dedicated FL Channel Rack rows
        const mainPads = drumRack.params.pads.slice(0, 8);
        for (const pad of mainPads) {
          out.push({
            rowKey: `${t.id}_${pad.note}`,
            trackId: t.id,
            clipId: firstClip.id,
            label: pad.name,
            sublabel: t.name,
            pitch: pad.note,
            color: pad.color,
            muted: t.muted,
            volume: t.volume,
            notes: firstClip.notes.filter((n) => n.pitch === pad.note),
          });
        }
      } else {
        const defaultPitch = firstClip.notes[0]?.pitch ?? 60;
        out.push({
          rowKey: `${t.id}_melody`,
          trackId: t.id,
          clipId: firstClip.id,
          label: t.name,
          sublabel: firstClip.name,
          pitch: defaultPitch,
          color: t.color,
          muted: t.muted,
          volume: t.volume,
          notes: firstClip.notes,
        });
      }
    }
    return out;
  }, [tracks]);

  const activeRow = rows.find((r) => r.rowKey === selectedRowKey) || rows[0] || null;

  const getStepNote = (row: StepRow, stepIdx: number): MidiNote | undefined => {
    const beat = stepIdx * 0.25;
    return row.notes.find((n) => Math.abs(n.startBeat - beat) < 0.08);
  };

  const toggleStep = (row: StepRow, stepIdx: number, forceRemove = false) => {
    const trk = tracks.find((t) => t.id === row.trackId);
    const clip = trk?.clips.find((c) => c.id === row.clipId) as MidiClip | undefined;
    if (!trk || !clip) return;

    const beat = stepIdx * 0.25;
    const existing = clip.notes.find(
      (n) => Math.abs(n.startBeat - beat) < 0.08 && (row.rowKey.endsWith('_melody') || n.pitch === row.pitch)
    );

    let nextNotes: MidiNote[];
    if (existing || forceRemove) {
      nextNotes = clip.notes.filter((n) => n.id !== existing?.id);
    } else {
      const newNote: MidiNote = {
        id: uid('n'),
        pitch: row.pitch,
        startBeat: beat,
        durationBeats: 0.22,
        velocity: stepIdx % 4 === 0 ? 0.92 : 0.76,
      };
      nextNotes = [...clip.notes, newNote];
      audioEngine.liveNoteOn(row.trackId, row.pitch, newNote.velocity);
      window.setTimeout(() => audioEngine.liveNoteOff(row.trackId, row.pitch), 120);
    }

    const neededDur = Math.max(clip.durationBeats, stepCount * 0.25);
    updateClip(row.trackId, row.clipId, {
      notes: nextNotes,
      durationBeats: neededDur,
    } as Partial<MidiClip>);
    setSelectedRowKey(row.rowKey);
  };

  const updateStepParam = (
    row: StepRow,
    stepIdx: number,
    val: number
  ) => {
    const trk = tracks.find((t) => t.id === row.trackId);
    const clip = trk?.clips.find((c) => c.id === row.clipId) as MidiClip | undefined;
    if (!trk || !clip) return;
    const beat = stepIdx * 0.25;
    const existing = clip.notes.find(
      (n) => Math.abs(n.startBeat - beat) < 0.08 && (row.rowKey.endsWith('_melody') || n.pitch === row.pitch)
    );
    if (!existing) return;

    const nextNotes = clip.notes.map((n) => {
      if (n.id !== existing.id) return n;
      if (graphMode === 'velocity') return { ...n, velocity: Math.max(0.1, Math.min(1, val)) };
      if (graphMode === 'chance') return { ...n, chance: Math.max(0.05, Math.min(1, val)) };
      return { ...n, repeats: Math.max(1, Math.min(8, Math.round(val * 7) + 1)) };
    });
    updateClip(row.trackId, row.clipId, { notes: nextNotes } as Partial<MidiClip>);
  };

  const quickFillRow = (row: StepRow, mode: 'every2' | 'every4' | 'trap' | 'random' | 'clear') => {
    const trk = tracks.find((t) => t.id === row.trackId);
    const clip = trk?.clips.find((c) => c.id === row.clipId) as MidiClip | undefined;
    if (!trk || !clip) return;
    pushHistory();

    // Keep notes outside this pad's pitch (if drum pad) or outside stepCount
    const keep = clip.notes.filter((n) => {
      if (n.startBeat >= stepCount * 0.25) return true;
      if (!row.rowKey.endsWith('_melody') && n.pitch !== row.pitch) return true;
      return false;
    });

    const added: MidiNote[] = [];
    if (mode !== 'clear') {
      for (let s = 0; s < stepCount; s++) {
        let hit = false;
        let repeats = 1;
        if (mode === 'every2') hit = s % 2 === 0;
        else if (mode === 'every4') hit = s % 4 === 0;
        else if (mode === 'trap') {
          hit = s % 2 === 0 || s === 11 || s === 14 || s === 15;
          if (s === 14 || s === 15) repeats = 3;
        } else if (mode === 'random') {
          hit = Math.random() > 0.58;
        }
        if (hit) {
          added.push({
            id: uid('n'),
            pitch: row.pitch,
            startBeat: s * 0.25,
            durationBeats: 0.22,
            velocity: s % 4 === 0 ? 0.92 : 0.65 + Math.random() * 0.25,
            repeats,
          });
        }
      }
    }

    updateClip(row.trackId, row.clipId, {
      notes: [...keep, ...added],
      durationBeats: Math.max(clip.durationBeats, stepCount * 0.25),
    } as Partial<MidiClip>);
    notify(`Applied "${mode}" pattern to ${row.label}`, 'info');
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#080c15] overflow-hidden select-none">
      {/* FL Channel Rack Header Bar */}
      <div className="h-9 px-3 bg-[#101626] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Grid3X3 className="w-3.5 h-3.5 text-amber-400" />
          <span className="text-xs font-bold text-slate-100">
            Channel Rack & Step Sequencer
          </span>
          <span className="text-[10px] font-mono text-amber-300/80 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded">
            FL-Style Pattern Grid
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Step Length Toggle */}
          <div className="flex rounded overflow-hidden border border-slate-700 text-[10px] font-bold">
            {([16, 32] as const).map((cnt) => (
              <button
                key={cnt}
                onClick={() => setStepCount(cnt)}
                title={`Switch Step Sequencer grid length to ${cnt} steps (${cnt === 16 ? '1 Bar' : '2 Bars'})`}
                className={`px-2 py-0.5 ${
                  stepCount === cnt
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                {cnt} Steps
              </button>
            ))}
          </div>

          {/* FL Swing Knob/Slider */}
          <label
            title={`Global 16th-Note Groove Swing (${swingAmount}%) — delays off-beat steps`}
            className="flex items-center gap-1.5 text-[10px] text-slate-300 bg-slate-900 border border-slate-800 rounded px-2 py-0.5"
          >
            <span className="text-amber-300 font-bold">SWING</span>
            <input
              type="range"
              min={0}
              max={100}
              value={swingAmount}
              onChange={(e) => setSwingAmount(parseInt(e.target.value, 10))}
              className="w-16 h-1 accent-amber-400"
            />
            <span className="font-mono w-7 text-right">{swingAmount}%</span>
          </label>

          <button
            onClick={() => {
              const id = addTrack('midi', `Step Synth ${tracks.length + 1}`);
              addMidiClip(id, 0, 4);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/50 text-violet-200 hover:bg-violet-500/30 text-[10px] font-semibold"
          >
            <Plus className="w-3 h-3" /> Add Channel
          </button>
        </div>
      </div>

      {/* Main Step Grid */}
      <div className="flex-1 overflow-auto p-3 flex flex-col gap-2">
        {/* Live LED Playhead Strip */}
        <div className="flex items-center gap-2 pl-[214px] pr-2">
          <div
            className="flex-1 grid gap-1"
            style={{ gridTemplateColumns: `repeat(${stepCount}, minmax(22px, 1fr))` }}
          >
            {Array.from({ length: stepCount }).map((_, idx) => (
              <div
                key={idx}
                className={`h-1.5 rounded-full transition-colors ${
                  liveStep === idx
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                    : idx % 4 === 0
                      ? 'bg-slate-700'
                      : 'bg-slate-900'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Channel Rows */}
        {rows.map((row) => {
          const isSelected = activeRow?.rowKey === row.rowKey;
          return (
            <div
              key={row.rowKey}
              onClick={() => {
                setSelectedRowKey(row.rowKey);
                selectTrack(row.trackId);
              }}
              className={`flex items-center gap-2 p-1.5 rounded-lg border transition-colors ${
                isSelected
                  ? 'bg-[#131b2e] border-amber-400/55 shadow-[0_0_12px_rgba(245,158,11,0.12)]'
                  : 'bg-[#0d1322] border-slate-800/90 hover:border-slate-700'
              }`}
            >
              {/* Left Channel Strip Pill */}
              <div
                style={{ width: labelWidth }}
                className="shrink-0 flex items-center gap-1.5 relative pr-1"
              >
                <div
                  onPointerDown={startLabelWidthResize}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    resetLabelWidth();
                  }}
                  title="Drag to resize Channel label column (double-click to reset)"
                  className="absolute right-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-20 hover:bg-amber-400/60 rounded transition-colors"
                />
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    updateTrack(row.trackId, { muted: !row.muted });
                  }}
                  className={`w-3.5 h-3.5 rounded-full border shrink-0 ${
                    row.muted
                      ? 'bg-slate-900 border-slate-700'
                      : 'bg-emerald-400 border-emerald-300 shadow-[0_0_6px_#34d399]'
                  }`}
                  title="Mute / Unmute Channel"
                />

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    audioEngine.liveNoteOn(row.trackId, row.pitch, 0.9);
                    window.setTimeout(() => audioEngine.liveNoteOff(row.trackId, row.pitch), 140);
                  }}
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-[#182238] border border-slate-700/80 hover:border-cyan-400/50 text-left flex items-center justify-between gap-1"
                  style={{ borderLeft: `3px solid ${row.color}` }}
                  title="Click to audition sound"
                >
                  <span className="text-[11px] font-semibold text-slate-100 truncate">
                    {row.label}
                  </span>
                  <Volume2 className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                </button>

                {/* Quick Fill Mini Buttons */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    quickFillRow(row, 'every2');
                  }}
                  className="px-1 py-0.5 rounded bg-slate-900 border border-slate-800 text-[8px] font-mono text-slate-400 hover:text-cyan-200"
                  title="Fill every 2 steps (8th notes)"
                >
                  2s
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    quickFillRow(row, 'every4');
                  }}
                  className="px-1 py-0.5 rounded bg-slate-900 border border-slate-800 text-[8px] font-mono text-slate-400 hover:text-amber-200"
                  title="Fill every 4 steps (4-on-the-floor)"
                >
                  4s
                </button>
              </div>

              {/* 16 / 32 Step Pads (FL 4-Beat Alternating Color Groups) */}
              <div
                className="flex-1 grid gap-1"
                style={{ gridTemplateColumns: `repeat(${stepCount}, minmax(22px, 1fr))` }}
              >
                {Array.from({ length: stepCount }).map((_, idx) => {
                  const note = getStepNote(row, idx);
                  const active = Boolean(note);
                  const isBeatGroupB = Math.floor(idx / 4) % 2 === 1;
                  const isPlayhead = liveStep === idx;
                  const hasRatchet = (note?.repeats ?? 1) > 1;

                  return (
                    <button
                      key={idx}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleStep(row, idx, false);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleStep(row, idx, true);
                      }}
                      style={
                        active
                          ? {
                              backgroundColor: row.color,
                              opacity: 0.45 + (note?.velocity ?? 0.85) * 0.55,
                              boxShadow: isPlayhead
                                ? `0 0 12px ${row.color}`
                                : `0 0 6px ${row.color}66`,
                            }
                          : undefined
                      }
                      className={`h-8 rounded-[4px] border relative transition-all flex flex-col items-center justify-center ${
                        active
                          ? 'border-white/60 text-slate-950 font-bold'
                          : isBeatGroupB
                            ? 'bg-[#1a1829] border-violet-900/40 hover:border-slate-500'
                            : 'bg-[#121928] border-slate-800 hover:border-slate-500'
                      } ${isPlayhead && !active ? 'ring-1 ring-emerald-400/70' : ''}`}
                      title={`Step ${idx + 1} (Beat ${(idx * 0.25 + 1).toFixed(2)}) — Left-click toggle, Right-click clear`}
                    >
                      {hasRatchet && (
                        <span className="text-[8px] font-mono leading-none bg-slate-950/75 text-white px-0.5 rounded">
                          {note?.repeats}x
                        </span>
                      )}
                      {note && (note.chance ?? 1) < 0.99 && (
                        <span className="text-[7px] font-mono leading-none text-slate-950">
                          {Math.round((note.chance ?? 1) * 100)}%
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* FL Studio Graph Editor for Selected Row */}
        {activeRow && (
          <div className="mt-2 rounded-lg bg-[#0d1424] border border-amber-500/35 flex flex-col overflow-hidden">
            <ResizeHandle
              direction="vertical"
              accent="amber"
              title="Drag to resize Step Graph Editor height (double-click to reset)"
              onDragStart={() => {
                graphStartHeightRef.current = graphHeight;
              }}
              onDragDelta={(dy) => {
                setGraphHeight(Math.max(48, Math.min(220, graphStartHeightRef.current - dy)));
              }}
              onDoubleClick={resetGraphHeight}
            />
            <div className="p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-[11px] font-bold text-amber-200">
                  Graph Editor — {activeRow.label}
                </span>
                <div className="flex rounded overflow-hidden border border-slate-700 text-[9px] font-bold">
                  {(
                    [
                      { id: 'velocity', label: 'Velocity' },
                      { id: 'chance', label: 'Chance % (Bitwig)' },
                      { id: 'repeats', label: 'Ratchets 1x-8x' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setGraphMode(m.id)}
                      className={`px-2 py-0.5 ${
                        graphMode === m.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Euclidean Rhythm Generator (Bjorklund Pulses / Steps / Rotate) */}
                <div className="flex items-center gap-1 bg-slate-900 border border-cyan-500/35 rounded px-1.5 py-0.5 text-[9px]">
                  <span className="text-cyan-300 font-bold">EUCLID</span>
                  <input
                    type="number"
                    min={1}
                    max={stepCount}
                    value={eucPulses}
                    onChange={(e) => setEucPulses(Math.max(1, Math.min(stepCount, parseInt(e.target.value, 10) || 1)))}
                    className="w-8 bg-slate-950 text-cyan-200 font-mono text-center rounded"
                    title="Euclidean Pulses (k)"
                  />
                  <span className="text-slate-500">/ {stepCount}</span>
                  <span className="text-slate-500 ml-0.5">R:</span>
                  <input
                    type="number"
                    min={0}
                    max={stepCount - 1}
                    value={eucRotation}
                    onChange={(e) => setEucRotation(Math.max(0, Math.min(stepCount - 1, parseInt(e.target.value, 10) || 0)))}
                    className="w-7 bg-slate-950 text-violet-200 font-mono text-center rounded"
                    title="Rotation offset"
                  />
                  <button
                    onClick={() => {
                      const trk = tracks.find((t) => t.id === activeRow.trackId);
                      const clip = trk?.clips.find((c) => c.id === activeRow.clipId) as MidiClip | undefined;
                      if (!trk || !clip) return;
                      pushHistory();
                      const pattern = generateEuclideanPattern(eucPulses, stepCount, eucRotation);
                      const keep = clip.notes.filter((n) => {
                        if (n.startBeat >= stepCount * 0.25) return true;
                        if (!activeRow.rowKey.endsWith('_melody') && n.pitch !== activeRow.pitch) return true;
                        return false;
                      });
                      const added: MidiNote[] = [];
                      pattern.forEach((hit, s) => {
                        if (hit) {
                          added.push({
                            id: uid('n'),
                            pitch: activeRow.pitch,
                            startBeat: s * 0.25,
                            durationBeats: 0.22,
                            velocity: s % 4 === 0 ? 0.94 : 0.78,
                          });
                        }
                      });
                      updateClip(activeRow.trackId, activeRow.clipId, {
                        notes: [...keep, ...added],
                        durationBeats: Math.max(clip.durationBeats, stepCount * 0.25),
                      } as Partial<MidiClip>);
                      notify(`Generated Euclidean E(${eucPulses}, ${stepCount}, rot ${eucRotation}) on ${activeRow.label}`, 'success');
                    }}
                    className="px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950 font-bold hover:bg-cyan-400"
                  >
                    Apply
                  </button>
                </div>

                <button
                  onClick={() => quickFillRow(activeRow, 'trap')}
                  title="Fill selected row with a Trap hi-hat pattern including 3x ratchet rolls"
                  className="px-2 py-0.5 rounded bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 hover:bg-fuchsia-500/30 text-[10px] font-semibold"
                >
                  Trap Roll
                </button>
                <button
                  onClick={() => quickFillRow(activeRow, 'random')}
                  title="Generate a randomized rhythmic step pattern with dynamic velocities"
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25 text-[10px] font-semibold"
                >
                  <Dices className="w-3 h-3" /> Randomize
                </button>
                <button
                  onClick={() => quickFillRow(activeRow, 'clear')}
                  title="Clear all active steps on the selected row"
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-300 text-[10px]"
                >
                  <Trash2 className="w-3 h-3" /> Clear Row
                </button>
              </div>
            </div>

            <div className="flex items-end gap-1" style={{ paddingLeft: labelWidth + 6 }}>
              <div
                className="flex-1 grid gap-1 items-end"
                style={{
                  height: graphHeight,
                  gridTemplateColumns: `repeat(${stepCount}, minmax(22px, 1fr))`,
                }}
              >
                {Array.from({ length: stepCount }).map((_, idx) => {
                  const note = getStepNote(activeRow, idx);
                  const val = !note
                    ? 0
                    : graphMode === 'velocity'
                      ? note.velocity
                      : graphMode === 'chance'
                        ? note.chance ?? 1
                        : ((note.repeats ?? 1) - 1) / 7;
                  return (
                    <div
                      key={idx}
                      onClick={(e) => {
                        if (!note) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const norm = Math.max(0.05, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
                        updateStepParam(activeRow, idx, norm);
                      }}
                      className="h-full bg-slate-950/90 border border-slate-800/80 rounded-sm relative flex items-end cursor-ns-resize overflow-hidden"
                      title={
                        note
                          ? `Click height to set ${graphMode}`
                          : 'Activate step above to edit graph bar'
                      }
                    >
                      {note && (
                        <div
                          className="w-full transition-all"
                          style={{
                            height: `${Math.max(12, Math.round(val * 100))}%`,
                            backgroundColor:
                              graphMode === 'velocity'
                                ? activeRow.color
                                : graphMode === 'chance'
                                  ? '#22d3ee'
                                  : '#f59e0b',
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
