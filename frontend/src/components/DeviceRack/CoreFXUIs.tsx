import React, { useEffect, useState } from 'react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import {
  CompressorDevice,
  DelayDevice,
  EQ3Device,
  FilterDevice,
  ReverbDevice,
  SyncRate,
} from '../../types/daw';
import { Knob } from '../common/Knob';

const SYNC_RATES: SyncRate[] = ['1/16', '1/8', '1/8T', '1/4', '1/2', '1bar'];

export const EQ3UI: React.FC<{ trackId: string; device: EQ3Device }> = ({ trackId, device }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const setP = (patch: Partial<EQ3Device['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  // Simple SVG EQ curve visual
  const lowY = 30 - (p.lowGain / 18) * 22;
  const midY = 30 - (p.midGain / 18) * 22;
  const highY = 30 - (p.highGain / 18) * 22;

  return (
    <div className="flex flex-col gap-2 w-[210px]">
      <svg width="210" height="60" className="bg-[#090d16] rounded border border-slate-800">
        <line x1="0" y1="30" x2="210" y2="30" stroke="rgba(148,163,184,0.2)" strokeDasharray="3 3" />
        <path
          d={`M 0 ${lowY} C 35 ${lowY}, 60 ${midY}, 105 ${midY} C 150 ${midY}, 175 ${highY}, 210 ${highY}`}
          fill="none"
          stroke="#22d3ee"
          strokeWidth="2.2"
          style={{ filter: 'drop-shadow(0 0 4px #22d3ee88)' }}
        />
        <circle cx="32" cy={lowY} r="3.5" fill="#f43f5e" />
        <circle cx="105" cy={midY} r="3.5" fill="#22d3ee" />
        <circle cx="178" cy={highY} r="3.5" fill="#a855f7" />
      </svg>
      <div className="grid grid-cols-3 gap-1">
        <Knob
          label="Low"
          value={p.lowGain}
          min={-18}
          max={18}
          defaultValue={0}
          unit="dB"
          color="#f43f5e"
          size={36}
          onChange={(lowGain) => setP({ lowGain })}
        />
        <Knob
          label="Mid"
          value={p.midGain}
          min={-18}
          max={18}
          defaultValue={0}
          unit="dB"
          color="#22d3ee"
          size={36}
          onChange={(midGain) => setP({ midGain })}
        />
        <Knob
          label="High"
          value={p.highGain}
          min={-18}
          max={18}
          defaultValue={0}
          unit="dB"
          color="#a855f7"
          size={36}
          onChange={(highGain) => setP({ highGain })}
        />
      </div>
    </div>
  );
};

export const FilterUI: React.FC<{ trackId: string; device: FilterDevice }> = ({ trackId, device }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const setP = (patch: Partial<FilterDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="flex flex-col gap-2 w-[185px]">
      <div className="flex gap-1">
        {(['lowpass', 'bandpass', 'highpass', 'notch'] as const).map((ft) => (
          <button
            key={ft}
            onClick={() => setP({ filterType: ft })}
            className={`flex-1 py-0.5 rounded text-[9px] font-semibold uppercase border ${
              p.filterType === ft
                ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
          >
            {ft.slice(0, 2)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <Knob
          label="Cutoff"
          value={p.cutoff}
          min={40}
          max={18000}
          defaultValue={4500}
          log
          unit="Hz"
          color="#10b981"
          size={38}
          onChange={(cutoff) => setP({ cutoff })}
        />
        <Knob
          label="Reso"
          value={p.resonance}
          min={0.5}
          max={18}
          defaultValue={2}
          color="#10b981"
          size={38}
          onChange={(resonance) => setP({ resonance })}
        />
        <Knob
          label="Drive"
          value={p.drive}
          min={0}
          max={1}
          defaultValue={0.15}
          color="#f59e0b"
          size={34}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(drive) => setP({ drive })}
        />
        <Knob
          label="Mix"
          value={p.mix}
          min={0}
          max={1}
          defaultValue={1}
          color="#22d3ee"
          size={34}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(mix) => setP({ mix })}
        />
      </div>
    </div>
  );
};

export const DelayUI: React.FC<{ trackId: string; device: DelayDevice }> = ({ trackId, device }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const setP = (patch: Partial<DelayDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="flex flex-col gap-2 w-[205px]">
      <div className="flex items-center gap-1">
        <button
          onClick={() => setP({ sync: !p.sync })}
          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
            p.sync ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'
          }`}
        >
          {p.sync ? 'SYNC' : 'MS'}
        </button>
        {p.sync ? (
          <select
            value={p.syncRate}
            onChange={(e) => setP({ syncRate: e.target.value as SyncRate })}
            className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] font-mono text-cyan-200 flex-1"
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
            min={0.02}
            max={1.5}
            step={0.01}
            value={p.timeSec}
            onChange={(e) => setP({ timeSec: parseFloat(e.target.value) })}
            className="flex-1 accent-cyan-400"
          />
        )}
        <button
          onClick={() => setP({ pingPong: !p.pingPong })}
          className={`px-1.5 py-0.5 rounded text-[10px] border ${
            p.pingPong
              ? 'bg-violet-500/25 border-violet-400 text-violet-200'
              : 'bg-slate-900 border-slate-700 text-slate-400'
          }`}
        >
          PP
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1 pt-1">
        <Knob
          label="Feedbk"
          value={p.feedback}
          min={0}
          max={0.9}
          defaultValue={0.38}
          color="#a855f7"
          size={38}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(feedback) => setP({ feedback })}
        />
        <Knob
          label="Tone"
          value={p.toneCutoff}
          min={400}
          max={16000}
          defaultValue={5200}
          log
          unit="Hz"
          color="#38bdf8"
          size={38}
          onChange={(toneCutoff) => setP({ toneCutoff })}
        />
        <Knob
          label="Mix"
          value={p.mix}
          min={0}
          max={1}
          defaultValue={0.28}
          color="#22d3ee"
          size={38}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(mix) => setP({ mix })}
        />
      </div>
    </div>
  );
};

export const ReverbUI: React.FC<{ trackId: string; device: ReverbDevice }> = ({ trackId, device }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const setP = (patch: Partial<ReverbDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="grid grid-cols-2 gap-2.5 w-[155px] content-center">
      <Knob
        label="Decay"
        value={p.decay}
        min={0.3}
        max={7.5}
        defaultValue={2.4}
        unit="s"
        color="#a855f7"
        size={38}
        onChange={(decay) => setP({ decay })}
      />
      <Knob
        label="PreDly"
        value={p.preDelay * 1000}
        min={0}
        max={140}
        defaultValue={20}
        unit="ms"
        color="#38bdf8"
        size={38}
        onChange={(ms) => setP({ preDelay: ms / 1000 })}
      />
      <Knob
        label="Damp"
        value={p.damping}
        min={1000}
        max={16000}
        defaultValue={7000}
        log
        unit="Hz"
        color="#c084fc"
        size={38}
        onChange={(damping) => setP({ damping })}
      />
      <Knob
        label="Mix"
        value={p.mix}
        min={0}
        max={1}
        defaultValue={0.28}
        color="#22d3ee"
        size={38}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(mix) => setP({ mix })}
      />
    </div>
  );
};

export const CompressorUI: React.FC<{ trackId: string; device: CompressorDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const [gr, setGr] = useState(0);
  const p = device.params;
  const setP = (patch: Partial<CompressorDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  useEffect(() => {
    const id = window.setInterval(() => {
      const t = audioEngine.getDeviceTelemetry(trackId, device.id);
      setGr(t?.reductionDb ?? 0);
    }, 60);
    return () => window.clearInterval(id);
  }, [trackId, device.id]);

  const grPct = Math.min(100, (Math.abs(gr) / 24) * 100);

  return (
    <div className="flex flex-col gap-2 w-[210px]">
      {/* Gain Reduction Bar */}
      <div className="flex items-center gap-2 bg-[#090d16] px-2 py-1 rounded border border-slate-800">
        <span className="text-[9px] font-mono text-amber-400">GR</span>
        <div className="flex-1 h-2 bg-slate-900 rounded overflow-hidden flex justify-end">
          <div
            className="h-full bg-gradient-to-l from-amber-400 to-rose-500 transition-all duration-75"
            style={{ width: `${grPct}%` }}
          />
        </div>
        <span className="text-[9px] font-mono text-slate-300 w-10 text-right">
          {gr.toFixed(1)}dB
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        <Knob
          label="Thresh"
          value={p.threshold}
          min={-55}
          max={0}
          defaultValue={-18}
          unit="dB"
          color="#f59e0b"
          size={35}
          onChange={(threshold) => setP({ threshold })}
        />
        <Knob
          label="Ratio"
          value={p.ratio}
          min={1}
          max={20}
          defaultValue={4}
          color="#f43f5e"
          size={35}
          format={(v) => `${v.toFixed(1)}:1`}
          onChange={(ratio) => setP({ ratio })}
        />
        <Knob
          label="Attack"
          value={p.attack * 1000}
          min={1}
          max={150}
          defaultValue={10}
          unit="ms"
          color="#22d3ee"
          size={35}
          onChange={(ms) => setP({ attack: ms / 1000 })}
        />
        <Knob
          label="Makeup"
          value={p.makeupGain}
          min={0}
          max={18}
          defaultValue={3}
          unit="dB"
          color="#10b981"
          size={35}
          onChange={(makeupGain) => setP({ makeupGain })}
        />
      </div>
    </div>
  );
};
