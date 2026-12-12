import React from 'react';
import { useDawStore } from '../../state/useDawStore';
import { PolySynthDevice } from '../../types/daw';
import { Knob } from '../common/Knob';

const WAVES: Array<PolySynthDevice['params']['osc1Wave']> = ['sawtooth', 'square', 'triangle', 'sine'];

export const PolySynthUI: React.FC<{ trackId: string; device: PolySynthDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const setP = (patch: Partial<PolySynthDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="flex gap-3 items-stretch">
      {/* Oscillators */}
      <div className="flex flex-col gap-2 bg-[#0c1220] p-2 rounded border border-slate-800/80">
        <span className="text-[9px] font-bold uppercase tracking-wider text-cyan-400">
          Oscillators
        </span>
        <div className="flex gap-1.5">
          <select
            value={p.osc1Wave}
            onChange={(e) => setP({ osc1Wave: e.target.value as any })}
            className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-cyan-200"
          >
            {WAVES.map((w) => (
              <option key={w} value={w}>
                O1: {w.slice(0, 3).toUpperCase()}
              </option>
            ))}
          </select>
          <select
            value={p.osc2Wave}
            onChange={(e) => setP({ osc2Wave: e.target.value as any })}
            className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-violet-200"
          >
            {WAVES.map((w) => (
              <option key={w} value={w}>
                O2: {w.slice(0, 3).toUpperCase()}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <Knob
            label="Osc Mix"
            value={p.oscMix}
            min={0}
            max={1}
            defaultValue={0.35}
            color="#22d3ee"
            size={36}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(oscMix) => setP({ oscMix })}
          />
          <Knob
            label="Detune"
            value={p.detuneCents}
            min={-50}
            max={50}
            defaultValue={10}
            unit="c"
            color="#a855f7"
            size={36}
            onChange={(detuneCents) => setP({ detuneCents })}
          />
          <Knob
            label="Sub"
            value={p.subLevel}
            min={0}
            max={1}
            defaultValue={0.25}
            color="#38bdf8"
            size={36}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(subLevel) => setP({ subLevel })}
          />
        </div>
      </div>

      {/* Filter */}
      <div className="flex flex-col gap-2 bg-[#0c1220] p-2 rounded border border-slate-800/80">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-400">
            Filter
          </span>
          <select
            value={p.filterType}
            onChange={(e) => setP({ filterType: e.target.value as any })}
            className="bg-slate-900 border border-slate-700 rounded px-1 py-0.2 text-[9px] text-emerald-200"
          >
            <option value="lowpass">LP24</option>
            <option value="bandpass">BP12</option>
            <option value="highpass">HP24</option>
          </select>
        </div>
        <div className="flex gap-2 mt-1">
          <Knob
            label="Cutoff"
            value={p.filterCutoff}
            min={40}
            max={18000}
            defaultValue={3400}
            log
            unit="Hz"
            color="#10b981"
            size={38}
            onChange={(filterCutoff) => setP({ filterCutoff })}
          />
          <Knob
            label="Reso"
            value={p.filterResonance}
            min={0.5}
            max={18}
            defaultValue={2.2}
            color="#10b981"
            size={38}
            onChange={(filterResonance) => setP({ filterResonance })}
          />
          <Knob
            label="Env Amt"
            value={p.filterEnvAmount}
            min={-6000}
            max={8000}
            defaultValue={2200}
            unit="Hz"
            color="#34d399"
            size={38}
            onChange={(filterEnvAmount) => setP({ filterEnvAmount })}
          />
        </div>
      </div>

      {/* Envelope + Gain */}
      <div className="flex flex-col gap-2 bg-[#0c1220] p-2 rounded border border-slate-800/80">
        <span className="text-[9px] font-bold uppercase tracking-wider text-amber-400">
          Amp Env & Out
        </span>
        <div className="flex gap-2 mt-1">
          <Knob
            label="Attack"
            value={p.attack}
            min={0.003}
            max={2}
            defaultValue={0.015}
            log
            unit="s"
            color="#f59e0b"
            size={36}
            onChange={(attack) => setP({ attack })}
          />
          <Knob
            label="Decay"
            value={p.decay}
            min={0.01}
            max={2.5}
            defaultValue={0.28}
            log
            unit="s"
            color="#f59e0b"
            size={36}
            onChange={(decay) => setP({ decay })}
          />
          <Knob
            label="Sustain"
            value={p.sustain}
            min={0}
            max={1}
            defaultValue={0.65}
            color="#f59e0b"
            size={36}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(sustain) => setP({ sustain })}
          />
          <Knob
            label="Release"
            value={p.release}
            min={0.015}
            max={3.5}
            defaultValue={0.32}
            log
            unit="s"
            color="#f59e0b"
            size={36}
            onChange={(release) => setP({ release })}
          />
          <Knob
            label="Gain"
            value={p.gain}
            min={0}
            max={1.4}
            defaultValue={0.65}
            color="#f43f5e"
            size={36}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(gain) => setP({ gain })}
          />
        </div>
      </div>
    </div>
  );
};
