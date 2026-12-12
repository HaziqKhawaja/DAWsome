import React, { useCallback, useState } from 'react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { GrossBeatDevice } from '../../types/daw';
import { GROSS_BEAT_TIME_PRESETS, GROSS_BEAT_VOLUME_PRESETS } from '../../utils/dawDefaults';
import { CurveEditor } from '../common/CurveEditor';
import { Knob } from '../common/Knob';

interface Props {
  trackId: string;
  device: GrossBeatDevice;
}

export const GrossBeatUI: React.FC<Props> = ({ trackId, device }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const [activeLayer, setActiveLayer] = useState<'time' | 'volume'>('time');
  const [snap, setSnap] = useState(true);

  const p = device.params;
  const setP = (patch: Partial<GrossBeatDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  const getPhase = useCallback(() => {
    const t = audioEngine.getDeviceTelemetry(trackId, device.id);
    return t ? t.phase : 0;
  }, [trackId, device.id]);

  return (
    <div className="flex gap-3 items-stretch">
      {/* Left: Time & Volume Slot Banks */}
      <div className="flex gap-2">
        {/* Time Slots */}
        <div className="flex flex-col gap-1 w-[112px]">
          <span className="text-[9px] font-bold uppercase tracking-wider text-cyan-400">
            Time Slots
          </span>
          <div className="grid grid-cols-2 gap-1">
            {GROSS_BEAT_TIME_PRESETS.map((preset, idx) => (
              <button
                key={preset.name}
                onClick={() => {
                  setActiveLayer('time');
                  setP({
                    timeSlot: idx,
                    timePoints: preset.points.map((pt) => ({ ...pt })),
                  });
                }}
                title={preset.name}
                className={`px-1 py-0.5 rounded text-[9px] font-mono truncate border transition-all ${
                  p.timeSlot === idx
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100 shadow-[0_0_8px_rgba(34,211,238,0.3)]'
                    : 'bg-[#0b101b] border-slate-800 text-slate-400 hover:border-cyan-500/40 hover:text-slate-200'
                }`}
              >
                {preset.shortLabel}
              </button>
            ))}
          </div>
        </div>

        {/* Volume Slots */}
        <div className="flex flex-col gap-1 w-[112px]">
          <span className="text-[9px] font-bold uppercase tracking-wider text-amber-400">
            Volume Slots
          </span>
          <div className="grid grid-cols-2 gap-1">
            {GROSS_BEAT_VOLUME_PRESETS.map((preset, idx) => (
              <button
                key={preset.name}
                onClick={() => {
                  setActiveLayer('volume');
                  setP({
                    volumeSlot: idx,
                    volumePoints: preset.points.map((pt) => ({ ...pt })),
                  });
                }}
                title={preset.name}
                className={`px-1 py-0.5 rounded text-[9px] font-mono truncate border transition-all ${
                  p.volumeSlot === idx
                    ? 'bg-amber-500/25 border-amber-400 text-amber-100 shadow-[0_0_8px_rgba(245,158,11,0.3)]'
                    : 'bg-[#0b101b] border-slate-800 text-slate-400 hover:border-amber-500/40 hover:text-slate-200'
                }`}
              >
                {preset.shortLabel}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Center: Interactive Dual Curve Canvas */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex rounded overflow-hidden border border-slate-700">
            <button
              onClick={() => setActiveLayer('time')}
              className={`px-2 py-0.5 text-[10px] font-semibold ${
                activeLayer === 'time'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'bg-slate-900 text-slate-400 hover:text-cyan-300'
              }`}
            >
              Time Curve
            </button>
            <button
              onClick={() => setActiveLayer('volume')}
              className={`px-2 py-0.5 text-[10px] font-semibold ${
                activeLayer === 'volume'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 text-slate-400 hover:text-amber-300'
              }`}
            >
              Vol Gate
            </button>
          </div>

          <div className="flex items-center gap-1">
            {([1, 2, 4] as const).map((b) => (
              <button
                key={b}
                onClick={() => setP({ bars: b })}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                  p.bars === b
                    ? 'bg-violet-500/30 border-violet-400 text-violet-100'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {b}B
              </button>
            ))}
            <button
              onClick={() => setSnap((v) => !v)}
              className={`px-1.5 py-0.5 rounded text-[10px] border ${
                snap
                  ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              Snap
            </button>
          </div>
        </div>

        <CurveEditor
          points={activeLayer === 'time' ? p.timePoints : p.volumePoints}
          secondaryPoints={activeLayer === 'time' ? p.volumePoints : p.timePoints}
          onChange={(pts) =>
            activeLayer === 'time' ? setP({ timePoints: pts }) : setP({ volumePoints: pts })
          }
          color={activeLayer === 'time' ? '#22d3ee' : '#f59e0b'}
          secondaryColor={activeLayer === 'time' ? '#f59e0b' : '#22d3ee'}
          width={276}
          height={126}
          snap={snap}
          getPhase={getPhase}
          label={activeLayer === 'time' ? 'TIME BUFFER (1/2 SPD • SCRATCH • STUTTER)' : 'VOLUME GATE / SIDECHAIN'}
        />
      </div>

      {/* Right: Mix & De-click Knobs */}
      <div className="grid grid-cols-2 gap-2 content-center pl-1 border-l border-slate-800/80">
        <Knob
          label="Time Mix"
          value={p.timeMix}
          min={0}
          max={1}
          defaultValue={1}
          color="#22d3ee"
          size={38}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(timeMix) => setP({ timeMix })}
        />
        <Knob
          label="Vol Mix"
          value={p.volumeMix}
          min={0}
          max={1}
          defaultValue={1}
          color="#f59e0b"
          size={38}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(volumeMix) => setP({ volumeMix })}
        />
        <Knob
          label="Attack"
          value={p.attackMs}
          min={1}
          max={40}
          defaultValue={4}
          unit="ms"
          color="#a855f7"
          size={36}
          onChange={(attackMs) => setP({ attackMs })}
        />
        <Knob
          label="Release"
          value={p.releaseMs}
          min={1}
          max={60}
          defaultValue={8}
          unit="ms"
          color="#a855f7"
          size={36}
          onChange={(releaseMs) => setP({ releaseMs })}
        />
      </div>
    </div>
  );
};
