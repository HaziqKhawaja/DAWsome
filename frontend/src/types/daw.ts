export type TrackType = 'audio' | 'midi' | 'submix' | 'return';

export interface MidiNote {
  id: string;
  pitch: number; // 0-127 MIDI note number
  startBeat: number; // relative to clip start in beats
  durationBeats: number;
  velocity: number; // 0-1
  chance?: number; // 0..1 Bitwig-style probability operator (default 1)
  repeats?: number; // 1..8 Bitwig-style ratchet repeats (default 1)
  slide?: boolean; // FL-style pitch glide note
}

export interface ClipBase {
  id: string;
  trackId: string;
  name: string;
  startBeat: number; // position on arrangement timeline in beats
  durationBeats: number; // visible length in beats
  color: string;
  muted?: boolean;
  loop?: boolean;
  loopLengthBeats?: number; // cycle length in beats when loop is enabled
  contentOffsetBeats?: number; // slip offset in beats for MIDI content in place
}

export interface MidiClip extends ClipBase {
  type: 'midi';
  notes: MidiNote[];
}

export interface AudioClip extends ClipBase {
  type: 'audio';
  audioAssetId: string;
  offsetSec: number; // trim offset into source audio buffer
  gain: number; // linear gain (0 - 2)
  fadeInBeats: number;
  fadeOutBeats: number;
  pitchSemitones: number; // -24 to +24
  playbackRate: number; // 0.25 to 4.0
  reversed?: boolean;
}

export type Clip = MidiClip | AudioClip;

// Curve point for LFO Tool and Gross Beat
export interface CurvePoint {
  x: number; // 0..1 normalized across cycle
  y: number; // 0..1 normalized value (bottom=0, top=1)
  tension: number; // -1..1 curve bend towards next point (0 = linear)
}

export type SyncRate =
  | '1/16'
  | '1/8'
  | '1/8T'
  | '1/4'
  | '1/2'
  | '1bar'
  | '2bars'
  | '4bars';

export type DeviceType =
  | 'polysynth'
  | 'drumrack'
  | 'fmsynth'
  | 'simpler'
  | 'gridsynth'
  | 'wavetable'
  | 'arpeggiator'
  | 'chord'
  | 'scale'
  | 'eq3'
  | 'eq8'
  | 'filter'
  | 'delay'
  | 'reverb'
  | 'compressor'
  | 'limiter'
  | 'ott'
  | 'saturator'
  | 'chorus'
  | 'phaser'
  | 'autopan'
  | 'utility'
  | 'lfotool'
  | 'grossbeat'
  | 'vst3';

export type ModulatorType = 'lfo' | 'random' | 'audioSidechain' | 'steps' | 'macro';

export interface DeviceModulator {
  id: string;
  type: ModulatorType;
  name: string;
  enabled: boolean;
  targetParam: 'cutoff' | 'resonance' | 'mix' | 'feedback' | 'gain';
  amount: number; // -1..1 bipolar depth
  rateHz: number; // 0.1..16
  waveform?: 'sine' | 'triangle' | 'saw' | 'square';
  sourceTrackId?: string; // for audioSidechain
  steps?: number[]; // 16 steps (0..1) for 'steps' modulator
  macroValue?: number; // 0..1 for 'macro'
}

export interface DeviceBase {
  id: string;
  type: DeviceType;
  name: string;
  enabled: boolean;
  modulators?: DeviceModulator[]; // Bitwig-style universal device modulators
}

export interface PolySynthDevice extends DeviceBase {
  type: 'polysynth';
  params: {
    osc1Wave: 'sawtooth' | 'square' | 'triangle' | 'sine';
    osc2Wave: 'sawtooth' | 'square' | 'triangle' | 'sine';
    oscMix: number; // 0..1
    detuneCents: number; // -50..50
    subLevel: number; // 0..1
    attack: number; // sec
    decay: number;
    sustain: number; // 0..1
    release: number;
    filterType: 'lowpass' | 'bandpass' | 'highpass';
    filterCutoff: number; // Hz 40..18000
    filterResonance: number; // 0.5..18
    filterEnvAmount: number; // Hz -8000..8000
    gain: number; // 0..1.5
  };
}

export interface DrumPadConfig {
  note: number; // MIDI note (36..51)
  name: string;
  color: string;
  synthType: 'kick' | 'snare' | 'clap' | 'closedhat' | 'openhat' | 'tom' | 'rim' | 'perc' | 'sample';
  audioAssetId?: string;
  gain: number;
  pitch: number; // semitones
  decay: number; // 0.05..2.0
  pan: number; // -1..1
}

export interface DrumRackDevice extends DeviceBase {
  type: 'drumrack';
  params: {
    gain: number;
    pads: DrumPadConfig[];
  };
}

export interface EQ3Device extends DeviceBase {
  type: 'eq3';
  params: {
    lowGain: number; // dB -18..+18
    midGain: number;
    highGain: number;
    lowFreq: number; // 60..500
    midFreq: number; // 300..5000
    midQ: number; // 0.4..6
    highFreq: number; // 2000..12000
  };
}

export interface FilterDevice extends DeviceBase {
  type: 'filter';
  params: {
    filterType: 'lowpass' | 'highpass' | 'bandpass' | 'notch';
    cutoff: number; // 30..20000
    resonance: number; // 0.5..20
    drive: number; // 0..1
    mix: number; // 0..1
  };
}

export interface DelayDevice extends DeviceBase {
  type: 'delay';
  params: {
    sync: boolean;
    syncRate: SyncRate;
    timeSec: number; // 0.02..2.0
    feedback: number; // 0..0.92
    pingPong: boolean;
    toneCutoff: number; // 400..18000
    mix: number; // 0..1
  };
}

export interface ReverbDevice extends DeviceBase {
  type: 'reverb';
  params: {
    decay: number; // 0.2..8.0 sec
    preDelay: number; // 0..0.15 sec
    damping: number; // 800..18000 Hz
    mix: number; // 0..1
  };
}

export interface CompressorDevice extends DeviceBase {
  type: 'compressor';
  params: {
    threshold: number; // -60..0 dB
    ratio: number; // 1..20
    attack: number; // 0.001..0.2 s
    release: number; // 0.02..1.0 s
    knee: number; // 0..40 dB
    makeupGain: number; // 0..18 dB
  };
}

export interface LFOModTarget {
  id: string;
  targetDeviceId: string;
  targetParam: string;
  amount: number; // -1..1
}

export interface LFOToolDevice extends DeviceBase {
  type: 'lfotool';
  params: {
    sync: boolean;
    syncRate: SyncRate;
    rateHz: number; // 0.05..20
    phase: number; // 0..1
    retriggerMidi: boolean;
    smoothMs: number; // 0..30
    volumeDepth: number; // 0..1
    panDepth: number; // -1..1
    filterDepth: number; // 0..1
    filterBaseCutoff: number; // 80..16000
    filterResonance: number; // 0.5..16
    filterType: 'lowpass' | 'highpass' | 'bandpass';
    points: CurvePoint[];
    presetName: string;
    modTargets: LFOModTarget[];
  };
}

export interface GrossBeatDevice extends DeviceBase {
  type: 'grossbeat';
  params: {
    bars: 1 | 2 | 4;
    timeMix: number; // 0..1
    volumeMix: number; // 0..1
    attackMs: number; // 1..40
    releaseMs: number; // 1..60
    timeSlot: number; // 0..11
    volumeSlot: number; // 0..11
    timePoints: CurvePoint[]; // y=1 means 0 delay (real-time), y=0 means max buffer delay (1 bar back)
    volumePoints: CurvePoint[]; // y=1 full volume, y=0 silence
  };
}

export interface VSTParameterInfo {
  name: string;
  displayName: string;
  value: number; // normalized or raw
  minValue: number;
  maxValue: number;
  unit?: string;
  validValues?: string[];
  rawValue?: string | number | boolean;
}

export interface VST3Device extends DeviceBase {
  type: 'vst3';
  params: {
    pluginPath: string;
    pluginName: string;
    format: 'VST3' | 'AU';
    parameters: VSTParameterInfo[];
    mix: number;
  };
}

export interface FMSynthDevice extends DeviceBase {
  type: 'fmsynth';
  params: {
    carrierWave: 'sine' | 'triangle' | 'sawtooth' | 'square';
    modWave: 'sine' | 'triangle' | 'sawtooth' | 'square';
    fmRatio: number; // 0.5..8
    fmIndex: number; // 0..1200 Hz
    modDecay: number; // 0.02..3.0 s
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    filterCutoff: number;
    filterResonance: number;
    gain: number;
  };
}

export interface SimplerDevice extends DeviceBase {
  type: 'simpler';
  params: {
    audioAssetId: string;
    sampleName: string;
    rootNote: number; // 36..84 (60 = C4)
    startNorm: number; // 0..0.95
    endNorm: number; // 0.05..1
    loop: boolean;
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    filterCutoff: number;
    filterResonance: number;
    gain: number;
  };
}

export interface ArpeggiatorDevice extends DeviceBase {
  type: 'arpeggiator';
  params: {
    style: 'up' | 'down' | 'updown' | 'random';
    rate: SyncRate;
    octaves: 1 | 2 | 3 | 4;
    gate: number; // 0.15..1.0
  };
}

export interface ChordDevice extends DeviceBase {
  type: 'chord';
  params: {
    preset: string;
    intervals: number[]; // semitone offsets added on top of root (e.g. [0, 4, 7])
    velocityScale: number; // 0.3..1.0
  };
}

export interface ScaleDevice extends DeviceBase {
  type: 'scale';
  params: {
    root: number; // 0..11 (C..B)
    scaleName:
      | 'Major'
      | 'Minor'
      | 'Dorian'
      | 'Phrygian'
      | 'Mixolydian'
      | 'Harmonic Minor'
      | 'Pentatonic Minor'
      | 'Pentatonic Major'
      | 'Blues';
  };
}

export interface OTTDevice extends DeviceBase {
  type: 'ott';
  params: {
    depth: number; // 0..1 dry/wet
    time: number; // 0.1..2.0 speed multiplier
    lowGain: number; // -12..+12 dB
    midGain: number;
    highGain: number;
    outGain: number; // -12..+12 dB
  };
}

export interface SaturatorDevice extends DeviceBase {
  type: 'saturator';
  params: {
    mode: 'analog' | 'soft' | 'hard' | 'fold' | 'bitcrush';
    drive: number; // 0..1
    tone: number; // 800..20000 Hz
    output: number; // 0..1.5
    mix: number; // 0..1
  };
}

export interface ChorusDevice extends DeviceBase {
  type: 'chorus';
  params: {
    mode: 'classic' | 'ensemble' | 'flanger';
    rateHz: number; // 0.1..8
    depth: number; // 0..1
    feedback: number; // 0..0.85
    mix: number; // 0..1
  };
}

export interface UtilityDevice extends DeviceBase {
  type: 'utility';
  params: {
    gainDb: number; // -36..+24
    width: number; // 0..2 (0 = mono, 1 = normal, 2 = wide)
    bassMonoHz: number; // 0 = off, 60..300 Hz
    invertL: boolean;
    invertR: boolean;
  };
}

export interface GridSynthDevice extends DeviceBase {
  type: 'gridsynth';
  params: {
    oscAWave: 'sawtooth' | 'square' | 'triangle' | 'sine';
    oscBWave: 'sine' | 'triangle' | 'sawtooth' | 'square';
    oscBDetune: number; // -24..24 semitones
    oscBMix: number; // 0..1
    noiseLevel: number; // 0..0.6
    foldAmount: number; // 0..1
    filterType: 'lowpass' | 'bandpass' | 'highpass';
    filterCutoff: number;
    filterResonance: number;
    lfoRateHz: number;
    lfoDepth: number;
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    gain: number;
    // Patchbay cable matrix (Bitwig The Grid!)
    patches: {
      oscBToFm: boolean;
      noiseToFilter: boolean;
      foldEnabled: boolean;
      lfoToCutoff: boolean;
      lfoToPitch: boolean;
    };
  };
}

export interface EQ8Band {
  id: number;
  enabled: boolean;
  type: 'highpass' | 'lowshelf' | 'peaking' | 'highshelf' | 'lowpass';
  freq: number; // 20..20000 Hz
  gain: number; // -18..+18 dB
  q: number; // 0.3..12
}

export interface EQ8Device extends DeviceBase {
  type: 'eq8';
  params: {
    bands: EQ8Band[];
    scale: number; // 0..2 overall EQ intensity scale
    outGainDb: number; // -12..+12 dB
  };
}

export type WavetableBank =
  | 'Basic Shapes'
  | 'PWM Acid'
  | 'Digital Formant'
  | 'Harmonic Glass'
  | 'Sub Growl'
  | 'Organ Drawbars';

export interface WavetableDevice extends DeviceBase {
  type: 'wavetable';
  params: {
    bank: WavetableBank;
    position: number; // 0..1 morph position
    unisonVoices: 1 | 2 | 3 | 5;
    unisonDetune: number; // 0..40 cents
    subLevel: number; // 0..1
    lfoRateHz: number;
    lfoToPos: number; // 0..1
    filterType: 'lowpass' | 'bandpass' | 'highpass';
    filterCutoff: number;
    filterResonance: number;
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    gain: number;
  };
}

export interface LimiterDevice extends DeviceBase {
  type: 'limiter';
  params: {
    ceilingDb: number; // -12..0 dB
    driveDb: number; // 0..18 dB
    releaseSec: number; // 0.02..0.6 s
  };
}

export interface PhaserDevice extends DeviceBase {
  type: 'phaser';
  params: {
    rateHz: number; // 0.05..6 Hz
    depth: number; // 0..1
    centerHz: number; // 150..4000 Hz
    feedback: number; // 0..0.88
    stages: 4 | 6;
    mix: number; // 0..1
  };
}

export interface AutoPanDevice extends DeviceBase {
  type: 'autopan';
  params: {
    sync: boolean;
    syncRate: SyncRate;
    rateHz: number; // 0.1..16 Hz
    amount: number; // 0..1
    phaseDeg: number; // 0..360 (180 = stereo auto-pan, 0 = mono tremolo)
    waveform: 'sine' | 'triangle' | 'square' | 'sawtooth';
  };
}

export type Device =
  | PolySynthDevice
  | DrumRackDevice
  | FMSynthDevice
  | SimplerDevice
  | GridSynthDevice
  | WavetableDevice
  | ArpeggiatorDevice
  | ChordDevice
  | ScaleDevice
  | EQ3Device
  | EQ8Device
  | FilterDevice
  | DelayDevice
  | ReverbDevice
  | CompressorDevice
  | LimiterDevice
  | OTTDevice
  | SaturatorDevice
  | ChorusDevice
  | PhaserDevice
  | AutoPanDevice
  | UtilityDevice
  | LFOToolDevice
  | GrossBeatDevice
  | VST3Device;

export interface FrozenTrackBackup {
  originalType: TrackType;
  originalClips: Clip[];
  originalDevices: Device[];
}

export type AutomationTarget =
  | 'volume'
  | 'pan'
  | 'sendA'
  | 'sendB'
  | 'device:cutoff'
  | 'device:mix';

export interface AutomationPoint {
  id: string;
  beat: number;
  value: number; // normalized 0..1
}

export interface AutomationLane {
  id: string;
  target: AutomationTarget;
  enabled: boolean;
  points: AutomationPoint[];
}

export type WorkspaceView = 'arrangement' | 'session' | 'split' | 'mixer' | 'channelrack';

export type LaunchQuantize = 'none' | '1/4' | '1/2' | '1bar' | '2bars';

export interface SessionScene {
  id: string;
  name: string;
  color: string;
  bpm?: number;
}

export interface ArrangementMarker {
  id: string;
  beat: number;
  name: string;
  color: string;
}

export interface TakeLane {
  id: string;
  name: string;
  clips: Clip[];
}

export interface MacroMapping {
  id: string;
  macroIndex: number; // 0..7
  deviceId: string;
  param: 'cutoff' | 'resonance' | 'mix' | 'feedback' | 'gain';
  amount: number; // -1..1
}

export interface TrackMacroRack {
  enabled: boolean;
  values: number[]; // 8 values 0..1
  labels: string[]; // 8 macro names
  mappings: MacroMapping[];
}

export interface MidiCCMapping {
  id: string;
  cc: number; // 0..127
  channel: number; // -1 = any
  targetKind: 'trackVolume' | 'trackPan' | 'trackSendA' | 'masterVolume' | 'macro';
  trackId: string;
  macroIndex?: number;
  label: string;
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  color: string;
  volume: number; // 0..1.5 (1.0 = 0dB)
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
  armed: boolean;
  frozen: boolean;
  frozenBackup?: FrozenTrackBackup;
  parentSubmixId?: string | null; // if packed into a submix track
  collapsed?: boolean; // for submix tracks: fold/unfold child tracks
  returnLabel?: string; // 'A' | 'B' | 'C' ... for return tracks
  sends?: Record<string, number>; // returnTrackId -> send level (0..1)
  automationLanes?: AutomationLane[];
  activeAutomationTarget?: AutomationTarget;
  sessionSlots?: (Clip | null)[]; // Ableton/Bitwig Session Clip Launcher slots
  takeLanes?: TakeLane[]; // Ableton 11+ / Bitwig Comping Take Lanes
  takeLanesExpanded?: boolean;
  macroRack?: TrackMacroRack; // Ableton 8-Macro / Bitwig Remote Controls
  height: number;
  devices: Device[];
  clips: Clip[];
}

export interface AudioAsset {
  id: string;
  name: string;
  durationSec: number;
  sampleRate: number;
  numberOfChannels: number;
  peaks: number[]; // downsampled waveform peaks for fast rendering
}

export type SnapGrid = 'off' | '1/32' | '1/16' | '1/8' | '1/4' | '1/2' | '1bar';

export type BottomDockTab = 'devices' | 'clip' | 'analyzer';

export interface BackendJob {
  id: string;
  kind: 'stems' | 'audio-to-midi' | 'vst-process' | 'render';
  label: string;
  progress: number; // 0..100
  status: 'running' | 'done' | 'error';
  message?: string;
}

export interface VSTPluginDescriptor {
  name: string;
  path: string;
  format: 'VST3' | 'AU';
}

export interface MasterTrack {
  id: 'trk_master';
  name: string;
  volume: number; // 0..1.5
  pan: number; // -1..1
  muted: boolean;
  devices: Device[];
  tempoAutomation?: AutomationPoint[]; // beat -> normalized 0..1 (maps 60..200 BPM)
  tempoAutomationEnabled?: boolean;
}

export interface ProjectSnapshot {
  name: string;
  bpm: number;
  swingAmount?: number;
  timeSignature: [number, number];
  loopEnabled: boolean;
  loopStartBeat: number;
  loopEndBeat: number;
  masterVolume: number;
  masterTrack?: MasterTrack;
  tracks: Track[];
  scenes?: SessionScene[];
  markers?: ArrangementMarker[];
}
