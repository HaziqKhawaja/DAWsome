import { create } from 'zustand';
import {
  BackendHealth,
  convertWavToMp3,
  fetchBackendHealth,
  fetchVstPlugins,
  pollStemJob,
  processAudioWithVst,
  requestAudioToMidi,
  startStemSeparationJob,
} from '../api/backendClient';
import { audioAssets } from '../audio/AudioAssetRegistry';
import { audioEngine } from '../audio/AudioEngine';
import {
  renderClipOffline,
  renderFullMixdownOffline,
  renderTrackRangeOffline,
} from '../audio/OfflineRenderer';
import {
  AudioAsset,
  AudioClip,
  BackendJob,
  BottomDockTab,
  Clip,
  Device,
  DeviceType,
  GrossBeatDevice,
  LFOToolDevice,
  MasterTrack,
  MidiClip,
  MidiNote,
  ProjectSnapshot,
  SnapGrid,
  Track,
  TrackType,
  VST3Device,
  VSTPluginDescriptor,
} from '../types/daw';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  encodeAudioBufferToWav,
  generateStarterAudioBuffer,
} from '../utils/audioUtils';
import { createDevice, TRACK_COLORS, uid } from '../utils/dawDefaults';

function cloneTracks(tracks: Track[]): Track[] {
  return JSON.parse(JSON.stringify(tracks));
}

function buildStarterTracks(): Track[] {
  const drumTrackId = 'trk_drums';
  const chordTrackId = 'trk_chords';
  const leadTrackId = 'trk_lead';
  const audioTrackId = 'trk_audio';

  const drumNotes: MidiNote[] = [];
  for (let bar = 0; bar < 2; bar++) {
    const b0 = bar * 4;
    // Kicks
    [0, 1.5, 2, 3.25].forEach((off) =>
      drumNotes.push({ id: uid('n'), pitch: 36, startBeat: b0 + off, durationBeats: 0.25, velocity: 0.95 })
    );
    // Snares + Claps
    [1, 3].forEach((off) => {
      drumNotes.push({ id: uid('n'), pitch: 38, startBeat: b0 + off, durationBeats: 0.25, velocity: 0.88 });
      drumNotes.push({ id: uid('n'), pitch: 39, startBeat: b0 + off, durationBeats: 0.25, velocity: 0.65 });
    });
    // Hi-hats
    for (let s = 0; s < 8; s++) {
      const isOpen = s === 7;
      drumNotes.push({
        id: uid('n'),
        pitch: isOpen ? 46 : 42,
        startBeat: b0 + s * 0.5,
        durationBeats: isOpen ? 0.4 : 0.2,
        velocity: s % 2 === 0 ? 0.72 : 0.52,
      });
    }
  }

  const chordNotes: MidiNote[] = [
    // Am7
    ...[57, 60, 64, 67].map((p) => ({ id: uid('n'), pitch: p, startBeat: 0, durationBeats: 2, velocity: 0.78 })),
    // Fmaj7
    ...[53, 57, 60, 64].map((p) => ({ id: uid('n'), pitch: p, startBeat: 2, durationBeats: 2, velocity: 0.78 })),
    // Dm7
    ...[50, 57, 60, 65].map((p) => ({ id: uid('n'), pitch: p, startBeat: 4, durationBeats: 2, velocity: 0.76 })),
    // Em7
    ...[52, 59, 62, 67].map((p) => ({ id: uid('n'), pitch: p, startBeat: 6, durationBeats: 2, velocity: 0.8 })),
  ];

  const arpPitches = [69, 72, 76, 79, 76, 72, 74, 72, 69, 72, 76, 81, 79, 76, 74, 71];
  const leadNotes: MidiNote[] = arpPitches.map((pitch, i) => ({
    id: uid('n'),
    pitch,
    startBeat: i * 0.5,
    durationBeats: 0.42,
    velocity: i % 4 === 0 ? 0.92 : 0.74,
  }));

  const polyChords = createDevice('polysynth');
  if (polyChords.type === 'polysynth') {
    polyChords.params.attack = 0.03;
    polyChords.params.release = 0.45;
    polyChords.params.filterCutoff = 2600;
    polyChords.params.detuneCents = 14;
  }

  const lfoSidechain = createDevice('lfotool') as LFOToolDevice;
  lfoSidechain.params.volumeDepth = 0.78;
  lfoSidechain.params.filterDepth = 0.3;

  const polyLead = createDevice('polysynth');
  if (polyLead.type === 'polysynth') {
    polyLead.params.osc1Wave = 'sawtooth';
    polyLead.params.osc2Wave = 'triangle';
    polyLead.params.oscMix = 0.45;
    polyLead.params.attack = 0.008;
    polyLead.params.decay = 0.22;
    polyLead.params.sustain = 0.35;
    polyLead.params.release = 0.25;
    polyLead.params.filterCutoff = 4200;
    polyLead.params.filterEnvAmount = 3200;
    polyLead.params.gain = 0.52;
  }

  const grossBeat = createDevice('grossbeat') as GrossBeatDevice;
  grossBeat.enabled = false; // Ready in rack — user can toggle on with 1 click!

  return [
    {
      id: drumTrackId,
      name: 'Neon Drums',
      type: 'midi',
      color: '#f43f5e',
      volume: 0.92,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      height: 86,
      devices: [createDevice('drumrack'), createDevice('compressor')],
      clips: [
        {
          id: 'clip_drums_1',
          trackId: drumTrackId,
          type: 'midi',
          name: 'Electro Groove',
          startBeat: 0,
          durationBeats: 8,
          color: '#f43f5e',
          notes: drumNotes,
        },
        {
          id: 'clip_drums_2',
          trackId: drumTrackId,
          type: 'midi',
          name: 'Electro Groove (2)',
          startBeat: 8,
          durationBeats: 8,
          color: '#f43f5e',
          notes: drumNotes.map((n) => ({ ...n, id: uid('n') })),
        },
      ],
    },
    {
      id: chordTrackId,
      name: 'Cyber Chords',
      type: 'midi',
      color: '#22d3ee',
      volume: 0.78,
      pan: 0,
      muted: false,
      solo: false,
      armed: true,
      frozen: false,
      height: 86,
      devices: [polyChords, lfoSidechain, createDevice('reverb')],
      clips: [
        {
          id: 'clip_chords_1',
          trackId: chordTrackId,
          type: 'midi',
          name: 'Am7 Neon Pad',
          startBeat: 0,
          durationBeats: 8,
          color: '#22d3ee',
          notes: chordNotes,
        },
        {
          id: 'clip_chords_2',
          trackId: chordTrackId,
          type: 'midi',
          name: 'Am7 Neon Pad (2)',
          startBeat: 8,
          durationBeats: 8,
          color: '#22d3ee',
          notes: chordNotes.map((n) => ({ ...n, id: uid('n') })),
        },
      ],
    },
    {
      id: leadTrackId,
      name: 'Lead Arp + Gross Beat',
      type: 'midi',
      color: '#a855f7',
      volume: 0.72,
      pan: 0.08,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      height: 86,
      devices: [polyLead, grossBeat, createDevice('delay')],
      clips: [
        {
          id: 'clip_lead_1',
          trackId: leadTrackId,
          type: 'midi',
          name: 'Synth Arp A',
          startBeat: 0,
          durationBeats: 8,
          color: '#a855f7',
          notes: leadNotes,
        },
        {
          id: 'clip_lead_2',
          trackId: leadTrackId,
          type: 'midi',
          name: 'Synth Arp B',
          startBeat: 8,
          durationBeats: 8,
          color: '#a855f7',
          notes: leadNotes.map((n) => ({ ...n, id: uid('n') })),
        },
      ],
    },
    {
      id: audioTrackId,
      name: 'Full Audio Loop',
      type: 'audio',
      color: '#10b981',
      volume: 0.8,
      pan: 0,
      muted: true, // Muted initially so MIDI groove plays cleanly; unmute or run Stem Separator / Audio-to-MIDI!
      solo: false,
      armed: false,
      frozen: false,
      height: 86,
      devices: [createDevice('eq3'), createDevice('grossbeat')],
      clips: [],
    },
  ];
}

function buildDefaultMasterTrack(): MasterTrack {
  const eq = createDevice('eq3');
  const comp = createDevice('compressor');
  if (comp.type === 'compressor') {
    comp.params.threshold = -10;
    comp.params.ratio = 2.2;
    comp.params.makeupGain = 1.5;
  }
  return {
    id: 'trk_master',
    name: 'Master',
    volume: 0.85,
    pan: 0,
    muted: false,
    devices: [eq, comp],
  };
}

interface DawState {
  // Project
  projectName: string;
  bpm: number;
  timeSignature: [number, number];
  isPlaying: boolean;
  isRecording: boolean;
  loopEnabled: boolean;
  loopStartBeat: number;
  loopEndBeat: number;
  metronomeEnabled: boolean;
  masterVolume: number;
  masterTrack: MasterTrack;

  // Arrangement & UI
  tracks: Track[];
  assets: Record<string, AudioAsset>;
  selectedTrackId: string | null;
  selectedClipId: string | null;
  bottomTab: BottomDockTab;
  snapGrid: SnapGrid;
  pixelsPerBeat: number;
  browserOpen: boolean;
  pluginSidebarOpen: boolean;
  qwertyMidiEnabled: boolean;
  midiInputs: string[];

  // Backend & Jobs
  backendHealth: BackendHealth | null;
  vstPlugins: VSTPluginDescriptor[];
  jobs: BackendJob[];
  toastMessage: { text: string; tone: 'info' | 'success' | 'error' } | null;

  // Undo / Redo
  past: ProjectSnapshot[];
  future: ProjectSnapshot[];

  // Initialization
  initStarterAssets: () => void;
  refreshBackendStatus: () => Promise<void>;
  notify: (text: string, tone?: 'info' | 'success' | 'error') => void;
  clearToast: () => void;

  // History
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;

  // Transport
  setProjectName: (name: string) => void;
  setBpm: (bpm: number) => void;
  setMasterVolume: (vol: number) => void;
  updateMasterTrack: (patch: Partial<MasterTrack>) => void;
  togglePlay: () => Promise<void>;
  stopTransport: () => void;
  seekBeat: (beat: number) => void;
  stepPlayhead: (deltaBeats: number) => void;
  returnPlayheadToStart: () => void;
  toggleLoop: () => void;
  setLoopRange: (start: number, end: number) => void;
  toggleMetronome: () => void;
  toggleRecord: () => Promise<void>;
  setSnapGrid: (snap: SnapGrid) => void;
  setPixelsPerBeat: (ppb: number) => void;
  setBottomTab: (tab: BottomDockTab) => void;
  toggleBrowser: () => void;
  togglePluginSidebar: () => void;
  toggleQwertyMidi: () => void;
  setMidiInputs: (names: string[]) => void;

  // Selection
  selectTrack: (trackId: string) => void;
  selectClip: (trackId: string, clipId: string, openClipTab?: boolean) => void;

  // Tracks
  addTrack: (type: TrackType, name?: string) => string;
  deleteTrack: (trackId: string) => void;
  updateTrack: (trackId: string, patch: Partial<Track>) => void;

  // Clips
  addMidiClip: (trackId: string, startBeat: number, durationBeats?: number) => string;
  importAudioFileToTrack: (file: File, trackId?: string, startBeat?: number) => Promise<void>;
  addStarterSampleToTrack: (kind: 'full-loop' | 'synth-arp' | 'drum-break', trackId?: string, startBeat?: number) => void;
  updateClip: (trackId: string, clipId: string, patch: Partial<Clip>) => void;
  moveClip: (fromTrackId: string, toTrackId: string, clipId: string, newStartBeat: number) => void;
  deleteClip: (trackId: string, clipId: string) => void;
  duplicateClip: (trackId: string, clipId: string) => void;
  splitClipAtBeat: (trackId: string, clipId: string, beat: number) => void;
  reverseAudioClip: (trackId: string, clipId: string) => void;
  toggleClipLoop: (trackId: string, clipId: string) => void;

  // MIDI Notes
  addMidiNote: (trackId: string, clipId: string, note: Omit<MidiNote, 'id'>) => void;
  updateMidiNote: (trackId: string, clipId: string, noteId: string, patch: Partial<MidiNote>) => void;
  deleteMidiNote: (trackId: string, clipId: string, noteId: string) => void;

  // Devices
  addDeviceToTrack: (trackId: string, type: DeviceType, vstPlugin?: VSTPluginDescriptor) => void;
  removeDeviceFromTrack: (trackId: string, deviceId: string) => void;
  reorderDevices: (trackId: string, fromIdx: number, toIdx: number) => void;
  updateDevice: (trackId: string, deviceId: string, patch: Partial<Device>) => void;
  updateDeviceParams: (trackId: string, deviceId: string, paramsPatch: Record<string, any>) => void;

  // Standout Features: Render Clips, Stems, Audio-to-MIDI, VST Render
  freezeTrack: (trackId: string) => Promise<void>;
  unfreezeTrack: (trackId: string) => void;
  flattenTrack: (trackId: string) => Promise<void>;
  bounceClipToNewTrack: (trackId: string, clipId: string) => Promise<void>;
  consolidateClip: (trackId: string, clipId: string) => Promise<void>;
  separateClipStems: (trackId: string, clipId: string, engine?: 'auto' | 'demucs' | 'dsp') => Promise<void>;
  convertClipAudioToMidi: (trackId: string, clipId: string, mode: 'melody' | 'harmony' | 'drums') => Promise<void>;
  applyVstToClip: (trackId: string, clipId: string, deviceId: string) => Promise<void>;

  // Project Save / Load & Mixdown Export
  exportMixdown: (format: 'wav' | 'mp3') => Promise<void>;
  saveProjectToFile: () => void;
  loadProjectFromFile: (file: File) => Promise<void>;
}

function getSnapshot(s: DawState): ProjectSnapshot {
  return {
    name: s.projectName,
    bpm: s.bpm,
    timeSignature: [...s.timeSignature] as [number, number],
    loopEnabled: s.loopEnabled,
    loopStartBeat: s.loopStartBeat,
    loopEndBeat: s.loopEndBeat,
    masterVolume: s.masterTrack.volume,
    masterTrack: JSON.parse(JSON.stringify(s.masterTrack)),
    tracks: cloneTracks(s.tracks),
  };
}

function syncEngineFromState(s: DawState) {
  audioEngine.setTransportConfig({
    bpm: s.bpm,
    loopEnabled: s.loopEnabled,
    loopStartBeat: s.loopStartBeat,
    loopEndBeat: s.loopEndBeat,
    metronomeEnabled: s.metronomeEnabled,
    masterVolume: s.masterTrack.volume,
  });
  audioEngine.syncMaster(s.masterTrack);
  audioEngine.syncTracks(s.tracks);
}

const initialTracks = buildStarterTracks();
const initialMasterTrack = buildDefaultMasterTrack();

export const useDawStore = create<DawState>((set, get) => ({
  projectName: 'Neon Session 01',
  bpm: 124,
  timeSignature: [4, 4],
  isPlaying: false,
  isRecording: false,
  loopEnabled: false,
  loopStartBeat: 0,
  loopEndBeat: 16,
  metronomeEnabled: false,
  masterVolume: initialMasterTrack.volume,
  masterTrack: initialMasterTrack,

  tracks: initialTracks,
  assets: {},
  selectedTrackId: initialTracks[1].id,
  selectedClipId: initialTracks[1].clips[0].id,
  bottomTab: 'devices',
  snapGrid: '1/16',
  pixelsPerBeat: 56,
  browserOpen: true,
  pluginSidebarOpen: true,
  qwertyMidiEnabled: true,
  midiInputs: [],

  backendHealth: null,
  vstPlugins: [],
  jobs: [],
  toastMessage: null,

  past: [],
  future: [],

  notify: (text, tone = 'info') => {
    set({ toastMessage: { text, tone } });
    window.setTimeout(() => {
      if (get().toastMessage?.text === text) {
        set({ toastMessage: null });
      }
    }, 4500);
  },
  clearToast: () => set({ toastMessage: null }),

  initStarterAssets: () => {
    const state = get();
    if (Object.keys(state.assets).length > 0) return;

    const offlineCtx = new OfflineAudioContext(2, 44100, 44100);
    const fullLoopBuf = generateStarterAudioBuffer(offlineCtx, 'full-loop', state.bpm);
    const fullAsset = audioAssets.set('asset_starter_full', fullLoopBuf, 'Neon Full Mix Loop.wav');

    const arpBuf = generateStarterAudioBuffer(offlineCtx, 'synth-arp', state.bpm);
    const arpAsset = audioAssets.set('asset_starter_arp', arpBuf, 'Neon Synth Arp.wav');

    const drumBuf = generateStarterAudioBuffer(offlineCtx, 'drum-break', state.bpm);
    const drumAsset = audioAssets.set('asset_starter_drums', drumBuf, 'Electronic Drum Break.wav');

    const tracks = state.tracks.map((t) => {
      if (t.id === 'trk_audio' && t.clips.length === 0) {
        const clip: AudioClip = {
          id: 'clip_audio_starter',
          trackId: t.id,
          type: 'audio',
          name: 'Neon Full Mix Loop',
          startBeat: 0,
          durationBeats: 8,
          color: t.color,
          audioAssetId: fullAsset.id,
          offsetSec: 0,
          gain: 0.95,
          fadeInBeats: 0,
          fadeOutBeats: 0.125,
          pitchSemitones: 0,
          playbackRate: 1,
        };
        return { ...t, clips: [clip] };
      }
      return t;
    });

    set({
      tracks,
      assets: {
        [fullAsset.id]: fullAsset,
        [arpAsset.id]: arpAsset,
        [drumAsset.id]: drumAsset,
      },
    });
    syncEngineFromState(get());
  },

  refreshBackendStatus: async () => {
    const health = await fetchBackendHealth();
    const vst = health ? await fetchVstPlugins() : { available: false, plugins: [] };
    set({
      backendHealth: health,
      vstPlugins: vst.plugins,
    });
  },

  pushHistory: () => {
    const s = get();
    const snap = getSnapshot(s);
    const past = [...s.past.slice(-29), snap];
    set({ past, future: [] });
  },

  undo: () => {
    const s = get();
    if (s.past.length === 0) return;
    const prev = s.past[s.past.length - 1];
    const curr = getSnapshot(s);
    set({
      projectName: prev.name,
      bpm: prev.bpm,
      timeSignature: prev.timeSignature,
      loopEnabled: prev.loopEnabled,
      loopStartBeat: prev.loopStartBeat,
      loopEndBeat: prev.loopEndBeat,
      masterVolume: prev.masterTrack?.volume ?? prev.masterVolume,
      masterTrack: prev.masterTrack
        ? JSON.parse(JSON.stringify(prev.masterTrack))
        : s.masterTrack,
      tracks: cloneTracks(prev.tracks),
      past: s.past.slice(0, -1),
      future: [curr, ...s.future.slice(0, 29)],
    });
    syncEngineFromState(get());
    get().notify('Undo', 'info');
  },

  redo: () => {
    const s = get();
    if (s.future.length === 0) return;
    const next = s.future[0];
    const curr = getSnapshot(s);
    set({
      projectName: next.name,
      bpm: next.bpm,
      timeSignature: next.timeSignature,
      loopEnabled: next.loopEnabled,
      loopStartBeat: next.loopStartBeat,
      loopEndBeat: next.loopEndBeat,
      masterVolume: next.masterTrack?.volume ?? next.masterVolume,
      masterTrack: next.masterTrack
        ? JSON.parse(JSON.stringify(next.masterTrack))
        : s.masterTrack,
      tracks: cloneTracks(next.tracks),
      past: [...s.past.slice(-29), curr],
      future: s.future.slice(1),
    });
    syncEngineFromState(get());
    get().notify('Redo', 'info');
  },

  setProjectName: (projectName) => set({ projectName }),

  setBpm: (bpm) => {
    const clamped = Math.max(40, Math.min(240, Math.round(bpm * 10) / 10));
    set({ bpm: clamped });
    syncEngineFromState(get());
  },

  setMasterVolume: (masterVolume) => {
    const vol = Math.max(0, Math.min(1.5, masterVolume));
    set((s) => ({
      masterVolume: vol,
      masterTrack: { ...s.masterTrack, volume: vol },
    }));
    syncEngineFromState(get());
  },

  updateMasterTrack: (patch) => {
    set((s) => {
      const nextMaster = { ...s.masterTrack, ...patch };
      return {
        masterTrack: nextMaster,
        masterVolume: nextMaster.volume,
      };
    });
    syncEngineFromState(get());
  },

  togglePlay: async () => {
    const s = get();
    await audioEngine.init();
    syncEngineFromState(s);
    if (s.isPlaying) {
      audioEngine.pause();
      set({ isPlaying: false });
    } else {
      await audioEngine.play();
      set({ isPlaying: true });
    }
  },

  stopTransport: () => {
    const s = get();
    if (s.isRecording) {
      get().toggleRecord();
    }
    audioEngine.stop();
    set({ isPlaying: false });
  },

  seekBeat: (beat) => {
    audioEngine.seek(beat);
  },

  stepPlayhead: (deltaBeats) => {
    audioEngine.nudgePlayhead(deltaBeats);
  },

  returnPlayheadToStart: () => {
    audioEngine.seek(0);
  },

  toggleLoop: () => {
    set((s) => ({ loopEnabled: !s.loopEnabled }));
    syncEngineFromState(get());
  },

  setLoopRange: (loopStartBeat, loopEndBeat) => {
    const start = Math.max(0, loopStartBeat);
    const end = Math.max(start + 1, loopEndBeat);
    set({ loopStartBeat: start, loopEndBeat: end });
    syncEngineFromState(get());
  },

  toggleMetronome: () => {
    set((s) => ({ metronomeEnabled: !s.metronomeEnabled }));
    syncEngineFromState(get());
  },

  toggleRecord: async () => {
    const s = get();
    if (!s.isRecording) {
      await audioEngine.init();
      syncEngineFromState(s);
      const armedAudio = s.tracks.find((t) => t.armed && t.type === 'audio');
      const startBeat = audioEngine.getPlayheadBeat();

      if (armedAudio) {
        try {
          await audioEngine.startAudioRecording(armedAudio.id, startBeat);
        } catch (err: any) {
          get().notify(err?.message || 'Could not access microphone', 'error');
          return;
        }
      }
      if (!s.isPlaying) {
        await audioEngine.play(startBeat);
      }
      set({ isRecording: true, isPlaying: true });
      get().notify(
        armedAudio
          ? `Recording audio on "${armedAudio.name}"...`
          : 'Recording live MIDI on armed MIDI tracks...',
        'info'
      );
    } else {
      const rec = await audioEngine.stopAudioRecording();
      set({ isRecording: false });
      if (rec) {
        get().pushHistory();
        const assetId = uid('rec');
        const asset = audioAssets.set(assetId, rec.buffer, `Take ${new Date().toLocaleTimeString()}`);
        const durBeats = Math.max(0.5, (rec.buffer.duration * get().bpm) / 60);
        const clipId = uid('clip');
        set((st) => ({
          assets: { ...st.assets, [assetId]: asset },
          tracks: st.tracks.map((t) =>
            t.id === rec.trackId
              ? {
                  ...t,
                  clips: [
                    ...t.clips,
                    {
                      id: clipId,
                      trackId: t.id,
                      type: 'audio',
                      name: asset.name,
                      startBeat: Math.round(rec.startBeat * 4) / 4,
                      durationBeats: durBeats,
                      color: t.color,
                      audioAssetId: assetId,
                      offsetSec: 0,
                      gain: 1,
                      fadeInBeats: 0.05,
                      fadeOutBeats: 0.05,
                      pitchSemitones: 0,
                      playbackRate: 1,
                    },
                  ],
                }
              : t
          ),
          selectedTrackId: rec.trackId,
          selectedClipId: clipId,
        }));
        syncEngineFromState(get());
        get().notify('Recorded audio clip added to arrangement!', 'success');
      }
    }
  },

  setSnapGrid: (snapGrid) => set({ snapGrid }),
  setPixelsPerBeat: (pixelsPerBeat) => set({ pixelsPerBeat: Math.max(20, Math.min(180, pixelsPerBeat)) }),
  setBottomTab: (bottomTab) => set({ bottomTab }),
  toggleBrowser: () => set((s) => ({ browserOpen: !s.browserOpen })),
  togglePluginSidebar: () => set((s) => ({ pluginSidebarOpen: !s.pluginSidebarOpen })),
  toggleQwertyMidi: () => set((s) => ({ qwertyMidiEnabled: !s.qwertyMidiEnabled })),
  setMidiInputs: (midiInputs) => set({ midiInputs }),

  selectTrack: (trackId) => {
    if (trackId === 'trk_master') {
      set({ selectedTrackId: 'trk_master', selectedClipId: null, bottomTab: 'devices' });
      return;
    }
    const trk = get().tracks.find((t) => t.id === trackId);
    set((s) => ({
      selectedTrackId: trackId,
      selectedClipId:
        trk && trk.clips.some((c) => c.id === s.selectedClipId)
          ? s.selectedClipId
          : trk?.clips[0]?.id ?? null,
    }));
  },

  selectClip: (trackId, clipId, openClipTab = false) => {
    set((s) => ({
      selectedTrackId: trackId,
      selectedClipId: clipId,
      bottomTab: openClipTab ? 'clip' : s.bottomTab,
    }));
  },

  addTrack: (type, name) => {
    get().pushHistory();
    const s = get();
    const id = uid('trk');
    const color = TRACK_COLORS[s.tracks.length % TRACK_COLORS.length];
    const track: Track = {
      id,
      name: name || (type === 'midi' ? `MIDI ${s.tracks.length + 1}` : `Audio ${s.tracks.length + 1}`),
      type,
      color,
      volume: 0.85,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      height: 86,
      devices: type === 'midi' ? [createDevice('polysynth')] : [createDevice('eq3')],
      clips: [],
    };
    set({
      tracks: [...s.tracks, track],
      selectedTrackId: id,
      selectedClipId: null,
    });
    syncEngineFromState(get());
    return id;
  },

  deleteTrack: (trackId) => {
    get().pushHistory();
    set((s) => {
      const tracks = s.tracks.filter((t) => t.id !== trackId);
      return {
        tracks,
        selectedTrackId: s.selectedTrackId === trackId ? tracks[0]?.id ?? null : s.selectedTrackId,
        selectedClipId: s.selectedTrackId === trackId ? null : s.selectedClipId,
      };
    });
    syncEngineFromState(get());
  },

  updateTrack: (trackId, patch) => {
    set((s) => ({
      tracks: s.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
    }));
    syncEngineFromState(get());
  },

  addMidiClip: (trackId, startBeat, durationBeats = 4) => {
    get().pushHistory();
    const trk = get().tracks.find((t) => t.id === trackId);
    const clipId = uid('clip');
    const clip: MidiClip = {
      id: clipId,
      trackId,
      type: 'midi',
      name: `${trk?.name || 'MIDI'} Clip`,
      startBeat: Math.max(0, startBeat),
      durationBeats,
      color: trk?.color || '#22d3ee',
      notes: [],
    };
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId ? { ...t, clips: [...t.clips, clip] } : t
      ),
      selectedTrackId: trackId,
      selectedClipId: clipId,
      bottomTab: 'clip',
    }));
    syncEngineFromState(get());
    return clipId;
  },

  importAudioFileToTrack: async (file, trackId, startBeat = 0) => {
    const ctx = await audioEngine.init();
    const arr = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    get().pushHistory();

    let targetTrackId = trackId;
    const existing = get().tracks.find((t) => t.id === targetTrackId);
    if (!existing || existing.type !== 'audio') {
      targetTrackId = get().addTrack('audio', file.name.replace(/\.[^.]+$/, ''));
    }

    const assetId = uid('ast');
    const asset = audioAssets.set(assetId, decoded, file.name);
    const durBeats = Math.max(0.5, (decoded.duration * get().bpm) / 60);
    const trk = get().tracks.find((t) => t.id === targetTrackId)!;
    const clipId = uid('clip');

    const clip: AudioClip = {
      id: clipId,
      trackId: targetTrackId!,
      type: 'audio',
      name: file.name.replace(/\.[^.]+$/, ''),
      startBeat: Math.max(0, startBeat),
      durationBeats: durBeats,
      color: trk.color,
      audioAssetId: assetId,
      offsetSec: 0,
      gain: 1,
      fadeInBeats: 0,
      fadeOutBeats: 0,
      pitchSemitones: 0,
      playbackRate: 1,
    };

    set((s) => ({
      assets: { ...s.assets, [assetId]: asset },
      tracks: s.tracks.map((t) =>
        t.id === targetTrackId ? { ...t, clips: [...t.clips, clip] } : t
      ),
      selectedTrackId: targetTrackId!,
      selectedClipId: clipId,
    }));
    syncEngineFromState(get());
    get().notify(`Imported "${file.name}"`, 'success');
  },

  addStarterSampleToTrack: (kind, trackId, startBeat = 0) => {
    const s = get();
    const map: Record<typeof kind, { assetId: string; title: string }> = {
      'full-loop': { assetId: 'asset_starter_full', title: 'Neon Full Mix Loop' },
      'synth-arp': { assetId: 'asset_starter_arp', title: 'Neon Synth Arp' },
      'drum-break': { assetId: 'asset_starter_drums', title: 'Electronic Drum Break' },
    };
    const chosen = map[kind];
    if (!audioAssets.has(chosen.assetId)) {
      get().initStarterAssets();
    }
    const buf = audioAssets.get(chosen.assetId);
    if (!buf) return;

    get().pushHistory();
    let targetTrackId = trackId;
    const existing = get().tracks.find((t) => t.id === targetTrackId);
    if (!existing || existing.type !== 'audio') {
      targetTrackId = get().addTrack('audio', chosen.title);
    }
    const trk = get().tracks.find((t) => t.id === targetTrackId)!;
    const clipId = uid('clip');
    const clip: AudioClip = {
      id: clipId,
      trackId: targetTrackId!,
      type: 'audio',
      name: chosen.title,
      startBeat,
      durationBeats: Math.max(1, (buf.duration * get().bpm) / 60),
      color: trk.color,
      audioAssetId: chosen.assetId,
      offsetSec: 0,
      gain: 0.95,
      fadeInBeats: 0,
      fadeOutBeats: 0.1,
      pitchSemitones: 0,
      playbackRate: 1,
    };
    set((st) => ({
      tracks: st.tracks.map((t) =>
        t.id === targetTrackId ? { ...t, muted: false, clips: [...t.clips, clip] } : t
      ),
      selectedTrackId: targetTrackId!,
      selectedClipId: clipId,
    }));
    syncEngineFromState(get());
  },

  updateClip: (trackId, clipId, patch) => {
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              clips: t.clips.map((c) => (c.id === clipId ? ({ ...c, ...patch } as Clip) : c)),
            }
          : t
      ),
    }));
    syncEngineFromState(get());
  },

  moveClip: (fromTrackId, toTrackId, clipId, newStartBeat) => {
    const s = get();
    const fromTrk = s.tracks.find((t) => t.id === fromTrackId);
    const toTrk = s.tracks.find((t) => t.id === toTrackId);
    const clip = fromTrk?.clips.find((c) => c.id === clipId);
    if (!fromTrk || !toTrk || !clip) return;
    if (fromTrk.type !== toTrk.type) return;

    const clamped = Math.max(0, newStartBeat);
    if (fromTrackId === toTrackId) {
      get().updateClip(fromTrackId, clipId, { startBeat: clamped });
      return;
    }

    get().pushHistory();
    const moved: Clip = { ...clip, trackId: toTrackId, startBeat: clamped, color: toTrk.color };
    set((st) => ({
      tracks: st.tracks.map((t) => {
        if (t.id === fromTrackId) return { ...t, clips: t.clips.filter((c) => c.id !== clipId) };
        if (t.id === toTrackId) return { ...t, clips: [...t.clips, moved] };
        return t;
      }),
      selectedTrackId: toTrackId,
      selectedClipId: clipId,
    }));
    syncEngineFromState(get());
  },

  deleteClip: (trackId, clipId) => {
    get().pushHistory();
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId ? { ...t, clips: t.clips.filter((c) => c.id !== clipId) } : t
      ),
      selectedClipId: s.selectedClipId === clipId ? null : s.selectedClipId,
    }));
    syncEngineFromState(get());
  },

  duplicateClip: (trackId, clipId) => {
    const trk = get().tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!trk || !clip) return;
    get().pushHistory();
    const newId = uid('clip');
    const copy: Clip = JSON.parse(JSON.stringify(clip));
    copy.id = newId;
    copy.startBeat = clip.startBeat + clip.durationBeats;
    if (copy.type === 'midi') {
      copy.notes = copy.notes.map((n) => ({ ...n, id: uid('n') }));
    }
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId ? { ...t, clips: [...t.clips, copy] } : t
      ),
      selectedClipId: newId,
    }));
    syncEngineFromState(get());
  },

  splitClipAtBeat: (trackId, clipId, beat) => {
    const trk = get().tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!trk || !clip) return;
    const rel = beat - clip.startBeat;
    if (rel <= 0.125 || rel >= clip.durationBeats - 0.125) return;

    get().pushHistory();
    const beatsPerSec = get().bpm / 60;
    const rightId = uid('clip');

    if (clip.type === 'audio') {
      const left: AudioClip = { ...clip, durationBeats: rel };
      const rate = (clip.playbackRate || 1) * Math.pow(2, (clip.pitchSemitones || 0) / 12);
      const right: AudioClip = {
        ...clip,
        id: rightId,
        startBeat: beat,
        durationBeats: clip.durationBeats - rel,
        offsetSec: (clip.offsetSec || 0) + (rel / beatsPerSec) * rate,
      };
      set((s) => ({
        tracks: s.tracks.map((t) =>
          t.id === trackId
            ? { ...t, clips: t.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])) }
            : t
        ),
        selectedClipId: rightId,
      }));
    } else {
      const leftNotes = clip.notes
        .filter((n) => n.startBeat < rel)
        .map((n) => ({ ...n, durationBeats: Math.min(n.durationBeats, rel - n.startBeat) }));
      const rightNotes = clip.notes
        .filter((n) => n.startBeat >= rel)
        .map((n) => ({ ...n, id: uid('n'), startBeat: n.startBeat - rel }));
      const left: MidiClip = { ...clip, durationBeats: rel, notes: leftNotes };
      const right: MidiClip = {
        ...clip,
        id: rightId,
        startBeat: beat,
        durationBeats: clip.durationBeats - rel,
        notes: rightNotes,
      };
      set((s) => ({
        tracks: s.tracks.map((t) =>
          t.id === trackId
            ? { ...t, clips: t.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])) }
            : t
        ),
        selectedClipId: rightId,
      }));
    }
    syncEngineFromState(get());
    get().notify('Clip split at playhead', 'info');
  },

  reverseAudioClip: (trackId, clipId) => {
    const trk = get().tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!clip || clip.type !== 'audio') return;
    get().pushHistory();
    get().updateClip(trackId, clipId, { reversed: !clip.reversed } as Partial<AudioClip>);
  },

  toggleClipLoop: (trackId, clipId) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!clip) return;
    get().pushHistory();
    const nextLoop = !clip.loop;
    let loopLen = clip.loopLengthBeats;
    if (nextLoop && (!loopLen || loopLen <= 0.25)) {
      if (clip.type === 'audio') {
        const asset = s.assets[clip.audioAssetId];
        const rate = (clip.playbackRate || 1) * Math.pow(2, (clip.pitchSemitones || 0) / 12);
        const assetBeats = asset ? ((asset.durationSec / rate) * s.bpm) / 60 : clip.durationBeats;
        loopLen = Math.max(0.5, Math.min(clip.durationBeats, assetBeats));
      } else {
        loopLen = Math.max(0.5, clip.durationBeats);
      }
    }
    get().updateClip(trackId, clipId, {
      loop: nextLoop,
      loopLengthBeats: loopLen,
    });
    get().notify(
      nextLoop
        ? `Clip loop ON (${(loopLen ?? clip.durationBeats).toFixed(2)} beats) — drag ◀ / ▶ arrows to extend!`
        : 'Clip loop OFF',
      'info'
    );
  },

  addMidiNote: (trackId, clipId, note) => {
    get().pushHistory();
    const newNote: MidiNote = { ...note, id: uid('n') };
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === clipId && c.type === 'midi'
                  ? { ...c, notes: [...c.notes, newNote] }
                  : c
              ),
            }
          : t
      ),
    }));
    syncEngineFromState(get());
  },

  updateMidiNote: (trackId, clipId, noteId, patch) => {
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === clipId && c.type === 'midi'
                  ? {
                      ...c,
                      notes: c.notes.map((n) => (n.id === noteId ? { ...n, ...patch } : n)),
                    }
                  : c
              ),
            }
          : t
      ),
    }));
    syncEngineFromState(get());
  },

  deleteMidiNote: (trackId, clipId, noteId) => {
    get().pushHistory();
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === clipId && c.type === 'midi'
                  ? { ...c, notes: c.notes.filter((n) => n.id !== noteId) }
                  : c
              ),
            }
          : t
      ),
    }));
    syncEngineFromState(get());
  },

  addDeviceToTrack: (trackId, type, vstPlugin) => {
    if (trackId === 'trk_master' && (type === 'polysynth' || type === 'drumrack')) {
      get().notify('Instruments cannot be placed on the Master Track — only Audio FX & VSTs.', 'error');
      return;
    }
    get().pushHistory();
    const dev = createDevice(type);
    if (type === 'vst3' && vstPlugin && dev.type === 'vst3') {
      dev.name = vstPlugin.name;
      dev.params.pluginName = vstPlugin.name;
      dev.params.pluginPath = vstPlugin.path;
      dev.params.format = vstPlugin.format;
    }

    if (trackId === 'trk_master') {
      set((s) => ({
        masterTrack: {
          ...s.masterTrack,
          devices: [...s.masterTrack.devices, dev],
        },
        selectedTrackId: 'trk_master',
        bottomTab: 'devices',
      }));
      syncEngineFromState(get());
      return;
    }

    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        // Replace existing instrument if adding an instrument
        if (type === 'polysynth' || type === 'drumrack') {
          const rest = t.devices.filter((d) => d.type !== 'polysynth' && d.type !== 'drumrack');
          return { ...t, devices: [dev, ...rest] };
        }
        return { ...t, devices: [...t.devices, dev] };
      }),
      selectedTrackId: trackId,
      bottomTab: 'devices',
    }));
    syncEngineFromState(get());
  },

  removeDeviceFromTrack: (trackId, deviceId) => {
    get().pushHistory();
    if (trackId === 'trk_master') {
      set((s) => ({
        masterTrack: {
          ...s.masterTrack,
          devices: s.masterTrack.devices.filter((d) => d.id !== deviceId),
        },
      }));
      syncEngineFromState(get());
      return;
    }
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId ? { ...t, devices: t.devices.filter((d) => d.id !== deviceId) } : t
      ),
    }));
    syncEngineFromState(get());
  },

  reorderDevices: (trackId, fromIdx, toIdx) => {
    get().pushHistory();
    if (trackId === 'trk_master') {
      set((s) => {
        const arr = [...s.masterTrack.devices];
        const [moved] = arr.splice(fromIdx, 1);
        arr.splice(toIdx, 0, moved);
        return { masterTrack: { ...s.masterTrack, devices: arr } };
      });
      syncEngineFromState(get());
      return;
    }
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const arr = [...t.devices];
        const [moved] = arr.splice(fromIdx, 1);
        arr.splice(toIdx, 0, moved);
        return { ...t, devices: arr };
      }),
    }));
    syncEngineFromState(get());
  },

  updateDevice: (trackId, deviceId, patch) => {
    if (trackId === 'trk_master') {
      set((s) => ({
        masterTrack: {
          ...s.masterTrack,
          devices: s.masterTrack.devices.map((d) =>
            d.id === deviceId ? ({ ...d, ...patch } as Device) : d
          ),
        },
      }));
      syncEngineFromState(get());
      return;
    }
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              devices: t.devices.map((d) => (d.id === deviceId ? ({ ...d, ...patch } as Device) : d)),
            }
          : t
      ),
    }));
    syncEngineFromState(get());
  },

  updateDeviceParams: (trackId, deviceId, paramsPatch) => {
    if (trackId === 'trk_master') {
      set((s) => ({
        masterTrack: {
          ...s.masterTrack,
          devices: s.masterTrack.devices.map((d) =>
            d.id === deviceId
              ? ({ ...d, params: { ...d.params, ...paramsPatch } } as Device)
              : d
          ),
        },
      }));
      syncEngineFromState(get());
      return;
    }
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              devices: t.devices.map((d) =>
                d.id === deviceId
                  ? ({ ...d, params: { ...d.params, ...paramsPatch } } as Device)
                  : d
              ),
            }
          : t
      ),
    }));
    syncEngineFromState(get());
  },

  // ==================== CLIP RENDERING (FREEZE / FLATTEN / BOUNCE / CONSOLIDATE) ====================

  freezeTrack: async (trackId) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    if (!trk || trk.frozen || trk.clips.length === 0) {
      get().notify('Track has no clips to freeze.', 'error');
      return;
    }

    const jobId = uid('job');
    set((st) => ({
      jobs: [...st.jobs, { id: jobId, kind: 'render', label: `Freezing "${trk.name}"`, progress: 25, status: 'running' }],
    }));

    try {
      const ctx = await audioEngine.init();
      const startBeat = Math.min(...trk.clips.map((c) => c.startBeat));
      const endBeat = Math.max(...trk.clips.map((c) => c.startBeat + c.durationBeats));
      const rendered = await renderTrackRangeOffline(trk, startBeat, endBeat, s.bpm, {
        includeFx: true,
        tailSec: 0.8,
        decodeCtx: ctx,
      });

      get().pushHistory();
      const assetId = uid('frz');
      const asset = audioAssets.set(assetId, rendered, `${trk.name} [Frozen].wav`);
      const frozenClip: AudioClip = {
        id: uid('clip'),
        trackId: trk.id,
        type: 'audio',
        name: `${trk.name} [Frozen]`,
        startBeat,
        durationBeats: (rendered.duration * s.bpm) / 60,
        color: '#38bdf8',
        audioAssetId: assetId,
        offsetSec: 0,
        gain: 1,
        fadeInBeats: 0,
        fadeOutBeats: 0,
        pitchSemitones: 0,
        playbackRate: 1,
      };

      set((st) => ({
        assets: { ...st.assets, [assetId]: asset },
        tracks: st.tracks.map((t) =>
          t.id === trackId
            ? {
                ...t,
                frozen: true,
                frozenBackup: {
                  originalType: t.type,
                  originalClips: JSON.parse(JSON.stringify(t.clips)),
                  originalDevices: JSON.parse(JSON.stringify(t.devices)),
                },
                type: 'audio',
                clips: [frozenClip],
              }
            : t
        ),
        selectedClipId: frozenClip.id,
        jobs: st.jobs.filter((j) => j.id !== jobId),
      }));
      syncEngineFromState(get());
      get().notify(`Froze "${trk.name}" — Instrument & FX baked to audio!`, 'success');
    } catch (err: any) {
      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`Freeze failed: ${err?.message || err}`, 'error');
    }
  },

  unfreezeTrack: (trackId) => {
    const trk = get().tracks.find((t) => t.id === trackId);
    if (!trk || !trk.frozen || !trk.frozenBackup) return;
    get().pushHistory();
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId && t.frozenBackup
          ? {
              ...t,
              frozen: false,
              type: t.frozenBackup.originalType,
              clips: t.frozenBackup.originalClips,
              devices: t.frozenBackup.originalDevices,
              frozenBackup: undefined,
            }
          : t
      ),
    }));
    syncEngineFromState(get());
    get().notify(`Unfroze "${trk.name}"`, 'info');
  },

  flattenTrack: async (trackId) => {
    const trk = get().tracks.find((t) => t.id === trackId);
    if (!trk) return;
    if (!trk.frozen) {
      await get().freezeTrack(trackId);
    }
    const updated = get().tracks.find((t) => t.id === trackId);
    if (!updated || !updated.frozen) return;

    get().pushHistory();
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              frozen: false,
              frozenBackup: undefined,
              type: 'audio',
              devices: [createDevice('eq3')],
              clips: t.clips.map((c) => ({
                ...c,
                name: c.name.replace(' [Frozen]', ' [Flattened]'),
                color: t.color,
              })),
            }
          : t
      ),
    }));
    syncEngineFromState(get());
    get().notify(`Flattened "${trk.name}" permanently to Audio`, 'success');
  },

  bounceClipToNewTrack: async (trackId, clipId) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!trk || !clip) return;

    const jobId = uid('job');
    set((st) => ({
      jobs: [...st.jobs, { id: jobId, kind: 'render', label: `Rendering "${clip.name}"`, progress: 30, status: 'running' }],
    }));

    try {
      const ctx = await audioEngine.init();
      const rendered = await renderClipOffline(trk, clip, s.bpm, {
        includeFx: true,
        tailSec: 0.6,
        decodeCtx: ctx,
      });

      get().pushHistory();
      const assetId = uid('bnc');
      const asset = audioAssets.set(assetId, rendered, `${clip.name} [Render].wav`);
      const newTrackId = uid('trk');
      const color = TRACK_COLORS[s.tracks.length % TRACK_COLORS.length];
      const newClipId = uid('clip');

      const newClip: AudioClip = {
        id: newClipId,
        trackId: newTrackId,
        type: 'audio',
        name: `${clip.name} [Render]`,
        startBeat: clip.startBeat,
        durationBeats: (rendered.duration * s.bpm) / 60,
        color,
        audioAssetId: assetId,
        offsetSec: 0,
        gain: 1,
        fadeInBeats: 0,
        fadeOutBeats: 0,
        pitchSemitones: 0,
        playbackRate: 1,
      };

      const newTrack: Track = {
        id: newTrackId,
        name: `${clip.name} Bounce`,
        type: 'audio',
        color,
        volume: 0.88,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        frozen: false,
        height: 86,
        devices: [createDevice('eq3')],
        clips: [newClip],
      };

      set((st) => ({
        assets: { ...st.assets, [assetId]: asset },
        tracks: [...st.tracks, newTrack],
        selectedTrackId: newTrackId,
        selectedClipId: newClipId,
        jobs: st.jobs.filter((j) => j.id !== jobId),
      }));
      syncEngineFromState(get());
      get().notify(`Rendered "${clip.name}" to new audio track!`, 'success');
    } catch (err: any) {
      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`Render failed: ${err?.message || err}`, 'error');
    }
  },

  consolidateClip: async (trackId, clipId) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!trk || !clip) return;

    const jobId = uid('job');
    set((st) => ({
      jobs: [...st.jobs, { id: jobId, kind: 'render', label: `Consolidating "${clip.name}"`, progress: 40, status: 'running' }],
    }));

    try {
      const rendered = await renderClipOffline(trk, clip, s.bpm, {
        includeFx: false,
        tailSec: 0,
      });

      get().pushHistory();
      const assetId = uid('con');
      const asset = audioAssets.set(assetId, rendered, `${clip.name} [Consolidated].wav`);
      const newClip: AudioClip = {
        id: clip.id,
        trackId: trk.id,
        type: 'audio',
        name: `${clip.name} [Consolidated]`,
        startBeat: clip.startBeat,
        durationBeats: clip.durationBeats,
        color: clip.color,
        audioAssetId: assetId,
        offsetSec: 0,
        gain: 1,
        fadeInBeats: 0,
        fadeOutBeats: 0,
        pitchSemitones: 0,
        playbackRate: 1,
        reversed: false,
      };

      set((st) => ({
        assets: { ...st.assets, [assetId]: asset },
        tracks: st.tracks.map((t) =>
          t.id === trackId
            ? {
                ...t,
                type: 'audio',
                clips: t.clips.map((c) => (c.id === clipId ? newClip : c)),
              }
            : t
        ),
        jobs: st.jobs.filter((j) => j.id !== jobId),
      }));
      syncEngineFromState(get());
      get().notify(`Consolidated "${clip.name}" (Cmd+J)`, 'success');
    } catch (err: any) {
      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`Consolidate failed: ${err?.message || err}`, 'error');
    }
  },

  // ==================== STEM SEPARATOR (4-STEM) ====================

  separateClipStems: async (trackId, clipId, engine = 'auto') => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!trk || !clip) return;

    const jobId = uid('stemjob');
    const setJob = (patch: Partial<BackendJob>) =>
      set((st) => ({
        jobs: st.jobs.map((j) => (j.id === jobId ? { ...j, ...patch } : j)),
      }));

    set((st) => ({
      jobs: [
        ...st.jobs,
        {
          id: jobId,
          kind: 'stems',
          label: `Separating Stems: ${clip.name}`,
          progress: 5,
          status: 'running',
          message: 'Preparing clip WAV...',
        },
      ],
    }));

    try {
      const ctx = await audioEngine.init();
      // If MIDI clip or trimmed audio, render cleanly first
      let buf: AudioBuffer;
      if (clip.type === 'audio' && !clip.reversed && clip.offsetSec === 0 && clip.pitchSemitones === 0) {
        const direct = audioAssets.get(clip.audioAssetId);
        buf = direct || (await renderClipOffline(trk, clip, s.bpm, { includeFx: false, tailSec: 0 }));
      } else {
        buf = await renderClipOffline(trk, clip, s.bpm, { includeFx: true, tailSec: 0.25 });
      }

      const wavArr = encodeAudioBufferToWav(buf);
      const wavBlob = new Blob([wavArr], { type: 'audio/wav' });
      const remoteJobId = await startStemSeparationJob(wavBlob, engine);

      let result = await pollStemJob(remoteJobId);
      while (result.status === 'running') {
        setJob({ progress: result.progress, message: result.message });
        await new Promise((r) => setTimeout(r, 700));
        result = await pollStemJob(remoteJobId);
      }

      if (result.status === 'error' || !result.stems) {
        throw new Error(result.error || 'Stem separation failed');
      }

      setJob({ progress: 96, message: 'Decoding 4 separated stems into tracks...' });

      const stemMeta: Array<{ key: 'vocals' | 'drums' | 'bass' | 'other'; label: string; color: string }> = [
        { key: 'vocals', label: 'Vocals', color: '#ec4899' },
        { key: 'drums', label: 'Drums', color: '#f43f5e' },
        { key: 'bass', label: 'Bass', color: '#f59e0b' },
        { key: 'other', label: 'Other', color: '#22d3ee' },
      ];

      const newAssets: Record<string, AudioAsset> = {};
      const newTracks: Track[] = [];

      for (const sm of stemMeta) {
        const b64 = result.stems[sm.key];
        if (!b64) continue;
        const rawArr = base64ToArrayBuffer(b64);
        const decoded = await ctx.decodeAudioData(rawArr.slice(0));
        const assetId = uid(`stem_${sm.key}`);
        newAssets[assetId] = audioAssets.set(assetId, decoded, `${clip.name} — ${sm.label}.wav`);

        const newTrkId = uid('trk');
        const newClip: AudioClip = {
          id: uid('clip'),
          trackId: newTrkId,
          type: 'audio',
          name: `${clip.name} [${sm.label}]`,
          startBeat: clip.startBeat,
          durationBeats: clip.durationBeats,
          color: sm.color,
          audioAssetId: assetId,
          offsetSec: 0,
          gain: 1,
          fadeInBeats: 0,
          fadeOutBeats: 0,
          pitchSemitones: 0,
          playbackRate: 1,
        };

        newTracks.push({
          id: newTrkId,
          name: `${sm.label} (${clip.name.slice(0, 12)})`,
          type: 'audio',
          color: sm.color,
          volume: 0.9,
          pan: 0,
          muted: false,
          solo: false,
          armed: false,
          frozen: false,
          height: 82,
          devices: [createDevice('eq3')],
          clips: [newClip],
        });
      }

      get().pushHistory();
      set((st) => ({
        assets: { ...st.assets, ...newAssets },
        tracks: [
          ...st.tracks.map((t) =>
            t.id === trackId
              ? {
                  ...t,
                  clips: t.clips.map((c) => (c.id === clipId ? { ...c, muted: true } : c)),
                }
              : t
          ),
          ...newTracks,
        ],
        selectedTrackId: newTracks[0]?.id ?? st.selectedTrackId,
        selectedClipId: newTracks[0]?.clips[0]?.id ?? st.selectedClipId,
        jobs: st.jobs.filter((j) => j.id !== jobId),
      }));
      syncEngineFromState(get());
      get().notify(
        `Separated 4 stems (${result.engine || 'engine'}) and muted original clip!`,
        'success'
      );
    } catch (err: any) {
      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`Stem separation error: ${err?.message || err}`, 'error');
    }
  },

  // ==================== AUDIO TO MIDI (MELODY / HARMONY / DRUMS) ====================

  convertClipAudioToMidi: async (trackId, clipId, mode) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!trk || !clip) return;

    const jobId = uid('a2m');
    set((st) => ({
      jobs: [
        ...st.jobs,
        {
          id: jobId,
          kind: 'audio-to-midi',
          label: `Audio → MIDI (${mode}): ${clip.name}`,
          progress: 35,
          status: 'running',
          message: `Analyzing ${mode} pitch & transients...`,
        },
      ],
    }));

    try {
      const buf = await renderClipOffline(trk, clip, s.bpm, { includeFx: false, tailSec: 0 });
      const wavArr = encodeAudioBufferToWav(buf);
      const wavBlob = new Blob([wavArr], { type: 'audio/wav' });
      const res = await requestAudioToMidi(wavBlob, mode, s.bpm);

      get().pushHistory();
      const newTrkId = uid('trk');
      const newClipId = uid('clip');
      const color = mode === 'drums' ? '#f43f5e' : mode === 'harmony' ? '#a855f7' : '#22d3ee';

      const notes: MidiNote[] = res.notes.map((n) => ({
        id: uid('n'),
        pitch: n.pitch,
        startBeat: n.startBeat,
        durationBeats: n.durationBeats,
        velocity: n.velocity,
      }));

      const newClip: MidiClip = {
        id: newClipId,
        trackId: newTrkId,
        type: 'midi',
        name: `${clip.name} [${mode.toUpperCase()} MIDI]`,
        startBeat: clip.startBeat,
        durationBeats: clip.durationBeats,
        color,
        notes,
      };

      const newTrack: Track = {
        id: newTrkId,
        name: `MIDI ${mode[0].toUpperCase() + mode.slice(1)} (${clip.name.slice(0, 10)})`,
        type: 'midi',
        color,
        volume: 0.85,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        frozen: false,
        height: 86,
        devices: [createDevice(mode === 'drums' ? 'drumrack' : 'polysynth')],
        clips: [newClip],
      };

      set((st) => ({
        tracks: [...st.tracks, newTrack],
        selectedTrackId: newTrkId,
        selectedClipId: newClipId,
        bottomTab: 'clip',
        jobs: st.jobs.filter((j) => j.id !== jobId),
      }));
      syncEngineFromState(get());
      get().notify(`Extracted ${notes.length} ${mode} MIDI notes!`, 'success');
    } catch (err: any) {
      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`Audio-to-MIDI error: ${err?.message || err}`, 'error');
    }
  },

  // ==================== VST3 / AU BACKEND PROCESSING ====================

  applyVstToClip: async (trackId, clipId, deviceId) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    const dev = trk?.devices.find((d) => d.id === deviceId) as VST3Device | undefined;
    if (!trk || !clip || !dev || dev.type !== 'vst3' || !dev.params.pluginPath) {
      get().notify('Select a clip and a loaded VST3/AU plugin first.', 'error');
      return;
    }

    const jobId = uid('vstjob');
    set((st) => ({
      jobs: [
        ...st.jobs,
        {
          id: jobId,
          kind: 'vst-process',
          label: `Processing ${dev.params.pluginName}`,
          progress: 40,
          status: 'running',
        },
      ],
    }));

    try {
      const ctx = await audioEngine.init();
      const rawBuf = await renderClipOffline(trk, clip, s.bpm, { includeFx: false, tailSec: 0.4 });
      const wavArr = encodeAudioBufferToWav(rawBuf);
      const wavBlob = new Blob([wavArr], { type: 'audio/wav' });
      const paramMap: Record<string, string | number | boolean> = {};
      dev.params.parameters.forEach((p) => {
        paramMap[p.name] = p.rawValue !== undefined ? p.rawValue : p.value;
      });
      const processedArr = await processAudioWithVst(
        wavBlob,
        dev.params.pluginPath,
        paramMap,
        dev.params.mix
      );
      const decoded = await ctx.decodeAudioData(processedArr.slice(0));

      get().pushHistory();
      const assetId = uid('vst');
      const asset = audioAssets.set(assetId, decoded, `${clip.name} [${dev.params.pluginName}].wav`);
      const newClip: AudioClip = {
        id: uid('clip'),
        trackId: trk.id,
        type: 'audio',
        name: `${clip.name} [${dev.params.pluginName}]`,
        startBeat: clip.startBeat,
        durationBeats: (decoded.duration * s.bpm) / 60,
        color: trk.color,
        audioAssetId: assetId,
        offsetSec: 0,
        gain: 1,
        fadeInBeats: 0,
        fadeOutBeats: 0,
        pitchSemitones: 0,
        playbackRate: 1,
      };

      // Place processed clip on a new audio track so original isn't lost
      const outTrackId = uid('trk');
      const outTrack: Track = {
        id: outTrackId,
        name: `${dev.params.pluginName} Render`,
        type: 'audio',
        color: '#f59e0b',
        volume: 0.9,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        frozen: false,
        height: 86,
        devices: [createDevice('eq3')],
        clips: [{ ...newClip, trackId: outTrackId }],
      };

      set((st) => ({
        assets: { ...st.assets, [assetId]: asset },
        tracks: [...st.tracks, outTrack],
        selectedTrackId: outTrackId,
        selectedClipId: newClip.id,
        jobs: st.jobs.filter((j) => j.id !== jobId),
      }));
      syncEngineFromState(get());
      get().notify(`Rendered clip through ${dev.params.pluginName}!`, 'success');
    } catch (err: any) {
      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`VST processing error: ${err?.message || err}`, 'error');
    }
  },

  // ==================== EXPORT & PROJECT SAVE / LOAD ====================

  exportMixdown: async (format) => {
    const s = get();
    const jobId = uid('exp');
    set((st) => ({
      jobs: [
        ...st.jobs,
        {
          id: jobId,
          kind: 'render',
          label: `Exporting ${format.toUpperCase()} Mixdown`,
          progress: 35,
          status: 'running',
        },
      ],
    }));

    try {
      const maxEnd = Math.max(
        s.loopEnabled ? s.loopEndBeat : 16,
        ...s.tracks.flatMap((t) => t.clips.map((c) => c.startBeat + c.durationBeats))
      );
      const startBeat = s.loopEnabled ? s.loopStartBeat : 0;
      const endBeat = s.loopEnabled ? s.loopEndBeat : maxEnd;

      const mixBuf = await renderFullMixdownOffline(
        s.tracks,
        startBeat,
        endBeat,
        s.bpm,
        s.masterTrack
      );
      const wavArr = encodeAudioBufferToWav(mixBuf);
      let blob = new Blob([wavArr], { type: 'audio/wav' });
      let ext = 'wav';

      if (format === 'mp3') {
        blob = await convertWavToMp3(blob, 256);
        ext = 'mp3';
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${s.projectName.replace(/[^a-z0-9-_]+/gi, '_')}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);

      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`Exported ${a.download}!`, 'success');
    } catch (err: any) {
      set((st) => ({ jobs: st.jobs.filter((j) => j.id !== jobId) }));
      get().notify(`Export failed: ${err?.message || err}`, 'error');
    }
  },

  saveProjectToFile: () => {
    const s = get();
    const referencedAssets = new Set<string>();
    s.tracks.forEach((t) => {
      t.clips.forEach((c) => {
        if (c.type === 'audio') referencedAssets.add(c.audioAssetId);
      });
    });

    const embeddedAudio: Record<string, { name: string; wavBase64: string }> = {};
    referencedAssets.forEach((id) => {
      const buf = audioAssets.get(id);
      const meta = s.assets[id];
      if (buf) {
        const wav = encodeAudioBufferToWav(buf);
        embeddedAudio[id] = {
          name: meta?.name || `${id}.wav`,
          wavBase64: arrayBufferToBase64(wav),
        };
      }
    });

    const payload = {
      version: 1,
      snapshot: getSnapshot(s),
      embeddedAudio,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${s.projectName.replace(/[^a-z0-9-_]+/gi, '_')}.dawsome`;
    a.click();
    URL.revokeObjectURL(url);
    get().notify(`Saved ${a.download}`, 'success');
  },

  loadProjectFromFile: async (file) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed?.snapshot?.tracks) {
        throw new Error('Invalid .dawsome project file');
      }
      const ctx = await audioEngine.init();
      const loadedAssets: Record<string, AudioAsset> = {};

      if (parsed.embeddedAudio) {
        for (const [id, entry] of Object.entries<any>(parsed.embeddedAudio)) {
          const arr = base64ToArrayBuffer(entry.wavBase64);
          const decoded = await ctx.decodeAudioData(arr.slice(0));
          loadedAssets[id] = audioAssets.set(id, decoded, entry.name || `${id}.wav`);
        }
      }

      const snap: ProjectSnapshot = parsed.snapshot;
      set((st) => ({
        projectName: snap.name || 'Loaded Session',
        bpm: snap.bpm || 120,
        timeSignature: snap.timeSignature || [4, 4],
        loopEnabled: snap.loopEnabled ?? true,
        loopStartBeat: snap.loopStartBeat ?? 0,
        loopEndBeat: snap.loopEndBeat ?? 16,
        masterVolume: snap.masterTrack?.volume ?? snap.masterVolume ?? 0.85,
        masterTrack: snap.masterTrack ?? {
          ...buildDefaultMasterTrack(),
          volume: snap.masterVolume ?? 0.85,
        },
        tracks: snap.tracks,
        assets: { ...st.assets, ...loadedAssets },
        selectedTrackId: snap.tracks[0]?.id ?? null,
        selectedClipId: snap.tracks[0]?.clips[0]?.id ?? null,
        past: [],
        future: [],
      }));
      syncEngineFromState(get());
      get().notify(`Loaded project "${snap.name}"`, 'success');
    } catch (err: any) {
      get().notify(`Load failed: ${err?.message || err}`, 'error');
    }
  },
}));
