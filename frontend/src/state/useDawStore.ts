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
  ArrangementMarker,
  AudioAsset,
  AudioClip,
  AutomationLane,
  AutomationTarget,
  BackendJob,
  BottomDockTab,
  Clip,
  Device,
  DeviceType,
  GrossBeatDevice,
  LaunchQuantize,
  LFOToolDevice,
  MacroMapping,
  MasterTrack,
  MidiCCMapping,
  MidiClip,
  MidiNote,
  ProjectSnapshot,
  SessionScene,
  SnapGrid,
  TakeLane,
  Track,
  TrackMacroRack,
  TrackType,
  VST3Device,
  VSTPluginDescriptor,
  WorkspaceView,
} from '../types/daw';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  encodeAudioBufferToWav,
  generateStarterAudioBuffer,
} from '../utils/audioUtils';
import { createDevice, TRACK_COLORS, uid } from '../utils/dawDefaults';
import { isInstrumentType, isMidiFxType } from '../utils/midiFxUtils';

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
      sessionSlots: [
        {
          id: 'sclip_drums_0',
          trackId: drumTrackId,
          type: 'midi',
          name: 'Kick + Hats Intro',
          startBeat: 0,
          durationBeats: 4,
          color: '#f43f5e',
          notes: drumNotes.filter((n) => n.startBeat < 4 && (n.pitch === 36 || n.pitch === 42)).map((n) => ({ ...n, id: uid('sn') })),
        },
        {
          id: 'sclip_drums_1',
          trackId: drumTrackId,
          type: 'midi',
          name: 'Electro Groove',
          startBeat: 0,
          durationBeats: 8,
          color: '#f43f5e',
          notes: drumNotes.map((n) => ({ ...n, id: uid('sn') })),
        },
        null,
        {
          id: 'sclip_drums_3',
          trackId: drumTrackId,
          type: 'midi',
          name: 'Peak Ratchet Beat',
          startBeat: 0,
          durationBeats: 4,
          color: '#fb7185',
          notes: [
            ...drumNotes.filter((n) => n.startBeat < 4).map((n) => ({ ...n, id: uid('sn') })),
            { id: uid('sn'), pitch: 42, startBeat: 3.5, durationBeats: 0.5, velocity: 0.9, repeats: 4 },
          ],
        },
      ],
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
      sends: { ret_a: 0.24, ret_b: 0.1 },
      height: 86,
      devices: [polyChords, lfoSidechain, createDevice('reverb')],
      sessionSlots: [
        {
          id: 'sclip_chords_0',
          trackId: chordTrackId,
          type: 'midi',
          name: 'Am7 Swell',
          startBeat: 0,
          durationBeats: 4,
          color: '#22d3ee',
          notes: chordNotes.filter((n) => n.startBeat < 4).map((n) => ({ ...n, id: uid('sn') })),
        },
        {
          id: 'sclip_chords_1',
          trackId: chordTrackId,
          type: 'midi',
          name: 'Full Progression',
          startBeat: 0,
          durationBeats: 8,
          color: '#22d3ee',
          notes: chordNotes.map((n) => ({ ...n, id: uid('sn') })),
        },
        {
          id: 'sclip_chords_2',
          trackId: chordTrackId,
          type: 'midi',
          name: 'Warm Pad Hold',
          startBeat: 0,
          durationBeats: 8,
          color: '#38bdf8',
          notes: [57, 60, 64, 67].map((p) => ({ id: uid('sn'), pitch: p, startBeat: 0, durationBeats: 8, velocity: 0.72 })),
        },
        {
          id: 'sclip_chords_3',
          trackId: chordTrackId,
          type: 'midi',
          name: 'Peak Stabs',
          startBeat: 0,
          durationBeats: 8,
          color: '#06b6d4',
          notes: chordNotes.map((n) => ({ ...n, id: uid('sn'), durationBeats: 0.75, velocity: 0.92 })),
        },
      ],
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
      sends: { ret_a: 0.16, ret_b: 0.28 },
      height: 86,
      devices: [polyLead, grossBeat, createDevice('delay')],
      sessionSlots: [
        null,
        {
          id: 'sclip_lead_1',
          trackId: leadTrackId,
          type: 'midi',
          name: 'Synth Arp A',
          startBeat: 0,
          durationBeats: 8,
          color: '#a855f7',
          notes: leadNotes.map((n) => ({ ...n, id: uid('sn') })),
        },
        {
          id: 'sclip_lead_2',
          trackId: leadTrackId,
          type: 'midi',
          name: 'Sparse Echoes',
          startBeat: 0,
          durationBeats: 8,
          color: '#c084fc',
          notes: leadNotes.filter((_, idx) => idx % 3 === 0).map((n) => ({ ...n, id: uid('sn'), durationBeats: 1.0 })),
        },
        {
          id: 'sclip_lead_3',
          trackId: leadTrackId,
          type: 'midi',
          name: 'High Octave Arp',
          startBeat: 0,
          durationBeats: 8,
          color: '#e879f9',
          notes: leadNotes.map((n) => ({ ...n, id: uid('sn'), pitch: n.pitch + 12 })),
        },
      ],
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
    {
      id: 'ret_a',
      name: 'A-Reverb',
      type: 'return',
      returnLabel: 'A',
      color: '#34d399',
      volume: 0.85,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      height: 54,
      devices: [
        (() => {
          const rv = createDevice('reverb');
          if (rv.type === 'reverb') {
            rv.params.decay = 3.6;
            rv.params.mix = 1.0;
            rv.params.damping = 6400;
          }
          return rv;
        })(),
        createDevice('eq3'),
      ],
      clips: [],
    },
    {
      id: 'ret_b',
      name: 'B-Delay',
      type: 'return',
      returnLabel: 'B',
      color: '#f59e0b',
      volume: 0.85,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      height: 54,
      devices: [
        (() => {
          const dl = createDevice('delay');
          if (dl.type === 'delay') {
            dl.params.sync = true;
            dl.params.syncRate = '1/8';
            dl.params.feedback = 0.48;
            dl.params.pingPong = true;
            dl.params.mix = 1.0;
          }
          return dl;
        })(),
      ],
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
  swingAmount: number; // 0..100%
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
  workspaceView: WorkspaceView;
  automationMode: boolean;
  scenes: SessionScene[];
  markers: ArrangementMarker[];
  launchQuantize: LaunchQuantize;
  midiLearnMode: boolean;
  midiLearnTarget: Omit<MidiCCMapping, 'id' | 'cc' | 'channel'> | null;
  midiMappings: MidiCCMapping[];
  tracks: Track[];
  assets: Record<string, AudioAsset>;
  selectedTrackId: string | null;
  selectedTrackIds: string[];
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
  setSwingAmount: (swing: number) => void;
  tapTempo: () => void;
  setWorkspaceView: (view: WorkspaceView) => void;
  toggleAutomationMode: () => void;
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
  selectTrack: (trackId: string, opts?: { multi?: boolean }) => void;
  selectClip: (trackId: string, clipId: string, openClipTab?: boolean) => void;

  // Arrangement Cue Markers & Comping Take Lanes
  addMarker: (beat: number, name?: string) => void;
  renameMarker: (markerId: string, name: string) => void;
  deleteMarker: (markerId: string) => void;
  toggleTakeLanes: (trackId: string) => void;
  addTakeLaneFromCurrent: (trackId: string, name?: string) => void;
  promoteTakeClipToMain: (trackId: string, takeLaneId: string, clipId: string) => void;
  deleteTakeLane: (trackId: string, takeLaneId: string) => void;

  // Track 8-Macro Perform Rack & MIDI CC Learn & Tempo Automation & Templates
  toggleTrackMacroRack: (trackId: string) => void;
  setTrackMacroValue: (trackId: string, macroIdx: number, value: number) => void;
  addTrackMacroMapping: (trackId: string, mapping: Omit<MacroMapping, 'id'>) => void;
  removeTrackMacroMapping: (trackId: string, mappingId: string) => void;
  randomizeTrackMacros: (trackId: string) => void;
  toggleMidiLearnMode: () => void;
  armMidiLearnTarget: (target: Omit<MidiCCMapping, 'id' | 'cc' | 'channel'> | null) => void;
  bindMidiCC: (cc: number, channel: number) => boolean;
  handleIncomingMidiCC: (cc: number, value01: number, channel?: number) => void;
  removeMidiMapping: (mappingId: string) => void;
  upsertTempoAutomationPoint: (beat: number, bpmVal: number, pointId?: string) => void;
  deleteTempoAutomationPoint: (pointId: string) => void;
  toggleTempoAutomation: () => void;
  loadGenreTemplate: (template: 'synthwave' | 'trap' | 'house' | 'ambient' | 'blank') => void;

  // Session View Clip Launcher
  setLaunchQuantize: (q: LaunchQuantize) => void;
  launchSessionSlot: (trackId: string, sceneIdx: number) => Promise<void>;
  launchScene: (sceneIdx: number) => Promise<void>;
  stopSessionTrack: (trackId: string) => void;
  backToArrangement: () => void;
  addScene: (name?: string) => void;
  deleteScene: (sceneIdx: number) => void;
  createSessionClip: (trackId: string, sceneIdx: number) => void;
  deleteSessionSlot: (trackId: string, sceneIdx: number) => void;
  captureSceneToArrangement: (sceneIdx: number) => void;

  // Tracks, Submixes, Returns & Automation
  addTrack: (type: TrackType, name?: string) => string;
  addReturnTrack: (name?: string) => string;
  deleteTrack: (trackId: string) => void;
  updateTrack: (trackId: string, patch: Partial<Track>) => void;
  setTrackSend: (trackId: string, returnTrackId: string, amount: number) => void;
  setTrackAutomationTarget: (trackId: string, target: AutomationTarget) => void;
  upsertAutomationPoint: (trackId: string, target: AutomationTarget, beat: number, value: number, pointId?: string) => void;
  deleteAutomationPoint: (trackId: string, target: AutomationTarget, pointId: string) => void;
  clearAutomationLane: (trackId: string, target: AutomationTarget) => void;
  toggleAutomationLaneEnabled: (trackId: string, target: AutomationTarget) => void;
  createSubmixFromTracks: (trackIds: string[], name?: string) => string;
  assignTrackToSubmix: (trackId: string, submixId: string | null) => void;
  unpackSubmix: (submixId: string) => void;
  toggleSubmixCollapsed: (submixId: string) => void;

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

  // Standout Features: Render Clips, Stems, Audio-to-MIDI, VST Render, Slice to Drum Rack
  sliceAssetToDrumRack: (audioAssetId: string, slices?: number) => Promise<void>;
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
    swingAmount: s.swingAmount,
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
    swingAmount: s.swingAmount,
    loopEnabled: s.loopEnabled,
    loopStartBeat: s.loopStartBeat,
    loopEndBeat: s.loopEndBeat,
    metronomeEnabled: s.metronomeEnabled,
    masterVolume: s.masterTrack.volume,
  });
  audioEngine.syncMaster(s.masterTrack);
  audioEngine.syncTracks(s.tracks);
}

const tapTempoTimestamps: number[] = [];

const initialTracks = buildStarterTracks();
const initialMasterTrack = buildDefaultMasterTrack();

export const useDawStore = create<DawState>((set, get) => ({
  projectName: 'Neon Session 01',
  bpm: 124,
  swingAmount: 0,
  timeSignature: [4, 4],
  isPlaying: false,
  isRecording: false,
  loopEnabled: false,
  loopStartBeat: 0,
  loopEndBeat: 16,
  metronomeEnabled: false,
  masterVolume: initialMasterTrack.volume,
  masterTrack: initialMasterTrack,

  workspaceView: 'arrangement',
  automationMode: false,
  scenes: [
    { id: 'scn_0', name: '1 • Intro', color: '#22d3ee' },
    { id: 'scn_1', name: '2 • Main Groove', color: '#a855f7' },
    { id: 'scn_2', name: '3 • Breakdown', color: '#38bdf8' },
    { id: 'scn_3', name: '4 • Peak Drop', color: '#f43f5e' },
  ],
  markers: [
    { id: 'mkr_0', beat: 0, name: 'Intro', color: '#22d3ee' },
    { id: 'mkr_1', beat: 8, name: 'Groove A', color: '#a855f7' },
    { id: 'mkr_2', beat: 16, name: 'Drop / Chorus', color: '#f43f5e' },
  ],
  launchQuantize: '1bar',
  midiLearnMode: false,
  midiLearnTarget: null,
  midiMappings: [],
  tracks: initialTracks,
  assets: {},
  selectedTrackId: initialTracks[1].id,
  selectedTrackIds: [initialTracks[1].id],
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

  setSwingAmount: (swing) => {
    const clamped = Math.max(0, Math.min(100, Math.round(swing)));
    set({ swingAmount: clamped });
    syncEngineFromState(get());
  },

  tapTempo: () => {
    const now = performance.now();
    if (
      tapTempoTimestamps.length > 0 &&
      now - tapTempoTimestamps[tapTempoTimestamps.length - 1] > 2400
    ) {
      tapTempoTimestamps.length = 0;
    }
    tapTempoTimestamps.push(now);
    if (tapTempoTimestamps.length > 5) tapTempoTimestamps.shift();
    if (tapTempoTimestamps.length >= 2) {
      let sum = 0;
      for (let i = 1; i < tapTempoTimestamps.length; i++) {
        sum += tapTempoTimestamps[i] - tapTempoTimestamps[i - 1];
      }
      const avgMs = sum / (tapTempoTimestamps.length - 1);
      const bpm = Math.max(40, Math.min(240, Math.round(60000 / avgMs)));
      get().setBpm(bpm);
    }
  },

  setWorkspaceView: (workspaceView) => set({ workspaceView }),

  toggleAutomationMode: () => set((s) => ({ automationMode: !s.automationMode })),

  // ==================== ARRANGEMENT MARKERS & COMPING TAKE LANES ====================

  addMarker: (beat, name) => {
    const snapped = Math.max(0, Math.round(beat * 4) / 4);
    const colors = ['#22d3ee', '#a855f7', '#f43f5e', '#10b981', '#f59e0b'];
    set((s) => ({
      markers: [
        ...s.markers,
        {
          id: uid('mkr'),
          beat: snapped,
          name: name || `Section ${s.markers.length + 1}`,
          color: colors[s.markers.length % colors.length],
        },
      ].sort((a, b) => a.beat - b.beat),
    }));
  },

  renameMarker: (markerId, name) => {
    set((s) => ({
      markers: s.markers.map((m) => (m.id === markerId ? { ...m, name } : m)),
    }));
  },

  deleteMarker: (markerId) => {
    set((s) => ({
      markers: s.markers.filter((m) => m.id !== markerId),
    }));
  },

  toggleTakeLanes: (trackId) => {
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const hasLanes = (t.takeLanes?.length ?? 0) > 0;
        const nextLanes: TakeLane[] = hasLanes
          ? t.takeLanes!
          : [
              {
                id: uid('take'),
                name: 'Take 1 (Original)',
                clips: JSON.parse(JSON.stringify(t.clips)).map((c: Clip) => ({ ...c, id: uid('tclip') })),
              },
            ];
        return {
          ...t,
          takeLanes: nextLanes,
          takeLanesExpanded: !t.takeLanesExpanded,
        };
      }),
    }));
  },

  addTakeLaneFromCurrent: (trackId, name) => {
    get().pushHistory();
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const existing = t.takeLanes || [];
        const newTake: TakeLane = {
          id: uid('take'),
          name: name || `Take ${existing.length + 1}`,
          clips: JSON.parse(JSON.stringify(t.clips)).map((c: Clip) => ({
            ...c,
            id: uid('tclip'),
            notes: c.type === 'midi' ? c.notes.map((n) => ({ ...n, id: uid('tn') })) : undefined,
          })),
        };
        return { ...t, takeLanes: [...existing, newTake], takeLanesExpanded: true };
      }),
    }));
    get().notify('Snapshotted track clips into a new Comping Take Lane', 'success');
  },

  promoteTakeClipToMain: (trackId, takeLaneId, clipId) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const lane = trk?.takeLanes?.find((l) => l.id === takeLaneId);
    const takeClip = lane?.clips.find((c) => c.id === clipId);
    if (!trk || !takeClip) return;

    get().pushHistory();
    const promoted: Clip = JSON.parse(JSON.stringify(takeClip));
    promoted.id = uid('clip');
    if (promoted.type === 'midi') {
      promoted.notes = promoted.notes.map((n) => ({ ...n, id: uid('n') }));
    }
    const pStart = promoted.startBeat;
    const pEnd = pStart + promoted.durationBeats;

    // Replace overlapping clips on main lane cleanly
    const filteredMain = trk.clips.filter(
      (c) => c.startBeat + c.durationBeats <= pStart + 0.01 || c.startBeat >= pEnd - 0.01
    );
    set((st) => ({
      tracks: st.tracks.map((t) =>
        t.id === trackId ? { ...t, clips: [...filteredMain, promoted] } : t
      ),
      selectedClipId: promoted.id,
    }));
    syncEngineFromState(get());
    get().notify(`Comped "${promoted.name}" from ${lane?.name} into Main Lane!`, 'success');
  },

  deleteTakeLane: (trackId, takeLaneId) => {
    get().pushHistory();
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? { ...t, takeLanes: (t.takeLanes || []).filter((l) => l.id !== takeLaneId) }
          : t
      ),
    }));
  },

  // ==================== TRACK 8-MACRO RACK & MIDI CC LEARN ====================

  toggleTrackMacroRack: (trackId) => {
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const defaultRack: TrackMacroRack = t.macroRack || {
          enabled: false,
          values: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
          labels: ['Cutoff', 'Resonance', 'Space', 'Drive', 'Motion', 'Tone', 'Width', 'Perform'],
          mappings: [],
        };
        return {
          ...t,
          macroRack: { ...defaultRack, enabled: !defaultRack.enabled },
        };
      }),
    }));
    syncEngineFromState(get());
  },

  setTrackMacroValue: (trackId, macroIdx, value) => {
    const clamped = Math.max(0, Math.min(1, value));
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId || !t.macroRack) return t;
        const values = [...t.macroRack.values];
        values[macroIdx] = clamped;
        return { ...t, macroRack: { ...t.macroRack, values } };
      }),
    }));
    syncEngineFromState(get());
  },

  addTrackMacroMapping: (trackId, mapping) => {
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const rack: TrackMacroRack = t.macroRack || {
          enabled: true,
          values: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
          labels: ['Cutoff', 'Resonance', 'Space', 'Drive', 'Motion', 'Tone', 'Width', 'Perform'],
          mappings: [],
        };
        return {
          ...t,
          macroRack: {
            ...rack,
            enabled: true,
            mappings: [...rack.mappings, { ...mapping, id: uid('mac') }],
          },
        };
      }),
    }));
    syncEngineFromState(get());
  },

  removeTrackMacroMapping: (trackId, mappingId) => {
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId || !t.macroRack) return t;
        return {
          ...t,
          macroRack: {
            ...t.macroRack,
            mappings: t.macroRack.mappings.filter((m) => m.id !== mappingId),
          },
        };
      }),
    }));
    syncEngineFromState(get());
  },

  randomizeTrackMacros: (trackId) => {
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId || !t.macroRack) return t;
        return {
          ...t,
          macroRack: {
            ...t.macroRack,
            values: t.macroRack.values.map(() => Math.round(Math.random() * 100) / 100),
          },
        };
      }),
    }));
    syncEngineFromState(get());
  },

  toggleMidiLearnMode: () => {
    set((s) => ({
      midiLearnMode: !s.midiLearnMode,
      midiLearnTarget: !s.midiLearnMode ? s.midiLearnTarget : null,
    }));
  },

  armMidiLearnTarget: (target) => {
    set({ midiLearnTarget: target });
    if (target) {
      get().notify(`MIDI Learn armed for "${target.label}" — twist any MIDI CC knob!`, 'info');
    }
  },

  bindMidiCC: (cc, channel) => {
    const s = get();
    if (!s.midiLearnMode || !s.midiLearnTarget) return false;
    const target = s.midiLearnTarget;
    const mapping: MidiCCMapping = {
      id: uid('cc'),
      cc,
      channel,
      ...target,
    };
    set({
      midiMappings: [
        ...s.midiMappings.filter((m) => !(m.cc === cc && m.targetKind === target.targetKind && m.trackId === target.trackId)),
        mapping,
      ],
      midiLearnTarget: null,
    });
    get().notify(`Mapped Hardware MIDI CC #${cc} → ${target.label}`, 'success');
    return true;
  },

  handleIncomingMidiCC: (cc, value01, channel = -1) => {
    const s = get();
    if (s.midiLearnMode && s.midiLearnTarget) {
      get().bindMidiCC(cc, channel);
      return;
    }
    const matches = s.midiMappings.filter((m) => m.cc === cc);
    for (const m of matches) {
      if (m.targetKind === 'masterVolume') {
        get().setMasterVolume(value01 * 1.4);
      } else if (m.targetKind === 'trackVolume') {
        get().updateTrack(m.trackId, { volume: value01 * 1.4 });
      } else if (m.targetKind === 'trackPan') {
        get().updateTrack(m.trackId, { pan: value01 * 2 - 1 });
      } else if (m.targetKind === 'trackSendA') {
        const retA = s.tracks.find((t) => t.type === 'return');
        if (retA) get().setTrackSend(m.trackId, retA.id, value01);
      } else if (m.targetKind === 'macro' && typeof m.macroIndex === 'number') {
        get().setTrackMacroValue(m.trackId, m.macroIndex, value01);
      }
    }
  },

  removeMidiMapping: (mappingId) => {
    set((s) => ({
      midiMappings: s.midiMappings.filter((m) => m.id !== mappingId),
    }));
  },

  // ==================== MASTER TEMPO AUTOMATION ====================

  upsertTempoAutomationPoint: (beat, bpmVal, pointId) => {
    const clampedBeat = Math.max(0, Math.min(128, Math.round(beat * 4) / 4));
    const norm = Math.max(0, Math.min(1, (bpmVal - 60) / 140)); // 60..200 BPM
    set((s) => {
      const pts = [...(s.masterTrack.tempoAutomation || [])];
      if (pointId) {
        const idx = pts.findIndex((p) => p.id === pointId);
        if (idx >= 0) pts[idx] = { ...pts[idx], beat: clampedBeat, value: norm };
        else pts.push({ id: pointId, beat: clampedBeat, value: norm });
      } else {
        pts.push({ id: uid('tp'), beat: clampedBeat, value: norm });
      }
      pts.sort((a, b) => a.beat - b.beat);
      return {
        masterTrack: { ...s.masterTrack, tempoAutomationEnabled: true, tempoAutomation: pts },
      };
    });
    syncEngineFromState(get());
  },

  deleteTempoAutomationPoint: (pointId) => {
    set((s) => ({
      masterTrack: {
        ...s.masterTrack,
        tempoAutomation: (s.masterTrack.tempoAutomation || []).filter((p) => p.id !== pointId),
      },
    }));
    syncEngineFromState(get());
  },

  toggleTempoAutomation: () => {
    set((s) => ({
      masterTrack: {
        ...s.masterTrack,
        tempoAutomationEnabled: !s.masterTrack.tempoAutomationEnabled,
      },
    }));
    syncEngineFromState(get());
  },

  // ==================== ONE-CLICK GENRE STARTER TEMPLATES ====================

  loadGenreTemplate: (template) => {
    get().pushHistory();
    audioEngine.stop();
    audioEngine.stopAllSessionClips();

    if (template === 'synthwave') {
      const tracks = buildStarterTracks();
      set({
        projectName: 'Neon Synthwave 124',
        bpm: 124,
        swingAmount: 0,
        tracks,
        selectedTrackId: tracks[1].id,
        selectedTrackIds: [tracks[1].id],
        selectedClipId: tracks[1].clips[0]?.id ?? null,
        isPlaying: false,
      });
      syncEngineFromState(get());
      get().notify('Loaded Neon Synthwave Template (124 BPM)', 'success');
      return;
    }

    if (template === 'blank') {
      const t1 = uid('trk');
      const t2 = uid('trk');
      const blankTracks: Track[] = [
        {
          id: t1,
          name: 'MIDI 1 (Wavetable)',
          type: 'midi',
          color: '#22d3ee',
          volume: 0.85,
          pan: 0,
          muted: false,
          solo: false,
          armed: true,
          frozen: false,
          height: 86,
          devices: [createDevice('wavetable'), createDevice('eq8')],
          clips: [],
        },
        {
          id: t2,
          name: 'Audio 1',
          type: 'audio',
          color: '#10b981',
          volume: 0.85,
          pan: 0,
          muted: false,
          solo: false,
          armed: false,
          frozen: false,
          height: 86,
          devices: [createDevice('eq8')],
          clips: [],
        },
      ];
      set({
        projectName: 'Blank Studio',
        bpm: 120,
        swingAmount: 0,
        tracks: blankTracks,
        selectedTrackId: t1,
        selectedTrackIds: [t1],
        selectedClipId: null,
        isPlaying: false,
      });
      syncEngineFromState(get());
      get().notify('Loaded Blank Studio Template (120 BPM)', 'success');
      return;
    }

    const bpm = template === 'trap' ? 140 : template === 'house' ? 126 : 88;
    const swing = template === 'trap' ? 18 : template === 'house' ? 24 : 0;
    const drumId = uid('trk');
    const bassId = uid('trk');
    const leadId = uid('trk');

    const drumNotes: MidiNote[] = [];
    if (template === 'trap') {
      [0, 1.75, 2.5, 4, 6.25, 7.5].forEach((b) =>
        drumNotes.push({ id: uid('n'), pitch: 36, startBeat: b, durationBeats: 0.4, velocity: 0.96 })
      );
      [2, 6].forEach((b) =>
        drumNotes.push({ id: uid('n'), pitch: 38, startBeat: b, durationBeats: 0.25, velocity: 0.92 })
      );
      for (let i = 0; i < 16; i++) {
        drumNotes.push({
          id: uid('n'),
          pitch: 42,
          startBeat: i * 0.5,
          durationBeats: 0.45,
          velocity: i % 2 === 0 ? 0.78 : 0.56,
          repeats: i === 7 || i === 15 ? 4 : i === 11 ? 3 : 1,
        });
      }
    } else if (template === 'house') {
      for (let b = 0; b < 8; b++) {
        drumNotes.push({ id: uid('n'), pitch: 36, startBeat: b, durationBeats: 0.25, velocity: 0.95 });
        drumNotes.push({ id: uid('n'), pitch: 46, startBeat: b + 0.5, durationBeats: 0.35, velocity: 0.72 });
        if (b % 2 === 1) {
          drumNotes.push({ id: uid('n'), pitch: 39, startBeat: b, durationBeats: 0.25, velocity: 0.88 });
        }
      }
    } else {
      [0, 4].forEach((b) =>
        drumNotes.push({ id: uid('n'), pitch: 36, startBeat: b, durationBeats: 0.5, velocity: 0.65, chance: 0.8 })
      );
    }

    const bassInst = createDevice(template === 'trap' ? 'fmsynth' : 'wavetable');
    const leadInst = createDevice(template === 'ambient' ? 'gridsynth' : 'wavetable');
    const bassNotes: MidiNote[] =
      template === 'trap'
        ? [
            { id: uid('n'), pitch: 33, startBeat: 0, durationBeats: 1.75, velocity: 0.95 },
            { id: uid('n'), pitch: 33, startBeat: 1.75, durationBeats: 2.0, velocity: 0.9 },
            { id: uid('n'), pitch: 29, startBeat: 4, durationBeats: 2.25, velocity: 0.95 },
            { id: uid('n'), pitch: 31, startBeat: 6.25, durationBeats: 1.75, velocity: 0.92 },
          ]
        : template === 'house'
          ? [0, 0.75, 1.5, 2.5, 3.25, 4, 4.75, 5.5, 6.5, 7.25].map((b, i) => ({
              id: uid('n'),
              pitch: i < 5 ? 36 : 34,
              startBeat: b,
              durationBeats: 0.45,
              velocity: 0.88,
            }))
          : [
              { id: uid('n'), pitch: 45, startBeat: 0, durationBeats: 4, velocity: 0.75 },
              { id: uid('n'), pitch: 41, startBeat: 4, durationBeats: 4, velocity: 0.75 },
            ];

    const leadNotes: MidiNote[] =
      template === 'ambient'
        ? [57, 60, 64, 67, 71].map((p) => ({
            id: uid('n'),
            pitch: p,
            startBeat: 0,
            durationBeats: 8,
            velocity: 0.68,
          }))
        : [69, 72, 76, 74, 72, 69, 67, 69].map((p, i) => ({
            id: uid('n'),
            pitch: p,
            startBeat: i,
            durationBeats: 0.75,
            velocity: 0.82,
          }));

    const templateTracks: Track[] = [
      {
        id: drumId,
        name: template === 'trap' ? 'Trap 808 Drums' : template === 'house' ? 'House 909 Kit' : 'Soft Perc',
        type: 'midi',
        color: '#f43f5e',
        volume: 0.92,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        frozen: false,
        height: 86,
        devices: [createDevice('drumrack'), createDevice('ott')],
        clips: [
          {
            id: uid('clip'),
            trackId: drumId,
            type: 'midi',
            name: 'Beat Pattern',
            startBeat: 0,
            durationBeats: 8,
            color: '#f43f5e',
            loop: true,
            loopLengthBeats: 8,
            notes: drumNotes,
          },
        ],
      },
      {
        id: bassId,
        name: template === 'trap' ? '808 Sub FM' : 'Wavetable Bass',
        type: 'midi',
        color: '#22d3ee',
        volume: 0.82,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        frozen: false,
        height: 86,
        devices: [bassInst, createDevice('saturator'), createDevice('eq8')],
        clips: [
          {
            id: uid('clip'),
            trackId: bassId,
            type: 'midi',
            name: 'Bassline',
            startBeat: 0,
            durationBeats: 8,
            color: '#22d3ee',
            notes: bassNotes,
          },
        ],
      },
      {
        id: leadId,
        name: template === 'ambient' ? 'Grid Modular Pad' : 'Main Synth Lead',
        type: 'midi',
        color: '#a855f7',
        volume: 0.76,
        pan: 0,
        muted: false,
        solo: false,
        armed: true,
        frozen: false,
        height: 86,
        devices: [
          leadInst,
          createDevice(template === 'trap' ? 'grossbeat' : 'chorus'),
          createDevice('reverb'),
        ],
        clips: [
          {
            id: uid('clip'),
            trackId: leadId,
            type: 'midi',
            name: 'Lead Motif',
            startBeat: 0,
            durationBeats: 8,
            color: '#a855f7',
            notes: leadNotes,
          },
        ],
      },
    ];

    set({
      projectName: `${template.toUpperCase()} Session ${bpm}`,
      bpm,
      swingAmount: swing,
      tracks: templateTracks,
      selectedTrackId: leadId,
      selectedTrackIds: [leadId],
      selectedClipId: templateTracks[2].clips[0].id,
      isPlaying: false,
    });
    syncEngineFromState(get());
    get().notify(`Loaded ${template.toUpperCase()} Starter Template (${bpm} BPM)`, 'success');
  },

  setLaunchQuantize: (q) => {
    const beats =
      q === 'none' ? 0 : q === '1/4' ? 1 : q === '1/2' ? 2 : q === '2bars' ? 8 : 4;
    audioEngine.setLaunchQuantizeBeats(beats);
    set({ launchQuantize: q });
  },

  launchSessionSlot: async (trackId, sceneIdx) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    const clip = trk?.sessionSlots?.[sceneIdx];
    if (!trk || !clip) return;
    await audioEngine.init();
    syncEngineFromState(s);
    await audioEngine.launchSessionClip(trackId, sceneIdx, clip);
    set({ isPlaying: audioEngine.getIsPlaying(), selectedTrackId: trackId });
  },

  launchScene: async (sceneIdx) => {
    const s = get();
    await audioEngine.init();
    syncEngineFromState(s);
    for (const trk of s.tracks) {
      if (trk.type === 'submix' || trk.type === 'return') continue;
      const clip = trk.sessionSlots?.[sceneIdx];
      if (clip) {
        await audioEngine.launchSessionClip(trk.id, sceneIdx, clip);
      } else {
        audioEngine.stopSessionTrack(trk.id);
      }
    }
    set({ isPlaying: audioEngine.getIsPlaying() });
  },

  stopSessionTrack: (trackId) => {
    audioEngine.stopSessionTrack(trackId);
  },

  backToArrangement: () => {
    audioEngine.stopAllSessionClips();
    get().notify('Switched back to Arrangement Timeline playback', 'info');
  },

  addScene: (name) => {
    set((s) => {
      const idx = s.scenes.length;
      const colors = ['#22d3ee', '#a855f7', '#10b981', '#f43f5e', '#f59e0b'];
      return {
        scenes: [
          ...s.scenes,
          { id: uid('scn'), name: name || `${idx + 1} • Scene ${idx + 1}`, color: colors[idx % colors.length] },
        ],
      };
    });
  },

  deleteScene: (sceneIdx) => {
    set((s) => {
      if (s.scenes.length <= 1) return s;
      return {
        scenes: s.scenes.filter((_, idx) => idx !== sceneIdx),
        tracks: s.tracks.map((t) => ({
          ...t,
          sessionSlots: t.sessionSlots
            ? t.sessionSlots.filter((_, idx) => idx !== sceneIdx)
            : undefined,
        })),
      };
    });
  },

  createSessionClip: (trackId, sceneIdx) => {
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    if (!trk || trk.type !== 'midi') return;
    get().pushHistory();
    const newClip: MidiClip = {
      id: uid('sclip'),
      trackId,
      type: 'midi',
      name: `${trk.name} S${sceneIdx + 1}`,
      startBeat: 0,
      durationBeats: 4,
      color: trk.color,
      notes: [
        { id: uid('sn'), pitch: 60, startBeat: 0, durationBeats: 0.5, velocity: 0.85 },
        { id: uid('sn'), pitch: 64, startBeat: 1, durationBeats: 0.5, velocity: 0.8 },
        { id: uid('sn'), pitch: 67, startBeat: 2, durationBeats: 0.5, velocity: 0.82 },
        { id: uid('sn'), pitch: 72, startBeat: 3, durationBeats: 0.5, velocity: 0.88 },
      ],
    };
    set((st) => ({
      tracks: st.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const slots = [...(t.sessionSlots || [])];
        while (slots.length <= sceneIdx) slots.push(null);
        slots[sceneIdx] = newClip;
        return { ...t, sessionSlots: slots };
      }),
    }));
  },

  deleteSessionSlot: (trackId, sceneIdx) => {
    get().pushHistory();
    set((st) => ({
      tracks: st.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const slots = [...(t.sessionSlots || [])];
        if (sceneIdx < slots.length) slots[sceneIdx] = null;
        return { ...t, sessionSlots: slots };
      }),
    }));
  },

  captureSceneToArrangement: (sceneIdx) => {
    const s = get();
    const insertBeat = Math.round(audioEngine.getPlayheadBeat() / 4) * 4;
    get().pushHistory();
    let count = 0;
    const nextTracks = s.tracks.map((t) => {
      const sClip = t.sessionSlots?.[sceneIdx];
      if (!sClip) return t;
      count++;
      const cloned: Clip = JSON.parse(JSON.stringify(sClip));
      cloned.id = uid('clip');
      cloned.startBeat = insertBeat;
      if (cloned.type === 'midi') {
        cloned.notes = cloned.notes.map((n) => ({ ...n, id: uid('n') }));
      }
      return { ...t, clips: [...t.clips, cloned] };
    });
    set({ tracks: nextTracks });
    syncEngineFromState(get());
    get().notify(
      `Captured ${count} Session clips from "${s.scenes[sceneIdx]?.name || 'Scene'}" to Arrangement @ Bar ${insertBeat / 4 + 1}`,
      'success'
    );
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

  selectTrack: (trackId, opts) => {
    if (trackId === 'trk_master') {
      set({
        selectedTrackId: 'trk_master',
        selectedTrackIds: [],
        selectedClipId: null,
        bottomTab: 'devices',
      });
      return;
    }
    const s = get();
    const trk = s.tracks.find((t) => t.id === trackId);
    if (opts?.multi && trk && trk.type !== 'submix' && trk.type !== 'return') {
      const exists = s.selectedTrackIds.includes(trackId);
      const nextIds = exists
        ? s.selectedTrackIds.filter((id) => id !== trackId)
        : [...s.selectedTrackIds.filter((id) => {
            const found = s.tracks.find((t) => t.id === id);
            return found && found.type !== 'submix' && found.type !== 'return';
          }), trackId];
      set({
        selectedTrackId: trackId,
        selectedTrackIds: nextIds.length > 0 ? nextIds : [trackId],
      });
      return;
    }

    set((st) => ({
      selectedTrackId: trackId,
      selectedTrackIds: [trackId],
      bottomTab: trk?.type === 'submix' || trk?.type === 'return' ? 'devices' : st.bottomTab,
      selectedClipId:
        trk && trk.clips.some((c) => c.id === st.selectedClipId)
          ? st.selectedClipId
          : trk?.clips[0]?.id ?? null,
    }));
  },

  selectClip: (trackId, clipId, openClipTab = false) => {
    set((s) => ({
      selectedTrackId: trackId,
      selectedTrackIds: [trackId],
      selectedClipId: clipId,
      bottomTab: openClipTab ? 'clip' : s.bottomTab,
    }));
  },

  addTrack: (type, name) => {
    get().pushHistory();
    const s = get();
    const id = uid(type === 'submix' ? 'sub' : type === 'return' ? 'ret' : 'trk');
    const color =
      type === 'submix'
        ? '#38bdf8'
        : type === 'return'
          ? '#34d399'
          : TRACK_COLORS[s.tracks.length % TRACK_COLORS.length];
    const subCount = s.tracks.filter((t) => t.type === 'submix').length + 1;
    const retCount = s.tracks.filter((t) => t.type === 'return').length;
    const retLetter = String.fromCharCode(65 + (retCount % 26));
    const track: Track = {
      id,
      name:
        name ||
        (type === 'return'
          ? `${retLetter}-Return`
          : type === 'submix'
            ? `Submix ${subCount}`
            : type === 'midi'
              ? `MIDI ${s.tracks.length + 1}`
              : `Audio ${s.tracks.length + 1}`),
      type,
      returnLabel: type === 'return' ? retLetter : undefined,
      color,
      volume: type === 'submix' ? 1.0 : 0.85,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      collapsed: false,
      height: type === 'return' ? 54 : type === 'submix' ? 72 : 86,
      devices:
        type === 'return'
          ? [createDevice('reverb')]
          : type === 'submix'
            ? [createDevice('eq3'), createDevice('compressor')]
            : type === 'midi'
              ? [createDevice('polysynth')]
              : [createDevice('eq3')],
      clips: [],
    };
    // Insert normal/submix tracks before Return tracks so Returns stay neatly grouped at the bottom
    const firstRetIdx = s.tracks.findIndex((t) => t.type === 'return');
    const nextTracks =
      type === 'return' || firstRetIdx < 0
        ? [...s.tracks, track]
        : [...s.tracks.slice(0, firstRetIdx), track, ...s.tracks.slice(firstRetIdx)];
    set({
      tracks: nextTracks,
      selectedTrackId: id,
      selectedTrackIds: [id],
      selectedClipId: null,
      bottomTab: type === 'submix' || type === 'return' ? 'devices' : s.bottomTab,
    });
    syncEngineFromState(get());
    return id;
  },

  addReturnTrack: (name) => {
    return get().addTrack('return', name);
  },

  deleteTrack: (trackId) => {
    get().pushHistory();
    set((s) => {
      const target = s.tracks.find((t) => t.id === trackId);
      // If deleting a submix, unpack its child tracks safely rather than losing them
      const tracks = s.tracks
        .filter((t) => t.id !== trackId)
        .map((t) =>
          target?.type === 'submix' && t.parentSubmixId === trackId
            ? { ...t, parentSubmixId: null }
            : t
        );
      const nextSel = s.selectedTrackId === trackId ? tracks[0]?.id ?? null : s.selectedTrackId;
      return {
        tracks,
        selectedTrackId: nextSel,
        selectedTrackIds: nextSel ? [nextSel] : [],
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

  setTrackSend: (trackId, returnTrackId, amount) => {
    const clamped = Math.max(0, Math.min(1, amount));
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId
          ? { ...t, sends: { ...(t.sends || {}), [returnTrackId]: clamped } }
          : t
      ),
    }));
    syncEngineFromState(get());
  },

  setTrackAutomationTarget: (trackId, target) => {
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === trackId ? { ...t, activeAutomationTarget: target } : t
      ),
    }));
  },

  upsertAutomationPoint: (trackId, target, beat, value, pointId) => {
    const clampedBeat = Math.max(0, Math.min(128, Math.round(beat * 16) / 16));
    const clampedVal = Math.max(0, Math.min(1, value));
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const lanes = [...(t.automationLanes || [])];
        let idx = lanes.findIndex((l) => l.target === target);
        if (idx < 0) {
          const newLane: AutomationLane = {
            id: uid('auto'),
            target,
            enabled: true,
            points: [],
          };
          lanes.push(newLane);
          idx = lanes.length - 1;
        }
        const lane = { ...lanes[idx], points: [...lanes[idx].points] };
        if (pointId) {
          const pIdx = lane.points.findIndex((p) => p.id === pointId);
          if (pIdx >= 0) {
            lane.points[pIdx] = { ...lane.points[pIdx], beat: clampedBeat, value: clampedVal };
          } else {
            lane.points.push({ id: pointId, beat: clampedBeat, value: clampedVal });
          }
        } else {
          lane.points.push({ id: uid('ap'), beat: clampedBeat, value: clampedVal });
        }
        lane.points.sort((a, b) => a.beat - b.beat);
        lanes[idx] = lane;
        return { ...t, activeAutomationTarget: target, automationLanes: lanes };
      }),
    }));
    syncEngineFromState(get());
  },

  deleteAutomationPoint: (trackId, target, pointId) => {
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const lanes = (t.automationLanes || []).map((l) =>
          l.target === target ? { ...l, points: l.points.filter((p) => p.id !== pointId) } : l
        );
        return { ...t, automationLanes: lanes };
      }),
    }));
    syncEngineFromState(get());
  },

  clearAutomationLane: (trackId, target) => {
    get().pushHistory();
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const lanes = (t.automationLanes || []).map((l) =>
          l.target === target ? { ...l, points: [] } : l
        );
        return { ...t, automationLanes: lanes };
      }),
    }));
    syncEngineFromState(get());
  },

  toggleAutomationLaneEnabled: (trackId, target) => {
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const lanes = (t.automationLanes || []).map((l) =>
          l.target === target ? { ...l, enabled: !l.enabled } : l
        );
        return { ...t, automationLanes: lanes };
      }),
    }));
    syncEngineFromState(get());
  },

  createSubmixFromTracks: (trackIds, name) => {
    const s = get();
    const validIds = new Set(
      trackIds.filter((id) => {
        const t = s.tracks.find((tr) => tr.id === id);
        return t && t.type !== 'submix' && t.type !== 'return';
      })
    );
    if (validIds.size === 0) {
      return get().addTrack('submix', name);
    }

    get().pushHistory();
    const submixId = uid('sub');
    const subCount = s.tracks.filter((t) => t.type === 'submix').length + 1;
    const submix: Track = {
      id: submixId,
      name: name || `Submix ${subCount}`,
      type: 'submix',
      color: '#38bdf8',
      volume: 1.0,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      collapsed: false,
      height: 72,
      devices: [createDevice('eq3'), createDevice('compressor')],
      clips: [],
    };

    const firstIdx = s.tracks.findIndex((t) => validIds.has(t.id));
    const packedChildren = s.tracks
      .filter((t) => validIds.has(t.id))
      .map((t) => ({ ...t, parentSubmixId: submixId }));
    const remaining = s.tracks.filter((t) => !validIds.has(t.id));

    const insertAt = Math.min(Math.max(0, firstIdx), remaining.length);
    const nextTracks = [
      ...remaining.slice(0, insertAt),
      submix,
      ...packedChildren,
      ...remaining.slice(insertAt),
    ];

    set({
      tracks: nextTracks,
      selectedTrackId: submixId,
      selectedTrackIds: [submixId],
      selectedClipId: null,
      bottomTab: 'devices',
    });
    syncEngineFromState(get());
    get().notify(
      `Packed ${packedChildren.length} track${packedChildren.length === 1 ? '' : 's'} into "${submix.name}" — add plugins in the Device Chain!`,
      'success'
    );
    return submixId;
  },

  assignTrackToSubmix: (trackId, submixId) => {
    const s = get();
    const target = s.tracks.find((t) => t.id === trackId);
    if (!target || target.type === 'submix') return;
    if (submixId && !s.tracks.some((t) => t.id === submixId && t.type === 'submix')) return;

    get().pushHistory();
    const updatedTrack: Track = { ...target, parentSubmixId: submixId };
    const withoutTarget = s.tracks.filter((t) => t.id !== trackId);

    let nextTracks: Track[];
    if (submixId) {
      // Place directly at the end of that submix's children block
      let insertIdx = withoutTarget.findIndex((t) => t.id === submixId) + 1;
      while (insertIdx < withoutTarget.length && withoutTarget[insertIdx].parentSubmixId === submixId) {
        insertIdx++;
      }
      nextTracks = [
        ...withoutTarget.slice(0, insertIdx),
        updatedTrack,
        ...withoutTarget.slice(insertIdx),
      ];
    } else {
      // Unpack: place directly after the old submix block
      const oldSubId = target.parentSubmixId;
      let insertIdx = withoutTarget.length;
      if (oldSubId) {
        const subIdx = withoutTarget.findIndex((t) => t.id === oldSubId);
        if (subIdx >= 0) {
          insertIdx = subIdx + 1;
          while (insertIdx < withoutTarget.length && withoutTarget[insertIdx].parentSubmixId === oldSubId) {
            insertIdx++;
          }
        }
      }
      nextTracks = [
        ...withoutTarget.slice(0, insertIdx),
        updatedTrack,
        ...withoutTarget.slice(insertIdx),
      ];
    }

    set({ tracks: nextTracks });
    syncEngineFromState(get());
    const subName = submixId ? s.tracks.find((t) => t.id === submixId)?.name : null;
    get().notify(
      subName ? `Packed "${target.name}" into "${subName}"` : `Unpacked "${target.name}" from submix`,
      'info'
    );
  },

  unpackSubmix: (submixId) => {
    const s = get();
    const sub = s.tracks.find((t) => t.id === submixId && t.type === 'submix');
    if (!sub) return;
    get().pushHistory();
    const nextTracks = s.tracks
      .filter((t) => t.id !== submixId)
      .map((t) => (t.parentSubmixId === submixId ? { ...t, parentSubmixId: null } : t));

    const nextSel = nextTracks[0]?.id ?? null;
    set({
      tracks: nextTracks,
      selectedTrackId: s.selectedTrackId === submixId ? nextSel : s.selectedTrackId,
      selectedTrackIds: nextSel ? [nextSel] : [],
    });
    syncEngineFromState(get());
    get().notify(`Unpacked "${sub.name}"`, 'info');
  },

  toggleSubmixCollapsed: (submixId) => {
    set((s) => ({
      tracks: s.tracks.map((t) =>
        t.id === submixId && t.type === 'submix' ? { ...t, collapsed: !t.collapsed } : t
      ),
    }));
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
    const targetTrk = get().tracks.find((t) => t.id === trackId);
    if (
      (trackId === 'trk_master' || targetTrk?.type === 'submix' || targetTrk?.type === 'return') &&
      (isInstrumentType(type) || isMidiFxType(type))
    ) {
      get().notify(
        `Instruments & MIDI FX cannot be placed on ${
          trackId === 'trk_master'
            ? 'the Master Track'
            : targetTrk?.type === 'return'
              ? 'a Return Bus'
              : 'a Submix Bus'
        } — only Audio FX & VSTs.`,
        'error'
      );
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
        if (isMidiFxType(type)) {
          // Insert MIDI FX at the very front of the chain (before instruments, like Ableton!)
          const midiFx = t.devices.filter((d) => isMidiFxType(d.type));
          const rest = t.devices.filter((d) => !isMidiFxType(d.type));
          return { ...t, devices: [...midiFx, dev, ...rest] };
        }
        if (isInstrumentType(type)) {
          // Replace existing instrument right after any MIDI FX
          const midiFx = t.devices.filter((d) => isMidiFxType(d.type));
          const audioFx = t.devices.filter((d) => !isMidiFxType(d.type) && !isInstrumentType(d.type));
          return { ...t, devices: [...midiFx, dev, ...audioFx] };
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

  // ==================== SLICE TO DRUM RACK (ABLETON SIMPLER SLICE) ====================

  sliceAssetToDrumRack: async (audioAssetId, slices = 8) => {
    const srcBuf = audioAssets.get(audioAssetId);
    if (!srcBuf) {
      get().notify('No audio sample found to slice.', 'error');
      return;
    }
    const ctx = await audioEngine.init();
    const count = Math.max(4, Math.min(16, slices));
    const sliceFrames = Math.max(256, Math.floor(srcBuf.length / count));
    const drumDev = createDevice('drumrack');
    if (drumDev.type !== 'drumrack') return;

    const newAssets: Record<string, AudioAsset> = {};
    const midiNotes: MidiNote[] = [];
    const stepBeats = 8 / count;

    for (let i = 0; i < count; i++) {
      const startFrame = i * sliceFrames;
      const len = Math.min(sliceFrames, srcBuf.length - startFrame);
      if (len <= 0) break;
      const sliceBuf = ctx.createBuffer(srcBuf.numberOfChannels, len, srcBuf.sampleRate);
      for (let ch = 0; ch < srcBuf.numberOfChannels; ch++) {
        const sData = srcBuf.getChannelData(ch);
        const dData = sliceBuf.getChannelData(ch);
        for (let f = 0; f < len; f++) {
          // Tiny 3ms fade-out to avoid slice clicks
          const fade = f > len - 128 ? (len - f) / 128 : 1;
          dData[f] = sData[startFrame + f] * fade;
        }
      }
      const sliceId = uid('slice');
      const meta = audioAssets.set(sliceId, sliceBuf, `Slice ${i + 1}.wav`);
      newAssets[sliceId] = meta;
      if (drumDev.params.pads[i]) {
        drumDev.params.pads[i] = {
          ...drumDev.params.pads[i],
          name: `Slice ${i + 1}`,
          synthType: 'sample',
          audioAssetId: sliceId,
        };
      }
      midiNotes.push({
        id: uid('n'),
        pitch: 36 + i,
        startBeat: i * stepBeats,
        durationBeats: stepBeats * 0.95,
        velocity: 0.92,
      });
    }

    get().pushHistory();
    const trackId = uid('trk');
    const clipId = uid('clip');
    const newTrack: Track = {
      id: trackId,
      name: `Sliced Drum Rack (${count})`,
      type: 'midi',
      color: '#ec4899',
      volume: 0.9,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      frozen: false,
      height: 86,
      devices: [drumDev],
      clips: [
        {
          id: clipId,
          trackId,
          type: 'midi',
          name: `Chopped Pattern (${count} slices)`,
          startBeat: 0,
          durationBeats: 8,
          color: '#ec4899',
          notes: midiNotes,
        },
      ],
    };

    set((s) => {
      const firstRet = s.tracks.findIndex((t) => t.type === 'return');
      const nextTracks =
        firstRet < 0
          ? [...s.tracks, newTrack]
          : [...s.tracks.slice(0, firstRet), newTrack, ...s.tracks.slice(firstRet)];
      return {
        tracks: nextTracks,
        assets: { ...s.assets, ...newAssets },
        selectedTrackId: trackId,
        selectedTrackIds: [trackId],
        selectedClipId: clipId,
        bottomTab: 'devices',
      };
    });
    syncEngineFromState(get());
    get().notify(`Sliced sample into ${count} Drum Rack pads & created MIDI groove!`, 'success');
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
        s.masterTrack,
        s.swingAmount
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
