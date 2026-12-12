import React from 'react';
import { Plus, Power, Trash2, Waves } from 'lucide-react';
import { useDawStore } from '../../state/useDawStore';
import { Device, DeviceModulator, ModulatorType } from '../../types/daw';
import { uid } from '../../utils/dawDefaults';

const MOD_TYPES: Array<{ type: ModulatorType; label: string; color: string }> = [
  { type: 'lfo', label: 'LFO', color: 'text-cyan-300' },
  { type: 'audioSidechain', label: 'Sidechain', color: 'text-rose-300' },
  { type: 'steps', label: 'Steps 16', color: 'text-amber-300' },
  { type: 'random', label: 'Random', color: 'text-violet-300' },
  { type: 'macro', label: 'Macro', color: 'text-emerald-300' },
];

export const ModulatorBay: React.FC<{ trackId: string; device: Device }> = ({
  trackId,
  device,
}) => {
  const tracks = useDawStore((s) => s.tracks);
  const updateDevice = useDawStore((s) => s.updateDevice);

  const modulators = device.modulators || [];
  const otherTracks = tracks.filter((t) => t.id !== trackId && t.type !== 'return');

  const addModulator = (type: ModulatorType) => {
    const mod: DeviceModulator = {
      id: uid('mod'),
      type,
      name:
        type === 'audioSidechain'
          ? 'Audio Sidechain'
          : type === 'steps'
            ? '16-Step Mod'
            : type === 'random'
              ? 'Random Chaos'
              : type === 'macro'
                ? 'Macro Knob'
                : 'Classic LFO',
      enabled: true,
      targetParam: 'cutoff',
      amount: type === 'audioSidechain' ? -0.65 : 0.45,
      rateHz: type === 'steps' ? 4 : 1.5,
      waveform: 'sine',
      sourceTrackId: otherTracks[0]?.id,
      steps:
        type === 'steps'
          ? [1, 0.2, 0.7, 0.1, 0.9, 0.3, 0.6, 0.15, 1, 0.4, 0.8, 0.2, 0.95, 0.5, 0.75, 0.25]
          : undefined,
      macroValue: 0.5,
    };
    updateDevice(trackId, device.id, { modulators: [...modulators, mod] });
  };

  const patchMod = (modId: string, patch: Partial<DeviceModulator>) => {
    updateDevice(trackId, device.id, {
      modulators: modulators.map((m) => (m.id === modId ? { ...m, ...patch } : m)),
    });
  };

  const removeMod = (modId: string) => {
    updateDevice(trackId, device.id, {
      modulators: modulators.filter((m) => m.id !== modId),
    });
  };

  return (
    <div className="w-[228px] border-l border-orange-500/30 bg-[#0d1220] p-2 flex flex-col gap-1.5 overflow-y-auto shrink-0">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[9px] font-bold uppercase tracking-wider text-orange-300 flex items-center gap-1">
          <Waves className="w-3 h-3" /> Bitwig Modulators
        </span>
      </div>

      {/* Add Modulator Quick Pills */}
      <div className="flex flex-wrap gap-1">
        {MOD_TYPES.map((mt) => (
          <button
            key={mt.type}
            onClick={() => addModulator(mt.type)}
            className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-orange-400/60 text-[8px] font-bold ${mt.color}`}
            title={`Attach Bitwig ${mt.label} Modulator to ${device.name}`}
          >
            <Plus className="w-2.5 h-2.5" /> {mt.label}
          </button>
        ))}
      </div>

      {modulators.length === 0 ? (
        <div className="text-[9px] text-slate-500 leading-relaxed py-2">
          Attach live LFO, Real Audio Sidechain Follower, 16-Step Sequencer, Random, or Macro modulators to modulate this device's Cutoff, Res, Mix, or Gain!
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {modulators.map((mod) => (
            <div
              key={mod.id}
              className={`p-1.5 rounded border text-[9px] flex flex-col gap-1 ${
                mod.enabled
                  ? 'bg-[#121a2d] border-orange-400/35'
                  : 'bg-slate-950/60 border-slate-800 opacity-60'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  onClick={() => patchMod(mod.id, { enabled: !mod.enabled })}
                  className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                    mod.enabled
                      ? 'bg-orange-400/20 border-orange-400 text-orange-300'
                      : 'bg-slate-900 border-slate-700 text-slate-500'
                  }`}
                >
                  <Power className="w-2.5 h-2.5" />
                </button>
                <span className="font-bold text-slate-100 truncate flex-1">{mod.name}</span>
                <select
                  value={mod.targetParam}
                  onChange={(e) =>
                    patchMod(mod.id, { targetParam: e.target.value as DeviceModulator['targetParam'] })
                  }
                  className="bg-slate-950 border border-slate-700 rounded px-1 py-0.2 text-[8px] text-cyan-200"
                >
                  <option value="cutoff">Cutoff</option>
                  <option value="resonance">Res</option>
                  <option value="mix">Mix</option>
                  <option value="feedback">Fdbk</option>
                  <option value="gain">Gain</option>
                </select>
                <button
                  onClick={() => removeMod(mod.id)}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              </div>

              {/* Depth Slider (Bipolar -100%..+100%) */}
              <label className="flex items-center gap-1.5 text-[8px] text-slate-400">
                <span className="w-8">Depth</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.02}
                  value={mod.amount}
                  onChange={(e) => patchMod(mod.id, { amount: parseFloat(e.target.value) })}
                  className="flex-1 h-1 accent-orange-400"
                />
                <span className="font-mono w-7 text-right text-orange-200">
                  {Math.round(mod.amount * 100)}%
                </span>
              </label>

              {/* Modulator-specific Controls */}
              {mod.type === 'lfo' && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={mod.waveform || 'sine'}
                    onChange={(e) => patchMod(mod.id, { waveform: e.target.value as any })}
                    className="bg-slate-950 border border-slate-700 rounded px-1 text-[8px] text-cyan-200"
                  >
                    <option value="sine">Sine</option>
                    <option value="triangle">Tri</option>
                    <option value="saw">Saw</option>
                    <option value="square">Sqr</option>
                  </select>
                  <input
                    type="range"
                    min={0.1}
                    max={12}
                    step={0.1}
                    value={mod.rateHz}
                    onChange={(e) => patchMod(mod.id, { rateHz: parseFloat(e.target.value) })}
                    className="flex-1 h-1 accent-cyan-400"
                  />
                  <span className="font-mono text-[8px] text-cyan-300">{mod.rateHz.toFixed(1)}Hz</span>
                </div>
              )}

              {mod.type === 'random' && (
                <label className="flex items-center gap-1.5 text-[8px] text-slate-400">
                  <span className="w-8">Rate</span>
                  <input
                    type="range"
                    min={0.2}
                    max={12}
                    step={0.2}
                    value={mod.rateHz}
                    onChange={(e) => patchMod(mod.id, { rateHz: parseFloat(e.target.value) })}
                    className="flex-1 h-1 accent-violet-400"
                  />
                  <span className="font-mono text-violet-300">{mod.rateHz.toFixed(1)}Hz</span>
                </label>
              )}

              {mod.type === 'audioSidechain' && (
                <label className="flex items-center gap-1.5 text-[8px] text-slate-400">
                  <span>Source</span>
                  <select
                    value={mod.sourceTrackId || ''}
                    onChange={(e) => patchMod(mod.id, { sourceTrackId: e.target.value })}
                    className="flex-1 bg-slate-950 border border-rose-500/40 rounded px-1 py-0.5 text-[8px] text-rose-200"
                  >
                    {otherTracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {mod.type === 'macro' && (
                <label className="flex items-center gap-1.5 text-[8px] text-slate-400">
                  <span className="w-8 text-emerald-300 font-bold">Macro</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={mod.macroValue ?? 0.5}
                    onChange={(e) => patchMod(mod.id, { macroValue: parseFloat(e.target.value) })}
                    className="flex-1 h-1 accent-emerald-400"
                  />
                  <span className="font-mono text-emerald-200">
                    {Math.round((mod.macroValue ?? 0.5) * 100)}%
                  </span>
                </label>
              )}

              {mod.type === 'steps' && mod.steps && (
                <div className="grid grid-cols-8 gap-0.5 h-7 items-end bg-slate-950 p-0.5 rounded border border-slate-800">
                  {mod.steps.slice(0, 8).map((sv, idx) => (
                    <div
                      key={idx}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const nv = Math.max(0.05, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
                        const next = [...mod.steps!];
                        next[idx] = nv;
                        next[idx + 8] = nv;
                        patchMod(mod.id, { steps: next });
                      }}
                      className="h-full flex items-end cursor-ns-resize bg-slate-900/70 rounded-sm overflow-hidden"
                    >
                      <div
                        className="w-full bg-amber-400"
                        style={{ height: `${Math.round(sv * 100)}%` }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
