import React, { useRef } from 'react';
import { Scissors, Upload } from 'lucide-react';
import { audioAssets } from '../../audio/AudioAssetRegistry';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import {
  ArpeggiatorDevice,
  AutoPanDevice,
  ChordDevice,
  ChorusDevice,
  FMSynthDevice,
  LimiterDevice,
  OTTDevice,
  PhaserDevice,
  SaturatorDevice,
  ScaleDevice,
  SimplerDevice,
  SyncRate,
  UtilityDevice,
} from '../../types/daw';
import { CHORD_PRESETS, NOTE_NAMES, SCALES } from '../../utils/midiFxUtils';
import { Knob } from '../common/Knob';

const WAVES = ['sine', 'triangle', 'sawtooth', 'square'] as const;
const ARP_RATES: SyncRate[] = ['1/16', '1/8', '1/8T', '1/4', '1/2'];

// ==================== OPERATOR FM SYNTH ====================
export const FMSynthUI: React.FC<{ trackId: string; device: FMSynthDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<FMSynthDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex items-center gap-3">
      <div className="flex flex-col gap-1.5 border-r border-slate-800 pr-2.5">
        <div className="text-[9px] font-bold uppercase text-fuchsia-300">Osc Waves</div>
        <label className="text-[9px] text-slate-400 flex items-center justify-between gap-1.5">
          <span>Car</span>
          <select
            value={p.carrierWave}
            onChange={(e) => set({ carrierWave: e.target.value as any })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-fuchsia-200"
          >
            {WAVES.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[9px] text-slate-400 flex items-center justify-between gap-1.5">
          <span>Mod</span>
          <select
            value={p.modWave}
            onChange={(e) => set({ modWave: e.target.value as any })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-cyan-200"
          >
            {WAVES.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[9px] text-slate-400 flex items-center justify-between gap-1.5">
          <span>Ratio</span>
          <select
            value={p.fmRatio}
            onChange={(e) => set({ fmRatio: parseFloat(e.target.value) })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[10px] font-mono text-amber-200"
          >
            {[0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8].map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-4 gap-2">
        <Knob
          label="FM Depth"
          value={p.fmIndex}
          min={0}
          max={1200}
          step={5}
          size={36}
          color="#e879f9"
          format={(v) => `${Math.round(v)}`}
          onChange={(v) => set({ fmIndex: v })}
        />
        <Knob
          label="Mod Dec"
          value={p.modDecay}
          min={0.02}
          max={2.5}
          step={0.01}
          size={36}
          color="#c084fc"
          format={(v) => `${v.toFixed(2)}s`}
          onChange={(v) => set({ modDecay: v })}
        />
        <Knob
          label="Cutoff"
          value={p.filterCutoff}
          min={120}
          max={18000}
          log
          size={36}
          color="#22d3ee"
          format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`)}
          onChange={(v) => set({ filterCutoff: v })}
        />
        <Knob
          label="Res"
          value={p.filterResonance}
          min={0.5}
          max={15}
          step={0.1}
          size={36}
          color="#38bdf8"
          format={(v) => v.toFixed(1)}
          onChange={(v) => set({ filterResonance: v })}
        />
        <Knob
          label="Attack"
          value={p.attack}
          min={0.003}
          max={1.5}
          step={0.005}
          size={34}
          color="#10b981"
          format={(v) => `${Math.round(v * 1000)}ms`}
          onChange={(v) => set({ attack: v })}
        />
        <Knob
          label="Decay"
          value={p.decay}
          min={0.02}
          max={2}
          step={0.01}
          size={34}
          color="#10b981"
          format={(v) => `${v.toFixed(2)}s`}
          onChange={(v) => set({ decay: v })}
        />
        <Knob
          label="Release"
          value={p.release}
          min={0.02}
          max={3}
          step={0.01}
          size={34}
          color="#10b981"
          format={(v) => `${v.toFixed(2)}s`}
          onChange={(v) => set({ release: v })}
        />
        <Knob
          label="Gain"
          value={p.gain}
          min={0}
          max={1.4}
          step={0.01}
          size={34}
          color="#f59e0b"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ gain: v })}
        />
      </div>
    </div>
  );
};

// ==================== SIMPLER CHROMATIC SAMPLER ====================
export const SimplerUI: React.FC<{ trackId: string; device: SimplerDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const assets = useDawStore((s) => s.assets);
  const sliceAssetToDrumRack = useDawStore((s) => s.sliceAssetToDrumRack);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const p = device.params;
  const set = (patch: Partial<SimplerDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  const assetList = Object.values(assets);
  const activeAsset = assets[p.audioAssetId];

  const handleUploadSample = async (file: File) => {
    const ctx = await audioEngine.init();
    const arr = await file.arrayBuffer();
    const buf = await ctx.decodeAudioData(arr.slice(0));
    const id = `simpler_${Date.now()}`;
    const meta = audioAssets.set(id, buf, file.name);
    useDawStore.setState((s) => ({ assets: { ...s.assets, [id]: meta } }));
    set({ audioAssetId: id, sampleName: file.name, startNorm: 0, endNorm: 1 });
  };

  return (
    <div className="p-2.5 flex items-center gap-3">
      <div className="w-[190px] flex flex-col gap-1.5 border-r border-slate-800 pr-2.5">
        <div className="flex items-center gap-1">
          <select
            value={p.audioAssetId}
            onChange={(e) => {
              const a = assets[e.target.value];
              set({ audioAssetId: e.target.value, sampleName: a?.name || e.target.value });
            }}
            className="flex-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-emerald-200 truncate"
          >
            {assetList.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => fileRef.current?.click()}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-emerald-300"
            title="Load WAV / MP3 Sample into Simpler"
          >
            <Upload className="w-3 h-3" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUploadSample(f);
              e.target.value = '';
            }}
          />
        </div>

        {/* Mini Waveform Slice Display */}
        <div className="h-11 rounded bg-slate-950 border border-slate-800 relative overflow-hidden flex items-center px-1">
          {activeAsset?.peaks.slice(0, 64).map((pk, idx) => (
            <div
              key={idx}
              className="flex-1 mx-[0.5px] bg-emerald-400/75 rounded-sm"
              style={{ height: `${Math.max(8, pk * 90)}%` }}
            />
          ))}
          <div
            className="absolute top-0 bottom-0 left-0 bg-slate-950/75 border-r border-cyan-400"
            style={{ width: `${p.startNorm * 100}%` }}
          />
          <div
            className="absolute top-0 bottom-0 right-0 bg-slate-950/75 border-l border-pink-400"
            style={{ width: `${(1 - p.endNorm) * 100}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-1">
          <button
            onClick={() => set({ loop: !p.loop })}
            className={`px-2 py-0.5 rounded text-[9px] font-bold border ${
              p.loop
                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            LOOP {p.loop ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={() => sliceAssetToDrumRack(p.audioAssetId, 8)}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-pink-500/20 border border-pink-400/50 text-pink-200 hover:bg-pink-500/30 text-[9px] font-semibold"
            title="Slice this sample into 8 Drum Rack pads on a new MIDI track"
          >
            <Scissors className="w-2.5 h-2.5" /> Slice → Drums
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Knob
          label="Start"
          value={p.startNorm}
          min={0}
          max={Math.max(0.05, p.endNorm - 0.05)}
          step={0.01}
          size={34}
          color="#22d3ee"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ startNorm: v })}
        />
        <Knob
          label="End"
          value={p.endNorm}
          min={Math.min(0.95, p.startNorm + 0.05)}
          max={1}
          step={0.01}
          size={34}
          color="#ec4899"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ endNorm: v })}
        />
        <Knob
          label="Root"
          value={p.rootNote}
          min={36}
          max={84}
          step={1}
          size={34}
          color="#f59e0b"
          format={(v) => `${NOTE_NAMES[Math.round(v) % 12]}${Math.floor(v / 12) - 1}`}
          onChange={(v) => set({ rootNote: Math.round(v) })}
        />
        <Knob
          label="Cutoff"
          value={p.filterCutoff}
          min={150}
          max={18000}
          log
          size={34}
          color="#10b981"
          format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`)}
          onChange={(v) => set({ filterCutoff: v })}
        />
        <Knob
          label="Release"
          value={p.release}
          min={0.02}
          max={2.5}
          step={0.01}
          size={34}
          color="#a855f7"
          format={(v) => `${v.toFixed(2)}s`}
          onChange={(v) => set({ release: v })}
        />
        <Knob
          label="Gain"
          value={p.gain}
          min={0}
          max={1.5}
          step={0.01}
          size={34}
          color="#38bdf8"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ gain: v })}
        />
      </div>
    </div>
  );
};

// ==================== ABLETON MIDI FX: ARPEGGIATOR / CHORD / SCALE ====================
export const ArpeggiatorUI: React.FC<{ trackId: string; device: ArpeggiatorDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<ArpeggiatorDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex flex-col gap-2 min-w-[180px]">
      <div className="flex gap-1">
        {(['up', 'down', 'updown', 'random'] as const).map((st) => (
          <button
            key={st}
            onClick={() => set({ style: st })}
            className={`flex-1 py-1 rounded text-[9px] font-bold uppercase border ${
              p.style === st
                ? 'bg-indigo-500/30 border-indigo-400 text-indigo-100'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            {st === 'updown' ? 'U/D' : st}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <label className="text-[9px] text-slate-400 flex flex-col gap-0.5 flex-1">
          <span>Rate</span>
          <select
            value={p.rate}
            onChange={(e) => set({ rate: e.target.value as SyncRate })}
            className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[10px] font-mono text-cyan-200"
          >
            {ARP_RATES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[9px] text-slate-400 flex flex-col gap-0.5 flex-1">
          <span>Octaves</span>
          <select
            value={p.octaves}
            onChange={(e) => set({ octaves: parseInt(e.target.value, 10) as 1 | 2 | 3 | 4 })}
            className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[10px] font-mono text-violet-200"
          >
            {[1, 2, 3, 4].map((o) => (
              <option key={o} value={o}>
                {o} Oct
              </option>
            ))}
          </select>
        </label>
        <Knob
          label="Gate"
          value={p.gate}
          min={0.15}
          max={1}
          step={0.05}
          size={36}
          color="#818cf8"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ gate: v })}
        />
      </div>
    </div>
  );
};

export const ChordUI: React.FC<{ trackId: string; device: ChordDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<ChordDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex flex-col gap-2 min-w-[175px]">
      <div className="grid grid-cols-3 gap-1">
        {Object.keys(CHORD_PRESETS).map((preset) => (
          <button
            key={preset}
            onClick={() => set({ preset, intervals: [...CHORD_PRESETS[preset]] })}
            className={`px-1.5 py-1 rounded text-[9px] font-semibold border truncate ${
              p.preset === preset
                ? 'bg-indigo-500/30 border-indigo-400 text-indigo-100'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {preset}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
        <div className="text-[9px] font-mono text-indigo-300">
          Notes: [{p.intervals.map((i) => (i >= 0 ? `+${i}` : `${i}`)).join(', ')}]
        </div>
        <Knob
          label="Vel"
          value={p.velocityScale}
          min={0.3}
          max={1}
          step={0.02}
          size={32}
          color="#818cf8"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ velocityScale: v })}
        />
      </div>
    </div>
  );
};

export const ScaleUI: React.FC<{ trackId: string; device: ScaleDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<ScaleDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex flex-col gap-2 min-w-[165px]">
      <div className="text-[9px] text-indigo-300 font-semibold uppercase">Key & Scale Quantizer</div>
      <div className="flex gap-1.5">
        <select
          value={p.root}
          onChange={(e) => set({ root: parseInt(e.target.value, 10) })}
          className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] font-bold text-cyan-200"
        >
          {NOTE_NAMES.map((n, i) => (
            <option key={n} value={i}>
              {n}
            </option>
          ))}
        </select>
        <select
          value={p.scaleName}
          onChange={(e) => set({ scaleName: e.target.value as ScaleDevice['params']['scaleName'] })}
          className="flex-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[10px] text-indigo-200"
        >
          {Object.keys(SCALES).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-0.5 pt-1">
        {NOTE_NAMES.map((name, idx) => {
          const rel = ((idx - p.root) % 12 + 12) % 12;
          const inScale = (SCALES[p.scaleName] || []).includes(rel);
          return (
            <div
              key={name}
              className={`flex-1 h-5 rounded-sm flex items-center justify-center text-[7px] font-mono ${
                rel === 0
                  ? 'bg-cyan-400 text-slate-950 font-bold'
                  : inScale
                    ? 'bg-indigo-500/35 text-indigo-100 border border-indigo-400/50'
                    : 'bg-slate-950 text-slate-600'
              }`}
            >
              {name}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ==================== ABLETON OTT MULTIBAND DYNAMICS ====================
export const OTTUI: React.FC<{ trackId: string; device: OTTDevice }> = ({ trackId, device }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<OTTDevice['params']>) => updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex items-center gap-3">
      <div className="grid grid-cols-3 gap-2">
        <Knob
          label="Depth"
          value={p.depth}
          min={0}
          max={1}
          step={0.01}
          size={40}
          color="#22d3ee"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ depth: v })}
        />
        <Knob
          label="Time"
          value={p.time}
          min={0.1}
          max={2}
          step={0.05}
          size={40}
          color="#a855f7"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ time: v })}
        />
        <Knob
          label="Out"
          value={p.outGain}
          min={-12}
          max={12}
          step={0.5}
          size={40}
          color="#f59e0b"
          format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
          onChange={(v) => set({ outGain: v })}
        />
        <Knob
          label="Low"
          value={p.lowGain}
          min={-12}
          max={12}
          step={0.5}
          size={34}
          color="#f43f5e"
          format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}dB`}
          onChange={(v) => set({ lowGain: v })}
        />
        <Knob
          label="Mid"
          value={p.midGain}
          min={-12}
          max={12}
          step={0.5}
          size={34}
          color="#10b981"
          format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}dB`}
          onChange={(v) => set({ midGain: v })}
        />
        <Knob
          label="High"
          value={p.highGain}
          min={-12}
          max={12}
          step={0.5}
          size={34}
          color="#38bdf8"
          format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}dB`}
          onChange={(v) => set({ highGain: v })}
        />
      </div>
    </div>
  );
};

// ==================== SATURATOR / WAVESHAPER ====================
export const SaturatorUI: React.FC<{ trackId: string; device: SaturatorDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<SaturatorDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex flex-col gap-2">
      <div className="flex gap-1">
        {(['analog', 'soft', 'hard', 'fold', 'bitcrush'] as const).map((m) => (
          <button
            key={m}
            onClick={() => set({ mode: m })}
            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border ${
              p.mode === m
                ? 'bg-orange-500/30 border-orange-400 text-orange-100'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
          >
            {m === 'bitcrush' ? 'Crush' : m}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2.5">
        <Knob
          label="Drive"
          value={p.drive}
          min={0}
          max={1}
          step={0.01}
          size={40}
          color="#f97316"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ drive: v })}
        />
        <Knob
          label="Tone"
          value={p.tone}
          min={800}
          max={20000}
          log
          size={36}
          color="#fbbf24"
          format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`)}
          onChange={(v) => set({ tone: v })}
        />
        <Knob
          label="Out"
          value={p.output}
          min={0}
          max={1.5}
          step={0.01}
          size={36}
          color="#22d3ee"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ output: v })}
        />
        <Knob
          label="Mix"
          value={p.mix}
          min={0}
          max={1}
          step={0.01}
          size={36}
          color="#a855f7"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ mix: v })}
        />
      </div>
    </div>
  );
};

// ==================== CHORUS-ENSEMBLE / FLANGER ====================
export const ChorusUI: React.FC<{ trackId: string; device: ChorusDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<ChorusDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex flex-col gap-2">
      <div className="flex gap-1">
        {(['classic', 'ensemble', 'flanger'] as const).map((m) => (
          <button
            key={m}
            onClick={() => set({ mode: m })}
            className={`flex-1 py-0.5 rounded text-[9px] font-bold uppercase border ${
              p.mode === m
                ? 'bg-teal-500/30 border-teal-400 text-teal-100'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2.5">
        <Knob
          label="Rate"
          value={p.rateHz}
          min={0.1}
          max={8}
          step={0.05}
          size={36}
          color="#2dd4bf"
          format={(v) => `${v.toFixed(1)}Hz`}
          onChange={(v) => set({ rateHz: v })}
        />
        <Knob
          label="Depth"
          value={p.depth}
          min={0}
          max={1}
          step={0.01}
          size={36}
          color="#22d3ee"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ depth: v })}
        />
        <Knob
          label="Feedback"
          value={p.feedback}
          min={0}
          max={0.85}
          step={0.01}
          size={36}
          color="#a855f7"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ feedback: v })}
        />
        <Knob
          label="Mix"
          value={p.mix}
          min={0}
          max={1}
          step={0.01}
          size={36}
          color="#38bdf8"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ mix: v })}
        />
      </div>
    </div>
  );
};

// ==================== UTILITY STEREO M/S TOOL ====================
export const UtilityUI: React.FC<{ trackId: string; device: UtilityDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<UtilityDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <Knob
          label="Gain"
          value={p.gainDb}
          min={-36}
          max={24}
          step={0.5}
          size={38}
          color="#22d3ee"
          format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}dB`}
          onChange={(v) => set({ gainDb: v })}
        />
        <Knob
          label="Width"
          value={p.width}
          min={0}
          max={2}
          step={0.02}
          size={38}
          color="#a855f7"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ width: v })}
        />
        <Knob
          label="Bass Mono"
          value={p.bassMonoHz}
          min={0}
          max={300}
          step={5}
          size={38}
          color="#10b981"
          format={(v) => (v <= 20 ? 'Off' : `${Math.round(v)}Hz`)}
          onChange={(v) => set({ bassMonoHz: v })}
        />
      </div>
      <div className="flex gap-1.5">
        <button
          onClick={() => set({ invertL: !p.invertL })}
          className={`flex-1 py-0.5 rounded text-[9px] font-bold border ${
            p.invertL
              ? 'bg-rose-500/30 border-rose-400 text-rose-100'
              : 'bg-slate-900 border-slate-800 text-slate-400'
          }`}
        >
          Ø Left
        </button>
        <button
          onClick={() => set({ invertR: !p.invertR })}
          className={`flex-1 py-0.5 rounded text-[9px] font-bold border ${
            p.invertR
              ? 'bg-rose-500/30 border-rose-400 text-rose-100'
              : 'bg-slate-900 border-slate-800 text-slate-400'
          }`}
        >
          Ø Right
        </button>
        <button
          onClick={() => set({ width: p.width < 0.05 ? 1 : 0 })}
          className={`flex-1 py-0.5 rounded text-[9px] font-bold border ${
            p.width < 0.05
              ? 'bg-amber-500/30 border-amber-400 text-amber-100'
              : 'bg-slate-900 border-slate-800 text-slate-400'
          }`}
        >
          MONO
        </button>
      </div>
    </div>
  );
};

// ==================== BRICKWALL LIMITER ====================
export const LimiterUI: React.FC<{ trackId: string; device: LimiterDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<LimiterDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex items-center gap-3">
      <Knob
        label="Drive"
        value={p.driveDb}
        min={0}
        max={18}
        step={0.2}
        size={40}
        color="#f43f5e"
        format={(v) => `+${v.toFixed(1)}dB`}
        onChange={(v) => set({ driveDb: v })}
      />
      <Knob
        label="Ceiling"
        value={p.ceilingDb}
        min={-12}
        max={-0.1}
        step={0.1}
        size={40}
        color="#f59e0b"
        format={(v) => `${v.toFixed(1)}dB`}
        onChange={(v) => set({ ceilingDb: v })}
      />
      <Knob
        label="Release"
        value={p.releaseSec}
        min={0.02}
        max={0.6}
        step={0.01}
        size={38}
        color="#22d3ee"
        format={(v) => `${Math.round(v * 1000)}ms`}
        onChange={(v) => set({ releaseSec: v })}
      />
    </div>
  );
};

// ==================== 6-STAGE ALLPASS PHASER ====================
export const PhaserUI: React.FC<{ trackId: string; device: PhaserDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<PhaserDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex items-center gap-2.5">
      <Knob
        label="Rate"
        value={p.rateHz}
        min={0.05}
        max={6}
        step={0.05}
        size={36}
        color="#c084fc"
        format={(v) => `${v.toFixed(2)}Hz`}
        onChange={(v) => set({ rateHz: v })}
      />
      <Knob
        label="Center"
        value={p.centerHz}
        min={150}
        max={4000}
        log
        size={36}
        color="#22d3ee"
        format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`)}
        onChange={(v) => set({ centerHz: v })}
      />
      <Knob
        label="Depth"
        value={p.depth}
        min={0}
        max={1}
        step={0.01}
        size={36}
        color="#a855f7"
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => set({ depth: v })}
      />
      <Knob
        label="Feedback"
        value={p.feedback}
        min={0}
        max={0.88}
        step={0.01}
        size={36}
        color="#ec4899"
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => set({ feedback: v })}
      />
      <Knob
        label="Mix"
        value={p.mix}
        min={0}
        max={1}
        step={0.01}
        size={36}
        color="#38bdf8"
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => set({ mix: v })}
      />
    </div>
  );
};

// ==================== AUTO PAN / STEREO TREMOLO ====================
export const AutoPanUI: React.FC<{ trackId: string; device: AutoPanDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const p = device.params;
  const set = (patch: Partial<AutoPanDevice['params']>) =>
    updateDeviceParams(trackId, device.id, patch);

  return (
    <div className="p-2.5 flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => set({ sync: !p.sync })}
          className={`px-2 py-0.5 rounded text-[9px] font-bold border ${
            p.sync
              ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
              : 'bg-slate-900 border-slate-700 text-slate-400'
          }`}
        >
          {p.sync ? 'SYNC' : 'HZ'}
        </button>
        {p.sync && (
          <select
            value={p.syncRate}
            onChange={(e) => set({ syncRate: e.target.value as SyncRate })}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[9px] font-mono text-cyan-200"
          >
            {(['1/16', '1/8', '1/4', '1/2', '1bar', '2bars'] as SyncRate[]).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        )}
        <select
          value={p.waveform}
          onChange={(e) => set({ waveform: e.target.value as any })}
          className="flex-1 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[9px] text-violet-200"
        >
          <option value="sine">Sine</option>
          <option value="triangle">Triangle</option>
          <option value="square">Square</option>
          <option value="sawtooth">Saw</option>
        </select>
      </div>
      <div className="flex items-center gap-2.5">
        <Knob
          label="Amount"
          value={p.amount}
          min={0}
          max={1}
          step={0.01}
          size={36}
          color="#22d3ee"
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => set({ amount: v })}
        />
        <Knob
          label="Phase"
          value={p.phaseDeg}
          min={0}
          max={360}
          step={5}
          size={36}
          color="#a855f7"
          format={(v) => `${Math.round(v)}°`}
          onChange={(v) => set({ phaseDeg: v })}
        />
        {!p.sync && (
          <Knob
            label="Rate"
            value={p.rateHz}
            min={0.1}
            max={16}
            step={0.1}
            size={36}
            color="#f59e0b"
            format={(v) => `${v.toFixed(1)}Hz`}
            onChange={(v) => set({ rateHz: v })}
          />
        )}
      </div>
    </div>
  );
};
