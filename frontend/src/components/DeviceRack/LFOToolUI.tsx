import React, { useCallback, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { Device, LFOToolDevice, SyncRate } from '../../types/daw';
import { LFO_PRESETS, uid } from '../../utils/dawDefaults';
import { CurveEditor } from '../common/CurveEditor';
import { Knob } from '../common/Knob';

const SYNC_RATES: SyncRate[] = ['1/16', '1/8', '1/8T', '1/4', '1/2', '1bar', '2bars', '4bars'];

const MODULATABLE_PARAMS: Record<string, Array<{ key: string; label: string }>> = {
  polysynth: [
    { key: 'filterCutoff', label: 'Filter Cutoff' },
    { key: 'gain', label: 'Output Gain' },
  ],
  filter: [
    { key: 'cutoff', label: 'Filter Cutoff' },
    { key: 'resonance', label: 'Resonance' },
  ],
  delay: [
    { key: 'mix', label: 'Delay Mix' },
    { key: 'feedback', label: 'Feedback' },
  ],
  reverb: [{ key: 'mix', label: 'Reverb Mix' }],
};

interface Props {
  trackId: string;
  device: LFOToolDevice;
  siblingDevices: Device[];
}

export const LFOToolUI: React.FC<Props> = ({ trackId, device, siblingDevices }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const [snap, setSnap] = useState(true);
  const [showMod, setShowMod] = useState(false);

  const p = device.params;
  const setP = (patch: Partial<LFOToolDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  const getPhase = useCallback(() => {
    const t = audioEngine.getDeviceTelemetry(trackId, device.id);
    return t ? t.phase : 0;
  }, [trackId, device.id]);

  const targetableSiblings = siblingDevices.filter(
    (d) => d.id !== device.id && MODULATABLE_PARAMS[d.type]
  );

  const addModTarget = () => {
    const first = targetableSiblings[0];
    if (!first) return;
    const firstParam = MODULATABLE_PARAMS[first.type][0].key;
    setP({
      modTargets: [
        ...p.modTargets,
        { id: uid('mod'), targetDeviceId: first.id, targetParam: firstParam, amount: 0.5 },
      ],
    });
  };

  return (
    <div className="flex gap-3 items-stretch">
      {/* Left: Curve Editor + Preset Bar */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <select
            value={p.presetName}
            onChange={(e) => {
              const name = e.target.value;
              const pts = LFO_PRESETS[name];
              if (pts) {
                setP({ presetName: name, points: pts.map((pt) => ({ ...pt })) });
              }
            }}
            className="bg-[#0b101b] border border-cyan-500/30 rounded px-2 py-0.5 text-[11px] text-cyan-200 focus:outline-none"
          >
            {Object.keys(LFO_PRESETS).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setSnap((v) => !v)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                snap
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              Snap
            </button>
            <button
              onClick={() => setP({ retriggerMidi: !p.retriggerMidi })}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                p.retriggerMidi
                  ? 'bg-violet-500/25 border-violet-400/60 text-violet-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
              title="Restart LFO phase on incoming MIDI notes"
            >
              MIDI Trig
            </button>
            <button
              onClick={() => setShowMod((v) => !v)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                showMod || p.modTargets.length > 0
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
              title="Route LFO curve to modulate other devices in this rack"
            >
              Mod ({p.modTargets.length})
            </button>
          </div>
        </div>

        <CurveEditor
          points={p.points}
          onChange={(points) => setP({ points })}
          color="#22d3ee"
          width={264}
          height={126}
          snap={snap}
          getPhase={getPhase}
          label="LFO SHAPE"
        />
      </div>

      {/* Middle: Rate + Shaper Knobs */}
      <div className="flex flex-col justify-between gap-2 min-w-[205px]">
        <div className="flex items-center gap-1.5 bg-[#0c1220] p-1.5 rounded border border-slate-800">
          <button
            onClick={() => setP({ sync: !p.sync })}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
              p.sync ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {p.sync ? 'SYNC' : 'HZ'}
          </button>
          {p.sync ? (
            <select
              value={p.syncRate}
              onChange={(e) => setP({ syncRate: e.target.value as SyncRate })}
              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] font-mono text-cyan-200 flex-1"
            >
              {SYNC_RATES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="range"
              min={0.1}
              max={16}
              step={0.1}
              value={p.rateHz}
              onChange={(e) => setP({ rateHz: parseFloat(e.target.value) })}
              className="flex-1 accent-cyan-400"
            />
          )}
          <select
            value={p.filterType}
            onChange={(e) => setP({ filterType: e.target.value as any })}
            className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-slate-300"
          >
            <option value="lowpass">LP</option>
            <option value="highpass">HP</option>
            <option value="bandpass">BP</option>
          </select>
        </div>

        <div className="grid grid-cols-4 gap-x-2 gap-y-1.5">
          <Knob
            label="Vol Dep"
            value={p.volumeDepth}
            min={0}
            max={1}
            defaultValue={0.85}
            color="#22d3ee"
            size={36}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(volumeDepth) => setP({ volumeDepth })}
          />
          <Knob
            label="Pan Dep"
            value={p.panDepth}
            min={-1}
            max={1}
            defaultValue={0}
            color="#a855f7"
            size={36}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(panDepth) => setP({ panDepth })}
          />
          <Knob
            label="Flt Dep"
            value={p.filterDepth}
            min={0}
            max={1}
            defaultValue={0}
            color="#10b981"
            size={36}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(filterDepth) => setP({ filterDepth })}
          />
          <Knob
            label="Cutoff"
            value={p.filterBaseCutoff}
            min={100}
            max={16000}
            defaultValue={2400}
            log
            unit="Hz"
            color="#10b981"
            size={36}
            onChange={(filterBaseCutoff) => setP({ filterBaseCutoff })}
          />
          <Knob
            label="Reso"
            value={p.filterResonance}
            min={0.5}
            max={16}
            defaultValue={2.5}
            color="#10b981"
            size={34}
            onChange={(filterResonance) => setP({ filterResonance })}
          />
          <Knob
            label="Phase"
            value={p.phase}
            min={0}
            max={1}
            defaultValue={0}
            color="#38bdf8"
            size={34}
            format={(v) => `${Math.round(v * 360)}°`}
            onChange={(phase) => setP({ phase })}
          />
          <Knob
            label="Smooth"
            value={p.smoothMs}
            min={0}
            max={30}
            defaultValue={4}
            unit="ms"
            color="#94a3b8"
            size={34}
            onChange={(smoothMs) => setP({ smoothMs })}
          />
        </div>
      </div>

      {/* Optional Modulation Routing Matrix Panel */}
      {showMod && (
        <div className="w-[188px] bg-[#0b101b] border border-emerald-500/30 rounded-md p-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
              Mod Routing
            </span>
            <button
              onClick={addModTarget}
              disabled={targetableSiblings.length === 0}
              className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" /> Map
            </button>
          </div>
          {p.modTargets.length === 0 ? (
            <p className="text-[10px] text-slate-500 leading-snug">
              Map this LFO curve to PolySynth Cutoff, Filter, Delay, or Reverb in this track.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[115px]">
              {p.modTargets.map((m) => {
                const targetDev = targetableSiblings.find((d) => d.id === m.targetDeviceId);
                const paramOpts = targetDev ? MODULATABLE_PARAMS[targetDev.type] || [] : [];
                return (
                  <div key={m.id} className="bg-slate-900/90 p-1.5 rounded border border-slate-800 flex flex-col gap-1">
                    <div className="flex items-center gap-1">
                      <select
                        value={m.targetDeviceId}
                        onChange={(e) => {
                          const nextDev = targetableSiblings.find((d) => d.id === e.target.value);
                          const nextParam = nextDev ? MODULATABLE_PARAMS[nextDev.type][0].key : '';
                          setP({
                            modTargets: p.modTargets.map((x) =>
                              x.id === m.id
                                ? { ...x, targetDeviceId: e.target.value, targetParam: nextParam }
                                : x
                            ),
                          });
                        }}
                        className="bg-slate-950 text-[10px] text-slate-200 rounded px-1 py-0.5 flex-1 truncate"
                      >
                        {targetableSiblings.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() =>
                          setP({ modTargets: p.modTargets.filter((x) => x.id !== m.id) })
                        }
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <select
                        value={m.targetParam}
                        onChange={(e) =>
                          setP({
                            modTargets: p.modTargets.map((x) =>
                              x.id === m.id ? { ...x, targetParam: e.target.value } : x
                            ),
                          })
                        }
                        className="bg-slate-950 text-[10px] text-emerald-300 rounded px-1 py-0.5 w-20"
                      >
                        {paramOpts.map((po) => (
                          <option key={po.key} value={po.key}>
                            {po.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={m.amount}
                        onChange={(e) =>
                          setP({
                            modTargets: p.modTargets.map((x) =>
                              x.id === m.id ? { ...x, amount: parseFloat(e.target.value) } : x
                            ),
                          })
                        }
                        className="flex-1 accent-emerald-400"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
