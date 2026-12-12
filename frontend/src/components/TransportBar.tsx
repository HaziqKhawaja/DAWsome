import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Circle,
  Columns2,
  Download,
  FileAudio,
  FolderOpen,
  Grid3X3,
  Keyboard,
  Layers,
  LayoutGrid,
  ListMusic,
  Magnet,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Redo2,
  Repeat,
  Save,
  SkipBack,
  Sliders,
  SlidersHorizontal,
  Square,
  Undo2,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { useDawStore } from '../state/useDawStore';
import { SnapGrid, WorkspaceView } from '../types/daw';

type OpenMenu = null | 'project' | 'timing' | 'view' | 'midi';

const VIEW_ITEMS: Array<{
  id: WorkspaceView;
  label: string;
  desc: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'arrangement',
    label: 'Arrange',
    desc: 'Timeline, Clips & Automation',
    shortcut: 'Tab',
    icon: ListMusic,
  },
  {
    id: 'session',
    label: 'Session',
    desc: 'Ableton Clip Launcher & Scenes',
    shortcut: 'Tab',
    icon: LayoutGrid,
  },
  {
    id: 'split',
    label: 'Split',
    desc: 'Bitwig Launcher + Arrangement',
    icon: Columns2,
  },
  {
    id: 'mixer',
    label: 'Mixer',
    desc: 'Studio Console & Return Buses',
    icon: Sliders,
  },
  {
    id: 'channelrack',
    label: 'Steps',
    desc: 'FL Channel Rack & Euclidean Grid',
    icon: Grid3X3,
  },
];

export const TransportBar: React.FC = () => {
  const {
    projectName,
    setProjectName,
    bpm,
    setBpm,
    swingAmount,
    setSwingAmount,
    tapTempo,
    workspaceView,
    setWorkspaceView,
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
    midiLearnMode,
    toggleMidiLearnMode,
    midiLearnTarget,
    armMidiLearnTarget,
    midiMappings,
    removeMidiMapping,
    handleIncomingMidiCC,
    selectedTrackId,
    tracks,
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
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [expandedBar, setExpandedBar] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('dawsome.layout.transportExpanded') === 'true';
    } catch {
      return false;
    }
  });

  const headerRef = useRef<HTMLDivElement | null>(null);
  const loadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem('dawsome.layout.transportExpanded', String(expandedBar));
    } catch {
      // ignore storage errors
    }
  }, [expandedBar]);

  // Auto-open MIDI menu when user enables MIDI Learn Mode via Cmd+M
  useEffect(() => {
    if (midiLearnMode) {
      setOpenMenu('midi');
    }
  }, [midiLearnMode]);

  // Close open dropdowns on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const beat = audioEngine.getPlayheadBeat();
      const bar = Math.floor(beat / 4) + 1;
      const beatInBar = Math.floor(beat % 4) + 1;
      const sixteenth = Math.floor((beat % 1) * 4) + 1;
      setBarBeatText(`${bar}.${beatInBar}.${sixteenth}`);
      setMasterPeaks(audioEngine.getMasterMeter());
      if (useDawStore.getState().isPlaying && !audioEngine.getIsPlaying()) {
        useDawStore.setState({ isPlaying: false });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((curr) => (curr === menu ? null : menu));
  };

  const activeViewItem = VIEW_ITEMS.find((v) => v.id === workspaceView) || VIEW_ITEMS[0];
  const ActiveViewIcon = activeViewItem.icon;

  return (
    <div ref={headerRef} className="shrink-0 select-none z-40 flex flex-col">
      {/* Hidden Project File Loader */}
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

      {/* Primary Essential Control Bar */}
      <header className="h-12 bg-[#0d121f] border-b border-slate-800/90 px-2.5 flex items-center justify-between gap-2">
        {/* LEFT: Browser Toggle, Brand, Project/File Dropdown, Undo/Redo */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          <button
            onClick={toggleBrowser}
            className={`p-1.5 rounded border transition-colors shrink-0 ${
              browserOpen
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle Browser Panel"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-400 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-[0_0_12px_rgba(34,211,238,0.4)]">
              <Layers className="w-3.5 h-3.5 text-slate-950 stroke-[2.5]" />
            </div>
            <span className="font-bold text-sm tracking-tight bg-gradient-to-r from-cyan-300 via-slate-100 to-violet-300 bg-clip-text text-transparent hidden sm:inline">
              DAWsome
            </span>
          </div>

          {/* Project / File / Export / ML Status Dropdown */}
          <div className="relative min-w-0">
            <button
              onClick={() => toggleMenu('project')}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs transition-colors max-w-[165px] ${
                openMenu === 'project'
                  ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-100'
                  : 'bg-slate-900/90 border-slate-800 text-slate-200 hover:border-slate-700'
              }`}
              title="Project File, Save/Load, Export & ML Engine Status"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  backendHealth ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-rose-400'
                }`}
              />
              <span className="truncate font-medium">{projectName || 'Untitled'}</span>
              <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
            </button>

            {openMenu === 'project' && (
              <div className="absolute left-0 top-10 w-64 bg-[#111828] border border-cyan-500/40 rounded-lg shadow-2xl p-2.5 z-50 flex flex-col gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Project Name
                  </label>
                  <input
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="bg-[#090d16] border border-slate-700 focus:border-cyan-400/60 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800">
                  <button
                    onClick={() => {
                      saveProjectToFile();
                      setOpenMenu(null);
                    }}
                    title="Save complete project (.dawsome JSON including tracks, clips, FX & automation)"
                    className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200"
                  >
                    <Save className="w-3.5 h-3.5 text-cyan-400" /> Save
                  </button>
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      loadInputRef.current?.click();
                    }}
                    title="Open an existing .dawsome project file from disk"
                    className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-violet-400" /> Load
                  </button>
                </div>

                <div className="flex flex-col gap-1 pt-1 border-t border-slate-800">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Export Audio Mixdown
                  </span>
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      exportMixdown('wav');
                    }}
                    title="Render full arrangement offline through all instruments, FX, submixes & returns to 16-bit WAV"
                    className="flex items-center gap-2 px-2 py-1.5 rounded bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-xs text-cyan-100 text-left"
                  >
                    <Download className="w-3.5 h-3.5 text-cyan-300" />
                    Export WAV (16-bit PCM)
                  </button>
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      exportMixdown('mp3');
                    }}
                    disabled={!backendHealth?.mp3Export}
                    title="Render offline mixdown and encode to 256 kbps MP3 via Python backend"
                    className="flex items-center gap-2 px-2 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 text-left disabled:opacity-40"
                  >
                    <FileAudio className="w-3.5 h-3.5 text-emerald-400" />
                    Export MP3 (256 kbps)
                  </button>
                </div>

                <div className="pt-1.5 border-t border-slate-800 flex items-center justify-between text-[10px]">
                  <span className="text-slate-400">Python ML Engine</span>
                  <span
                    className={`font-mono font-semibold flex items-center gap-1.5 ${
                      backendHealth ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        backendHealth ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                    {backendHealth
                      ? `Online (${backendHealth.demucs ? 'Demucs' : 'DSP'}${backendHealth.pedalboard ? ' · VST' : ''})`
                      : 'Offline (:8000)'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 shrink-0">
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

        {/* CENTER: Essential BPM, Transport & Clock */}
        <div className="flex items-center gap-1.5 bg-[#080b12] px-2 py-1 rounded-lg border border-slate-800/90 shrink-0">
          {/* BPM + Timing/Grid Dropdown */}
          <div className="relative flex items-center gap-0.5 pr-1.5 border-r border-slate-800">
            <input
              type="number"
              min={40}
              max={240}
              step={1}
              value={bpm}
              onChange={(e) => setBpm(parseFloat(e.target.value) || 120)}
              className="w-11 bg-transparent text-cyan-300 font-mono text-xs font-bold text-center focus:outline-none focus:bg-slate-900 rounded"
              title="Tempo (BPM)"
            />
            <button
              onClick={() => toggleMenu('timing')}
              className={`relative px-1 py-0.5 rounded flex items-center gap-0.5 text-[9px] font-bold transition-colors ${
                openMenu === 'timing'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
              title="Tempo, Tap, Swing, Metronome, Snap Grid & Zoom"
            >
              <span>BPM</span>
              {metronomeEnabled && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Metronome Active" />
              )}
              <ChevronDown className="w-2.5 h-2.5" />
            </button>

            {openMenu === 'timing' && (
              <div className="absolute left-0 top-9 w-64 bg-[#111828] border border-cyan-500/40 rounded-lg shadow-2xl p-2.5 z-50 flex flex-col gap-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Tempo & Click
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={tapTempo}
                      className="px-2 py-1 rounded bg-slate-900 hover:bg-cyan-500/20 border border-slate-700 hover:border-cyan-400/50 text-[10px] font-bold text-cyan-200"
                      title="Tap repeatedly to set BPM"
                    >
                      TAP TEMPO
                    </button>
                    <button
                      onClick={toggleMetronome}
                      title="Toggle audible metronome click on every beat during playback & recording"
                      className={`px-2 py-1 rounded text-[10px] font-bold border transition-colors ${
                        metronomeEnabled
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      CLK {metronomeEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                {/* Groove Swing */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <span className="text-[10px] font-semibold text-slate-300">Groove Swing</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={swingAmount}
                      onChange={(e) => setSwingAmount(parseInt(e.target.value, 10))}
                      title={`Global 16th-note groove swing (${swingAmount}%) — delays off-beat 16ths`}
                      className="w-24 h-1 accent-violet-400"
                    />
                    <span className="text-[10px] font-mono text-violet-300 w-7 text-right">
                      {swingAmount}%
                    </span>
                  </div>
                </div>

                {/* Snap Grid */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <span className="text-[10px] font-semibold text-slate-300 flex items-center gap-1">
                    <Magnet className="w-3 h-3 text-cyan-400" /> Snap Grid
                  </span>
                  <select
                    value={snapGrid}
                    onChange={(e) => setSnapGrid(e.target.value as SnapGrid)}
                    title="Magnetic grid quantization for clips, piano roll notes & automation points"
                    className="bg-[#090d16] border border-slate-700 rounded px-2 py-0.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-cyan-400/60"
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

                {/* Timeline Zoom */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <span className="text-[10px] font-semibold text-slate-300">Timeline Zoom</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setPixelsPerBeat(pixelsPerBeat - 12)}
                      className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-200"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] font-mono text-slate-400 w-10 text-center">
                      {Math.round((pixelsPerBeat / 48) * 100)}%
                    </span>
                    <button
                      onClick={() => setPixelsPerBeat(pixelsPerBeat + 12)}
                      className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-cyan-200"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Core Transport Controls */}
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
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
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
          </div>

          {/* Bar:Beat:16th Digital Readout */}
          <div
            title="Current Playhead Position — Bar . Beat . 16th Note"
            className="pl-2 border-l border-slate-800 font-mono text-xs text-cyan-200 tracking-wider min-w-[52px] text-center"
          >
            {barBeatText}
          </div>
        </div>

        {/* RIGHT: Workspace View Dropdown, MIDI/Keys Dropdown, Master Volume/VU, Expand Bar, Plugins Sidebar */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Workspace View Switcher Dropdown */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('view')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-semibold transition-colors ${
                openMenu === 'view'
                  ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                  : 'bg-[#080b12] border-slate-800 text-cyan-200 hover:border-cyan-500/40'
              }`}
              title="Switch Workspace View (Arrange / Session / Split / Mixer / Steps)"
            >
              <ActiveViewIcon className="w-3.5 h-3.5 text-cyan-400" />
              <span>{activeViewItem.label}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {openMenu === 'view' && (
              <div className="absolute right-0 top-10 w-60 bg-[#111828] border border-cyan-500/40 rounded-lg shadow-2xl p-1.5 z-50 flex flex-col gap-0.5">
                <div className="px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-slate-500">
                  Workspace Views
                </div>
                {VIEW_ITEMS.map((v) => {
                  const Icon = v.icon;
                  const active = workspaceView === v.id;
                  return (
                    <button
                      key={v.id}
                      onClick={() => {
                        setWorkspaceView(v.id);
                        setOpenMenu(null);
                      }}
                      className={`flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left transition-colors ${
                        active
                          ? 'bg-cyan-500/20 border border-cyan-400/40 text-cyan-100'
                          : 'hover:bg-slate-800/80 text-slate-300 border border-transparent'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-400'}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold flex items-center justify-between">
                          <span>{v.label}</span>
                          {v.shortcut && (
                            <span className="text-[9px] font-mono text-slate-500">{v.shortcut}</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{v.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* MIDI / QWERTY Input & MIDI CC Learn Dropdown */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('midi')}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-semibold transition-all ${
                midiLearnMode
                  ? 'bg-fuchsia-500 text-slate-950 border-fuchsia-300 shadow-[0_0_12px_rgba(217,70,239,0.55)] animate-pulse'
                  : openMenu === 'midi'
                    ? 'bg-violet-500/20 border-violet-400/60 text-violet-200'
                    : qwertyMidiEnabled
                      ? 'bg-violet-500/15 border-violet-500/40 text-violet-200 hover:border-violet-400'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
              title="MIDI CC Learn (Cmd+M) & QWERTY Piano Keyboard"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {midiLearnMode
                  ? 'LEARN'
                  : midiMappings.length > 0
                    ? `MIDI (${midiMappings.length})`
                    : 'MIDI'}
              </span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {openMenu === 'midi' && (
              <div className="absolute right-0 top-10 w-68 bg-[#111828] border border-fuchsia-500/45 rounded-lg shadow-2xl p-2.5 z-50 flex flex-col gap-2 text-[11px]">
                {/* QWERTY Piano Toggle */}
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
                  <div>
                    <div className="font-semibold text-slate-200">QWERTY Piano Keys</div>
                    <div className="text-[9px] text-slate-400">Play notes with keys A–K / W–U</div>
                  </div>
                  <button
                    onClick={toggleQwertyMidi}
                    className={`px-2 py-1 rounded text-[10px] font-bold border ${
                      qwertyMidiEnabled
                        ? 'bg-violet-500/25 border-violet-400/60 text-violet-200'
                        : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    {qwertyMidiEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* Hardware MIDI Status */}
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Hardware MIDI Inputs</span>
                  <span className="font-mono text-cyan-300">
                    {midiInputs.length > 0 ? midiInputs.join(', ') : 'None detected'}
                  </span>
                </div>

                {/* Ableton MIDI CC Learn Mode */}
                <div className="pt-2 border-t border-slate-800 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-fuchsia-300 uppercase text-[10px]">
                      MIDI CC Learn (Cmd+M)
                    </span>
                    <button
                      onClick={toggleMidiLearnMode}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        midiLearnMode
                          ? 'bg-fuchsia-500 text-slate-950 border-fuchsia-300'
                          : 'bg-slate-900 border-fuchsia-500/40 text-fuchsia-200 hover:bg-fuchsia-500/20'
                      }`}
                    >
                      {midiLearnMode ? 'Exit Learn' : 'Enable Learn'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    <button
                      onClick={() => {
                        if (!midiLearnMode) toggleMidiLearnMode();
                        armMidiLearnTarget({
                          targetKind: 'masterVolume',
                          trackId: 'trk_master',
                          label: 'Master Volume',
                        });
                      }}
                      className="px-1.5 py-0.5 rounded bg-slate-900 border border-fuchsia-400/40 text-fuchsia-200 hover:bg-fuchsia-500/20 text-[10px]"
                    >
                      + Map Master Vol
                    </button>
                    {selectedTrackId && selectedTrackId !== 'trk_master' && (
                      <>
                        <button
                          onClick={() => {
                            if (!midiLearnMode) toggleMidiLearnMode();
                            const tr = tracks.find((t) => t.id === selectedTrackId);
                            armMidiLearnTarget({
                              targetKind: 'trackVolume',
                              trackId: selectedTrackId,
                              label: `${tr?.name || 'Track'} Vol`,
                            });
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-900 border border-fuchsia-400/40 text-fuchsia-200 hover:bg-fuchsia-500/20 text-[10px]"
                        >
                          + Track Vol
                        </button>
                        <button
                          onClick={() => {
                            if (!midiLearnMode) toggleMidiLearnMode();
                            const tr = tracks.find((t) => t.id === selectedTrackId);
                            armMidiLearnTarget({
                              targetKind: 'trackPan',
                              trackId: selectedTrackId,
                              label: `${tr?.name || 'Track'} Pan`,
                            });
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-900 border border-fuchsia-400/40 text-fuchsia-200 hover:bg-fuchsia-500/20 text-[10px]"
                        >
                          + Track Pan
                        </button>
                      </>
                    )}
                  </div>

                  {midiLearnTarget && (
                    <div className="p-1.5 rounded bg-fuchsia-950/50 border border-fuchsia-400/50 text-fuchsia-200 flex flex-col gap-1 text-[10px]">
                      <span>
                        Listening for CC → <b>{midiLearnTarget.label}</b>
                      </span>
                      <button
                        onClick={() => handleIncomingMidiCC(1, 0.75, 0)}
                        className="self-start px-1.5 py-0.5 rounded bg-fuchsia-500 text-slate-950 font-bold text-[9px]"
                      >
                        Simulate CC #1 (ModWheel)
                      </button>
                    </div>
                  )}

                  {midiMappings.length > 0 && (
                    <div className="flex flex-col gap-1 max-h-28 overflow-y-auto">
                      {midiMappings.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px]"
                        >
                          <span className="font-mono text-fuchsia-300">CC #{m.cc}</span>
                          <span className="truncate flex-1 mx-1.5 text-slate-200">{m.label}</span>
                          <button
                            onClick={() => removeMidiMapping(m.id)}
                            className="text-slate-500 hover:text-rose-400"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Master Volume & Stereo Peak Meter */}
          <div className="flex items-center gap-1.5 bg-[#080b12] px-2 py-1 rounded border border-slate-800">
            <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="range"
              min={0}
              max={1.25}
              step={0.01}
              value={masterVolume}
              onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
              className="w-14 accent-cyan-400"
              title={`Master Volume: ${Math.round(masterVolume * 100)}%`}
            />
            <div
              className="flex flex-col gap-0.5 w-10"
              title="Live Master Bus Stereo L/R Peak Level Meter"
            >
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

          {/* Expand / Collapse Extra Controls Sub-Bar Toggle */}
          <button
            onClick={() => setExpandedBar((v) => !v)}
            className={`flex items-center gap-1 px-1.5 py-1.5 rounded border text-[10px] font-semibold transition-colors ${
              expandedBar
                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
            title={expandedBar ? 'Collapse Extra Controls Bar' : 'Expand Extra Controls Bar'}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {expandedBar ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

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

      {/* Expandable Secondary Studio Controls Strip (Optional quick-access bar) */}
      {expandedBar && (
        <div className="bg-[#0a0f1b] border-b border-slate-800/90 px-3 py-1.5 flex items-center justify-between gap-3 flex-wrap text-[10px]">
          {/* Direct Workspace View Pills */}
          <div className="flex items-center bg-[#080b12] p-0.5 rounded-md border border-slate-800 gap-0.5">
            {VIEW_ITEMS.map((v) => {
              const Icon = v.icon;
              const active = workspaceView === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => setWorkspaceView(v.id)}
                  title={v.desc}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded font-semibold transition-colors ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{v.label}</span>
                </button>
              );
            })}
          </div>

          {/* Timing, Swing, Metronome, Snap & Zoom */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={tapTempo}
              className="px-2 py-0.5 rounded bg-slate-900 hover:bg-cyan-500/20 border border-slate-700 text-cyan-200 font-bold"
              title="Tap repeatedly to set BPM"
            >
              TAP
            </button>

            <button
              onClick={toggleMetronome}
              className={`px-2 py-0.5 rounded font-bold border transition-colors ${
                metronomeEnabled
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
              title="Toggle Metronome"
            >
              CLK
            </button>

            <div
              title={`Global 16th-Note Groove Swing (${swingAmount}%)`}
              className="flex items-center gap-1.5 bg-slate-900/80 border border-slate-800 rounded px-2 py-0.5"
            >
              <span className="font-bold text-slate-400">SWING</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={swingAmount}
                onChange={(e) => setSwingAmount(parseInt(e.target.value, 10))}
                className="w-16 h-1 accent-violet-400"
              />
              <span className="font-mono text-violet-300 w-7">{swingAmount}%</span>
            </div>

            <div
              title="Magnetic Snap Grid Resolution"
              className="flex items-center gap-1 bg-slate-900/80 border border-slate-800 rounded px-1.5 py-0.5"
            >
              <Magnet className="w-3 h-3 text-cyan-400" />
              <select
                value={snapGrid}
                onChange={(e) => setSnapGrid(e.target.value as SnapGrid)}
                className="bg-transparent font-mono text-slate-200 focus:outline-none"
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

            <div className="flex items-center gap-0.5 bg-slate-900/80 border border-slate-800 rounded px-1 py-0.5">
              <button
                onClick={() => setPixelsPerBeat(pixelsPerBeat - 12)}
                className="p-0.5 text-slate-400 hover:text-cyan-200"
                title="Zoom Out"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <span className="font-mono text-[9px] text-slate-400 px-1">
                {Math.round((pixelsPerBeat / 48) * 100)}%
              </span>
              <button
                onClick={() => setPixelsPerBeat(pixelsPerBeat + 12)}
                className="p-0.5 text-slate-400 hover:text-cyan-200"
                title="Zoom In"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Quick File / Export / ML Status */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={saveProjectToFile}
              title="Save .dawsome Project File"
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
            >
              <Save className="w-3 h-3" /> Save
            </button>
            <button
              onClick={() => loadInputRef.current?.click()}
              title="Load .dawsome Project File"
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
            >
              <FolderOpen className="w-3 h-3" /> Load
            </button>
            <button
              onClick={() => exportMixdown('wav')}
              title="Export Full Mixdown as 16-bit WAV"
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 font-semibold"
            >
              <Download className="w-3 h-3" /> WAV
            </button>
            <button
              onClick={() => exportMixdown('mp3')}
              disabled={!backendHealth?.mp3Export}
              title="Export Full Mixdown as 256 kbps MP3 (requires Python backend)"
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 font-semibold disabled:opacity-40"
            >
              <FileAudio className="w-3 h-3" /> MP3
            </button>
            <span
              title={
                backendHealth
                  ? `Python ML Backend Online · Demucs: ${backendHealth.demucs ? 'Ready' : 'DSP'} · VST3/AU: ${backendHealth.pedalboard ? 'Ready' : 'Off'}`
                  : 'Python ML Backend Offline (start backend/main.py on port 8000)'
              }
              className={`flex items-center gap-1 px-2 py-0.5 rounded-full font-mono border ${
                backendHealth
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  backendHealth ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              {backendHealth ? 'ML Online' : 'ML Offline'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
