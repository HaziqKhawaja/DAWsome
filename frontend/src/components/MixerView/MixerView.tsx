import React, { useEffect, useRef, useState } from 'react';
import {
  Crown,
  FolderOpen,
  Layers,
  Mic,
  Plus,
  Send,
  Sliders,
  Snowflake,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { Track } from '../../types/daw';
import { Knob } from '../common/Knob';
import { ResizeHandle, useResizableNumber } from '../common/ResizeHandle';

function gainToDbLabel(gain: number): string {
  if (gain <= 0.002) return '-∞';
  const db = 20 * Math.log10(gain);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)}`;
}

export const MixerView: React.FC = () => {
  const {
    tracks,
    masterTrack,
    selectedTrackId,
    selectTrack,
    updateTrack,
    updateMasterTrack,
    setTrackSend,
    addTrack,
    addReturnTrack,
    setBottomTab,
  } = useDawStore();

  const [meters, setMeters] = useState<Record<string, [number, number]>>({});
  const [masterPeaks, setMasterPeaks] = useState<[number, number]>([0, 0]);
  const [stripWidth, setStripWidth, resetStripWidth] = useResizableNumber(
    'mixer.stripWidth',
    122,
    96,
    210
  );
  const [masterWidth, setMasterWidth, resetMasterWidth] = useResizableNumber(
    'mixer.masterWidth',
    146,
    120,
    260
  );
  const masterWidthStartRef = useRef(masterWidth);

  const startStripWidthResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const origW = stripWidth;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      setStripWidth(Math.max(96, Math.min(210, Math.round(origW + (ev.clientX - startX)))));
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
      const next: Record<string, [number, number]> = {};
      for (const t of useDawStore.getState().tracks) {
        next[t.id] = audioEngine.getTrackMeter(t.id);
      }
      setMeters(next);
      setMasterPeaks(audioEngine.getMasterMeter());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const normalAndSubmixTracks = tracks.filter((t) => t.type !== 'return');
  const returnTracks = tracks.filter((t) => t.type === 'return');

  const renderStrip = (track: Track, isReturn: boolean) => {
    const selected = selectedTrackId === track.id;
    const isSubmix = track.type === 'submix';
    const meter = meters[track.id] || [0, 0];
    const meterL = Math.min(100, meter[0] * 100);
    const meterR = Math.min(100, meter[1] * 100);

    return (
      <div
        key={track.id}
        onClick={() => selectTrack(track.id)}
        style={{ width: stripWidth }}
        className={`relative shrink-0 h-full flex flex-col border-r border-slate-800/90 transition-colors select-none cursor-pointer ${
          selected
            ? isReturn
              ? 'bg-emerald-950/35 ring-1 ring-inset ring-emerald-400/50'
              : isSubmix
                ? 'bg-sky-950/35 ring-1 ring-inset ring-sky-400/50'
                : 'bg-[#121c31] ring-1 ring-inset ring-cyan-400/45'
            : isReturn
              ? 'bg-[#0b1518]'
              : isSubmix
                ? 'bg-[#0c1526]'
                : 'bg-[#0b101b] hover:bg-[#0e1524]'
        }`}
      >
        <div
          onPointerDown={startStripWidthResize}
          onDoubleClick={(e) => {
            e.stopPropagation();
            resetStripWidth();
          }}
          title="Drag to resize Mixer channel strip width (double-click to reset)"
          className="absolute right-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-20 hover:bg-cyan-400/60 transition-colors"
        />
        {/* Top Color Accent + Name */}
        <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: track.color }} />
        <div className="px-2 py-1.5 border-b border-slate-800/80 flex flex-col gap-0.5 shrink-0">
          <div className="flex items-center justify-between gap-1">
            <span
              className="text-[9px] font-bold uppercase px-1 rounded"
              style={{
                backgroundColor: `${track.color}22`,
                color: track.color,
              }}
            >
              {isReturn ? `RET ${track.returnLabel || ''}` : isSubmix ? 'SUBMIX' : track.type}
            </span>
            {track.frozen && <Snowflake className="w-3 h-3 text-cyan-300" />}
            {track.parentSubmixId && (
              <span className="text-[8px] text-sky-400 font-mono truncate max-w-[46px]">
                →{tracks.find((s) => s.id === track.parentSubmixId)?.name}
              </span>
            )}
          </div>
          <input
            value={track.name}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => updateTrack(track.id, { name: e.target.value })}
            className="bg-transparent text-[11px] font-semibold text-slate-100 truncate focus:outline-none focus:bg-slate-900 rounded px-0.5"
          />
        </div>

        {/* Mini Device Chain List */}
        <div className="px-1.5 py-1.5 border-b border-slate-800/70 h-[84px] overflow-y-auto flex flex-col gap-1 shrink-0">
          <div className="text-[8px] font-semibold uppercase tracking-wider text-slate-500 flex items-center justify-between">
            <span>Inserts</span>
            <span className="font-mono">{track.devices.length}</span>
          </div>
          {track.devices.map((dev) => (
            <button
              key={dev.id}
              onClick={(e) => {
                e.stopPropagation();
                selectTrack(track.id);
                setBottomTab('devices');
              }}
              className={`text-left px-1.5 py-0.5 rounded text-[9px] font-medium truncate border transition-colors ${
                dev.enabled
                  ? 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:border-cyan-400/50'
                  : 'bg-slate-950/60 border-slate-800 text-slate-500 line-through'
              }`}
              title={dev.name}
            >
              {dev.name}
            </button>
          ))}
        </div>

        {/* Sends Section (A / B) */}
        {!isReturn ? (
          <div className="px-1.5 py-1.5 border-b border-slate-800/70 shrink-0">
            <div className="text-[8px] font-semibold uppercase tracking-wider text-slate-500 mb-1 flex items-center gap-1">
              <Send className="w-2.5 h-2.5 text-emerald-400" />
              Sends
            </div>
            <div className="grid grid-cols-2 gap-1">
              {returnTracks.slice(0, 2).map((ret) => {
                const lvl = track.sends?.[ret.id] ?? 0;
                return (
                  <div
                    key={ret.id}
                    onClick={(e) => e.stopPropagation()}
                    className="flex flex-col items-center"
                  >
                    <Knob
                      label={ret.returnLabel || ret.name.slice(0, 3)}
                      value={lvl}
                      min={0}
                      max={1}
                      step={0.01}
                      size={26}
                      color={ret.color}
                      tooltip={`Post-fader aux send to ${ret.name}`}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => setTrackSend(track.id, ret.id, v)}
                    />
                  </div>
                );
              })}
              {returnTracks.length === 0 && (
                <span className="col-span-2 text-[9px] text-slate-600 text-center py-2">No returns</span>
              )}
            </div>
          </div>
        ) : (
          <div className="px-2 py-2 border-b border-slate-800/70 shrink-0 text-[9px] text-emerald-300/80 text-center bg-emerald-950/20">
            Aux Return Bus {track.returnLabel}
          </div>
        )}

        {/* Pan Knob */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="py-1.5 flex justify-center border-b border-slate-800/60 shrink-0"
        >
          <Knob
            label="Pan"
            value={track.pan}
            min={-1}
            max={1}
            step={0.01}
            size={30}
            color="#a855f7"
            format={(v) =>
              Math.abs(v) < 0.03 ? 'C' : v < 0 ? `${Math.round(Math.abs(v) * 50)}L` : `${Math.round(v * 50)}R`
            }
            onChange={(v) => updateTrack(track.id, { pan: v })}
          />
        </div>

        {/* M / S / Arm Buttons */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-2 py-1.5 flex items-center justify-center gap-1 border-b border-slate-800/60 shrink-0"
        >
          <button
            onClick={() => updateTrack(track.id, { muted: !track.muted })}
            className={`w-6 h-5 rounded text-[9px] font-bold border ${
              track.muted
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="Mute"
          >
            M
          </button>
          <button
            onClick={() => updateTrack(track.id, { solo: !track.solo })}
            className={`w-6 h-5 rounded text-[9px] font-bold border ${
              track.solo
                ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="Solo"
          >
            S
          </button>
          {!isSubmix && !isReturn && (
            <button
              onClick={() => updateTrack(track.id, { armed: !track.armed })}
              className={`w-6 h-5 rounded text-[9px] font-bold border flex items-center justify-center ${
                track.armed
                  ? 'bg-rose-500 text-white border-rose-400'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
              title="Arm for Record / MIDI"
            >
              <Mic className="w-2.5 h-2.5" />
            </button>
          )}
        </div>

        {/* Vertical Fader + Stereo VU Meters */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex-1 min-h-[120px] px-2 py-2 flex items-center justify-center gap-2.5"
        >
          {/* dB Scale Ticks */}
          <div className="h-full flex flex-col justify-between text-[8px] font-mono text-slate-600 text-right pr-0.5 py-1">
            <span>+3</span>
            <span>0</span>
            <span>-6</span>
            <span>-18</span>
            <span>-∞</span>
          </div>

          {/* Vertical Fader */}
          <div className="relative h-full w-6 flex items-center justify-center">
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.01}
              value={track.volume}
              onChange={(e) => updateTrack(track.id, { volume: parseFloat(e.target.value) })}
              title={`${track.name} Volume Fader: ${gainToDbLabel(track.volume)} dB`}
              className="w-28 -rotate-90 accent-cyan-400 cursor-ns-resize"
              style={{ accentColor: track.color }}
            />
          </div>

          {/* Stereo L/R Vertical Meter */}
          <div className="h-full flex items-end gap-0.5 py-1">
            <div className="w-2 h-full bg-slate-950 rounded-sm overflow-hidden flex flex-col justify-end border border-slate-800/80">
              <div
                className="w-full transition-all duration-75"
                style={{
                  height: `${meterL}%`,
                  background:
                    meterL > 92
                      ? 'linear-gradient(to top, #10b981, #f59e0b, #f43f5e)'
                      : 'linear-gradient(to top, #10b981, #22d3ee)',
                }}
              />
            </div>
            <div className="w-2 h-full bg-slate-950 rounded-sm overflow-hidden flex flex-col justify-end border border-slate-800/80">
              <div
                className="w-full transition-all duration-75"
                style={{
                  height: `${meterR}%`,
                  background:
                    meterR > 92
                      ? 'linear-gradient(to top, #10b981, #f59e0b, #f43f5e)'
                      : 'linear-gradient(to top, #10b981, #22d3ee)',
                }}
              />
            </div>
          </div>
        </div>

        {/* dB Readout Footer */}
        <div className="h-6 bg-slate-950/90 border-t border-slate-800 flex items-center justify-center text-[10px] font-mono text-slate-300 shrink-0">
          {gainToDbLabel(track.volume)} dB
        </div>
      </div>
    );
  };

  const masterSelected = selectedTrackId === 'trk_master';
  const masterL = Math.min(100, masterPeaks[0] * 100);
  const masterR = Math.min(100, masterPeaks[1] * 100);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#080c15] overflow-hidden">
      {/* Mixer Toolbar */}
      <div className="h-9 px-3 bg-[#0f1524] border-b border-slate-800 flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-2">
          <Sliders className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-xs font-bold text-slate-100">Studio Mixer Console</span>
          <span className="text-[10px] text-slate-500 font-mono">
            {normalAndSubmixTracks.length} Tracks • {returnTracks.length} Returns • Master Bus
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => addTrack('midi')}
            title="Create a new MIDI Instrument Track"
            className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 text-[10px] font-semibold"
          >
            <Plus className="w-3 h-3" /> MIDI
          </button>
          <button
            onClick={() => addTrack('audio')}
            title="Create a new Audio Track"
            className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 text-[10px] font-semibold"
          >
            <Plus className="w-3 h-3" /> Audio
          </button>
          <button
            onClick={() => addTrack('submix')}
            title="Create a new Submix Group Bus for routing multiple tracks together"
            className="flex items-center gap-1 px-2 py-1 rounded bg-sky-500/15 border border-sky-500/40 text-sky-200 hover:bg-sky-500/25 text-[10px] font-semibold"
          >
            <FolderOpen className="w-3 h-3" /> Submix
          </button>
          <button
            onClick={() => addReturnTrack()}
            title="Create a new Aux Return FX Bus (e.g., Reverb/Delay send)"
            className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30 text-[10px] font-semibold"
          >
            <Send className="w-3 h-3" /> + Return Bus
          </button>
        </div>
      </div>

      {/* Console Strips Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Scrollable Track Strips */}
        <div className="flex-1 flex overflow-x-auto overflow-y-hidden">
          {normalAndSubmixTracks.map((t) => renderStrip(t, false))}

          {/* Return Bus Divider & Strips */}
          {returnTracks.length > 0 && (
            <div className="w-1.5 shrink-0 bg-gradient-to-b from-emerald-500/40 via-slate-800 to-emerald-500/40" />
          )}
          {returnTracks.map((t) => renderStrip(t, true))}
        </div>

        {/* Horizontal Resize Handle before Master Console Strip */}
        <ResizeHandle
          direction="horizontal"
          accent="amber"
          title="Drag to resize Master Bus strip width (double-click to reset)"
          onDragStart={() => {
            masterWidthStartRef.current = masterWidth;
          }}
          onDragDelta={(dx) => {
            setMasterWidth(Math.max(120, Math.min(260, masterWidthStartRef.current - dx)));
          }}
          onDoubleClick={resetMasterWidth}
        />

        {/* Fixed Master Console Strip on Right */}
        <div
          onClick={() => selectTrack('trk_master')}
          style={{ width: masterWidth }}
          className={`shrink-0 h-full flex flex-col border-l-2 border-amber-500/50 select-none cursor-pointer ${
            masterSelected ? 'bg-[#1a1623] ring-1 ring-inset ring-amber-400/60' : 'bg-[#12101c]'
          }`}
        >
          <div className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-orange-500 to-pink-500 shrink-0" />
          <div className="px-2.5 py-2 border-b border-amber-500/25 flex items-center gap-1.5 shrink-0">
            <Crown className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-xs font-bold text-amber-200 tracking-wide uppercase">Master Bus</span>
          </div>

          <div className="px-2 py-1.5 border-b border-slate-800/80 h-[84px] overflow-y-auto flex flex-col gap-1 shrink-0">
            <div className="text-[8px] font-semibold uppercase tracking-wider text-amber-400/80 flex items-center justify-between">
              <span>Master Chain</span>
              <span className="font-mono">{masterTrack.devices.length}</span>
            </div>
            {masterTrack.devices.map((dev) => (
              <button
                key={dev.id}
                onClick={(e) => {
                  e.stopPropagation();
                  selectTrack('trk_master');
                  setBottomTab('devices');
                }}
                className={`text-left px-1.5 py-0.5 rounded text-[9px] font-medium truncate border ${
                  dev.enabled
                    ? 'bg-amber-950/40 border-amber-500/35 text-amber-100'
                    : 'bg-slate-950/60 border-slate-800 text-slate-500 line-through'
                }`}
              >
                {dev.name}
              </button>
            ))}
          </div>

          <div className="px-2 py-1.5 border-b border-slate-800/70 text-[9px] text-slate-400 flex items-center justify-center gap-1 shrink-0">
            <Layers className="w-3 h-3 text-amber-400" />
            <span>Limiter -1.5 dB</span>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="py-1.5 flex justify-center border-b border-slate-800/60 shrink-0"
          >
            <Knob
              label="Balance"
              value={masterTrack.pan}
              min={-1}
              max={1}
              step={0.01}
              size={30}
              color="#f59e0b"
              format={(v) =>
                Math.abs(v) < 0.03 ? 'C' : v < 0 ? `${Math.round(Math.abs(v) * 50)}L` : `${Math.round(v * 50)}R`
              }
              onChange={(v) => updateMasterTrack({ pan: v })}
            />
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="px-2 py-1.5 flex items-center justify-center border-b border-slate-800/60 shrink-0"
          >
            <button
              onClick={() => updateMasterTrack({ muted: !masterTrack.muted })}
              title={masterTrack.muted ? 'Unmute Master Bus Output' : 'Mute Master Bus Output'}
              className={`px-3 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${
                masterTrack.muted
                  ? 'bg-rose-500 text-white border-rose-400'
                  : 'bg-slate-900 text-amber-300 border-amber-500/40 hover:bg-amber-500/15'
              }`}
            >
              {masterTrack.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              {masterTrack.muted ? 'MUTED' : 'ON'}
            </button>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex-1 min-h-[120px] px-2 py-2 flex items-center justify-center gap-3"
          >
            <div className="relative h-full w-6 flex items-center justify-center">
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.01}
                value={masterTrack.volume}
                onChange={(e) => updateMasterTrack({ volume: parseFloat(e.target.value) })}
                title={`Master Bus Fader: ${gainToDbLabel(masterTrack.volume)} dB`}
                className="w-28 -rotate-90 accent-amber-400 cursor-ns-resize"
              />
            </div>

            <div className="h-full flex items-end gap-1 py-1">
              <div className="w-2.5 h-full bg-slate-950 rounded-sm overflow-hidden flex flex-col justify-end border border-amber-500/30">
                <div
                  className="w-full transition-all duration-75"
                  style={{
                    height: `${masterL}%`,
                    background: 'linear-gradient(to top, #10b981, #f59e0b, #f43f5e)',
                  }}
                />
              </div>
              <div className="w-2.5 h-full bg-slate-950 rounded-sm overflow-hidden flex flex-col justify-end border border-amber-500/30">
                <div
                  className="w-full transition-all duration-75"
                  style={{
                    height: `${masterR}%`,
                    background: 'linear-gradient(to top, #10b981, #f59e0b, #f43f5e)',
                  }}
                />
              </div>
            </div>
          </div>

          <div className="h-6 bg-amber-950/40 border-t border-amber-500/30 flex items-center justify-center text-[10px] font-mono font-bold text-amber-200 shrink-0">
            {gainToDbLabel(masterTrack.volume)} dB
          </div>
        </div>
      </div>
    </div>
  );
};
