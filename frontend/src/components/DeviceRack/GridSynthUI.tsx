import React from 'react';
import { Cable } from 'lucide-react';
import { useDawStore } from '../../state/useDawStore';
import { GridSynthDevice } from '../../types/daw';
import { Knob } from '../common/Knob';

const WAVES = ['sawtooth', 'square', 'triangle', 'sine'] as const;

export const GridSynthUI: React.FC<{ trackId: string; device: GridSynthDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<GridSynthDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  const togglePatch = (key: keyof GridSynthDevice['params']['patches']) => {
    set({
      patches: {
        ...p.patches,
        [key]: !p.patches[key],
      },
    });
  };

  return (
    <div className="p-2.5 flex items-stretch gap-3">
      {/* Interactive Visual Modular Patchbay Matrix (Bitwig The Grid!) */}
      <div className="w-[215px] rounded-md bg-[#090d16] border border-orange-500/35 p-2 flex flex-col justify-between gap-1.5 relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-bold uppercase tracking-wider text-orange-300 flex items-center gap-1">
            <Cable className="w-3 h-3" /> Grid Patchbay
          </span>
          <span className="text-[8px] font-mono text-slate-500">Click cables</span>
        </div>

        {/* SVG Signal Flow + Live Glowing Cables */}
        <svg viewBox="0 0 200 72" className="w-full h-[64px]">
          {/* Module Boxes */}
          <rect x={4} y={6} width={44} height={24} rx={4} fill="#141c2e" stroke="#f97316" strokeWidth={1} />
          <text x={26} y={21} textAnchor="middle" fill="#fdba74" fontSize={8} fontWeight="bold">
            OSC A
          </text>

          <rect x={4} y={42} width={44} height={24} rx={4} fill="#141c2e" stroke="#a855f7" strokeWidth={1} />
          <text x={26} y={57} textAnchor="middle" fill="#d8b4fe" fontSize={8} fontWeight="bold">
            OSC B
          </text>

          <rect x={76} y={6} width={46} height={24} rx={4} fill="#141c2e" stroke="#ec4899" strokeWidth={1} />
          <text x={99} y={21} textAnchor="middle" fill="#f9a8d4" fontSize={8} fontWeight="bold">
            FOLD
          </text>

          <rect x={76} y={42} width={46} height={24} rx={4} fill="#141c2e" stroke="#22d3ee" strokeWidth={1} />
          <text x={99} y={57} textAnchor="middle" fill="#67e8f9" fontSize={8} fontWeight="bold">
            LFO
          </text>

          <rect x={148} y={20} width={48} height={32} rx={4} fill="#141c2e" stroke="#10b981" strokeWidth={1.2} />
          <text x={172} y={39} textAnchor="middle" fill="#6ee7b7" fontSize={8} fontWeight="bold">
            SVF OUT
          </text>

          {/* Base OSC A -> FOLD/FILTER Cable */}
          <path d="M 48 18 C 60 18, 64 18, 76 18" fill="none" stroke="#f97316" strokeWidth={1.6} />
          <path
            d="M 122 18 C 134 18, 136 32, 148 32"
            fill="none"
            stroke={p.patches.foldEnabled ? '#ec4899' : '#475569'}
            strokeWidth={p.patches.foldEnabled ? 2 : 1}
            strokeDasharray={p.patches.foldEnabled ? undefined : '3 2'}
          />
          {/* OSC B -> OSC A FM Cable */}
          <path
            d="M 26 42 C 16 36, 16 34, 26 30"
            fill="none"
            stroke={p.patches.oscBToFm ? '#c084fc' : '#334155'}
            strokeWidth={p.patches.oscBToFm ? 2.2 : 1}
          />
          {/* LFO -> SVF Cutoff Cable */}
          <path
            d="M 122 54 C 136 54, 138 42, 148 42"
            fill="none"
            stroke={p.patches.lfoToCutoff ? '#22d3ee' : '#334155'}
            strokeWidth={p.patches.lfoToCutoff ? 2.2 : 1}
          />
          {/* LFO -> OSC A Pitch Cable */}
          <path
            d="M 76 54 C 60 44, 58 26, 48 24"
            fill="none"
            stroke={p.patches.lfoToPitch ? '#38bdf8' : '#334155'}
            strokeWidth={p.patches.lfoToPitch ? 1.8 : 0.8}
            strokeDasharray={p.patches.lfoToPitch ? undefined : '2 3'}
          />
        </svg>

        {/* Toggleable Patch Cable Chips */}
        <div className="flex flex-wrap gap-1">
          {(
            [
              { key: 'oscBToFm', label: 'B→FM', cls: 'bg-purple-500/25 border-purple-400 text-purple-200' },
              { key: 'foldEnabled', label: 'Fold', cls: 'bg-pink-500/25 border-pink-400 text-pink-200' },
              { key: 'noiseToFilter', label: 'Noise', cls: 'bg-slate-600/40 border-slate-400 text-slate-100' },
              { key: 'lfoToCutoff', label: 'LFO→Cut', cls: 'bg-cyan-500/25 border-cyan-400 text-cyan-200' },
              { key: 'lfoToPitch', label: 'LFO→Vib', cls: 'bg-sky-500/25 border-sky-400 text-sky-200' },
            ] as const
          ).map((c) => (
            <button
              key={c.key}
              onClick={() => togglePatch(c.key)}
              className={`px-1.5 py-0.5 rounded text-[8px] font-bold border transition-all ${
                p.patches[c.key]
                  ? c.cls
                  : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* Modular Knobs & Wave Selectors */}
      <div className="flex flex-col justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <select
            value={p.oscAWave}
            onChange={(e) => set({ oscAWave: e.target.value as any })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[9px] text-orange-200"
            title="Oscillator A Waveform"
          >
            {WAVES.map((w) => (
              <option key={w} value={w}>
                A: {w}
              </option>
            ))}
          </select>
          <select
            value={p.oscBWave}
            onChange={(e) => set({ oscBWave: e.target.value as any })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[9px] text-purple-200"
            title="Oscillator B Waveform"
          >
            {WAVES.map((w) => (
              <option key={w} value={w}>
                B: {w}
              </option>
            ))}
          </select>
          <select
            value={p.filterType}
            onChange={(e) => set({ filterType: e.target.value as any })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[9px] text-emerald-200"
            title="SVF Filter Mode"
          >
            <option value="lowpass">LP</option>
            <option value="bandpass">BP</option>
            <option value="highpass">HP</option>
          </select>
        </div>

        <div className="grid grid-cols-5 gap-2">
          <Knob
            label="B Semi"
            value={p.oscBDetune}
            min={-24}
            max={24}
            step={1}
            size={32}
            color="#a855f7"
            format={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}`}
            onChange={(v) => set({ oscBDetune: Math.round(v) })}
          />
          <Knob
            label="B/FM"
            value={p.oscBMix}
            min={0}
            max={1}
            step={0.01}
            size={32}
            color="#c084fc"
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => set({ oscBMix: v })}
          />
          <Knob
            label="Fold"
            value={p.foldAmount}
            min={0}
            max={1}
            step={0.01}
            size={32}
            color="#ec4899"
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => set({ foldAmount: v })}
          />
          <Knob
            label="Cutoff"
            value={p.filterCutoff}
            min={60}
            max={18000}
            log
            size={32}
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
            label="LFO Hz"
            value={p.lfoRateHz}
            min={0.1}
            max={16}
            step={0.1}
            size={32}
            color="#22d3ee"
            format={(v) => `${v.toFixed(1)}`}
            onChange={(v) => set({ lfoRateHz: v })}
          />
          <Knob
            label="LFO Amt"
            value={p.lfoDepth}
            min={0}
            max={1}
            step={0.01}
            size={32}
            color="#38bdf8"
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => set({ lfoDepth: v })}
          />
          <Knob
            label="Noise"
            value={p.noiseLevel}
            min={0}
            max={0.6}
            step={0.01}
            size={32}
            color="#94a3b8"
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => set({ noiseLevel: v })}
          />
          <Knob
            label="Release"
            value={p.release}
            min={0.02}
            max={3}
            step={0.01}
            size={32}
            color="#f59e0b"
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
            color="#f97316"
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => set({ gain: v })}
          />
        </div>
      </div>
    </div>
  );
};
