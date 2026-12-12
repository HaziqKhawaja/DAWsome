import React, { useEffect, useState } from 'react';
import {
  ArrowRightToLine,
  CornerUpLeft,
  LayoutGrid,
  Play,
  Plus,
  Square,
  Trash2,
} from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { LaunchQuantize } from '../../types/daw';

interface SessionViewProps {
  compact?: boolean; // True when rendered inside Bitwig Split View beside Arrangement
  width?: number; // Custom width when rendered inside Split View
}

interface TrackLaunchStatus {
  playingSlot: number | null;
  queuedSlot: number | null;
  stopping: boolean;
  progress: number;
}

export const SessionView: React.FC<SessionViewProps> = ({ compact = false, width = 370 }) => {
  const {
    tracks,
    scenes,
    launchQuantize,
    selectedTrackId,
    setLaunchQuantize,
    launchSessionSlot,
    launchScene,
    stopSessionTrack,
    backToArrangement,
    addScene,
    createSessionClip,
    deleteSessionSlot,
    captureSceneToArrangement,
    selectTrack,
    updateTrack,
  } = useDawStore();

  const [statuses, setStatuses] = useState<Record<string, TrackLaunchStatus>>({});
  const [meters, setMeters] = useState<Record<string, [number, number]>>({});
  const [anySessionActive, setAnySessionActive] = useState(false);

  const playableTracks = tracks.filter((t) => t.type !== 'submix' && t.type !== 'return');

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const nextStatus: Record<string, TrackLaunchStatus> = {};
      const nextMeters: Record<string, [number, number]> = {};
      for (const t of useDawStore.getState().tracks) {
        if (t.type === 'submix' || t.type === 'return') continue;
        nextStatus[t.id] = audioEngine.getSessionTrackStatus(t.id);
        nextMeters[t.id] = audioEngine.getTrackMeter(t.id);
      }
      setStatuses(nextStatus);
      setMeters(nextMeters);
      setAnySessionActive(audioEngine.hasActiveSessionClips());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      style={compact ? { width } : undefined}
      className={`${
        compact ? 'shrink-0 border-r border-cyan-500/25' : 'flex-1'
      } flex flex-col min-h-0 bg-[#080c15] overflow-hidden select-none`}
    >
      {/* Session Toolbar */}
      <div className="h-9 px-3 bg-[#0f1524] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <LayoutGrid className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-xs font-bold text-slate-100 truncate">
            {compact ? 'Clip Launcher' : 'Session View — Live Clip Launcher'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <label className="flex items-center gap-1 text-[10px] text-slate-400 bg-slate-900 border border-slate-800 rounded px-1.5 py-0.5">
            <span>Q:</span>
            <select
              value={launchQuantize}
              onChange={(e) => setLaunchQuantize(e.target.value as LaunchQuantize)}
              className="bg-transparent text-cyan-300 font-mono text-[10px] focus:outline-none"
              title="Clip Launch Quantization"
            >
              <option value="none">None</option>
              <option value="1/4">1 Beat</option>
              <option value="1/2">1/2 Bar</option>
              <option value="1bar">1 Bar</option>
              <option value="2bars">2 Bars</option>
            </select>
          </label>

          <button
            onClick={() => addScene()}
            className="flex items-center gap-0.5 px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-200 hover:bg-violet-500/30 text-[10px] font-semibold"
            title="Add New Scene Row"
          >
            <Plus className="w-3 h-3" /> Scene
          </button>

          {anySessionActive && (
            <button
              onClick={backToArrangement}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/25 border border-amber-400/60 text-amber-200 hover:bg-amber-500/35 text-[10px] font-bold animate-pulse"
              title="Stop Session Clips and Return to Arrangement Timeline Playback"
            >
              <CornerUpLeft className="w-3 h-3" /> Back to Arr
            </button>
          )}
        </div>
      </div>

      {/* Matrix Grid */}
      <div className="flex-1 overflow-auto p-3">
        <div className="inline-flex gap-2 min-w-full">
          {/* Track Columns */}
          {playableTracks.map((track) => {
            const st = statuses[track.id] || {
              playingSlot: null,
              queuedSlot: null,
              stopping: false,
              progress: 0,
            };
            const isSel = selectedTrackId === track.id;
            const peak = Math.min(100, Math.max(meters[track.id]?.[0] || 0, meters[track.id]?.[1] || 0) * 100);

            return (
              <div
                key={track.id}
                onClick={() => selectTrack(track.id)}
                className={`${
                  compact ? 'w-[96px]' : 'w-[144px]'
                } shrink-0 flex flex-col rounded-lg border overflow-hidden transition-colors ${
                  isSel
                    ? 'bg-[#11192d] border-cyan-400/50 shadow-[0_0_14px_rgba(34,211,238,0.12)]'
                    : 'bg-[#0c1220] border-slate-800'
                }`}
              >
                {/* Column Header */}
                <div className="h-1.5 w-full" style={{ backgroundColor: track.color }} />
                <div className="px-2 py-1.5 border-b border-slate-800 flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-slate-100 truncate">{track.name}</span>
                  <span className="text-[8px] font-mono uppercase text-slate-500">{track.type}</span>
                </div>

                {/* Clip Slots */}
                <div className="p-1.5 flex flex-col gap-1.5 flex-1">
                  {scenes.map((_, sIdx) => {
                    const clip = track.sessionSlots?.[sIdx] || null;
                    const isPlaying = st.playingSlot === sIdx;
                    const isQueued = st.queuedSlot === sIdx;

                    if (!clip) {
                      return (
                        <div
                          key={sIdx}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (st.playingSlot !== null) {
                              stopSessionTrack(track.id);
                            }
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            createSessionClip(track.id, sIdx);
                          }}
                          className="h-10 rounded border border-dashed border-slate-800 hover:border-slate-600 bg-slate-950/40 flex items-center justify-between px-2 group cursor-pointer"
                          title={
                            track.type === 'midi'
                              ? 'Click to stop track • Double-click to create a MIDI Session Clip'
                              : 'Click to stop track'
                          }
                        >
                          <Square className="w-2.5 h-2.5 text-slate-700 group-hover:text-slate-400" />
                          {track.type === 'midi' && (
                            <span className="text-[8px] text-slate-600 opacity-0 group-hover:opacity-100">
                              + Clip
                            </span>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div
                        key={sIdx}
                        onClick={(e) => {
                          e.stopPropagation();
                          launchSessionSlot(track.id, sIdx);
                        }}
                        style={{
                          borderColor: isPlaying
                            ? '#10b981'
                            : isQueued
                              ? '#f59e0b'
                              : `${clip.color}66`,
                          backgroundColor: isPlaying ? `${clip.color}38` : `${clip.color}18`,
                        }}
                        className={`h-10 rounded border relative overflow-hidden px-1.5 py-1 flex items-center gap-1.5 cursor-pointer group transition-all ${
                          isPlaying
                            ? 'shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                            : isQueued
                              ? 'animate-pulse'
                              : 'hover:brightness-125'
                        }`}
                        title={`Launch "${clip.name}" (${clip.durationBeats} beats loop)`}
                      >
                        {/* Live Loop Progress Bar */}
                        {isPlaying && (
                          <div
                            className="absolute bottom-0 left-0 h-[3px] bg-emerald-400"
                            style={{ width: `${Math.round(st.progress * 100)}%` }}
                          />
                        )}

                        <Play
                          className={`w-3 h-3 shrink-0 fill-current ${
                            isPlaying
                              ? 'text-emerald-300'
                              : isQueued
                                ? 'text-amber-300'
                                : 'text-slate-200'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] font-semibold text-slate-100 truncate leading-tight">
                            {clip.name}
                          </div>
                          <div className="text-[8px] font-mono text-slate-400">
                            {clip.durationBeats}b • {clip.type === 'midi' ? `${clip.notes.length}n` : 'AUD'}
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteSessionSlot(track.id, sIdx);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-400"
                          title="Clear Slot"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Track Stop Row */}
                <div className="px-1.5 pb-1.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      stopSessionTrack(track.id);
                    }}
                    className={`w-full h-6 rounded border text-[9px] font-bold flex items-center justify-center gap-1 transition-colors ${
                      st.stopping
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200 animate-pulse'
                        : st.playingSlot !== null
                          ? 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-rose-500/25 hover:border-rose-400/50 hover:text-rose-200'
                          : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <Square className="w-2.5 h-2.5 fill-current" /> Stop
                  </button>
                </div>

                {/* Compact Ableton-style Mixer Footer (hidden in ultra-compact split mode) */}
                {!compact && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="p-2 border-t border-slate-800 bg-[#090e1a] flex flex-col gap-1.5"
                  >
                    <div className="flex items-center gap-1 justify-between">
                      <button
                        onClick={() => updateTrack(track.id, { muted: !track.muted })}
                        className={`flex-1 py-0.5 rounded text-[9px] font-bold border ${
                          track.muted
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        M
                      </button>
                      <button
                        onClick={() => updateTrack(track.id, { solo: !track.solo })}
                        className={`flex-1 py-0.5 rounded text-[9px] font-bold border ${
                          track.solo
                            ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        S
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="range"
                        min={0}
                        max={1.3}
                        step={0.01}
                        value={track.volume}
                        onChange={(e) => updateTrack(track.id, { volume: parseFloat(e.target.value) })}
                        className="flex-1 h-1 accent-cyan-400"
                      />
                      <div className="w-2 h-8 bg-slate-950 rounded-sm overflow-hidden flex items-end border border-slate-800">
                        <div
                          className="w-full bg-gradient-to-t from-emerald-500 via-cyan-400 to-rose-500"
                          style={{ height: `${peak}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Master Scene Launch Column */}
          <div
            className={`${
              compact ? 'w-[96px]' : 'w-[172px]'
            } shrink-0 flex flex-col rounded-lg border border-amber-500/35 bg-[#12111f] overflow-hidden`}
          >
            <div className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-orange-500 to-pink-500" />
            <div className="px-2 py-1.5 border-b border-amber-500/25 flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-200 uppercase">Scenes</span>
              <span className="text-[9px] font-mono text-amber-400/70">{scenes.length}</span>
            </div>

            <div className="p-1.5 flex flex-col gap-1.5 flex-1">
              {scenes.map((scene, sIdx) => (
                <div
                  key={scene.id}
                  className="h-10 rounded border border-amber-500/30 bg-amber-950/20 hover:bg-amber-500/20 px-1.5 flex items-center justify-between gap-1 group"
                >
                  <button
                    onClick={() => launchScene(sIdx)}
                    className="flex items-center gap-1.5 flex-1 min-w-0 text-left"
                    title={`Launch entire Scene "${scene.name}"`}
                  >
                    <Play className="w-3 h-3 text-amber-300 fill-current shrink-0" />
                    <span className="text-[10px] font-semibold text-amber-100 truncate">
                      {scene.name}
                    </span>
                  </button>
                  {!compact && (
                    <button
                      onClick={() => captureSceneToArrangement(sIdx)}
                      className="p-1 rounded bg-slate-900/90 border border-slate-700 text-cyan-300 hover:bg-cyan-500/25 hover:border-cyan-400/50 opacity-75 group-hover:opacity-100"
                      title="Stamp Scene clips onto Arrangement Timeline at playhead"
                    >
                      <ArrowRightToLine className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="px-1.5 pb-1.5">
              <button
                onClick={backToArrangement}
                className="w-full h-6 rounded border border-rose-500/40 bg-rose-950/30 text-rose-200 hover:bg-rose-500/30 text-[9px] font-bold flex items-center justify-center gap-1"
                title="Stop All Session Clips"
              >
                <Square className="w-2.5 h-2.5 fill-current" /> Stop All
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
