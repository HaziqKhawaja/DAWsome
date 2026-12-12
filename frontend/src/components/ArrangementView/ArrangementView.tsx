import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  AudioWaveform,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Drum,
  Flag,
  Folder,
  FolderOutput,
  FolderPlus,
  GitFork,
  Layers,
  ListTree,
  Mic,
  Move,
  Music,
  Music2,
  Music4,
  Plus,
  RefreshCcw,
  Repeat,
  Scissors,
  Send,
  Snowflake,
  Sparkles,
  Trash2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { AudioAsset, AudioClip, AutomationTarget, Clip, MidiClip, Track } from '../../types/daw';
import { AUTOMATION_TARGETS } from '../../utils/automationUtils';
import { useResizableNumber } from '../common/ResizeHandle';
import { AutomationOverlay } from './AutomationOverlay';

const TOTAL_BARS = 32;
const TOTAL_BEATS = TOTAL_BARS * 4;

const AudioClipWaveform: React.FC<{
  clip: AudioClip;
  asset?: AudioAsset;
  bpm: number;
  width: number;
  height: number;
}> = ({ clip, asset, bpm, width, height }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !asset) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = Math.max(10, Math.floor(width));
    const h = Math.max(20, Math.floor(height));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const peaks = clip.reversed ? [...asset.peaks].reverse() : asset.peaks;
    const mid = h / 2;
    const gainScale = Math.min(1.5, clip.gain ?? 1);
    const beatsPerSec = bpm / 60;
    const rate = Math.max(
      0.25,
      Math.min(4.0, (clip.playbackRate || 1) * Math.pow(2, (clip.pitchSemitones || 0) / 12))
    );
    const assetDur = Math.max(0.01, asset.durationSec);
    const loopLenBeats = clip.loop
      ? Math.max(0.25, clip.loopLengthBeats || clip.durationBeats)
      : clip.durationBeats;

    ctx.fillStyle = `${clip.color}cc`;
    const numCols = Math.min(w, Math.max(80, Math.floor(w)));
    const colW = w / numCols;

    for (let i = 0; i < numCols; i++) {
      const beatInClip = (i / numCols) * clip.durationBeats;
      const beatInCycle = clip.loop ? beatInClip % loopLenBeats : beatInClip;
      let secInAsset = (clip.offsetSec || 0) + (beatInCycle / beatsPerSec) * rate;
      if (clip.loop) {
        secInAsset = ((secInAsset % assetDur) + assetDur) % assetDur;
      }
      if (secInAsset < 0 || secInAsset >= assetDur) continue;
      const idx = Math.min(peaks.length - 1, Math.floor((secInAsset / assetDur) * peaks.length));
      const amp = Math.min(1, peaks[idx] * gainScale) * (h * 0.43);
      ctx.fillRect(i * colW, mid - amp, Math.max(1, colW - 0.3), Math.max(1.5, amp * 2));
    }

    // Draw loop cycle boundaries if clip is looped
    if (clip.loop && loopLenBeats > 0 && clip.durationBeats > loopLenBeats + 0.01) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      for (let b = loopLenBeats; b < clip.durationBeats - 0.01; b += loopLenBeats) {
        const x = (b / clip.durationBeats) * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }, [
    asset,
    bpm,
    clip.color,
    clip.gain,
    clip.reversed,
    clip.offsetSec,
    clip.playbackRate,
    clip.pitchSemitones,
    clip.durationBeats,
    clip.loop,
    clip.loopLengthBeats,
    width,
    height,
  ]);

  return <canvas ref={ref} style={{ width, height }} className="block pointer-events-none" />;
};

const MidiClipPreview: React.FC<{ clip: MidiClip; width: number; height: number }> = ({
  clip,
  width,
  height,
}) => {
  const { minP, spanP } = useMemo(() => {
    if (clip.notes.length === 0) return { minP: 48, spanP: 24 };
    const ps = clip.notes.map((n) => n.pitch);
    const min = Math.min(...ps) - 2;
    const max = Math.max(...ps) + 2;
    return { minP: min, spanP: Math.max(12, max - min) };
  }, [clip.notes]);

  const slip = clip.contentOffsetBeats || 0;
  const loopLen = clip.loop ? Math.max(0.25, clip.loopLengthBeats || clip.durationBeats) : clip.durationBeats;
  const totalCycles = clip.loop ? Math.ceil(clip.durationBeats / loopLen) : 1;

  const renderedNotes = useMemo(() => {
    const out: Array<{ key: string; start: number; dur: number; pitch: number; vel: number }> = [];
    for (let k = 0; k < totalCycles; k++) {
      const cycleStart = k * loopLen;
      for (const n of clip.notes) {
        const start = clip.loop
          ? cycleStart + ((((n.startBeat + slip) % loopLen) + loopLen) % loopLen)
          : n.startBeat + slip;
        if (start + n.durationBeats <= 0 || start >= clip.durationBeats) continue;
        const clampedStart = Math.max(0, start);
        const clampedEnd = Math.min(clip.durationBeats, start + n.durationBeats);
        if (clampedEnd <= clampedStart) continue;
        out.push({
          key: `${n.id}_${k}`,
          start: clampedStart,
          dur: clampedEnd - clampedStart,
          pitch: n.pitch,
          vel: n.velocity,
        });
      }
    }
    return out;
  }, [clip.notes, clip.loop, clip.durationBeats, loopLen, totalCycles, slip]);

  const loopMarkers = useMemo(() => {
    if (!clip.loop || clip.durationBeats <= loopLen + 0.01) return [];
    const xs: number[] = [];
    for (let b = loopLen; b < clip.durationBeats - 0.01; b += loopLen) {
      xs.push((b / clip.durationBeats) * width);
    }
    return xs;
  }, [clip.loop, clip.durationBeats, loopLen, width]);

  return (
    <svg width={width} height={height} className="block pointer-events-none">
      {renderedNotes.map((n) => {
        const x = (n.start / Math.max(0.25, clip.durationBeats)) * width;
        const w = Math.max(3, (n.dur / Math.max(0.25, clip.durationBeats)) * width - 1);
        const y = height - 4 - ((n.pitch - minP) / spanP) * (height - 8);
        return (
          <rect
            key={n.key}
            x={x}
            y={Math.max(2, y)}
            width={w}
            height={3.2}
            rx={1}
            fill={clip.color}
            fillOpacity={0.55 + n.vel * 0.45}
          />
        );
      })}
      {loopMarkers.map((x, idx) => (
        <line
          key={idx}
          x1={x}
          y1={0}
          x2={x}
          y2={height}
          stroke="rgba(34, 211, 238, 0.55)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      ))}
    </svg>
  );
};

interface ContextMenuState {
  x: number;
  y: number;
  trackId: string;
  clip: Clip;
}

export const ArrangementView: React.FC = () => {
  const {
    bpm,
    tracks,
    masterTrack,
    assets,
    selectedTrackId,
    selectedTrackIds,
    selectedClipId,
    pixelsPerBeat,
    snapGrid,
    loopEnabled,
    loopStartBeat,
    loopEndBeat,
    automationMode,
    toggleAutomationMode,
    markers,
    addMarker,
    deleteMarker,
    toggleTakeLanes,
    addTakeLaneFromCurrent,
    promoteTakeClipToMain,
    deleteTakeLane,
    upsertTempoAutomationPoint,
    deleteTempoAutomationPoint,
    backendHealth,
    selectTrack,
    selectClip,
    addTrack,
    addReturnTrack,
    deleteTrack,
    updateTrack,
    updateMasterTrack,
    setTrackSend,
    setTrackAutomationTarget,
    upsertAutomationPoint,
    deleteAutomationPoint,
    clearAutomationLane,
    createSubmixFromTracks,
    assignTrackToSubmix,
    unpackSubmix,
    toggleSubmixCollapsed,
    addMidiClip,
    updateClip,
    moveClip,
    deleteClip,
    duplicateClip,
    splitClipAtBeat,
    reverseAudioClip,
    toggleClipLoop,
    pushHistory,
    freezeTrack,
    unfreezeTrack,
    flattenTrack,
    bounceClipToNewTrack,
    consolidateClip,
    separateClipStems,
    convertClipAudioToMidi,
    importAudioFileToTrack,
    seekBeat,
    setLoopRange,
  } = useDawStore();

  const playheadRef = useRef<HTMLDivElement | null>(null);
  const meterRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const masterMeterLRef = useRef<HTMLDivElement | null>(null);
  const masterMeterRRef = useRef<HTMLDivElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);

  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [submixMenu, setSubmixMenu] = useState<{ x: number; y: number; track: Track } | null>(null);
  const [dragFileOver, setDragFileOver] = useState(false);

  // Resizable Track Header Column & Master Track Row Height
  const [headerWidth, setHeaderWidth, resetHeaderWidth] = useResizableNumber(
    'arrangement.headerWidth',
    256,
    190,
    420
  );
  const [masterHeight, setMasterHeight, resetMasterHeight] = useResizableNumber(
    'arrangement.masterHeight',
    74,
    68,
    220
  );

  const startHeaderWidthResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const origW = headerWidth;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      setHeaderWidth(Math.max(190, Math.min(420, origW + (ev.clientX - startX))));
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

  const startTrackHeightResize = (e: React.PointerEvent, track: Track) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const origH = automationMode ? Math.max(92, track.height) : track.height;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      const nextH = Math.max(56, Math.min(260, Math.round(origH + (ev.clientY - startY))));
      updateTrack(track.id, { height: nextH });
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

  const startMasterHeightResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const origH = masterHeight;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      setMasterHeight(Math.max(68, Math.min(220, Math.round(origH - (ev.clientY - startY)))));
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

  const [clipDrag, setClipDrag] = useState<
    | {
        mode: 'move' | 'resize-left' | 'resize-right' | 'slip';
        trackId: string;
        clipId: string;
        clipType: 'audio' | 'midi';
        startX: number;
        origStart: number;
        origDur: number;
        origOffsetSec: number;
        origContentOffsetBeats: number;
        playbackRate: number;
        pitchSemitones: number;
        loop: boolean;
        assetDurationSec: number;
      }
    | null
  >(null);

  const [loopDrag, setLoopDrag] = useState<
    | { mode: 'move' | 'left' | 'right'; startX: number; origStart: number; origEnd: number }
    | null
  >(null);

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
        return 0;
    }
  }, [snapGrid]);

  const snapBeat = (b: number) =>
    snapStep > 0 ? Math.max(0, Math.round(b / snapStep) * snapStep) : Math.max(0, b);

  // 60fps playhead & track peak meter animation loop (zero React re-renders!)
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const beat = audioEngine.getPlayheadBeat();
      if (playheadRef.current) {
        playheadRef.current.style.transform = `translateX(${beat * pixelsPerBeat}px)`;
      }
      for (const trk of tracks) {
        const el = meterRefs.current[trk.id];
        if (el) {
          const [l, r] = audioEngine.getTrackMeter(trk.id);
          const peak = Math.min(1, Math.max(l, r));
          el.style.height = `${Math.round(peak * 100)}%`;
        }
      }
      const [ml, mr] = audioEngine.getMasterMeter();
      if (masterMeterLRef.current) {
        masterMeterLRef.current.style.height = `${Math.round(Math.min(1, ml) * 100)}%`;
      }
      if (masterMeterRRef.current) {
        masterMeterRRef.current.style.height = `${Math.round(Math.min(1, mr) * 100)}%`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pixelsPerBeat, tracks]);

  // Close context menus on outside click
  useEffect(() => {
    const close = () => {
      setCtxMenu(null);
      setSubmixMenu(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const totalWidth = TOTAL_BEATS * pixelsPerBeat;

  const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const beat = snapBeat(x / pixelsPerBeat);
    seekBeat(beat);
  };

  const handleTimelinePointerMove = (e: PointerEvent) => {
    if (clipDrag) {
      const dxBeats = (e.clientX - clipDrag.startX) / pixelsPerBeat;
      const beatsPerSec = bpm / 60;
      const effRate = Math.max(
        0.25,
        Math.min(4.0, (clipDrag.playbackRate || 1) * Math.pow(2, (clipDrag.pitchSemitones || 0) / 12))
      );

      if (clipDrag.mode === 'move') {
        const nextStart = e.shiftKey
          ? Math.max(0, clipDrag.origStart + dxBeats)
          : snapBeat(clipDrag.origStart + dxBeats);
        moveClip(clipDrag.trackId, clipDrag.trackId, clipDrag.clipId, nextStart);
      } else if (clipDrag.mode === 'resize-right') {
        const rawDur = clipDrag.origDur + dxBeats;
        const nextDur = Math.max(0.25, e.shiftKey ? rawDur : snapBeat(rawDur));
        updateClip(clipDrag.trackId, clipDrag.clipId, { durationBeats: nextDur });
      } else if (clipDrag.mode === 'resize-left') {
        const origEnd = clipDrag.origStart + clipDrag.origDur;
        const rawStart = clipDrag.origStart + dxBeats;
        const snappedStart = e.shiftKey ? rawStart : snapBeat(rawStart);
        const nextStart = Math.max(0, Math.min(origEnd - 0.25, snappedStart));
        const deltaBeats = nextStart - clipDrag.origStart;
        const nextDur = Math.max(0.25, origEnd - nextStart);

        if (clipDrag.clipType === 'audio') {
          const rawOff = clipDrag.origOffsetSec + (deltaBeats / beatsPerSec) * effRate;
          const nextOff =
            clipDrag.loop && clipDrag.assetDurationSec > 0
              ? ((rawOff % clipDrag.assetDurationSec) + clipDrag.assetDurationSec) %
                clipDrag.assetDurationSec
              : Math.max(0, rawOff);
          updateClip(clipDrag.trackId, clipDrag.clipId, {
            startBeat: nextStart,
            durationBeats: nextDur,
            offsetSec: nextOff,
          } as Partial<AudioClip>);
        } else {
          updateClip(clipDrag.trackId, clipDrag.clipId, {
            startBeat: nextStart,
            durationBeats: nextDur,
            contentOffsetBeats: clipDrag.origContentOffsetBeats - deltaBeats,
          });
        }
      } else if (clipDrag.mode === 'slip') {
        const snappedDelta =
          !e.shiftKey && snapStep > 0 ? Math.round(dxBeats / snapStep) * snapStep : dxBeats;
        if (clipDrag.clipType === 'audio') {
          const rawOff = clipDrag.origOffsetSec - (snappedDelta / beatsPerSec) * effRate;
          const dur = clipDrag.assetDurationSec;
          const nextOff =
            dur > 0
              ? ((rawOff % dur) + dur) % dur
              : Math.max(0, rawOff);
          updateClip(clipDrag.trackId, clipDrag.clipId, {
            offsetSec: nextOff,
          } as Partial<AudioClip>);
        } else {
          updateClip(clipDrag.trackId, clipDrag.clipId, {
            contentOffsetBeats: clipDrag.origContentOffsetBeats + snappedDelta,
          });
        }
      }
    } else if (loopDrag) {
      const dxBeats = (e.clientX - loopDrag.startX) / pixelsPerBeat;
      if (loopDrag.mode === 'move') {
        const span = loopDrag.origEnd - loopDrag.origStart;
        const nextStart = Math.max(0, Math.round(loopDrag.origStart + dxBeats));
        setLoopRange(nextStart, nextStart + span);
      } else if (loopDrag.mode === 'left') {
        const nextStart = Math.min(loopDrag.origEnd - 1, Math.max(0, Math.round(loopDrag.origStart + dxBeats)));
        setLoopRange(nextStart, loopDrag.origEnd);
      } else {
        const nextEnd = Math.max(loopDrag.origStart + 1, Math.round(loopDrag.origEnd + dxBeats));
        setLoopRange(loopDrag.origStart, nextEnd);
      }
    }
  };

  // Keep drag smooth anywhere across the window even if a button unmounts or cursor leaves the lane
  useEffect(() => {
    if (!clipDrag && !loopDrag) return;
    const onMove = (e: PointerEvent) => handleTimelinePointerMove(e);
    const onUp = () => {
      setClipDrag(null);
      setLoopDrag(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [clipDrag, loopDrag, pixelsPerBeat, bpm, snapStep]);

  const handleDropAudioFile = async (e: React.DragEvent, targetTrack?: Track) => {
    e.preventDefault();
    setDragFileOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('audio/')) return;
    const rect = timelineScrollRef.current?.getBoundingClientRect();
    const scrollLeft = timelineScrollRef.current?.scrollLeft || 0;
    const x = rect ? e.clientX - rect.left - headerWidth + scrollLeft : 0;
    const dropBeat = snapBeat(Math.max(0, x / pixelsPerBeat));
    await importAudioFileToTrack(
      file,
      targetTrack?.type === 'audio' ? targetTrack.id : undefined,
      dropBeat
    );
  };

  return (
    <div
      className={`flex-1 flex flex-col overflow-hidden bg-[#090c14] relative select-none ${
        dragFileOver ? 'ring-2 ring-inset ring-cyan-400' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragFileOver(true);
      }}
      onDragLeave={() => setDragFileOver(false)}
      onDrop={(e) => handleDropAudioFile(e)}
    >
      {/* Scrollable Arrangement Container */}
      <div ref={timelineScrollRef} className="flex-1 overflow-auto relative">
        <div style={{ width: headerWidth + totalWidth }} className="min-h-full flex flex-col">
          {/* Sticky Ruler Row */}
          <div className="sticky top-0 z-30 flex h-8 bg-[#0f1523] border-b border-slate-800">
            {/* Corner Track Controls Header */}
            <div
              style={{ width: headerWidth }}
              className="sticky left-0 z-40 bg-[#101727] border-r border-slate-800 px-2.5 flex items-center justify-between shrink-0 relative"
            >
              {/* Drag right edge to resize Track Header column */}
              <div
                onPointerDown={startHeaderWidthResize}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  resetHeaderWidth();
                }}
                title="Drag to resize Track Header column (double-click to reset)"
                className="absolute right-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-50 hover:bg-cyan-400/60 transition-colors"
              />
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Tracks
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={toggleAutomationMode}
                  className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
                    automationMode
                      ? 'bg-pink-500/25 border-pink-400/70 text-pink-200 shadow-[0_0_8px_rgba(236,72,153,0.4)]'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-pink-200'
                  }`}
                  title="Toggle Automation Mode (Press A) — draw Volume, Pan, Send & Filter envelopes"
                >
                  <Activity className="w-2.5 h-2.5" /> Auto
                </button>
                <button
                  onClick={() => addTrack('midi')}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-200 hover:bg-violet-500/30 text-[10px] font-semibold"
                  title="Add MIDI Track"
                >
                  <Plus className="w-2.5 h-2.5" /> MIDI
                </button>
                <button
                  onClick={() => addTrack('audio')}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30 text-[10px] font-semibold"
                  title="Add Audio Track"
                >
                  <Plus className="w-2.5 h-2.5" /> Aud
                </button>
                <button
                  onClick={() => {
                    const packable = selectedTrackIds.filter((id) => {
                      const t = tracks.find((tr) => tr.id === id);
                      return t && t.type !== 'submix' && t.type !== 'return';
                    });
                    if (packable.length > 0) {
                      createSubmixFromTracks(packable);
                    } else {
                      addTrack('submix');
                    }
                  }}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-sky-200 hover:bg-sky-500/30 text-[10px] font-semibold"
                  title="Pack selected track(s) into a Submix Bus (Cmd+Click tracks to multi-select, or press Cmd+G)"
                >
                  <FolderPlus className="w-2.5 h-2.5" />
                  {selectedTrackIds.filter((id) => tracks.some((t) => t.id === id && t.type !== 'submix' && t.type !== 'return')).length > 1
                    ? `(${selectedTrackIds.filter((id) => tracks.some((t) => t.id === id && t.type !== 'submix' && t.type !== 'return')).length})`
                    : 'Sub'}
                </button>
                <button
                  onClick={() => addReturnTrack()}
                  className="p-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/30"
                  title="Add Aux Return Bus Track"
                >
                  <Send className="w-2.5 h-2.5" />
                </button>
                <button
                  onClick={() => addMarker(audioEngine.getPlayheadBeat())}
                  className="p-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-300 hover:bg-amber-500/30"
                  title="Drop Arrangement Cue Marker / Locator at Playhead"
                >
                  <Flag className="w-2.5 h-2.5" />
                </button>
              </div>
            </div>

            {/* Ruler Bars & Loop Brace */}
            <div
              style={{ width: totalWidth }}
              onMouseDown={handleRulerMouseDown}
              className="relative h-full cursor-pointer"
            >
              {Array.from({ length: TOTAL_BARS }).map((_, barIdx) => (
                <div
                  key={barIdx}
                  style={{ left: barIdx * 4 * pixelsPerBeat, width: 4 * pixelsPerBeat }}
                  className="absolute top-0 bottom-0 border-l border-slate-700/80 pl-1.5 pt-0.5 text-[10px] font-mono text-slate-400 pointer-events-none"
                >
                  {barIdx + 1}
                </div>
              ))}

              {/* Arrangement Cue Markers / Locators (Ableton / FL / Bitwig) */}
              {markers.map((m) => (
                <div
                  key={m.id}
                  style={{ left: m.beat * pixelsPerBeat }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    seekBeat(m.beat);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    deleteMarker(m.id);
                  }}
                  className="absolute top-0 z-20 flex items-center gap-0.5 px-1.5 py-0.5 rounded-r text-[9px] font-bold cursor-pointer border-l-2 shadow-sm hover:brightness-125"
                  title={`Jump to "${m.name}" (Bar ${(m.beat / 4 + 1).toFixed(1)}) • Right-click to remove`}
                >
                  <span
                    className="px-1 rounded-sm text-slate-950 leading-tight"
                    style={{ backgroundColor: m.color }}
                  >
                    ⚑ {m.name}
                  </span>
                </div>
              ))}

              {/* Loop Brace */}
              <div
                style={{
                  left: loopStartBeat * pixelsPerBeat,
                  width: Math.max(12, (loopEndBeat - loopStartBeat) * pixelsPerBeat),
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  setLoopDrag({
                    mode: 'move',
                    startX: e.clientX,
                    origStart: loopStartBeat,
                    origEnd: loopEndBeat,
                  });
                }}
                className={`absolute bottom-0 h-2.5 rounded-t-sm cursor-grab active:cursor-grabbing flex items-center justify-between ${
                  loopEnabled
                    ? 'bg-cyan-400/40 border-t-2 border-x border-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.4)]'
                    : 'bg-slate-700/40 border-t border-slate-600'
                }`}
                title="Drag Loop Brace (or edges to resize)"
              >
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setLoopDrag({
                      mode: 'left',
                      startX: e.clientX,
                      origStart: loopStartBeat,
                      origEnd: loopEndBeat,
                    });
                  }}
                  className="w-2 h-full cursor-ew-resize hover:bg-white/40"
                />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setLoopDrag({
                      mode: 'right',
                      startX: e.clientX,
                      origStart: loopStartBeat,
                      origEnd: loopEndBeat,
                    });
                  }}
                  className="w-2 h-full cursor-ew-resize hover:bg-white/40"
                />
              </div>
            </div>
          </div>

          {/* Track Rows + Global Playhead Overlay */}
          <div className="relative flex-1 flex flex-col">
            {/* Playhead vertical line */}
            <div
              style={{ left: headerWidth }}
              className="absolute top-0 bottom-0 right-0 pointer-events-none z-20 overflow-hidden"
            >
              <div
                ref={playheadRef}
                className="absolute top-0 bottom-0 w-[1.5px] bg-cyan-300 shadow-[0_0_10px_#22d3ee]"
              />
            </div>

            {tracks.map((track) => {
              const parentSubmix = track.parentSubmixId
                ? tracks.find((t) => t.id === track.parentSubmixId && t.type === 'submix')
                : undefined;

              // Hide child tracks when their parent Submix is collapsed
              if (parentSubmix?.collapsed) return null;

              const isSubmix = track.type === 'submix';
              const isReturn = track.type === 'return';
              const isSelected = track.id === selectedTrackId;
              const isMultiSelected = selectedTrackIds.includes(track.id);
              const submixChildren = isSubmix
                ? tracks.filter((t) => t.parentSubmixId === track.id)
                : [];
              const returnTracks = tracks.filter((t) => t.type === 'return');
              const activeAutoTarget: AutomationTarget = track.activeAutomationTarget || 'volume';

              return (
                <React.Fragment key={track.id}>
                <div
                  style={{ height: automationMode ? Math.max(92, track.height) : track.height }}
                  onClick={(e) => selectTrack(track.id, { multi: e.metaKey || e.ctrlKey })}
                  className={`relative flex border-b border-slate-800/80 transition-colors ${
                    isReturn
                      ? isSelected
                        ? 'bg-[#0d211d]/90 border-t border-emerald-500/25'
                        : 'bg-[#091716]/80 border-t border-emerald-500/15'
                      : isSubmix
                        ? isSelected
                          ? 'bg-[#122036]/90'
                          : 'bg-[#0e182b]/75'
                        : isMultiSelected
                          ? 'bg-[#11192b]/85'
                          : 'bg-[#0b101b]/50'
                  }`}
                >
                  {/* Sticky Left Track Header */}
                  <div
                    style={{ width: headerWidth }}
                    className={`sticky left-0 z-20 shrink-0 border-r border-slate-800 flex items-stretch transition-colors relative ${
                      isSubmix
                        ? isSelected
                          ? 'bg-[#152540]'
                          : 'bg-[#101c30]'
                        : isMultiSelected
                          ? 'bg-[#151f35]'
                          : 'bg-[#101625]'
                    } ${isMultiSelected && selectedTrackIds.length > 1 ? 'ring-1 ring-inset ring-sky-400/60' : ''}`}
                  >
                    {/* Drag right edge to resize Track Header column */}
                    <div
                      onPointerDown={startHeaderWidthResize}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        resetHeaderWidth();
                      }}
                      title="Drag to resize Track Header column (double-click to reset)"
                      className="absolute right-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-30 hover:bg-cyan-400/60 transition-colors"
                    />
                    {/* Drag bottom edge to resize this Track's row height */}
                    <div
                      onPointerDown={(e) => startTrackHeightResize(e, track)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        updateTrack(track.id, { height: isSubmix ? 76 : 88 });
                      }}
                      title={`Drag to resize "${track.name}" height (double-click to reset)`}
                      className="absolute left-0 right-0 bottom-[-2px] h-[5px] cursor-row-resize z-30 hover:bg-cyan-400/65 transition-colors"
                    />
                    {/* Tree Indent Rail for Child Tracks packed inside a Submix */}
                    {parentSubmix && (
                      <div
                        className="w-3 shrink-0 bg-[#0b1323] flex items-center justify-center border-r border-sky-500/35"
                        title={`Packed inside Submix: ${parentSubmix.name}`}
                      >
                        <div className="w-[2px] h-full bg-sky-400/50" />
                      </div>
                    )}

                    {/* Color Stripe */}
                    <div
                      className="w-1.5 shrink-0"
                      style={{
                        backgroundColor: isSubmix
                          ? '#38bdf8'
                          : track.frozen
                            ? '#38bdf8'
                            : track.color,
                        boxShadow: isSelected
                          ? `0 0 10px ${isSubmix ? '#38bdf8' : track.color}`
                          : 'none',
                      }}
                    />

                    {/* Main Track Header Controls */}
                    <div className="flex-1 p-2 flex flex-col justify-between min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          {isReturn ? (
                            <>
                              <Send className="w-3 h-3 text-emerald-400 shrink-0" />
                              <span className="text-[8px] font-mono font-bold px-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 shrink-0">
                                RET {track.returnLabel || ''}
                              </span>
                            </>
                          ) : isSubmix ? (
                            <>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSubmixCollapsed(track.id);
                                }}
                                className="p-0.5 text-sky-300 hover:text-white shrink-0"
                                title={track.collapsed ? 'Expand Submix' : 'Collapse Submix'}
                              >
                                {track.collapsed ? (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <Folder className="w-3 h-3 text-sky-400 shrink-0" />
                              <span className="text-[8px] font-mono font-bold px-1 rounded bg-sky-500/20 text-sky-300 border border-sky-400/40 shrink-0">
                                BUS
                              </span>
                            </>
                          ) : track.frozen ? (
                            <Snowflake className="w-3 h-3 text-sky-400 shrink-0" />
                          ) : track.type === 'midi' ? (
                            <Music className="w-3 h-3 text-violet-400 shrink-0" />
                          ) : (
                            <AudioWaveform className="w-3 h-3 text-emerald-400 shrink-0" />
                          )}
                          <input
                            value={track.name}
                            onChange={(e) => updateTrack(track.id, { name: e.target.value })}
                            onClick={(e) => e.stopPropagation()}
                            title="Click to rename track"
                            className="bg-transparent text-xs font-semibold text-slate-100 truncate focus:outline-none focus:bg-slate-900 rounded px-0.5 w-full"
                          />
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {isReturn ? (
                            <span className="text-[9px] font-mono text-emerald-300/80 pr-0.5">
                              {track.devices.filter((d) => d.enabled).length}fx
                            </span>
                          ) : isSubmix ? (
                            <>
                              <span className="text-[9px] font-mono text-sky-300/80 pr-0.5">
                                {submixChildren.length}t
                              </span>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  unpackSubmix(track.id);
                                }}
                                className="p-1 rounded text-sky-300 hover:text-amber-300 hover:bg-slate-800"
                                title="Unpack Submix (release all child tracks back to top level)"
                              >
                                <FolderOutput className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setSubmixMenu({ x: rect.left, y: rect.bottom + 4, track });
                                }}
                                className={`p-1 rounded ${
                                  parentSubmix
                                    ? 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/30'
                                    : 'text-slate-500 hover:text-sky-300 hover:bg-slate-800'
                                }`}
                                title={
                                  parentSubmix
                                    ? `In Submix "${parentSubmix.name}" — click to move or unpack`
                                    : 'Pack track into a Submix Bus'
                                }
                              >
                                {parentSubmix ? (
                                  <FolderOutput className="w-3 h-3" />
                                ) : (
                                  <FolderPlus className="w-3 h-3" />
                                )}
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleTakeLanes(track.id);
                                }}
                                className={`p-1 rounded ${
                                  track.takeLanesExpanded
                                    ? 'bg-amber-500/25 text-amber-300'
                                    : 'text-slate-500 hover:text-amber-300 hover:bg-slate-800'
                                }`}
                                title="Toggle Comping Take Lanes (Ableton 11+ / Bitwig Comping)"
                              >
                                <ListTree className="w-3 h-3" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (track.frozen) unfreezeTrack(track.id);
                                  else freezeTrack(track.id);
                                }}
                                className={`p-1 rounded ${
                                  track.frozen
                                    ? 'bg-sky-500/25 text-sky-300'
                                    : 'text-slate-500 hover:text-sky-300 hover:bg-slate-800'
                                }`}
                                title={track.frozen ? 'Unfreeze Track' : 'Freeze Track (Bake MIDI+FX to Audio)'}
                              >
                                <Snowflake className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteTrack(track.id);
                            }}
                            className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                            title={isSubmix ? 'Delete Submix (keeps child tracks)' : 'Delete Track'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* M / S / Arm + Volume + Pan */}
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            updateTrack(track.id, { muted: !track.muted });
                          }}
                          className={`w-5 h-5 rounded text-[10px] font-bold border ${
                            track.muted
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
                          }`}
                          title={track.muted ? 'Unmute Track' : 'Mute Track'}
                        >
                          M
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            updateTrack(track.id, { solo: !track.solo });
                          }}
                          className={`w-5 h-5 rounded text-[10px] font-bold border ${
                            track.solo
                              ? 'bg-cyan-400 text-slate-950 border-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.5)]'
                              : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
                          }`}
                          title={track.solo ? 'Unsolo Track' : 'Solo Track (Isolate in Mix)'}
                        >
                          S
                        </button>
                        {!isSubmix && !isReturn && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              updateTrack(track.id, { armed: !track.armed });
                            }}
                            className={`w-5 h-5 rounded flex items-center justify-center border ${
                              track.armed
                                ? 'bg-rose-500 text-white border-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.6)]'
                                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-rose-300'
                            }`}
                            title="Arm Track for Recording / Live MIDI Input"
                          >
                            <Mic className="w-2.5 h-2.5" />
                          </button>
                        )}

                        <input
                          type="range"
                          min={0}
                          max={1.3}
                          step={0.01}
                          value={track.volume}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateTrack(track.id, { volume: parseFloat(e.target.value) })
                          }
                          className={`flex-1 h-1 ${isSubmix ? 'accent-sky-400' : 'accent-cyan-400'}`}
                          title={`Volume: ${Math.round(track.volume * 100)}%`}
                        />

                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={track.pan}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateTrack(track.id, { pan: parseFloat(e.target.value) })
                          }
                          className="w-10 accent-violet-400 h-1"
                          title={`Pan: ${track.pan === 0 ? 'C' : track.pan < 0 ? `L${Math.round(-track.pan * 100)}` : `R${Math.round(track.pan * 100)}`}`}
                        />
                      </div>
                      {/* Automation Target Selector OR Compact Sends A/B row */}
                      {automationMode ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-1 mt-0.5"
                        >
                          <select
                            value={activeAutoTarget}
                            onChange={(e) =>
                              setTrackAutomationTarget(track.id, e.target.value as AutomationTarget)
                            }
                            title="Choose parameter for this track's automation envelope lane"
                            className="flex-1 bg-slate-950 border border-pink-500/40 rounded px-1 py-0.5 text-[9px] font-mono text-pink-200 focus:outline-none"
                          >
                            {AUTOMATION_TARGETS.map((m) => (
                              <option key={m.target} value={m.target}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => clearAutomationLane(track.id, activeAutoTarget)}
                            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[8px] text-slate-400 hover:text-rose-300"
                            title="Clear automation points on this parameter"
                          >
                            Clr
                          </button>
                        </div>
                      ) : (
                        !isReturn &&
                        returnTracks.length > 0 && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1.5 mt-0.5"
                          >
                            {returnTracks.slice(0, 2).map((ret) => {
                              const lvl = track.sends?.[ret.id] ?? 0;
                              return (
                                <label
                                  key={ret.id}
                                  className="flex items-center gap-1 flex-1 text-[8px] font-mono text-slate-400"
                                  title={`Send to ${ret.name}: ${Math.round(lvl * 100)}%`}
                                >
                                  <span style={{ color: ret.color }}>{ret.returnLabel || 'S'}</span>
                                  <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.01}
                                    value={lvl}
                                    onChange={(e) =>
                                      setTrackSend(track.id, ret.id, parseFloat(e.target.value))
                                    }
                                    className="w-full h-1 accent-emerald-400"
                                  />
                                </label>
                              );
                            })}
                          </div>
                        )
                      )}
                    </div>

                    {/* Vertical Track Stereo Peak Meter */}
                    <div className="w-2 bg-[#070a11] border-l border-slate-800 flex items-end p-[1px]">
                      <div
                        ref={(el) => {
                          meterRefs.current[track.id] = el;
                        }}
                        className="w-full rounded-t-sm bg-gradient-to-t from-emerald-500 via-cyan-400 to-rose-500 transition-[height] duration-75"
                        style={{ height: '0%' }}
                      />
                    </div>
                  </div>

                  {/* Track Timeline Lane */}
                  <div
                    style={{ width: totalWidth }}
                    className="relative h-full overflow-hidden"
                    onDoubleClick={(e) => {
                      if (track.type !== 'midi' || track.frozen) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const beat = snapBeat((e.clientX - rect.left) / pixelsPerBeat);
                      addMidiClip(track.id, beat, 4);
                    }}
                    onDrop={(e) => {
                      e.stopPropagation();
                      if (!isSubmix) handleDropAudioFile(e, track);
                    }}
                  >
                    {/* Bar Grid Lines */}
                    {Array.from({ length: TOTAL_BARS }).map((_, barIdx) => (
                      <div
                        key={barIdx}
                        style={{ left: barIdx * 4 * pixelsPerBeat }}
                        className={`absolute top-0 bottom-0 border-l pointer-events-none ${
                          isSubmix ? 'border-sky-500/15' : 'border-slate-800/70'
                        }`}
                      />
                    ))}

                    {/* Loop Region Subtle Tint */}
                    {loopEnabled && (
                      <div
                        style={{
                          left: loopStartBeat * pixelsPerBeat,
                          width: (loopEndBeat - loopStartBeat) * pixelsPerBeat,
                        }}
                        className="absolute top-0 bottom-0 bg-cyan-500/[0.03] pointer-events-none"
                      />
                    )}

                    {/* Return Bus Lane Info Pill */}
                    {isReturn && (
                      <div className="sticky left-[268px] top-2.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 mt-3 rounded-full bg-[#091c18]/90 border border-emerald-400/35 text-[9px] text-emerald-200 pointer-events-none">
                        <span className="font-bold text-emerald-300">RETURN {track.returnLabel} BUS:</span>
                        {track.devices.map((d) => (
                          <span
                            key={d.id}
                            className={`px-1 rounded font-mono ${
                              d.enabled
                                ? 'bg-emerald-500/20 text-emerald-200'
                                : 'bg-slate-900 text-slate-500 line-through'
                            }`}
                          >
                            {d.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Submix Lane: Grouped Child Clip Summary + Active FX Pills */}
                    {isSubmix && (
                      <>
                        {submixChildren.map((child, childIdx) => {
                          const bandH = Math.max(
                            8,
                            Math.floor((track.height - 24) / Math.max(1, submixChildren.length))
                          );
                          return child.clips.map((c) => (
                            <div
                              key={`${child.id}_${c.id}`}
                              style={{
                                left: c.startBeat * pixelsPerBeat,
                                width: Math.max(8, c.durationBeats * pixelsPerBeat),
                                top: 20 + childIdx * bandH,
                                height: Math.max(6, bandH - 2),
                                backgroundColor: `${child.color}44`,
                                borderColor: `${child.color}88`,
                              }}
                              className="absolute rounded-sm border pointer-events-none"
                            />
                          ));
                        })}
                        <div className="sticky left-[268px] top-1 inline-flex items-center gap-1.5 px-2 py-0.5 mt-1 rounded-full bg-[#0b1324]/90 border border-sky-400/35 text-[9px] text-sky-200 pointer-events-none">
                          <span className="font-bold text-sky-300">SUBMIX FX:</span>
                          {track.devices.length === 0 ? (
                            <span className="text-slate-400">Click to add FX / LFO Tool / Gross Beat / VST3</span>
                          ) : (
                            track.devices.map((d) => (
                              <span
                                key={d.id}
                                className={`px-1 rounded font-mono ${
                                  d.enabled
                                    ? 'bg-sky-500/20 text-sky-200'
                                    : 'bg-slate-900 text-slate-500 line-through'
                                }`}
                              >
                                {d.name}
                              </span>
                            ))
                          )}
                        </div>
                      </>
                    )}

                    {/* Clips */}
                    {track.clips.map((clip) => {
                      const clipLeft = clip.startBeat * pixelsPerBeat;
                      const clipW = Math.max(36, clip.durationBeats * pixelsPerBeat);
                      const isClipSelected = clip.id === selectedClipId;
                      const isDraggingThis = clipDrag?.clipId === clip.id;
                      const asset = clip.type === 'audio' ? assets[clip.audioAssetId] : undefined;

                      const startDrag = (
                        e: React.PointerEvent,
                        mode: 'move' | 'resize-left' | 'resize-right' | 'slip'
                      ) => {
                        if (e.button === 2) return;
                        e.stopPropagation();
                        selectClip(track.id, clip.id, false);
                        pushHistory();
                        setClipDrag({
                          mode,
                          trackId: track.id,
                          clipId: clip.id,
                          clipType: clip.type,
                          startX: e.clientX,
                          origStart: clip.startBeat,
                          origDur: clip.durationBeats,
                          origOffsetSec: clip.type === 'audio' ? clip.offsetSec || 0 : 0,
                          origContentOffsetBeats: clip.contentOffsetBeats || 0,
                          playbackRate: clip.type === 'audio' ? clip.playbackRate || 1 : 1,
                          pitchSemitones: clip.type === 'audio' ? clip.pitchSemitones || 0 : 0,
                          loop: Boolean(clip.loop),
                          assetDurationSec: asset?.durationSec || 0,
                        });
                      };

                      return (
                        <div
                          key={clip.id}
                          style={{
                            left: clipLeft,
                            width: clipW,
                            top: 3,
                            bottom: 3,
                            borderColor: isClipSelected ? '#f8fafc' : `${clip.color}99`,
                            backgroundColor: `${clip.color}18`,
                            boxShadow: isClipSelected
                              ? `0 0 14px ${clip.color}44`
                              : 'none',
                          }}
                          onPointerDown={(e) => startDrag(e, 'move')}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            selectClip(track.id, clip.id, true);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            selectClip(track.id, clip.id, false);
                            setCtxMenu({ x: e.clientX, y: e.clientY, trackId: track.id, clip });
                          }}
                          className={`absolute rounded-md border overflow-hidden flex flex-col group ${
                            clip.muted ? 'opacity-40 grayscale' : ''
                          }`}
                        >
                          {/* Tracktion Waveform-Style Clip Header Bar */}
                          <div
                            style={{ backgroundColor: `${clip.color}42` }}
                            className="h-[22px] flex items-center justify-between gap-0.5 text-[10px] font-semibold text-slate-100 shrink-0 border-b border-white/15"
                          >
                            {/* Left Length Trim Arrow */}
                            <button
                              onPointerDown={(e) => startDrag(e, 'resize-left')}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="h-full px-1 flex items-center justify-center bg-slate-950/35 hover:bg-cyan-400 hover:text-slate-950 text-slate-100 cursor-ew-resize border-r border-white/15 transition-colors shrink-0"
                              title="Drag ◀ to adjust clip start & length (Hold Shift for fine)"
                            >
                              <ChevronLeft className="w-3 h-3 stroke-[2.6]" />
                            </button>

                            {/* Clip Name (drag to move, double-click to edit) */}
                            <div className="flex-1 min-w-0 px-1 flex items-center gap-1 cursor-grab active:cursor-grabbing">
                              <span className="truncate">{clip.name}</span>
                              {clip.muted && (
                                <span className="text-[8px] font-mono bg-slate-950/75 px-1 rounded shrink-0">
                                  MUTE
                                </span>
                              )}
                              {isDraggingThis && (
                                <span className="text-[8px] font-mono bg-slate-950/85 text-cyan-300 px-1 rounded shrink-0">
                                  {clipDrag.mode === 'slip'
                                    ? clip.type === 'audio'
                                      ? `Slip ${(clip.offsetSec || 0).toFixed(2)}s`
                                      : `Slip ${(clip.contentOffsetBeats || 0).toFixed(2)}b`
                                    : clipDrag.mode === 'move'
                                      ? `@${clip.startBeat.toFixed(2)}b`
                                      : `${clip.durationBeats.toFixed(2)}b`}
                                </span>
                              )}
                            </div>

                            {/* Tracktion Inline Controls: Move, Slip In-Place, Loop, Right Arrow */}
                            <div className="h-full flex items-center shrink-0">
                              {clipW >= 115 && (
                                <button
                                  onPointerDown={(e) => startDrag(e, 'move')}
                                  onClick={(e) => e.stopPropagation()}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  className="h-full px-1 flex items-center justify-center bg-slate-950/25 hover:bg-slate-950/60 text-slate-200 hover:text-white cursor-grab active:cursor-grabbing border-l border-white/10 transition-colors"
                                  title="Drag to move clip position on timeline"
                                >
                                  <Move className="w-2.5 h-2.5" />
                                </button>
                              )}

                              {clipW >= 92 && (
                                <button
                                  onPointerDown={(e) => startDrag(e, 'slip')}
                                  onClick={(e) => e.stopPropagation()}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  className={`h-full px-1 flex items-center justify-center border-l border-white/10 cursor-ew-resize transition-colors ${
                                    isDraggingThis && clipDrag.mode === 'slip'
                                      ? 'bg-violet-400 text-slate-950'
                                      : 'bg-slate-950/25 hover:bg-violet-400 hover:text-slate-950 text-slate-200'
                                  }`}
                                  title="Drag ⇄ to slip / adjust audio or MIDI content position IN PLACE without moving clip edges"
                                >
                                  <ArrowLeftRight className="w-2.5 h-2.5" />
                                </button>
                              )}

                              {clipW >= 72 && (
                                <button
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleClipLoop(track.id, clip.id);
                                  }}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  className={`h-full px-1 flex items-center justify-center border-l border-white/10 transition-colors ${
                                    clip.loop
                                      ? 'bg-cyan-400 text-slate-950 shadow-[0_0_8px_rgba(34,211,238,0.6)]'
                                      : 'bg-slate-950/25 hover:bg-cyan-500/40 text-slate-200'
                                  }`}
                                  title={
                                    clip.loop
                                      ? `Clip Loop ON (${(clip.loopLengthBeats || clip.durationBeats).toFixed(2)}b cycle) — click to disable`
                                      : 'Toggle Clip Loop (extend ◀ / ▶ arrows to repeat clip)'
                                  }
                                >
                                  <Repeat className="w-2.5 h-2.5 stroke-[2.5]" />
                                </button>
                              )}

                              {/* Right Length Trim / Loop Arrow */}
                              <button
                                onPointerDown={(e) => startDrag(e, 'resize-right')}
                                onClick={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => e.stopPropagation()}
                                className="h-full px-1 flex items-center justify-center bg-slate-950/35 hover:bg-cyan-400 hover:text-slate-950 text-slate-100 cursor-ew-resize border-l border-white/15 transition-colors"
                                title={
                                  clip.loop
                                    ? 'Drag ▶ to extend / repeat looped clip (Hold Shift for fine)'
                                    : 'Drag ▶ to adjust clip end & length (Hold Shift for fine)'
                                }
                              >
                                <ChevronRight className="w-3 h-3 stroke-[2.6]" />
                              </button>
                            </div>
                          </div>

                          {/* Clip Visual Content */}
                          <div className="flex-1 relative overflow-hidden cursor-grab active:cursor-grabbing">
                            {clip.type === 'audio' ? (
                              <AudioClipWaveform
                                clip={clip}
                                asset={asset}
                                bpm={bpm}
                                width={clipW}
                                height={track.height - 30}
                              />
                            ) : (
                              <MidiClipPreview
                                clip={clip}
                                width={clipW}
                                height={track.height - 30}
                              />
                            )}
                          </div>

                          {/* Subtle Left & Right Full-Height Edge Trim Hitboxes */}
                          <div
                            onPointerDown={(e) => startDrag(e, 'resize-left')}
                            className="absolute left-0 top-[22px] bottom-0 w-1.5 cursor-ew-resize hover:bg-cyan-300/35"
                          />
                          <div
                            onPointerDown={(e) => startDrag(e, 'resize-right')}
                            className="absolute right-0 top-[22px] bottom-0 w-1.5 cursor-ew-resize hover:bg-cyan-300/35"
                          />
                        </div>
                      );
                    })}
                    {/* Automation Envelope Overlay (Active when Automation Mode is ON) */}
                    {automationMode && (
                      <AutomationOverlay
                        track={track}
                        pixelsPerBeat={pixelsPerBeat}
                        totalWidth={totalWidth}
                        height={Math.max(92, track.height)}
                        snapBeat={snapBeat}
                        onUpsertPoint={upsertAutomationPoint}
                        onDeletePoint={deleteAutomationPoint}
                      />
                    )}
                  </div>
                </div>

                {/* Expandable Comping Take Lanes (Ableton 11+ / Bitwig Comping) */}
                {track.takeLanesExpanded && !isSubmix && !isReturn && (
                  <div className="flex flex-col bg-[#080c14] border-b border-amber-500/25">
                    {(track.takeLanes || []).map((lane) => (
                      <div key={lane.id} className="flex h-11 border-b border-slate-800/60">
                        <div
                          style={{ width: headerWidth }}
                          className="sticky left-0 z-20 shrink-0 bg-[#0d1422] border-r border-slate-800 px-3 flex items-center justify-between gap-1"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="w-1.5 h-4 rounded-sm bg-amber-400/70 shrink-0" />
                            <span className="text-[10px] font-semibold text-amber-200 truncate">
                              {lane.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                addTakeLaneFromCurrent(track.id);
                              }}
                              className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/30 text-[8px] font-bold"
                              title="Snapshot current track clips as a new Take Lane"
                            >
                              + Take
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteTakeLane(track.id, lane.id);
                              }}
                              className="p-0.5 text-slate-500 hover:text-rose-400"
                              title="Delete Take Lane"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>

                        <div style={{ width: totalWidth }} className="relative h-full overflow-hidden">
                          {lane.clips.map((tc) => (
                            <button
                              key={tc.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                promoteTakeClipToMain(track.id, lane.id, tc.id);
                              }}
                              style={{
                                left: tc.startBeat * pixelsPerBeat,
                                width: Math.max(36, tc.durationBeats * pixelsPerBeat),
                                borderColor: `${tc.color}88`,
                                backgroundColor: `${tc.color}25`,
                              }}
                              className="absolute top-1 bottom-1 rounded border px-1.5 flex items-center justify-between text-[9px] text-slate-100 hover:brightness-125 hover:border-amber-300 cursor-pointer"
                              title={`Click to Comp "${tc.name}" into main track lane`}
                            >
                              <span className="truncate font-semibold">{tc.name}</span>
                              <span className="text-[8px] font-mono text-amber-300 ml-1 shrink-0">
                                ↑ Comp
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                </React.Fragment>
              );
            })}

            {/* Pinned Master Track Row */}
            <div
              onClick={() => selectTrack('trk_master')}
              style={{ height: masterHeight }}
              className={`sticky bottom-0 z-20 flex border-t-2 border-amber-500/45 border-b border-slate-800 transition-colors cursor-pointer ${
                selectedTrackId === 'trk_master'
                  ? 'bg-[#1a1824]'
                  : 'bg-[#111320] hover:bg-[#161829]'
              }`}
            >
              {/* Drag top edge to resize Master Track row height */}
              <div
                onPointerDown={startMasterHeightResize}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  resetMasterHeight();
                }}
                title="Drag to resize Master Track height (double-click to reset)"
                className="absolute left-0 right-0 top-[-3px] h-[6px] cursor-row-resize z-40 hover:bg-amber-400/75 transition-colors"
              />

              {/* Sticky Left Master Header */}
              <div
                style={{ width: headerWidth }}
                className={`sticky left-0 z-30 shrink-0 border-r border-slate-800 flex items-stretch relative ${
                  selectedTrackId === 'trk_master' ? 'bg-[#1f1b2c]' : 'bg-[#141626]'
                }`}
              >
                <div
                  onPointerDown={startHeaderWidthResize}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    resetHeaderWidth();
                  }}
                  title="Drag to resize Track Header column (double-click to reset)"
                  className="absolute right-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-40 hover:bg-cyan-400/60 transition-colors"
                />
                <div
                  className="w-1.5 shrink-0 bg-gradient-to-b from-amber-400 via-orange-500 to-cyan-400"
                  style={{
                    boxShadow:
                      selectedTrackId === 'trk_master'
                        ? '0 0 12px rgba(245, 158, 11, 0.7)'
                        : 'none',
                  }}
                />

                <div className="flex-1 p-2 flex flex-col justify-between min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="px-1.5 py-0.2 rounded bg-amber-500/25 border border-amber-400/50 text-[9px] font-bold tracking-wider text-amber-300">
                        MASTER
                      </span>
                      <span className="text-xs font-bold text-slate-100 truncate">
                        Main Bus
                      </span>
                    </div>
                    <span className="text-[9px] font-mono text-amber-300/80 shrink-0">
                      {masterTrack.devices.filter((d) => d.enabled).length} FX
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        updateMasterTrack({ muted: !masterTrack.muted });
                      }}
                      className={`w-5 h-5 rounded text-[10px] font-bold border ${
                        masterTrack.muted
                          ? 'bg-rose-500 text-white border-rose-400'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-amber-200'
                      }`}
                      title="Mute Master Output"
                    >
                      M
                    </button>

                    <input
                      type="range"
                      min={0}
                      max={1.3}
                      step={0.01}
                      value={masterTrack.volume}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        updateMasterTrack({ volume: parseFloat(e.target.value) })
                      }
                      className="flex-1 accent-amber-400 h-1"
                      title={`Master Volume: ${Math.round(masterTrack.volume * 100)}%`}
                    />

                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.05}
                      value={masterTrack.pan}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        updateMasterTrack({ pan: parseFloat(e.target.value) })
                      }
                      className="w-10 accent-cyan-400 h-1"
                      title={`Master Pan: ${masterTrack.pan === 0 ? 'C' : masterTrack.pan < 0 ? `L${Math.round(-masterTrack.pan * 100)}` : `R${Math.round(masterTrack.pan * 100)}`}`}
                    />
                  </div>
                </div>

                {/* Dual Stereo L/R Master VU Meters */}
                <div className="w-4 bg-[#070a11] border-l border-slate-800 flex items-end gap-[1px] p-[1px]">
                  <div className="flex-1 h-full flex items-end">
                    <div
                      ref={masterMeterLRef}
                      className="w-full rounded-t-sm bg-gradient-to-t from-emerald-400 via-amber-400 to-rose-500 transition-[height] duration-75"
                      style={{ height: '0%' }}
                    />
                  </div>
                  <div className="flex-1 h-full flex items-end">
                    <div
                      ref={masterMeterRRef}
                      className="w-full rounded-t-sm bg-gradient-to-t from-emerald-400 via-amber-400 to-rose-500 transition-[height] duration-75"
                      style={{ height: '0%' }}
                    />
                  </div>
                </div>
              </div>

              {/* Master Bus Timeline Lane */}
              <div
                style={{ width: totalWidth }}
                className="relative h-full overflow-hidden flex items-center"
              >
                {Array.from({ length: TOTAL_BARS }).map((_, barIdx) => (
                  <div
                    key={barIdx}
                    style={{ left: barIdx * 4 * pixelsPerBeat }}
                    className="absolute top-0 bottom-0 border-l border-amber-500/15 pointer-events-none"
                  />
                ))}
                <div
                  style={{ left: headerWidth + 16 }}
                  className="sticky flex items-center gap-2 px-3 py-1 rounded-full bg-[#0c101c]/90 border border-amber-500/30 text-[10px] text-amber-200/90 pointer-events-none"
                >
                  <span className="font-semibold">Master Bus FX Chain:</span>
                  {masterTrack.devices.length === 0 ? (
                    <span className="text-slate-400">Empty — click to add EQ, Compressor, Gross Beat, LFO Tool, or VST3</span>
                  ) : (
                    masterTrack.devices.map((d) => (
                      <span
                        key={d.id}
                        className={`px-1.5 py-0.2 rounded font-mono text-[9px] border ${
                          d.enabled
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                            : 'bg-slate-900 border-slate-700 text-slate-500 line-through'
                        }`}
                      >
                        {d.name}
                      </span>
                    ))
                  )}
                </div>

                {/* Master Tempo Automation Overlay when Automation Mode is ON (60..200 BPM) */}
                {automationMode && (
                  <svg
                    width={totalWidth}
                    height={masterHeight}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const beat = snapBeat((e.clientX - rect.left) / pixelsPerBeat);
                      const usableH = Math.max(24, masterHeight - 16);
                      const norm = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top - 8) / usableH));
                      upsertTempoAutomationPoint(beat, Math.round(60 + norm * 140));
                    }}
                    className="absolute inset-0 z-10 cursor-crosshair bg-amber-950/25"
                  >
                    {(() => {
                      const pts = [...(masterTrack.tempoAutomation || [])].sort((a, b) => a.beat - b.beat);
                      const usableH = Math.max(24, masterHeight - 16);
                      const valY = (v: number) => 8 + (1 - v) * usableH;
                      const defNorm = Math.max(0, Math.min(1, (bpm - 60) / 140));
                      const d =
                        pts.length === 0
                          ? `M 0 ${valY(defNorm)} L ${totalWidth} ${valY(defNorm)}`
                          : [
                              `M 0 ${valY(pts[0].value)}`,
                              ...pts.map((pt) => `L ${pt.beat * pixelsPerBeat} ${valY(pt.value)}`),
                              `L ${totalWidth} ${valY(pts[pts.length - 1].value)}`,
                            ].join(' ');
                      return (
                        <>
                          <path
                            d={d}
                            fill="none"
                            stroke="#fbbf24"
                            strokeWidth={2}
                            strokeDasharray={pts.length === 0 ? '5 4' : undefined}
                          />
                          {pts.map((pt) => (
                            <g key={pt.id}>
                              <circle
                                cx={pt.beat * pixelsPerBeat}
                                cy={valY(pt.value)}
                                r={4.5}
                                fill="#fbbf24"
                                stroke="#090c14"
                                strokeWidth={1.5}
                                onDoubleClick={(ev) => {
                                  ev.stopPropagation();
                                  deleteTempoAutomationPoint(pt.id);
                                }}
                              />
                              <text
                                x={pt.beat * pixelsPerBeat + 6}
                                y={Math.max(12, valY(pt.value) - 4)}
                                fill="#fde68a"
                                fontSize={8}
                                fontFamily="monospace"
                              >
                                {Math.round(60 + pt.value * 140)}
                              </text>
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Track Submix Routing Popover */}
      {submixMenu && (
        <div
          style={{
            left: Math.min(window.innerWidth - 220, submixMenu.x),
            top: Math.min(window.innerHeight - 240, submixMenu.y),
          }}
          className="fixed z-50 w-52 bg-[#111828] border border-sky-400/50 rounded-lg shadow-2xl p-1.5 text-xs flex flex-col gap-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-300 border-b border-slate-800 truncate">
            Submix Routing — {submixMenu.track.name}
          </div>

          <button
            onClick={() => {
              const packIds =
                selectedTrackIds.includes(submixMenu.track.id) && selectedTrackIds.length > 1
                  ? selectedTrackIds
                  : [submixMenu.track.id];
              createSubmixFromTracks(packIds);
              setSubmixMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-sky-200 hover:bg-sky-500/20"
          >
            <FolderPlus className="w-3.5 h-3.5 text-sky-400" />
            {selectedTrackIds.includes(submixMenu.track.id) && selectedTrackIds.length > 1
              ? `Pack ${selectedTrackIds.length} Selected → New Submix`
              : 'Pack into New Submix'}
          </button>

          {tracks
            .filter((t) => t.type === 'submix')
            .map((sub) => (
              <button
                key={sub.id}
                onClick={() => {
                  assignTrackToSubmix(submixMenu.track.id, sub.id);
                  setSubmixMenu(null);
                }}
                className={`flex items-center gap-2 px-2 py-1.5 rounded ${
                  submixMenu.track.parentSubmixId === sub.id
                    ? 'bg-sky-500/25 text-sky-100 font-semibold'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Folder className="w-3.5 h-3.5 text-sky-400" />
                <span className="truncate">Move to "{sub.name}"</span>
              </button>
            ))}

          {submixMenu.track.parentSubmixId && (
            <>
              <div className="my-0.5 border-t border-slate-800" />
              <button
                onClick={() => {
                  assignTrackToSubmix(submixMenu.track.id, null);
                  setSubmixMenu(null);
                }}
                className="flex items-center gap-2 px-2 py-1.5 rounded text-amber-200 hover:bg-amber-500/20"
              >
                <FolderOutput className="w-3.5 h-3.5 text-amber-400" />
                Unpack to Top Level
              </button>
            </>
          )}
        </div>
      )}

      {/* Right-Click Clip Context Menu */}
      {ctxMenu && (
        <div
          style={{ left: Math.min(window.innerWidth - 230, ctxMenu.x), top: Math.min(window.innerHeight - 340, ctxMenu.y) }}
          className="fixed z-50 w-56 bg-[#111828] border border-cyan-500/40 rounded-lg shadow-2xl p-1.5 text-xs flex flex-col gap-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800 truncate">
            {ctxMenu.clip.name}
          </div>

          <button
            disabled={!backendHealth}
            onClick={() => {
              separateClipStems(ctxMenu.trackId, ctxMenu.clip.id, 'auto');
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-pink-200 hover:bg-pink-500/20 disabled:opacity-40"
          >
            <GitFork className="w-3.5 h-3.5 text-pink-400" /> Separate 4 Stems (HTDemucs)
          </button>

          <button
            disabled={!backendHealth}
            onClick={() => {
              separateClipStems(ctxMenu.trackId, ctxMenu.clip.id, 'dsp');
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-pink-200/80 hover:bg-pink-500/15 disabled:opacity-40"
          >
            <GitFork className="w-3.5 h-3.5 text-pink-300" /> Separate 4 Stems (Fast DSP)
          </button>

          <div className="my-0.5 border-t border-slate-800" />

          <button
            disabled={!backendHealth}
            onClick={() => {
              convertClipAudioToMidi(ctxMenu.trackId, ctxMenu.clip.id, 'melody');
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
          >
            <Music2 className="w-3.5 h-3.5 text-cyan-400" /> Audio → MIDI (Melody)
          </button>
          <button
            disabled={!backendHealth}
            onClick={() => {
              convertClipAudioToMidi(ctxMenu.trackId, ctxMenu.clip.id, 'harmony');
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-violet-200 hover:bg-violet-500/20 disabled:opacity-40"
          >
            <Music4 className="w-3.5 h-3.5 text-violet-400" /> Audio → MIDI (Harmony)
          </button>
          <button
            disabled={!backendHealth}
            onClick={() => {
              convertClipAudioToMidi(ctxMenu.trackId, ctxMenu.clip.id, 'drums');
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-rose-200 hover:bg-rose-500/20 disabled:opacity-40"
          >
            <Drum className="w-3.5 h-3.5 text-rose-400" /> Audio → MIDI (Drums)
          </button>

          <div className="my-0.5 border-t border-slate-800" />

          <button
            onClick={() => {
              bounceClipToNewTrack(ctxMenu.trackId, ctxMenu.clip.id);
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-emerald-200 hover:bg-emerald-500/20"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" /> Render / Bounce Clip w/ FX
          </button>
          <button
            onClick={() => {
              consolidateClip(ctxMenu.trackId, ctxMenu.clip.id);
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-slate-200 hover:bg-slate-800"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" /> Consolidate (Cmd+J)
          </button>
          <button
            onClick={() => {
              flattenTrack(ctxMenu.trackId);
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-amber-200 hover:bg-amber-500/20"
          >
            <Snowflake className="w-3.5 h-3.5 text-amber-400" /> Freeze & Flatten Track
          </button>

          <div className="my-0.5 border-t border-slate-800" />

          <button
            onClick={() => {
              splitClipAtBeat(ctxMenu.trackId, ctxMenu.clip.id, audioEngine.getPlayheadBeat());
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-slate-200 hover:bg-slate-800"
          >
            <Scissors className="w-3.5 h-3.5" /> Split at Playhead (Cmd+E)
          </button>
          <button
            onClick={() => {
              duplicateClip(ctxMenu.trackId, ctxMenu.clip.id);
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-slate-200 hover:bg-slate-800"
          >
            <Copy className="w-3.5 h-3.5" /> Duplicate (Cmd+D)
          </button>
          {ctxMenu.clip.type === 'audio' && (
            <button
              onClick={() => {
                reverseAudioClip(ctxMenu.trackId, ctxMenu.clip.id);
                setCtxMenu(null);
              }}
              className="flex items-center gap-2 px-2 py-1.5 rounded text-slate-200 hover:bg-slate-800"
            >
              <RefreshCcw className="w-3.5 h-3.5" /> Reverse Audio
            </button>
          )}
          <button
            onClick={() => {
              updateClip(ctxMenu.trackId, ctxMenu.clip.id, { muted: !ctxMenu.clip.muted });
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-slate-200 hover:bg-slate-800"
          >
            <VolumeX className="w-3.5 h-3.5" /> {ctxMenu.clip.muted ? 'Unmute Clip' : 'Mute Clip'}
          </button>
          <button
            onClick={() => {
              deleteClip(ctxMenu.trackId, ctxMenu.clip.id);
              setCtxMenu(null);
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded text-rose-300 hover:bg-rose-500/20"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Clip
          </button>
        </div>
      )}
    </div>
  );
};
