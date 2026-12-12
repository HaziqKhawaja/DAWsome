import React, { useEffect, useState } from 'react';
import { AudioWaveform, Loader2, Maximize2, Minimize2, Sliders, X } from 'lucide-react';
import { audioEngine } from './audio/AudioEngine';
import { midiManager } from './audio/MidiManager';
import { ArrangementView } from './components/ArrangementView/ArrangementView';
import { AudioClipEditor } from './components/AudioClipEditor/AudioClipEditor';
import { BrowserPanel } from './components/BrowserPanel';
import { DeviceRack } from './components/DeviceRack/DeviceRack';
import { PianoRoll } from './components/PianoRoll/PianoRoll';
import { PluginSidebar } from './components/PluginSidebar';
import { TransportBar } from './components/TransportBar';
import { useDawStore } from './state/useDawStore';

export const App: React.FC = () => {
  const {
    tracks,
    selectedTrackId,
    selectedClipId,
    bottomTab,
    setBottomTab,
    jobs,
    toastMessage,
    clearToast,
    initStarterAssets,
    refreshBackendStatus,
  } = useDawStore();

  useEffect(() => {
    initStarterAssets();
    refreshBackendStatus();
    midiManager.initWebMidi();

    const interval = window.setInterval(refreshBackendStatus, 15000);
    return () => window.clearInterval(interval);
  }, [initStarterAssets, refreshBackendStatus]);

  // Global DAW Keyboard Shortcuts + QWERTY Piano
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const s = useDawStore.getState();
      const mod = e.metaKey || e.ctrlKey;

      if (e.code === 'Space') {
        e.preventDefault();
        s.togglePlay();
        return;
      }

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'd' && s.selectedTrackId && s.selectedClipId) {
        e.preventDefault();
        s.duplicateClip(s.selectedTrackId, s.selectedClipId);
        return;
      }

      if (mod && e.key.toLowerCase() === 'e' && s.selectedTrackId && s.selectedClipId) {
        e.preventDefault();
        s.splitClipAtBeat(s.selectedTrackId, s.selectedClipId, audioEngine.getPlayheadBeat());
        return;
      }

      if (mod && e.key.toLowerCase() === 'j' && s.selectedTrackId && s.selectedClipId) {
        e.preventDefault();
        s.consolidateClip(s.selectedTrackId, s.selectedClipId);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && s.selectedTrackId && s.selectedClipId) {
        e.preventDefault();
        s.deleteClip(s.selectedTrackId, s.selectedClipId);
        return;
      }

      midiManager.handleKeyDown(e);
    };

    const onKeyUp = (e: KeyboardEvent) => midiManager.handleKeyUp(e);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const [dockExpanded, setDockExpanded] = useState(false);

  const isMasterSelected = selectedTrackId === 'trk_master';
  const selectedTrack = tracks.find((t) => t.id === selectedTrackId);
  const selectedClip = selectedTrack?.clips.find((c) => c.id === selectedClipId);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090c14] text-slate-100 overflow-hidden">
      {/* Top Transport & Master Bar */}
      <TransportBar />

      {/* Main Studio Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Collapsible Browser */}
        <BrowserPanel />

        {/* Right Workspace: Arrangement Timeline + Bottom Dock */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Arrangement View */}
          <ArrangementView />

          {/* Bottom Dock (Ableton-Style Device Rack vs Clip / Piano Roll Editor) */}
          <div
            className={`${
              dockExpanded ? 'h-[54vh]' : 'h-[280px]'
            } shrink-0 border-t border-cyan-500/25 bg-[#0c111d] flex flex-col transition-[height] duration-150`}
          >
            {/* Bottom Dock Tab Bar */}
            <div className="h-8 px-3 bg-[#101625] border-b border-slate-800 flex items-center justify-between shrink-0 select-none">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setBottomTab('devices')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                    bottomTab === 'devices'
                      ? isMasterSelected
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                        : 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Sliders className="w-3 h-3" />
                  Device Chain {isMasterSelected ? '— Master Bus' : selectedTrack ? `— ${selectedTrack.name}` : ''}
                </button>
                <button
                  onClick={() => setBottomTab('clip')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                    bottomTab === 'clip'
                      ? 'bg-violet-500/20 text-violet-200 border border-violet-400/50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <AudioWaveform className="w-3 h-3" />
                  {selectedClip
                    ? selectedClip.type === 'midi'
                      ? `Piano Roll — ${selectedClip.name}`
                      : `Audio Clip & AI Tools — ${selectedClip.name}`
                    : 'Clip View'}
                </button>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-[10px] font-mono text-slate-500 hidden lg:flex items-center gap-3">
                  <span>Space: Play</span>
                  <span>Cmd+D: Dup</span>
                  <span>Cmd+E: Split</span>
                  <span>Cmd+J: Consolidate</span>
                </div>
                <button
                  onClick={() => setDockExpanded((v) => !v)}
                  className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200"
                  title={dockExpanded ? 'Restore Bottom Dock Height' : 'Expand Bottom Dock (Great for Piano Roll)'}
                >
                  {dockExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Dock Panel Content */}
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {bottomTab === 'devices' ? (
                <DeviceRack />
              ) : selectedTrack && selectedClip ? (
                selectedClip.type === 'midi' ? (
                  <PianoRoll track={selectedTrack} clip={selectedClip} />
                ) : (
                  <AudioClipEditor track={selectedTrack} clip={selectedClip} />
                )
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
                  Click or double-click any MIDI or Audio clip on the timeline to edit it here.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Collapsible Track Plugins Overview Sidebar */}
        <PluginSidebar />
      </div>

      {/* Floating Progress Jobs & Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {jobs.map((job) => (
          <div
            key={job.id}
            className="pointer-events-auto bg-[#11192b]/95 backdrop-blur border border-cyan-400/50 rounded-lg p-3 shadow-2xl flex flex-col gap-1.5 min-w-[270px]"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-200">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />
              <span className="truncate">{job.label}</span>
              <span className="ml-auto font-mono text-[10px] text-cyan-300">{job.progress}%</span>
            </div>
            <div className="h-1.5 bg-slate-900 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 via-violet-500 to-pink-500 transition-all duration-300"
                style={{ width: `${Math.max(8, job.progress)}%` }}
              />
            </div>
            {job.message && (
              <span className="text-[10px] text-slate-400 truncate">{job.message}</span>
            )}
          </div>
        ))}

        {toastMessage && (
          <div
            className={`pointer-events-auto px-3 py-2 rounded-lg border shadow-xl text-xs flex items-center justify-between gap-3 backdrop-blur ${
              toastMessage.tone === 'error'
                ? 'bg-rose-950/90 border-rose-500/50 text-rose-100'
                : toastMessage.tone === 'success'
                  ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-100'
                  : 'bg-[#121a2d]/95 border-cyan-500/40 text-slate-100'
            }`}
          >
            <span>{toastMessage.text}</span>
            <button onClick={clearToast} className="text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;
