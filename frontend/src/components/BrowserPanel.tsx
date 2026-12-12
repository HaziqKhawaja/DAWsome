import React, { useRef, useState } from 'react';
import {
  AudioWaveform,
  Cpu,
  Disc3,
  FolderUp,
  Music,
  Plug,
  RefreshCw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { useDawStore } from '../state/useDawStore';
import { DeviceType } from '../types/daw';
import { isInstrumentType, isMidiFxType } from '../utils/midiFxUtils';

type BrowserSection = 'devices' | 'vst' | 'samples';

export const BrowserPanel: React.FC<{ width?: number }> = ({ width = 238 }) => {
  const {
    browserOpen,
    selectedTrackId,
    tracks,
    addDeviceToTrack,
    vstPlugins,
    refreshBackendStatus,
    importAudioFileToTrack,
    addStarterSampleToTrack,
    loadGenreTemplate,
    notify,
  } = useDawStore();

  const [section, setSection] = useState<BrowserSection>('devices');
  const [search, setSearch] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!browserOpen) return null;

  const isMasterSelected = selectedTrackId === 'trk_master';
  const selectedTrack = tracks.find((t) => t.id === selectedTrackId);

  const handleAddDevice = (type: DeviceType) => {
    if (isMasterSelected) {
      if (isInstrumentType(type) || isMidiFxType(type)) {
        notify('Instruments & MIDI FX cannot be added to the Master Track — only Audio FX & VSTs.', 'error');
        return;
      }
      addDeviceToTrack('trk_master', type);
      notify(`Added ${type.toUpperCase()} to Master Track`, 'success');
      return;
    }
    if (!selectedTrack) {
      notify('Select a track first to add a device.', 'error');
      return;
    }
    if ((isInstrumentType(type) || isMidiFxType(type)) && selectedTrack.type !== 'midi') {
      notify(
        selectedTrack.type === 'submix' || selectedTrack.type === 'return'
          ? 'Instruments & MIDI FX cannot be added to a Bus/Return — add Audio FX, OTT, LFO Tool, Gross Beat, or VSTs.'
          : 'Instruments & MIDI FX can only be added to MIDI tracks.',
        'error'
      );
      return;
    }
    addDeviceToTrack(selectedTrack.id, type);
    notify(`Added ${type.toUpperCase()} to "${selectedTrack.name}"`, 'success');
  };

  const q = search.trim().toLowerCase();

  const instruments: Array<{ type: DeviceType; name: string; desc: string; badge: string }> = [
    { type: 'wavetable', name: 'Wavetable Synth', desc: '6 Morphing Banks + 5-Voice Unison + Sub', badge: 'WAVE' },
    { type: 'polysynth', name: 'Neon PolySynth', desc: 'Dual Osc + Sub + Resonant Filter', badge: 'SYNTH' },
    { type: 'gridsynth', name: 'Mini-Grid Modular', desc: 'Bitwig Patchable Modular Synth + Cables', badge: 'GRID' },
    { type: 'fmsynth', name: 'Operator FM', desc: '2-Op FM Synth (Ableton Operator / Sytrus)', badge: 'FM' },
    { type: 'simpler', name: 'Simpler Sampler', desc: 'Chromatic Audio Sampler + Slice to Drums', badge: 'SAMPLE' },
    { type: 'drumrack', name: 'Drum Rack 16', desc: '16-Pad Synth Kit & Sample Slots', badge: 'DRUMS' },
  ];

  const midiFxList: Array<{ type: DeviceType; name: string; desc: string; badge: string }> = [
    { type: 'arpeggiator', name: 'Arpeggiator', desc: 'Up/Down/Random Synced Note Arp', badge: 'MIDI' },
    { type: 'chord', name: 'Chord Maker', desc: '1-Finger Major/Minor/7th/Sus4 Chords', badge: 'MIDI' },
    { type: 'scale', name: 'Scale Lock', desc: 'Snap All Incoming Notes Into Key', badge: 'MIDI' },
  ];

  const fxList: Array<{ type: DeviceType; name: string; desc: string; badge: string; highlight?: boolean }> = [
    {
      type: 'lfotool',
      name: 'LFO Tool',
      desc: 'Drawable Curve Vol/Pan/Filter + Mod Matrix',
      badge: 'WORKLET',
      highlight: true,
    },
    {
      type: 'grossbeat',
      name: 'Gross Beat',
      desc: 'Time Buffer (1/2 Spd, Scratch, Stutter) + Gate',
      badge: 'WORKLET',
      highlight: true,
    },
    {
      type: 'ott',
      name: 'OTT Multiband',
      desc: '3-Band Upward/Downward Dynamics (Ableton/FL)',
      badge: 'MULTI',
      highlight: true,
    },
    {
      type: 'eq8',
      name: 'EQ Eight (FFT)',
      desc: '8-Band Draggable Parametric EQ + Live FFT',
      badge: 'EQ8',
      highlight: true,
    },
    { type: 'limiter', name: 'Brickwall Limiter', desc: 'Mastering Ceiling, Drive & Fast Release', badge: 'LIMIT' },
    { type: 'saturator', name: 'Saturator', desc: 'Analog, Soft, Hard, Fold & Bitcrush Drive', badge: 'DRIVE' },
    { type: 'chorus', name: 'Chorus-Ensemble', desc: 'Stereo Classic / Ensemble / Flanger Mod', badge: 'MOD' },
    { type: 'phaser', name: 'Phaser-6 Stage', desc: '6-Stage Allpass Sweep + Feedback', badge: 'MOD' },
    { type: 'autopan', name: 'Auto Pan / Tremolo', desc: 'Synced Stereo L/R Phase Panning & Tremolo', badge: 'PAN' },
    { type: 'utility', name: 'Utility Stereo', desc: 'Gain, M/S Width (0–200%), Bass Mono & Ø', badge: 'TOOL' },
    { type: 'eq3', name: 'EQ Three', desc: '3-Band Shelf & Peaking EQ', badge: 'EQ' },
    { type: 'filter', name: 'Auto Filter', desc: 'Multimode Resonant Filter + Drive', badge: 'FILTER' },
    { type: 'delay', name: 'Ping-Pong Delay', desc: 'Tempo-Synced Stereo Feedback Delay', badge: 'TIME' },
    { type: 'reverb', name: 'Nebula Reverb', desc: 'Algorithmic Lush Stereo Space', badge: 'SPACE' },
    { type: 'compressor', name: 'Glue Compressor', desc: 'Bus Dynamics + Live GR Meter', badge: 'DYN' },
  ];

  return (
    <aside
      style={{ width }}
      className="bg-[#0e1421] border-r border-slate-800/90 flex flex-col shrink-0 select-none overflow-hidden"
    >
      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-800 text-[11px] font-semibold">
        <button
          onClick={() => setSection('devices')}
          title="Browse built-in Instruments, MIDI FX & Audio FX to add to the selected track"
          className={`py-2 flex items-center justify-center gap-1 border-b-2 transition-colors ${
            section === 'devices'
              ? 'border-cyan-400 text-cyan-300 bg-cyan-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sliders className="w-3 h-3" /> Rack
        </button>
        <button
          onClick={() => setSection('vst')}
          title="Browse installed macOS VST3 & Audio Unit plugins (processed via local Python backend)"
          className={`py-2 flex items-center justify-center gap-1 border-b-2 transition-colors ${
            section === 'vst'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Plug className="w-3 h-3" /> VST ({vstPlugins.length})
        </button>
        <button
          onClick={() => setSection('samples')}
          title="Import audio files, drop starter loops, or load genre studio project templates"
          className={`py-2 flex items-center justify-center gap-1 border-b-2 transition-colors ${
            section === 'samples'
              ? 'border-emerald-400 text-emerald-300 bg-emerald-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <AudioWaveform className="w-3 h-3" /> Audio
        </button>
      </div>

      {/* Search */}
      <div className="p-2 border-b border-slate-800/70">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search devices, plugins..."
          className="w-full bg-[#090d16] border border-slate-800 focus:border-cyan-500/50 rounded px-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
        />
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-3">
        {section === 'devices' && (
          <>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-violet-400 px-1 mb-1.5 flex items-center gap-1">
                <Music className="w-3 h-3" /> Instruments
              </div>
              <div className="flex flex-col gap-1">
                {instruments
                  .filter((i) => !q || i.name.toLowerCase().includes(q))
                  .map((item) => (
                    <button
                      key={item.type}
                      onClick={() => handleAddDevice(item.type)}
                      className="text-left p-2 rounded-md bg-[#131b2c] hover:bg-[#1a253d] border border-slate-800/80 hover:border-violet-500/50 transition-all group"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-100 group-hover:text-violet-200">
                          {item.name}
                        </span>
                        <span className="text-[8px] font-mono px-1 py-0.2 rounded bg-violet-500/20 text-violet-300">
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">{item.desc}</p>
                    </button>
                  ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 px-1 mb-1.5 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> MIDI Effects
              </div>
              <div className="flex flex-col gap-1">
                {midiFxList
                  .filter((i) => !q || i.name.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q))
                  .map((item) => (
                    <button
                      key={item.type}
                      onClick={() => handleAddDevice(item.type)}
                      className="text-left p-2 rounded-md bg-[#131b2c] hover:bg-[#1a253d] border border-indigo-500/30 hover:border-indigo-400/60 transition-all group"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-100 group-hover:text-indigo-200">
                          {item.name}
                        </span>
                        <span className="text-[8px] font-mono px-1 py-0.2 rounded bg-indigo-500/20 text-indigo-300">
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">{item.desc}</p>
                    </button>
                  ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 px-1 mb-1.5 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Audio Effects
              </div>
              <div className="flex flex-col gap-1">
                {fxList
                  .filter((i) => !q || i.name.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q))
                  .map((item) => (
                    <button
                      key={item.type}
                      onClick={() => handleAddDevice(item.type)}
                      className={`text-left p-2 rounded-md border transition-all group ${
                        item.highlight
                          ? 'bg-gradient-to-r from-[#131e33] to-[#171b30] border-cyan-500/35 hover:border-cyan-400'
                          : 'bg-[#131b2c] hover:bg-[#1a253d] border-slate-800/80 hover:border-cyan-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-100 group-hover:text-cyan-200">
                          {item.name}
                        </span>
                        <span
                          className={`text-[8px] font-mono px-1 py-0.2 rounded ${
                            item.type === 'grossbeat'
                              ? 'bg-amber-500/20 text-amber-300'
                              : item.type === 'lfotool'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">{item.desc}</p>
                    </button>
                  ))}
              </div>
            </div>
          </>
        )}

        {section === 'vst' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1">
                <Cpu className="w-3 h-3" /> macOS VST3 / AU
              </span>
              <button
                onClick={refreshBackendStatus}
                className="text-slate-400 hover:text-amber-300 p-1"
                title="Rescan Plugins"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>

            {vstPlugins.length === 0 ? (
              <p className="text-[11px] text-slate-500 px-1 leading-relaxed">
                No VST3/AU plugins found yet. Ensure the Python backend is running on port 8000.
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {vstPlugins
                  .filter((p) => !q || p.name.toLowerCase().includes(q))
                  .map((vp) => (
                    <button
                      key={vp.path}
                      onClick={() => {
                        const targetId = isMasterSelected ? 'trk_master' : selectedTrack?.id;
                        if (!targetId) {
                          notify('Select a track or Master Track first.', 'error');
                          return;
                        }
                        addDeviceToTrack(targetId, 'vst3', vp);
                        notify(
                          `Added ${vp.name} (${vp.format}) to ${isMasterSelected ? 'Master' : `"${selectedTrack!.name}"`}`,
                          'success'
                        );
                      }}
                      className="text-left p-2 rounded-md bg-[#131b2c] hover:bg-[#1e2438] border border-slate-800 hover:border-amber-400/50 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-medium text-slate-100 truncate">
                          {vp.name}
                        </span>
                        <span className="text-[8px] font-mono px-1 rounded bg-amber-500/20 text-amber-300 shrink-0">
                          {vp.format}
                        </span>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}

        {section === 'samples' && (
          <div className="flex flex-col gap-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              title="Import a local WAV, MP3, or FLAC audio file onto an Audio Track"
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-emerald-500/15 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25 text-xs font-semibold"
            >
              <FolderUp className="w-3.5 h-3.5" /> Import WAV / MP3 / FLAC
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  importAudioFileToTrack(
                    file,
                    selectedTrack?.type === 'audio' ? selectedTrack.id : undefined,
                    0
                  );
                }
                e.target.value = '';
              }}
            />

            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 px-1 mt-1 flex items-center gap-1">
              <Disc3 className="w-3 h-3" /> Built-In Starter Loops
            </div>
            {(
              [
                { kind: 'full-loop', name: 'Neon Full Mix Loop', sub: 'Drums + Bass + Chords (great for Stems!)' },
                { kind: 'synth-arp', name: 'Neon Synth Arp', sub: 'Melodic + Chords (great for Audio→MIDI!)' },
                { kind: 'drum-break', name: 'Electronic Drum Break', sub: 'Kick/Snare/Hat (great for Drum MIDI!)' },
              ] as const
            ).map((item) => (
              <button
                key={item.kind}
                onClick={() => {
                  addStarterSampleToTrack(
                    item.kind,
                    selectedTrack?.type === 'audio' ? selectedTrack.id : undefined,
                    0
                  );
                  notify(`Added "${item.name}" to timeline`, 'success');
                }}
                className="text-left p-2 rounded-md bg-[#131b2c] hover:bg-[#1a253d] border border-slate-800 hover:border-emerald-400/50"
              >
                <div className="text-xs font-semibold text-slate-100">{item.name}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{item.sub}</div>
              </button>
            ))}

            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400 px-1 mt-3 flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Studio Project Templates
            </div>
            {(
              [
                { id: 'synthwave', name: 'Neon Synthwave (124 BPM)', sub: 'Drums + Cyber Chords + Arp + Returns' },
                { id: 'trap', name: 'Trap 808 Beat (140 BPM)', sub: 'Ratchet Hats + FM 808 + Gross Beat' },
                { id: 'house', name: 'House 4-on-Floor (126 BPM)', sub: 'Swung 909 Kit + Wavetable Bass + Chorus' },
                { id: 'ambient', name: 'Ambient Pad Lab (88 BPM)', sub: 'Mini-Grid Modular + Reverb + Chance Beats' },
                { id: 'blank', name: 'Blank Studio (120 BPM)', sub: 'Clean Wavetable MIDI + Audio Track' },
              ] as const
            ).map((tpl) => (
              <button
                key={tpl.id}
                onClick={() => loadGenreTemplate(tpl.id)}
                className="text-left p-2 rounded-md bg-[#141a2b] hover:bg-[#1e2640] border border-amber-500/25 hover:border-amber-400/60"
              >
                <div className="text-xs font-semibold text-amber-100">{tpl.name}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{tpl.sub}</div>
              </button>
            ))}

            <p className="text-[10px] text-slate-500 px-1 mt-2 leading-relaxed">
              Tip: You can also drag & drop any audio file directly onto the Arrangement Timeline!
            </p>
          </div>
        )}
      </div>
    </aside>
  );
};
