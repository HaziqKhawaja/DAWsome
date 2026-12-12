import React, { useMemo } from 'react';
import { sampleWavetableCycle } from '../../audio/WavetableSynth';
import { useDawStore } from '../../state/useDawStore';
import { WavetableBank, WavetableDevice } from '../../types/daw';
import { Knob } from '../common/Knob';

const BANKS: WavetableBank[] = [
  'Basic Shapes',
  'PWM Acid',
  'Digital Formant',
  'Harmonic Glass',
  'Sub Growl',
  'Organ Drawbars',
];

export const WavetableUI: React.FC<{ trackId: string; device: WavetableDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<WavetableDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  // Build 3D-style stacked wavetable layers + highlighted active morph slice!
  const layers = useMemo(() => {
    const positions = [0, 0.25, 0.5, 0.75, 1.0];
    return positions.map((pos, idx) => {
      const samples = sampleWavetableCycle(p.bank, pos, 64);
      const yBase = 24 + idx * 10;
      const d = samples
        .map((v, i) => `${i === 0 ? 'M' : 'L'} ${(8 + (i / 63) * 168).toFixed(1)} ${(yBase - v * 12).toFixed(1)}`)
        .join(' ');
      return { pos, d };
    });
  }, [p.bank]);

  const activePath = useMemo(() => {
    const samples = sampleWavetableCycle(p.bank, p.position, 80);
    const yBase = 24 + p.position * 40;
    return samples
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${(8 + (i / 79) * 168).toFixed(1)} ${(yBase - v * 15).toFixed(1)}`)
      .join(' ');
  }, [p.bank, p.position]);

  return (
    <div className="flex items-stretch gap-3">
      {/* 3D Wavetable Display + Bank Picker */}
      <div className="w-[186px] flex flex-col gap-1.5">
        <div className="flex items-center gap-1">
          <select
            value={p.bank}
            onChange={(e) => set({ bank: e.target.value as WavetableBank })}
            className="flex-1 bg-slate-950 border border-cyan-500/40 rounded px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200"
          >
            {BANKS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            value={p.unisonVoices}
            onChange={(e) => set({ unisonVoices: parseInt(e.target.value, 10) as 1 | 2 | 3 | 5 })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[9px] font-mono text-violet-200"
            title="Unison Voices"
          >
            <option value={1}>1v</option>
            <option value={2}>2v</option>
            <option value={3}>3v</option>
            <option value={5}>5v</option>
          </select>
        </div>

        <svg viewBox="0 0 184 82" className="w-full h-[84px] rounded bg-[#070b14] border border-cyan-500/30">
          {layers.map((l) => (
            <path
              key={l.pos}
              d={l.d}
              fill="none"
              stroke="rgba(56, 189, 248, 0.25)"
              strokeWidth={1}
            />
          ))}
          <path
            d={activePath}
            fill="none"
            stroke="#22d3ee"
            strokeWidth={2.2}
            style={{ filter: 'drop-shadow(0 0 4px #22d3ee)' }}
          />
        </svg>
      </div>

      {/* Wavetable & Filter Knobs */}
      <div className="grid grid-cols-4 gap-2 items-center">
        <Knob
          label="Position"
          value={p.position}
          min={0}
          max={1}
          step={0.01}
          size={36}
          color="#22d3ee"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ position: v })}
        />
        <Knob
          label="Detune"
          value={p.unisonDetune}
          min={0}
          max={40}
          step={1}
          size={34}
          color="#a855f7"
          format={(v) => `${Math.round(v)}ct`}
          onChange={(v) => set({ unisonDetune: v })}
        />
        <Knob
          label="Sub"
          value={p.subLevel}
          min={0}
          max={1}
          step={0.02}
          size={34}
          color="#f43f5e"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ subLevel: v })}
        />
        <Knob
          label="Cutoff"
          value={p.filterCutoff}
          min={60}
          max={18000}
          log
          size={34}
          color="#10b981"
          format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`)}
          onChange={(v) => set({ filterCutoff: v })}
        />
        <Knob
          label="Res"
          value={p.filterResonance}
          min={0.5}
          max={16}
          step={0.1}
          size={32}
          color="#34d399"
          format={(v) => v.toFixed(1)}
          onChange={(v) => set({ filterResonance: v })}
        />
        <Knob
          label="Attack"
          value={p.attack}
          min={0.004}
          max={1.5}
          step={0.005}
          size={32}
          color="#38bdf8"
          format={(v) => `${Math.round(v * 1000)}ms`}
          onChange={(v) => set({ attack: v })}
        />
        <Knob
          label="Release"
          value={p.release}
          min={0.02}
          max={3}
          step={0.01}
          size={32}
          color="#38bdf8"
          format={(v) => `${v.toFixed(2)}s`}
          onChange={(v) => set({ release: v })}
        />
        <Knob
          label="Gain"
          value={p.gain}
          min={0}
          max={1.4}
          step={0.01}
          size={32}
          color="#f59e0b"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ gain: v })}
        />
      </div>
    </div>
  );
};
