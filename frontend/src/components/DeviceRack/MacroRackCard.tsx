import React, { useState } from 'react';
import { Dices, Link2, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useDawStore } from '../../state/useDawStore';
import { Track } from '../../types/daw';
import { Knob } from '../common/Knob';

export const MacroRackCard: React.FC<{ track: Track }> = ({ track }) => {
  const {
    toggleTrackMacroRack,
    setTrackMacroValue,
    addTrackMacroMapping,
    removeTrackMacroMapping,
    randomizeTrackMacros,
    midiLearnMode,
    armMidiLearnTarget,
    midiMappings,
  } = useDawStore();

  const [mappingOpen, setMappingOpen] = useState(false);
  const [selectedMacro, setSelectedMacro] = useState(0);
  const [targetDevId, setTargetDevId] = useState(track.devices[0]?.id || '');
  const [targetParam, setTargetParam] = useState<'cutoff' | 'resonance' | 'mix' | 'feedback' | 'gain'>('cutoff');
  const [amount, setAmount] = useState(0.65);

  const rack = track.macroRack;

  if (!rack?.enabled) {
    return (
      <button
        onClick={() => toggleTrackMacroRack(track.id)}
        className="w-10 rounded-lg border border-dashed border-emerald-500/35 hover:border-emerald-400/70 bg-[#0d161b]/70 hover:bg-emerald-950/30 flex flex-col items-center justify-center gap-1.5 text-emerald-300/80 hover:text-emerald-200 shrink-0 transition-colors"
        title="Open Ableton 8-Macro / Bitwig Remote Controls Perform Rack"
      >
        <SlidersHorizontal className="w-4 h-4" />
        <span className="text-[8px] font-bold uppercase [writing-mode:vertical-rl] tracking-widest">
          8 Macros
        </span>
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-emerald-500/45 bg-[#0e1720] flex flex-col shrink-0 w-[262px]">
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 border-b border-slate-800 bg-[#13202c] rounded-t-lg">
        <span className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider flex items-center gap-1">
          <SlidersHorizontal className="w-3 h-3" /> 8-Macro Rack
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setMappingOpen((v) => !v)}
            className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold border ${
              mappingOpen
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-slate-900 border-slate-700 text-emerald-300 hover:border-emerald-400/50'
            }`}
            title="Map Macros to Device Parameters"
          >
            <Link2 className="w-2.5 h-2.5" /> Map ({rack.mappings.length})
          </button>
          <button
            onClick={() => randomizeTrackMacros(track.id)}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-amber-300 hover:border-amber-400/60"
            title="Randomize all 8 Macros (Ableton Macro Variations!)"
          >
            <Dices className="w-3 h-3" />
          </button>
          <button
            onClick={() => toggleTrackMacroRack(track.id)}
            className="text-[9px] text-slate-400 hover:text-white px-1"
            title="Hide Macro Rack"
          >
            ✕
          </button>
        </div>
      </div>

      {!mappingOpen ? (
        <div className="p-2 grid grid-cols-4 gap-1.5 flex-1 items-center">
          {rack.values.map((val, idx) => {
            const mappedCount = rack.mappings.filter((m) => m.macroIndex === idx).length;
            const ccMap = midiMappings.find(
              (m) => m.targetKind === 'macro' && m.trackId === track.id && m.macroIndex === idx
            );
            return (
              <div
                key={idx}
                onClick={() => {
                  if (midiLearnMode) {
                    armMidiLearnTarget({
                      targetKind: 'macro',
                      trackId: track.id,
                      macroIndex: idx,
                      label: `${track.name} Macro ${idx + 1}`,
                    });
                  }
                }}
                className={`flex flex-col items-center rounded p-0.5 ${
                  midiLearnMode
                    ? 'ring-1 ring-fuchsia-400 bg-fuchsia-500/15 cursor-pointer animate-pulse'
                    : ''
                }`}
              >
                <Knob
                  label={ccMap ? `CC${ccMap.cc}` : rack.labels[idx] || `M${idx + 1}`}
                  value={val}
                  min={0}
                  max={1}
                  step={0.01}
                  size={34}
                  color={mappedCount > 0 ? '#34d399' : '#64748b'}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => setTrackMacroValue(track.id, idx, v)}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-2 flex flex-col gap-1.5 flex-1 overflow-y-auto text-[9px]">
          <div className="flex items-center gap-1">
            <select
              value={selectedMacro}
              onChange={(e) => setSelectedMacro(parseInt(e.target.value, 10))}
              className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-emerald-200"
            >
              {rack.labels.map((lbl, i) => (
                <option key={i} value={i}>
                  M{i + 1}: {lbl}
                </option>
              ))}
            </select>
            <select
              value={targetDevId || track.devices[0]?.id || ''}
              onChange={(e) => setTargetDevId(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-200 truncate"
            >
              {track.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1">
            <select
              value={targetParam}
              onChange={(e) => setTargetParam(e.target.value as any)}
              className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-violet-200"
            >
              <option value="cutoff">Cutoff</option>
              <option value="resonance">Resonance</option>
              <option value="mix">Wet Mix</option>
              <option value="feedback">Feedback</option>
              <option value="gain">Gain</option>
            </select>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={amount}
              onChange={(e) => setAmount(parseFloat(e.target.value))}
              className="flex-1 h-1 accent-emerald-400"
            />
            <button
              onClick={() => {
                const devId = targetDevId || track.devices[0]?.id;
                if (!devId) return;
                addTrackMacroMapping(track.id, {
                  macroIndex: selectedMacro,
                  deviceId: devId,
                  param: targetParam,
                  amount,
                });
              }}
              className="px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 font-bold flex items-center gap-0.5"
            >
              <Plus className="w-2.5 h-2.5" /> Add
            </button>
          </div>

          <div className="flex flex-col gap-1 mt-1">
            {rack.mappings.map((m) => {
              const devName = track.devices.find((d) => d.id === m.deviceId)?.name || 'Device';
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800"
                >
                  <span className="truncate text-slate-200">
                    M{m.macroIndex + 1} → {devName}.{m.param} ({Math.round(m.amount * 100)}%)
                  </span>
                  <button
                    onClick={() => removeTrackMacroMapping(track.id, m.id)}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            })}
            {rack.mappings.length === 0 && (
              <span className="text-slate-500">No mappings yet — bind Macros to any device!</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
