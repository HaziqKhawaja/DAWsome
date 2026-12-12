import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { audioAssets } from '../../audio/AudioAssetRegistry';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { DrumPadConfig, DrumRackDevice } from '../../types/daw';
import { midiNoteToName } from '../../utils/audioUtils';
import { uid } from '../../utils/dawDefaults';
import { Knob } from '../common/Knob';

export const DrumRackUI: React.FC<{ trackId: string; device: DrumRackDevice }> = ({
  trackId,
  device,
}) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const notify = useDawStore((s) => s.notify);
  const [selectedNote, setSelectedNote] = useState<number>(36);
  const [activePad, setActivePad] = useState<number | null>(null);

  const pads = device.params.pads;
  const selectedPad = pads.find((p) => p.note === selectedNote) || pads[0];

  const updatePad = (note: number, patch: Partial<DrumPadConfig>) => {
    updateDeviceParams(trackId, device.id, {
      pads: pads.map((p) => (p.note === note ? { ...p, ...patch } : p)),
    });
  };

  const triggerPad = async (note: number) => {
    setSelectedNote(note);
    setActivePad(note);
    await audioEngine.liveNoteOn(trackId, note, 0.92);
    window.setTimeout(() => setActivePad((curr) => (curr === note ? null : curr)), 140);
  };

  const handleSampleLoad = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedPad) return;
    try {
      const ctx = await audioEngine.init();
      const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
      const assetId = uid('pad');
      audioAssets.set(assetId, decoded, file.name);
      updatePad(selectedPad.note, {
        synthType: 'sample',
        audioAssetId: assetId,
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 12),
      });
      notify(`Loaded "${file.name}" into pad ${midiNoteToName(selectedPad.note)}`, 'success');
    } catch {
      notify('Could not decode audio sample', 'error');
    }
  };

  return (
    <div className="flex gap-3 items-stretch">
      {/* 4x4 Pad Grid */}
      <div className="grid grid-cols-4 gap-1 w-[264px]">
        {pads.slice(0, 16).map((pad) => {
          const isSel = pad.note === selectedPad?.note;
          const isHit = activePad === pad.note;
          return (
            <button
              key={pad.note}
              onMouseDown={() => triggerPad(pad.note)}
              className={`h-[34px] rounded px-1.5 flex flex-col justify-between text-left border transition-all ${
                isSel ? 'ring-1 ring-white/70' : ''
              }`}
              style={{
                backgroundColor: isHit ? `${pad.color}66` : `${pad.color}1c`,
                borderColor: isHit ? pad.color : `${pad.color}55`,
                boxShadow: isHit ? `0 0 12px ${pad.color}99` : 'none',
              }}
            >
              <span className="text-[8px] font-mono text-slate-300 opacity-75 leading-none pt-0.5">
                {midiNoteToName(pad.note)}
              </span>
              <span className="text-[10px] font-semibold text-slate-100 truncate leading-none pb-0.5">
                {pad.name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Pad Inspector */}
      {selectedPad && (
        <div className="flex flex-col justify-between bg-[#0c1220] border border-slate-800 rounded p-2 w-[196px]">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold truncate" style={{ color: selectedPad.color }}>
              {selectedPad.name} ({midiNoteToName(selectedPad.note)})
            </span>
            <label className="cursor-pointer flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-200">
              <Upload className="w-3 h-3" /> WAV
              <input type="file" accept="audio/*" className="hidden" onChange={handleSampleLoad} />
            </label>
          </div>

          <div className="grid grid-cols-4 gap-1 mt-1">
            <Knob
              label="Gain"
              value={selectedPad.gain}
              min={0}
              max={1.5}
              defaultValue={0.9}
              color={selectedPad.color}
              size={34}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(gain) => updatePad(selectedPad.note, { gain })}
            />
            <Knob
              label="Pitch"
              value={selectedPad.pitch}
              min={-12}
              max={12}
              defaultValue={0}
              unit="st"
              color="#22d3ee"
              size={34}
              onChange={(pitch) => updatePad(selectedPad.note, { pitch })}
            />
            <Knob
              label="Decay"
              value={selectedPad.decay}
              min={0.04}
              max={1.5}
              defaultValue={0.28}
              unit="s"
              color="#a855f7"
              size={34}
              onChange={(decay) => updatePad(selectedPad.note, { decay })}
            />
            <Knob
              label="Pan"
              value={selectedPad.pan}
              min={-1}
              max={1}
              defaultValue={0}
              color="#10b981"
              size={34}
              format={(v) => (Math.abs(v) < 0.04 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`)}
              onChange={(pan) => updatePad(selectedPad.note, { pan })}
            />
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-[10px] text-slate-400">
            <span>Kit Out</span>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.02}
              value={device.params.gain}
              onChange={(e) =>
                updateDeviceParams(trackId, device.id, { gain: parseFloat(e.target.value) })
              }
              className="w-24 accent-rose-500"
            />
          </div>
        </div>
      )}
    </div>
  );
};
