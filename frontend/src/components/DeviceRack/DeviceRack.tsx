import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Power, Snowflake, Trash2, Waves } from 'lucide-react';
import { useDawStore } from '../../state/useDawStore';
import { Device, DeviceType } from '../../types/daw';
import { CompressorUI, DelayUI, EQ3UI, FilterUI, ReverbUI } from './CoreFXUIs';
import { DrumRackUI } from './DrumRackUI';
import { EQ8UI } from './EQ8UI';
import {
  ArpeggiatorUI,
  AutoPanUI,
  ChordUI,
  ChorusUI,
  FMSynthUI,
  LimiterUI,
  OTTUI,
  PhaserUI,
  SaturatorUI,
  ScaleUI,
  SimplerUI,
  UtilityUI,
} from './ExtraDeviceUIs';
import { GridSynthUI } from './GridSynthUI';
import { GrossBeatUI } from './GrossBeatUI';
import { LFOToolUI } from './LFOToolUI';
import { MacroRackCard } from './MacroRackCard';
import { ModulatorBay } from './ModulatorBay';
import { PolySynthUI } from './PolySynthUI';
import { VSTPluginUI } from './VSTPluginUI';
import { WavetableUI } from './WavetableUI';

const QUICK_ADD_DEVICES: Array<{ type: DeviceType; label: string; accent: string }> = [
  { type: 'eq8', label: 'EQ Eight (8-Band FFT)', accent: 'text-sky-300' },
  { type: 'lfotool', label: 'LFO Tool', accent: 'text-cyan-300' },
  { type: 'grossbeat', label: 'Gross Beat', accent: 'text-amber-300' },
  { type: 'ott', label: 'OTT Multiband', accent: 'text-cyan-200' },
  { type: 'limiter', label: 'Brickwall Limiter', accent: 'text-rose-300' },
  { type: 'saturator', label: 'Saturator / Crush', accent: 'text-orange-300' },
  { type: 'chorus', label: 'Chorus / Flanger', accent: 'text-teal-300' },
  { type: 'phaser', label: 'Phaser-6 Stage', accent: 'text-purple-300' },
  { type: 'autopan', label: 'Auto Pan / Tremolo', accent: 'text-cyan-300' },
  { type: 'utility', label: 'Utility Stereo M/S', accent: 'text-slate-200' },
  { type: 'eq3', label: 'EQ Three', accent: 'text-sky-300' },
  { type: 'filter', label: 'Auto Filter', accent: 'text-emerald-300' },
  { type: 'delay', label: 'Ping-Pong Delay', accent: 'text-violet-300' },
  { type: 'reverb', label: 'Nebula Reverb', accent: 'text-fuchsia-300' },
  { type: 'compressor', label: 'Glue Compressor', accent: 'text-rose-300' },
  { type: 'arpeggiator', label: 'MIDI: Arpeggiator', accent: 'text-indigo-300' },
  { type: 'chord', label: 'MIDI: Chord Maker', accent: 'text-indigo-300' },
  { type: 'scale', label: 'MIDI: Scale Lock', accent: 'text-indigo-300' },
  { type: 'vst3', label: 'VST3 / AU Host', accent: 'text-amber-200' },
];

function deviceAccentBorder(type: DeviceType): string {
  switch (type) {
    case 'lfotool':
    case 'ott':
      return 'border-cyan-500/45';
    case 'grossbeat':
    case 'saturator':
      return 'border-amber-500/45';
    case 'polysynth':
    case 'fmsynth':
      return 'border-violet-500/45';
    case 'gridsynth':
      return 'border-orange-500/55';
    case 'simpler':
    case 'chorus':
      return 'border-emerald-500/45';
    case 'arpeggiator':
    case 'chord':
    case 'scale':
      return 'border-indigo-400/55';
    case 'drumrack':
      return 'border-rose-500/45';
    case 'vst3':
      return 'border-amber-400/50';
    default:
      return 'border-slate-700/80';
  }
}

export const DeviceRack: React.FC = () => {
  const tracks = useDawStore((s) => s.tracks);
  const masterTrack = useDawStore((s) => s.masterTrack);
  const selectedTrackId = useDawStore((s) => s.selectedTrackId);
  const updateDevice = useDawStore((s) => s.updateDevice);
  const removeDeviceFromTrack = useDawStore((s) => s.removeDeviceFromTrack);
  const reorderDevices = useDawStore((s) => s.reorderDevices);
  const addDeviceToTrack = useDawStore((s) => s.addDeviceToTrack);
  const unfreezeTrack = useDawStore((s) => s.unfreezeTrack);

  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [openMods, setOpenMods] = useState<Record<string, boolean>>({});

  const isMaster = selectedTrackId === 'trk_master';
  const regularTrack = tracks.find((t) => t.id === selectedTrackId);
  const isSubmix = !isMaster && regularTrack?.type === 'submix';
  const isReturn = !isMaster && regularTrack?.type === 'return';
  const submixChildCount = isSubmix
    ? tracks.filter((t) => t.parentSubmixId === regularTrack!.id).length
    : 0;
  const activeTrackId = isMaster ? masterTrack.id : regularTrack?.id;
  const activeDevices = isMaster ? masterTrack.devices : regularTrack?.devices ?? [];
  const isFrozen = !isMaster && !isSubmix && Boolean(regularTrack?.frozen);

  if (!activeTrackId) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
        Select a track or the Master Track to inspect its Device Chain.
      </div>
    );
  }

  const renderDeviceBody = (dev: Device) => {
    switch (dev.type) {
      case 'polysynth':
        return <PolySynthUI trackId={activeTrackId} device={dev} />;
      case 'drumrack':
        return <DrumRackUI trackId={activeTrackId} device={dev} />;
      case 'fmsynth':
        return <FMSynthUI trackId={activeTrackId} device={dev} />;
      case 'simpler':
        return <SimplerUI trackId={activeTrackId} device={dev} />;
      case 'gridsynth':
        return <GridSynthUI trackId={activeTrackId} device={dev} />;
      case 'wavetable':
        return <WavetableUI trackId={activeTrackId} device={dev} />;
      case 'arpeggiator':
        return <ArpeggiatorUI trackId={activeTrackId} device={dev} />;
      case 'chord':
        return <ChordUI trackId={activeTrackId} device={dev} />;
      case 'scale':
        return <ScaleUI trackId={activeTrackId} device={dev} />;
      case 'eq8':
        return <EQ8UI trackId={activeTrackId} device={dev} />;
      case 'limiter':
        return <LimiterUI trackId={activeTrackId} device={dev} />;
      case 'phaser':
        return <PhaserUI trackId={activeTrackId} device={dev} />;
      case 'autopan':
        return <AutoPanUI trackId={activeTrackId} device={dev} />;
      case 'ott':
        return <OTTUI trackId={activeTrackId} device={dev} />;
      case 'saturator':
        return <SaturatorUI trackId={activeTrackId} device={dev} />;
      case 'chorus':
        return <ChorusUI trackId={activeTrackId} device={dev} />;
      case 'utility':
        return <UtilityUI trackId={activeTrackId} device={dev} />;
      case 'lfotool':
        return <LFOToolUI trackId={activeTrackId} device={dev} siblingDevices={activeDevices} />;
      case 'grossbeat':
        return <GrossBeatUI trackId={activeTrackId} device={dev} />;
      case 'eq3':
        return <EQ3UI trackId={activeTrackId} device={dev} />;
      case 'filter':
        return <FilterUI trackId={activeTrackId} device={dev} />;
      case 'delay':
        return <DelayUI trackId={activeTrackId} device={dev} />;
      case 'reverb':
        return <ReverbUI trackId={activeTrackId} device={dev} />;
      case 'compressor':
        return <CompressorUI trackId={activeTrackId} device={dev} />;
      case 'vst3':
        return <VSTPluginUI trackId={activeTrackId} device={dev} />;
    }
  };

  return (
    <div className="flex-1 flex items-stretch gap-3 p-2.5 overflow-x-auto overflow-y-hidden bg-[#0a0e17]">
      {isMaster && (
        <div className="flex flex-col items-center justify-center gap-1.5 px-3.5 rounded-lg border border-amber-400/45 bg-gradient-to-b from-amber-500/15 to-amber-950/20 text-amber-200 shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
            Master Bus
          </span>
          <span className="text-[10px] text-amber-200/75 max-w-[110px] text-center leading-snug">
            All tracks sum here before final limiter & export.
          </span>
        </div>
      )}

      {isReturn && (
        <div className="flex flex-col items-center justify-center gap-1.5 px-3.5 rounded-lg border border-emerald-400/45 bg-gradient-to-b from-emerald-500/15 to-teal-950/25 text-emerald-200 shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">
            Return {regularTrack?.returnLabel} Bus
          </span>
          <span className="text-[10px] text-emerald-200/75 max-w-[120px] text-center leading-snug">
            Aux Send bus — dial up Send {regularTrack?.returnLabel} on tracks to feed FX here.
          </span>
        </div>
      )}

      {isSubmix && (
        <div className="flex flex-col items-center justify-center gap-1.5 px-3.5 rounded-lg border border-sky-400/45 bg-gradient-to-b from-sky-500/15 to-indigo-950/25 text-sky-200 shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-widest text-sky-300">
            Submix Bus
          </span>
          <span className="text-[10px] font-mono text-sky-100">
            {submixChildCount} packed track{submixChildCount === 1 ? '' : 's'}
          </span>
          <span className="text-[10px] text-sky-200/75 max-w-[120px] text-center leading-snug">
            FX here process all tracks inside "{regularTrack?.name}".
          </span>
        </div>
      )}

      {/* Ableton 8-Macro / Bitwig Remote Controls Perform Rack */}
      {!isMaster && regularTrack && !isFrozen && <MacroRackCard track={regularTrack} />}

      {isFrozen && (
        <div className="flex flex-col items-center justify-center gap-2 px-4 rounded-lg border border-sky-400/50 bg-sky-500/10 text-sky-200 shrink-0">
          <Snowflake className="w-6 h-6 text-sky-300" />
          <span className="text-xs font-semibold">Track Frozen</span>
          <span className="text-[10px] text-sky-300/80 max-w-[140px] text-center">
            Instrument & FX baked to audio for zero CPU load.
          </span>
          <button
            onClick={() => unfreezeTrack(activeTrackId)}
            title="Restore live MIDI instrument & FX editing on this track"
            className="px-2.5 py-1 rounded bg-sky-500 text-slate-950 text-[11px] font-semibold hover:bg-sky-400"
          >
            Unfreeze Track
          </button>
        </div>
      )}

      {activeDevices.map((dev, idx) => (
        <div
          key={dev.id}
          className={`flex flex-col rounded-lg border bg-[#121826] shrink-0 transition-opacity ${deviceAccentBorder(
            dev.type
          )} ${dev.enabled ? 'opacity-100' : 'opacity-60'} ${isFrozen ? 'pointer-events-none opacity-45' : ''}`}
        >
          {/* Device Header */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-slate-800/90 bg-[#172033] rounded-t-lg">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                onClick={() => updateDevice(activeTrackId, dev.id, { enabled: !dev.enabled })}
                className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                  dev.enabled
                    ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/60 shadow-[0_0_8px_rgba(34,211,238,0.4)]'
                    : 'bg-slate-800 text-slate-500 border border-slate-700'
                }`}
                title="Toggle Device Bypass"
              >
                <Power className="w-3 h-3" />
              </button>
              <span className="text-[11px] font-semibold text-slate-100 truncate max-w-[160px]">
                {dev.name}
              </span>
              {dev.type === 'lfotool' && (
                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-cyan-500/20 text-cyan-300">
                  WORKLET
                </span>
              )}
              {dev.type === 'grossbeat' && (
                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-amber-500/20 text-amber-300">
                  TIME/VOL
                </span>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              <button
                onClick={() =>
                  setOpenMods((m) => ({ ...m, [dev.id]: !m[dev.id] }))
                }
                className={`flex items-center gap-0.5 px-1.5 py-0.5 mr-1 rounded text-[9px] font-bold border transition-colors ${
                  openMods[dev.id] || (dev.modulators?.length ?? 0) > 0
                    ? 'bg-orange-500/20 border-orange-400/60 text-orange-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-orange-200'
                }`}
                title="Bitwig Universal Modulators (Attach LFO, Real Audio Sidechain, Steps, Random, or Macro)"
              >
                <Waves className="w-2.5 h-2.5" />
                Mod{(dev.modulators?.length ?? 0) > 0 ? ` (${dev.modulators!.length})` : ''}
              </button>
              <button
                disabled={idx === 0}
                onClick={() => reorderDevices(activeTrackId, idx, idx - 1)}
                className="p-0.5 text-slate-400 hover:text-slate-100 disabled:opacity-25"
                title="Move Left"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                disabled={idx === activeDevices.length - 1}
                onClick={() => reorderDevices(activeTrackId, idx, idx + 1)}
                className="p-0.5 text-slate-400 hover:text-slate-100 disabled:opacity-25"
                title="Move Right"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => removeDeviceFromTrack(activeTrackId, dev.id)}
                className="p-0.5 ml-1 text-slate-500 hover:text-rose-400"
                title="Remove Device"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Device Body + Optional Bitwig Modulator Bay */}
          <div className="flex-1 flex items-stretch min-h-0">
            <div className="p-2.5 flex-1 flex items-center">{renderDeviceBody(dev)}</div>
            {openMods[dev.id] && <ModulatorBay trackId={activeTrackId} device={dev} />}
          </div>
        </div>
      ))}

      {/* Quick Add Device Card */}
      {!isFrozen && (
        <div className="relative flex flex-col justify-center shrink-0">
          {!addMenuOpen ? (
            <button
              onClick={() => setAddMenuOpen(true)}
              title="Add a built-in Audio FX, MIDI FX, or macOS VST3/AU plugin to this track's device chain"
              className="h-full min-w-[110px] px-3 rounded-lg border border-dashed border-slate-700 hover:border-cyan-400/60 bg-[#0e1422]/60 hover:bg-[#131c30] flex flex-col items-center justify-center gap-1.5 text-slate-400 hover:text-cyan-300 transition-colors"
            >
              <Plus className="w-5 h-5" />
              <span className="text-[11px] font-medium">Add Device</span>
            </button>
          ) : (
            <div className="h-full w-[176px] p-2 rounded-lg border border-cyan-500/40 bg-[#121a2b] flex flex-col gap-1 overflow-y-auto">
              <div className="flex items-center justify-between pb-1 border-b border-slate-800">
                <span className="text-[10px] font-semibold text-cyan-300 uppercase">Add FX</span>
                <button
                  onClick={() => setAddMenuOpen(false)}
                  className="text-[10px] text-slate-400 hover:text-slate-200"
                >
                  Close
                </button>
              </div>
              {QUICK_ADD_DEVICES.map((item) => (
                <button
                  key={item.type}
                  onClick={() => {
                    addDeviceToTrack(activeTrackId, item.type);
                    setAddMenuOpen(false);
                  }}
                  className={`text-left px-2 py-1 rounded text-[11px] hover:bg-slate-800/80 ${item.accent}`}
                >
                  + {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
