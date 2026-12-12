import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronsLeft,
  ChevronsRight,
  Circle,
  Download,
  FolderOpen,
  Keyboard,
  Layers,
  Magnet,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Redo2,
  Repeat,
  Save,
  SkipBack,
  Square,
  Undo2,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { useDawStore } from '../state/useDawStore';
import { SnapGrid } from '../types/daw';

export const TransportBar: React.FC = () => {
  const {
    projectName,
    setProjectName,
    bpm,
    setBpm,
    isPlaying,
    isRecording,
    loopEnabled,
    metronomeEnabled,
    masterVolume,
    setMasterVolume,
    togglePlay,
    stopTransport,
    stepPlayhead,
    returnPlayheadToStart,
    toggleLoop,
    toggleMetronome,
    toggleRecord,
    snapGrid,
    setSnapGrid,
    pixelsPerBeat,
    setPixelsPerBeat,
    browserOpen,
    toggleBrowser,
    pluginSidebarOpen,
    togglePluginSidebar,
    qwertyMidiEnabled,
    toggleQwertyMidi,
    midiInputs,
    backendHealth,
    past,
    future,
    undo,
    redo,
    exportMixdown,
    saveProjectToFile,
    loadProjectFromFile,
  } = useDawStore();

  const [barBeatText, setBarBeatText] = useState('1.1.1');
  const [masterPeaks, setMasterPeaks] = useState<[number, number]>([0, 0]);
  const [exportOpen, setExportOpen] = useState(false);
  const loadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const beat = audioEngine.getPlayheadBeat();
      const bar = Math.floor(beat / 4) + 1;
      const beatInBar = Math.floor(beat % 4) + 1;
      const sixteenth = Math.floor((beat % 1) * 4) + 1;
      setBarBeatText(`${bar}.${beatInBar}.${sixteenth}`);
      setMasterPeaks(audioEngine.getMasterMeter());
      // Sync React isPlaying if engine auto-stopped at end of timeline
      if (useDawStore.getState().isPlaying && !audioEngine.getIsPlaying()) {
        useDawStore.setState({ isPlaying: false });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <header className="h-12 bg-[#0d121f] border-b border-slate-800/90 px-3 flex items-center justify-between gap-2 shrink-0 select-none z-30">
      {/* Left: Brand + Sidebar Toggle + Project Name */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={toggleBrowser}
          className={`p-1.5 rounded border transition-colors ${
            browserOpen
              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle Browser Panel"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5">
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-400 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-[0_0_12px_rgba(34,211,238,0.4)]">
            <Layers className="w-3.5 h-3.5 text-slate-950 stroke-[2.5]" />
          </div>
          <span className="font-bold text-sm tracking-tight bg-gradient-to-r from-cyan-300 via-slate-100 to-violet-300 bg-clip-text text-transparent">
            DAWsome
          </span>
        </div>

        <input
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          className="bg-slate-900/80 border border-slate-800 hover:border-slate-700 focus:border-cyan-500/50 rounded px-2 py-0.5 text-xs text-slate-200 w-36 focus:outline-none"
        />

        {/* Undo / Redo */}
        <div className="flex items-center gap-0.5 ml-1">
          <button
            onClick={undo}
            disabled={past.length === 0}
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
            title="Undo (Cmd+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={future.length === 0}
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
            title="Redo (Cmd+Shift+Z)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center: BPM + Transport Controls + Clock */}
      <div className="flex items-center gap-2 bg-[#080b12] px-2.5 py-1 rounded-lg border border-slate-800/90">
        {/* BPM */}
        <div className="flex items-center gap-1 pr-2 border-r border-slate-800">
          <span className="text-[10px] font-semibold text-slate-500 uppercase">BPM</span>
          <input
            type="number"
            min={40}
            max={240}
            step={1}
            value={bpm}
            onChange={(e) => setBpm(parseFloat(e.target.value) || 120)}
            className="w-12 bg-transparent text-cyan-300 font-mono text-xs font-bold text-center focus:outline-none focus:bg-slate-900 rounded"
          />
        </div>

        {/* Transport buttons */}
        <div className="flex items-center gap-1">
          <button
            onClick={returnPlayheadToStart}
            className="w-7 h-7 rounded bg-slate-800/90 text-slate-300 hover:bg-slate-700 hover:text-cyan-200 flex items-center justify-center"
            title="Return Playhead to Start (1.1.1)"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={(e) => stepPlayhead(e.shiftKey ? -16 : -4)}
            className="w-7 h-7 rounded bg-slate-800/90 text-cyan-300 hover:bg-slate-700 hover:text-cyan-100 flex items-center justify-center"
            title="Rewind 1 Bar (Shift+Click: 4 Bars)"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>

          <button
            onClick={togglePlay}
            className={`w-7 h-7 rounded flex items-center justify-center transition-all ${
              isPlaying
                ? 'bg-emerald-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                : 'bg-slate-800/90 text-emerald-400 hover:bg-slate-700'
            }`}
            title="Play / Pause (Space)"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          </button>

          <button
            onClick={stopTransport}
            className="w-7 h-7 rounded bg-slate-800/90 text-slate-300 hover:bg-slate-700 flex items-center justify-center"
            title="Stop (Click again to return to 1.1.1)"
          >
            <Square className="w-3 h-3 fill-current" />
          </button>

          <button
            onClick={(e) => stepPlayhead(e.shiftKey ? 16 : 4)}
            className="w-7 h-7 rounded bg-slate-800/90 text-cyan-300 hover:bg-slate-700 hover:text-cyan-100 flex items-center justify-center"
            title="Fast Forward 1 Bar (Shift+Click: 4 Bars)"
          >
            <ChevronsRight className="w-4 h-4" />
          </button>

          <button
            onClick={toggleRecord}
            className={`w-7 h-7 rounded flex items-center justify-center transition-all ${
              isRecording
                ? 'bg-rose-500 text-white shadow-[0_0_14px_rgba(244,63,94,0.7)] animate-pulse'
                : 'bg-slate-800/90 text-rose-400 hover:bg-slate-700'
            }`}
            title="Record Audio / MIDI on Armed Track"
          >
            <Circle className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            onClick={toggleLoop}
            className={`w-7 h-7 rounded flex items-center justify-center border transition-colors ${
              loopEnabled
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
            }`}
            title="Toggle Loop Brace"
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={toggleMetronome}
            className={`px-2 h-7 rounded text-[10px] font-bold border transition-colors ${
              metronomeEnabled
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
            }`}
            title="Toggle Metronome"
          >
            CLK
          </button>
        </div>

        {/* Bar:Beat:16th Digital Readout */}
        <div className="pl-2 border-l border-slate-800 font-mono text-xs text-cyan-200 tracking-wider min-w-[54px] text-center">
          {barBeatText}
        </div>
      </div>

      {/* Right: Snap, Zoom, MIDI/QWERTY, Master VU, Save/Export, ML Status */}
      <div className="flex items-center gap-2">
        {/* Snap */}
        <div className="hidden xl:flex items-center gap-1 bg-slate-900/90 border border-slate-800 rounded px-1.5 py-0.5">
          <Magnet className="w-3 h-3 text-cyan-400" />
          <select
            value={snapGrid}
            onChange={(e) => setSnapGrid(e.target.value as SnapGrid)}
            className="bg-transparent text-[11px] font-mono text-slate-200 focus:outline-none"
          >
            <option value="off">Off</option>
            <option value="1/32">1/32</option>
            <option value="1/16">1/16</option>
            <option value="1/8">1/8</option>
            <option value="1/4">1/4</option>
            <option value="1/2">1/2</option>
            <option value="1bar">1 Bar</option>
          </select>
        </div>

        {/* Zoom */}
        <div className="hidden lg:flex items-center gap-1">
          <button
            onClick={() => setPixelsPerBeat(pixelsPerBeat - 12)}
            className="p-1 text-slate-400 hover:text-slate-200"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setPixelsPerBeat(pixelsPerBeat + 12)}
            className="p-1 text-slate-400 hover:text-slate-200"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* QWERTY / MIDI Indicator */}
        <button
          onClick={toggleQwertyMidi}
          className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold border ${
            qwertyMidiEnabled
              ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
              : 'bg-slate-900 border-slate-800 text-slate-500'
          }`}
          title={
            midiInputs.length > 0
              ? `MIDI Connected: ${midiInputs.join(', ')} • QWERTY piano keys A-K active`
              : 'Toggle Computer QWERTY Piano Typing (keys A W S E D F T G Y H U J K)'
          }
        >
          <Keyboard className="w-3.5 h-3.5" />
          <span className="hidden md:inline">
            {midiInputs.length > 0 ? `MIDI (${midiInputs.length})` : 'Keys'}
          </span>
        </button>

        {/* Master Volume & Stereo Peak Meter */}
        <div className="flex items-center gap-1.5 bg-[#080b12] px-2 py-1 rounded border border-slate-800">
          <Volume2 className="w-3.5 h-3.5 text-slate-400" />
          <input
            type="range"
            min={0}
            max={1.25}
            step={0.01}
            value={masterVolume}
            onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
            className="w-16 accent-cyan-400"
            title={`Master Volume: ${Math.round(masterVolume * 100)}%`}
          />
          <div className="flex flex-col gap-0.5 w-12">
            {[0, 1].map((ch) => (
              <div key={ch} className="h-1.5 bg-slate-900 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-rose-500 transition-all duration-75"
                  style={{ width: `${Math.min(100, masterPeaks[ch] * 100)}%` }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Save / Load / Export */}
        <div className="flex items-center gap-1 relative">
          <button
            onClick={saveProjectToFile}
            className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
            title="Save .dawsome Project"
          >
            <Save className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => loadInputRef.current?.click()}
            className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
            title="Load .dawsome Project"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <input
            ref={loadInputRef}
            type="file"
            accept=".dawsome,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) loadProjectFromFile(f);
              e.target.value = '';
            }}
          />

          <button
            onClick={() => setExportOpen((v) => !v)}
            className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 text-[11px] font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>

          {exportOpen && (
            <div
              className="absolute right-0 top-9 w-40 bg-[#121929] border border-cyan-500/40 rounded-lg shadow-xl p-1 z-50 flex flex-col gap-0.5"
              onMouseLeave={() => setExportOpen(false)}
            >
              <button
                onClick={() => {
                  setExportOpen(false);
                  exportMixdown('wav');
                }}
                className="text-left px-2.5 py-1.5 rounded text-xs text-slate-200 hover:bg-cyan-500/20"
              >
                Export WAV (16-bit)
              </button>
              <button
                onClick={() => {
                  setExportOpen(false);
                  exportMixdown('mp3');
                }}
                disabled={!backendHealth?.mp3Export}
                className="text-left px-2.5 py-1.5 rounded text-xs text-slate-200 hover:bg-cyan-500/20 disabled:opacity-40"
              >
                Export MP3 (256 kbps)
              </button>
            </div>
          )}
        </div>

        {/* Python ML Backend Status Pill */}
        <div
          className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-mono border ${
            backendHealth
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
          title={
            backendHealth
              ? `Python ML Backend Online • Demucs: ${backendHealth.demucs ? 'Ready' : 'DSP'} • Pedalboard VST3/AU: ${backendHealth.pedalboard ? 'Ready' : 'Off'}`
              : 'Python ML Backend Offline (start backend/main.py on :8000)'
          }
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              backendHealth ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-rose-400'
            }`}
          />
          <span className="hidden xl:inline">{backendHealth ? 'ML Online' : 'ML Offline'}</span>
        </div>

        {/* Right Track Plugins Sidebar Toggle */}
        <button
          onClick={togglePluginSidebar}
          className={`p-1.5 rounded border transition-colors ${
            pluginSidebarOpen
              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle Right Track Plugins Sidebar"
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
