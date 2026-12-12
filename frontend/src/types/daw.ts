export type TrackType = 'audio' | 'midi';

export interface MidiNote {
  id: string;
  pitch: number; // 0-127 MIDI note number
  startBeat: number; // relative to clip start in beats
  durationBeats: number;
  velocity: number; // 0-1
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
  | 'eq3'
  | 'filter'
  | 'delay'
  | 'reverb'
  | 'compressor'
  | 'lfotool'
  | 'grossbeat'
  | 'vst3';

export interface DeviceBase {
  id: string;
  type: DeviceType;
  name: string;
  enabled: boolean;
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

export type Device =
  | PolySynthDevice
  | DrumRackDevice
  | EQ3Device
  | FilterDevice
  | DelayDevice
  | ReverbDevice
  | CompressorDevice
  | LFOToolDevice
  | GrossBeatDevice
  | VST3Device;

export interface FrozenTrackBackup {
  originalType: TrackType;
  originalClips: Clip[];
  originalDevices: Device[];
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

export type BottomDockTab = 'devices' | 'clip';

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
}

export interface ProjectSnapshot {
  name: string;
  bpm: number;
  timeSignature: [number, number];
  loopEnabled: boolean;
  loopStartBeat: number;
  loopEndBeat: number;
  masterVolume: number;
  masterTrack?: MasterTrack;
  tracks: Track[];
}
