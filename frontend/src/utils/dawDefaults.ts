import {
  CurvePoint,
  Device,
  DeviceType,
  DrumPadConfig,
  DrumRackDevice,
  GrossBeatDevice,
  LFOToolDevice,
  PolySynthDevice,
  SyncRate,
} from '../types/daw';

export const uid = (prefix = 'id'): string =>
  `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;

export const TRACK_COLORS = [
  '#22d3ee', // cyan
  '#a855f7', // violet
  '#f43f5e', // rose
  '#10b981', // emerald
  '#f59e0b', // amber
  '#3b82f6', // blue
  '#ec4899', // pink
  '#84cc16', // lime
];

export function syncRateToBeats(rate: SyncRate): number {
  switch (rate) {
    case '1/16':
      return 0.25;
    case '1/8':
      return 0.5;
    case '1/8T':
      return 1 / 3;
    case '1/4':
      return 1;
    case '1/2':
      return 2;
    case '1bar':
      return 4;
    case '2bars':
      return 8;
    case '4bars':
      return 16;
    default:
      return 1;
  }
}

export function evaluateCurve(points: CurvePoint[], phase: number): number {
  if (!points || points.length === 0) return 1;
  const p = ((phase % 1) + 1) % 1;
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (p <= sorted[0].x) return sorted[0].y;
  if (p >= sorted[sorted.length - 1].x) return sorted[sorted.length - 1].y;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (p >= a.x && p <= b.x) {
      const span = Math.max(1e-6, b.x - a.x);
      let t = (p - a.x) / span;
      const tension = a.tension ?? 0;
      if (Math.abs(tension) > 0.001) {
        const exp = tension > 0 ? 1 + tension * 3 : 1 / (1 - tension * 3);
        t = Math.pow(t, exp);
      }
      return a.y + (b.y - a.y) * t;
    }
  }
  return sorted[sorted.length - 1].y;
}

export const LFO_PRESETS: Record<string, CurvePoint[]> = {
  'Sidechain Pump': [
    { x: 0, y: 0.02, tension: -0.45 },
    { x: 0.22, y: 0.72, tension: -0.25 },
    { x: 0.55, y: 1.0, tension: 0 },
    { x: 0.94, y: 1.0, tension: 0.3 },
    { x: 1, y: 0.02, tension: 0 },
  ],
  'Trance Gate': [
    { x: 0, y: 1, tension: 0 },
    { x: 0.14, y: 1, tension: 0 },
    { x: 0.16, y: 0, tension: 0 },
    { x: 0.24, y: 0, tension: 0 },
    { x: 0.26, y: 1, tension: 0 },
    { x: 0.42, y: 1, tension: 0 },
    { x: 0.44, y: 0, tension: 0 },
    { x: 0.52, y: 0, tension: 0 },
    { x: 0.54, y: 1, tension: 0 },
    { x: 0.68, y: 1, tension: 0 },
    { x: 0.7, y: 0, tension: 0 },
    { x: 0.78, y: 0, tension: 0 },
    { x: 0.8, y: 1, tension: 0 },
    { x: 0.94, y: 1, tension: 0 },
    { x: 0.96, y: 0, tension: 0 },
    { x: 1, y: 0, tension: 0 },
  ],
  'Wobble Sine': [
    { x: 0, y: 0.1, tension: 0.2 },
    { x: 0.5, y: 1.0, tension: -0.2 },
    { x: 1, y: 0.1, tension: 0 },
  ],
  'Saw Pluck': [
    { x: 0, y: 1.0, tension: -0.4 },
    { x: 0.85, y: 0.05, tension: 0 },
    { x: 1, y: 0.05, tension: 0 },
  ],
  'Reverse Swell': [
    { x: 0, y: 0.0, tension: 0.45 },
    { x: 0.92, y: 1.0, tension: 0 },
    { x: 1, y: 0.0, tension: 0 },
  ],
  'Double Pulse': [
    { x: 0, y: 0.05, tension: -0.3 },
    { x: 0.25, y: 1.0, tension: 0.3 },
    { x: 0.5, y: 0.05, tension: -0.3 },
    { x: 0.75, y: 1.0, tension: 0.3 },
    { x: 1, y: 0.05, tension: 0 },
  ],
};

export interface GrossBeatPreset {
  name: string;
  shortLabel: string;
  points: CurvePoint[];
}

// Time envelope: y = 1.0 is real-time (0 delay), y = 0.0 is 1 full cycle delayed.
// Slope dy/dx = 0 => normal speed (1x).
// Slope dy/dx = -0.5 => Half-Time (0.5x)!
// Slope dy/dx = -1.0 => Freeze/Pause (0x).
// Slope dy/dx = -2.0 => Reverse (-1x)!
// Instant jump up to 1.0 => Stutter / Beat Repeat!
export const GROSS_BEAT_TIME_PRESETS: GrossBeatPreset[] = [
  {
    name: 'Empty (Bypass)',
    shortLabel: 'Bypass',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: '1/2 Speed (Half-Time)',
    shortLabel: '1/2 Spd',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 1, y: 0.5, tension: 0 },
    ],
  },
  {
    name: 'Tape Stop (Bar End)',
    shortLabel: 'TapeStp',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.5, y: 1, tension: 0.45 },
      { x: 1, y: 0.15, tension: 0 },
    ],
  },
  {
    name: '1/4 Beat Repeat',
    shortLabel: '1/4 Rep',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.249, y: 1, tension: 0 },
      { x: 0.25, y: 0.75, tension: 0 },
      { x: 0.499, y: 0.75, tension: 0 },
      { x: 0.5, y: 0.5, tension: 0 },
      { x: 0.749, y: 0.5, tension: 0 },
      { x: 0.75, y: 0.25, tension: 0 },
      { x: 1, y: 0.25, tension: 0 },
    ],
  },
  {
    name: '1/8 Stutter Glitch',
    shortLabel: '1/8 Stut',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.5, y: 1, tension: 0 },
      { x: 0.501, y: 0.875, tension: 0 },
      { x: 0.625, y: 0.875, tension: 0 },
      { x: 0.626, y: 0.75, tension: 0 },
      { x: 0.75, y: 0.75, tension: 0 },
      { x: 0.751, y: 0.625, tension: 0 },
      { x: 0.875, y: 0.625, tension: 0 },
      { x: 0.876, y: 0.5, tension: 0 },
      { x: 1, y: 0.5, tension: 0 },
    ],
  },
  {
    name: 'Reverse Half-Bar',
    shortLabel: 'Reverse',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.5, y: 1, tension: 0 },
      { x: 0.999, y: 0.02, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: 'Vinyl Scratch 1',
    shortLabel: 'Scratch1',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.125, y: 0.8, tension: -0.2 },
      { x: 0.25, y: 1, tension: 0.2 },
      { x: 0.375, y: 0.7, tension: -0.2 },
      { x: 0.5, y: 1, tension: 0 },
      { x: 0.75, y: 0.88, tension: 0.3 },
      { x: 0.875, y: 0.6, tension: -0.3 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: 'Turntable Spinback',
    shortLabel: 'Spinbck',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.625, y: 1, tension: 0.5 },
      { x: 0.85, y: 0.2, tension: -0.4 },
      { x: 1, y: 0.9, tension: 0 },
    ],
  },
  {
    name: 'Half-Time + Stutter',
    shortLabel: 'HT+Stut',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.5, y: 0.75, tension: 0 },
      { x: 0.501, y: 1, tension: 0 },
      { x: 0.75, y: 0.875, tension: 0 },
      { x: 0.751, y: 1, tension: 0 },
      { x: 1, y: 0.875, tension: 0 },
    ],
  },
  {
    name: 'Slow Triplet',
    shortLabel: 'Triplet',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.333, y: 0.833, tension: 0 },
      { x: 0.334, y: 1, tension: 0 },
      { x: 0.666, y: 0.833, tension: 0 },
      { x: 0.667, y: 1, tension: 0 },
      { x: 1, y: 0.833, tension: 0 },
    ],
  },
  {
    name: 'Pitch Dip (Trap)',
    shortLabel: 'TrapDip',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.25, y: 0.88, tension: 0.3 },
      { x: 0.5, y: 0.75, tension: 0 },
      { x: 0.75, y: 0.55, tension: 0.3 },
      { x: 1, y: 0.35, tension: 0 },
    ],
  },
  {
    name: 'Beat Juggle',
    shortLabel: 'Juggle',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.249, y: 1, tension: 0 },
      { x: 0.25, y: 0.75, tension: 0 },
      { x: 0.499, y: 0.75, tension: 0 },
      { x: 0.5, y: 1, tension: 0 },
      { x: 0.749, y: 1, tension: 0 },
      { x: 0.75, y: 0.5, tension: 0 },
      { x: 1, y: 0.5, tension: 0 },
    ],
  },
];

export const GROSS_BEAT_VOLUME_PRESETS: GrossBeatPreset[] = [
  {
    name: 'Empty (Full)',
    shortLabel: 'Full',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: 'Sidechain 1/4',
    shortLabel: 'SC 1/4',
    points: [
      { x: 0, y: 0, tension: -0.4 },
      { x: 0.14, y: 1, tension: 0 },
      { x: 0.249, y: 1, tension: 0 },
      { x: 0.25, y: 0, tension: -0.4 },
      { x: 0.39, y: 1, tension: 0 },
      { x: 0.499, y: 1, tension: 0 },
      { x: 0.5, y: 0, tension: -0.4 },
      { x: 0.64, y: 1, tension: 0 },
      { x: 0.749, y: 1, tension: 0 },
      { x: 0.75, y: 0, tension: -0.4 },
      { x: 0.89, y: 1, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: 'Trance Gate 1',
    shortLabel: 'Gate 1',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.1, y: 1, tension: 0 },
      { x: 0.11, y: 0, tension: 0 },
      { x: 0.18, y: 0, tension: 0 },
      { x: 0.19, y: 1, tension: 0 },
      { x: 0.31, y: 1, tension: 0 },
      { x: 0.32, y: 0, tension: 0 },
      { x: 0.38, y: 0, tension: 0 },
      { x: 0.39, y: 1, tension: 0 },
      { x: 0.48, y: 1, tension: 0 },
      { x: 0.49, y: 0, tension: 0 },
      { x: 0.56, y: 0, tension: 0 },
      { x: 0.57, y: 1, tension: 0 },
      { x: 0.68, y: 1, tension: 0 },
      { x: 0.69, y: 0, tension: 0 },
      { x: 0.75, y: 0, tension: 0 },
      { x: 0.76, y: 1, tension: 0 },
      { x: 0.88, y: 1, tension: 0 },
      { x: 0.89, y: 0, tension: 0 },
      { x: 1, y: 0, tension: 0 },
    ],
  },
  {
    name: '1/8 Chop',
    shortLabel: '1/8 Chp',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.08, y: 1, tension: 0 },
      { x: 0.09, y: 0, tension: 0 },
      { x: 0.125, y: 0, tension: 0 },
      { x: 0.13, y: 1, tension: 0 },
      { x: 0.21, y: 1, tension: 0 },
      { x: 0.22, y: 0, tension: 0 },
      { x: 0.25, y: 0, tension: 0 },
      { x: 0.255, y: 1, tension: 0 },
      { x: 0.34, y: 1, tension: 0 },
      { x: 0.35, y: 0, tension: 0 },
      { x: 0.5, y: 0, tension: 0 },
      { x: 0.505, y: 1, tension: 0 },
      { x: 0.59, y: 1, tension: 0 },
      { x: 0.6, y: 0, tension: 0 },
      { x: 0.625, y: 0, tension: 0 },
      { x: 0.63, y: 1, tension: 0 },
      { x: 0.72, y: 1, tension: 0 },
      { x: 0.73, y: 0, tension: 0 },
      { x: 0.75, y: 0, tension: 0 },
      { x: 0.755, y: 1, tension: 0 },
      { x: 0.88, y: 1, tension: 0 },
      { x: 0.89, y: 0, tension: 0 },
      { x: 1, y: 0, tension: 0 },
    ],
  },
  {
    name: 'Stab Pluck 1/4',
    shortLabel: 'Pluck',
    points: [
      { x: 0, y: 1, tension: -0.5 },
      { x: 0.24, y: 0, tension: 0 },
      { x: 0.25, y: 1, tension: -0.5 },
      { x: 0.49, y: 0, tension: 0 },
      { x: 0.5, y: 1, tension: -0.5 },
      { x: 0.74, y: 0, tension: 0 },
      { x: 0.75, y: 1, tension: -0.5 },
      { x: 1, y: 0, tension: 0 },
    ],
  },
  {
    name: 'Reverse Pump',
    shortLabel: 'RevPump',
    points: [
      { x: 0, y: 0, tension: 0.45 },
      { x: 0.24, y: 1, tension: 0 },
      { x: 0.25, y: 0, tension: 0.45 },
      { x: 0.49, y: 1, tension: 0 },
      { x: 0.5, y: 0, tension: 0.45 },
      { x: 0.74, y: 1, tension: 0 },
      { x: 0.75, y: 0, tension: 0.45 },
      { x: 0.99, y: 1, tension: 0 },
      { x: 1, y: 0, tension: 0 },
    ],
  },
  {
    name: 'Offbeat Mute',
    shortLabel: 'Offbeat',
    points: [
      { x: 0, y: 0, tension: 0 },
      { x: 0.125, y: 0, tension: 0 },
      { x: 0.13, y: 1, tension: 0 },
      { x: 0.25, y: 1, tension: 0 },
      { x: 0.255, y: 0, tension: 0 },
      { x: 0.375, y: 0, tension: 0 },
      { x: 0.38, y: 1, tension: 0 },
      { x: 0.5, y: 1, tension: 0 },
      { x: 0.505, y: 0, tension: 0 },
      { x: 0.625, y: 0, tension: 0 },
      { x: 0.63, y: 1, tension: 0 },
      { x: 0.75, y: 1, tension: 0 },
      { x: 0.755, y: 0, tension: 0 },
      { x: 0.875, y: 0, tension: 0 },
      { x: 0.88, y: 1, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: 'Tremolo Wave',
    shortLabel: 'Tremolo',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.125, y: 0.25, tension: 0 },
      { x: 0.25, y: 1, tension: 0 },
      { x: 0.375, y: 0.25, tension: 0 },
      { x: 0.5, y: 1, tension: 0 },
      { x: 0.625, y: 0.25, tension: 0 },
      { x: 0.75, y: 1, tension: 0 },
      { x: 0.875, y: 0.25, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: 'Half-Bar Mute',
    shortLabel: '1/2 Mut',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.49, y: 1, tension: 0 },
      { x: 0.5, y: 0, tension: 0 },
      { x: 1, y: 0, tension: 0 },
    ],
  },
  {
    name: 'Fade In Bar',
    shortLabel: 'FadeIn',
    points: [
      { x: 0, y: 0, tension: 0.3 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
  {
    name: 'Fade Out Bar',
    shortLabel: 'FadeOut',
    points: [
      { x: 0, y: 1, tension: -0.3 },
      { x: 1, y: 0, tension: 0 },
    ],
  },
  {
    name: 'Syncopated Trap',
    shortLabel: 'Syncop',
    points: [
      { x: 0, y: 1, tension: 0 },
      { x: 0.18, y: 1, tension: 0 },
      { x: 0.19, y: 0, tension: 0 },
      { x: 0.25, y: 0, tension: 0 },
      { x: 0.26, y: 1, tension: 0 },
      { x: 0.42, y: 1, tension: 0 },
      { x: 0.43, y: 0, tension: 0 },
      { x: 0.56, y: 0, tension: 0 },
      { x: 0.57, y: 1, tension: 0 },
      { x: 0.75, y: 1, tension: 0 },
      { x: 0.76, y: 0, tension: 0 },
      { x: 0.82, y: 0, tension: 0 },
      { x: 0.83, y: 1, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ],
  },
];

export function createDefaultDrumPads(): DrumPadConfig[] {
  return [
    { note: 36, name: 'Kick 808', color: '#f43f5e', synthType: 'kick', gain: 1.0, pitch: 0, decay: 0.42, pan: 0 },
    { note: 37, name: 'Rimshot', color: '#fb7185', synthType: 'rim', gain: 0.85, pitch: 0, decay: 0.12, pan: -0.1 },
    { note: 38, name: 'Snare', color: '#f59e0b', synthType: 'snare', gain: 0.95, pitch: 0, decay: 0.24, pan: 0 },
    { note: 39, name: 'Clap', color: '#fbbf24', synthType: 'clap', gain: 0.9, pitch: 0, decay: 0.26, pan: 0.08 },
    { note: 40, name: 'Snap', color: '#f97316', synthType: 'snare', gain: 0.8, pitch: 5, decay: 0.15, pan: -0.15 },
    { note: 41, name: 'Low Tom', color: '#a855f7', synthType: 'tom', gain: 0.9, pitch: -5, decay: 0.35, pan: -0.25 },
    { note: 42, name: 'Closed Hat', color: '#22d3ee', synthType: 'closedhat', gain: 0.75, pitch: 0, decay: 0.07, pan: 0.18 },
    { note: 43, name: 'Mid Tom', color: '#c084fc', synthType: 'tom', gain: 0.9, pitch: 0, decay: 0.3, pan: 0.2 },
    { note: 44, name: 'Pedal Hat', color: '#38bdf8', synthType: 'closedhat', gain: 0.7, pitch: -2, decay: 0.11, pan: -0.12 },
    { note: 45, name: 'High Tom', color: '#818cf8', synthType: 'tom', gain: 0.85, pitch: 5, decay: 0.25, pan: 0.3 },
    { note: 46, name: 'Open Hat', color: '#06b6d4', synthType: 'openhat', gain: 0.75, pitch: 0, decay: 0.38, pan: 0.22 },
    { note: 47, name: 'Perc 1', color: '#10b981', synthType: 'perc', gain: 0.85, pitch: 0, decay: 0.18, pan: -0.2 },
    { note: 48, name: 'Sub Kick', color: '#e11d48', synthType: 'kick', gain: 1.0, pitch: -4, decay: 0.65, pan: 0 },
    { note: 49, name: 'Perc Hi', color: '#34d399', synthType: 'perc', gain: 0.8, pitch: 7, decay: 0.14, pan: 0.25 },
    { note: 50, name: 'Laser', color: '#ec4899', synthType: 'perc', gain: 0.8, pitch: 12, decay: 0.22, pan: -0.3 },
    { note: 51, name: 'Ride', color: '#60a5fa', synthType: 'openhat', gain: 0.65, pitch: 4, decay: 0.55, pan: 0.3 },
  ];
}

export function createDevice(type: DeviceType): Device {
  const id = uid(type);
  switch (type) {
    case 'polysynth':
      return {
        id,
        type: 'polysynth',
        name: 'Neon PolySynth',
        enabled: true,
        params: {
          osc1Wave: 'sawtooth',
          osc2Wave: 'square',
          oscMix: 0.35,
          detuneCents: 10,
          subLevel: 0.25,
          attack: 0.015,
          decay: 0.28,
          sustain: 0.65,
          release: 0.32,
          filterType: 'lowpass',
          filterCutoff: 3400,
          filterResonance: 2.2,
          filterEnvAmount: 2200,
          gain: 0.65,
        },
      } as PolySynthDevice;
    case 'drumrack':
      return {
        id,
        type: 'drumrack',
        name: 'Drum Rack',
        enabled: true,
        params: {
          gain: 0.9,
          pads: createDefaultDrumPads(),
        },
      } as DrumRackDevice;
    case 'fmsynth':
      return {
        id,
        type: 'fmsynth',
        name: 'Operator FM',
        enabled: true,
        params: {
          carrierWave: 'sine',
          modWave: 'sine',
          fmRatio: 2,
          fmIndex: 280,
          modDecay: 0.35,
          attack: 0.008,
          decay: 0.3,
          sustain: 0.55,
          release: 0.3,
          filterCutoff: 8500,
          filterResonance: 1.5,
          gain: 0.72,
        },
      };
    case 'simpler':
      return {
        id,
        type: 'simpler',
        name: 'Simpler Sampler',
        enabled: true,
        params: {
          audioAssetId: 'asset_starter_arp',
          sampleName: 'Neon Synth Arp.wav',
          rootNote: 60,
          startNorm: 0,
          endNorm: 1,
          loop: false,
          attack: 0.01,
          decay: 0.35,
          sustain: 0.85,
          release: 0.25,
          filterCutoff: 14000,
          filterResonance: 1.2,
          gain: 0.85,
        },
      };
    case 'gridsynth':
      return {
        id,
        type: 'gridsynth',
        name: 'Mini-Grid Modular',
        enabled: true,
        params: {
          oscAWave: 'sawtooth',
          oscBWave: 'sine',
          oscBDetune: 7,
          oscBMix: 0.45,
          noiseLevel: 0.12,
          foldAmount: 0.35,
          filterType: 'lowpass',
          filterCutoff: 2800,
          filterResonance: 3.5,
          lfoRateHz: 2.5,
          lfoDepth: 0.45,
          attack: 0.01,
          decay: 0.32,
          sustain: 0.6,
          release: 0.35,
          gain: 0.65,
          patches: {
            oscBToFm: true,
            noiseToFilter: true,
            foldEnabled: true,
            lfoToCutoff: true,
            lfoToPitch: false,
          },
        },
      };
    case 'arpeggiator':
      return {
        id,
        type: 'arpeggiator',
        name: 'Arpeggiator',
        enabled: true,
        params: {
          style: 'up',
          rate: '1/16',
          octaves: 2,
          gate: 0.65,
        },
      };
    case 'chord':
      return {
        id,
        type: 'chord',
        name: 'Chord Maker',
        enabled: true,
        params: {
          preset: 'Min7',
          intervals: [0, 3, 7, 10],
          velocityScale: 0.85,
        },
      };
    case 'scale':
      return {
        id,
        type: 'scale',
        name: 'Scale Lock',
        enabled: true,
        params: {
          root: 9, // A
          scaleName: 'Minor',
        },
      };
    case 'ott':
      return {
        id,
        type: 'ott',
        name: 'OTT Multiband',
        enabled: true,
        params: {
          depth: 0.65,
          time: 1.0,
          lowGain: 2.5,
          midGain: 1.5,
          highGain: 3.5,
          outGain: 1.0,
        },
      };
    case 'saturator':
      return {
        id,
        type: 'saturator',
        name: 'Saturator',
        enabled: true,
        params: {
          mode: 'analog',
          drive: 0.38,
          tone: 12000,
          output: 0.85,
          mix: 0.85,
        },
      };
    case 'chorus':
      return {
        id,
        type: 'chorus',
        name: 'Chorus-Ensemble',
        enabled: true,
        params: {
          mode: 'ensemble',
          rateHz: 0.85,
          depth: 0.5,
          feedback: 0.22,
          mix: 0.42,
        },
      };
    case 'utility':
      return {
        id,
        type: 'utility',
        name: 'Utility Stereo',
        enabled: true,
        params: {
          gainDb: 0,
          width: 1.0,
          bassMonoHz: 0,
          invertL: false,
          invertR: false,
        },
      };
    case 'eq8':
      return {
        id,
        type: 'eq8',
        name: 'EQ Eight (FFT)',
        enabled: true,
        params: {
          scale: 1.0,
          outGainDb: 0,
          bands: [
            { id: 1, enabled: true, type: 'highpass', freq: 32, gain: 0, q: 0.7 },
            { id: 2, enabled: true, type: 'lowshelf', freq: 110, gain: 1.5, q: 0.8 },
            { id: 3, enabled: true, type: 'peaking', freq: 320, gain: -1.5, q: 1.4 },
            { id: 4, enabled: true, type: 'peaking', freq: 900, gain: 0, q: 1.2 },
            { id: 5, enabled: true, type: 'peaking', freq: 2400, gain: 1.5, q: 1.3 },
            { id: 6, enabled: true, type: 'peaking', freq: 5800, gain: 0, q: 1.4 },
            { id: 7, enabled: true, type: 'highshelf', freq: 10500, gain: 2.0, q: 0.8 },
            { id: 8, enabled: false, type: 'lowpass', freq: 18000, gain: 0, q: 0.7 },
          ],
        },
      };
    case 'wavetable':
      return {
        id,
        type: 'wavetable',
        name: 'Wavetable Synth',
        enabled: true,
        params: {
          bank: 'Digital Formant',
          position: 0.35,
          unisonVoices: 3,
          unisonDetune: 14,
          subLevel: 0.35,
          lfoRateHz: 1.2,
          lfoToPos: 0.25,
          filterType: 'lowpass',
          filterCutoff: 4200,
          filterResonance: 2.0,
          attack: 0.015,
          decay: 0.3,
          sustain: 0.65,
          release: 0.35,
          gain: 0.68,
        },
      };
    case 'limiter':
      return {
        id,
        type: 'limiter',
        name: 'Brickwall Limiter',
        enabled: true,
        params: {
          ceilingDb: -0.3,
          driveDb: 3.0,
          releaseSec: 0.08,
        },
      };
    case 'phaser':
      return {
        id,
        type: 'phaser',
        name: 'Phaser-6 Stage',
        enabled: true,
        params: {
          rateHz: 0.55,
          depth: 0.7,
          centerHz: 900,
          feedback: 0.45,
          stages: 6,
          mix: 0.5,
        },
      };
    case 'autopan':
      return {
        id,
        type: 'autopan',
        name: 'Auto Pan / Tremolo',
        enabled: true,
        params: {
          sync: true,
          syncRate: '1/4',
          rateHz: 2.0,
          amount: 0.75,
          phaseDeg: 180,
          waveform: 'sine',
        },
      };
    case 'eq3':
      return {
        id,
        type: 'eq3',
        name: 'EQ Three',
        enabled: true,
        params: {
          lowGain: 0,
          midGain: 0,
          highGain: 0,
          lowFreq: 160,
          midFreq: 1200,
          midQ: 1.2,
          highFreq: 6000,
        },
      };
    case 'filter':
      return {
        id,
        type: 'filter',
        name: 'Auto Filter',
        enabled: true,
        params: {
          filterType: 'lowpass',
          cutoff: 4500,
          resonance: 2.0,
          drive: 0.15,
          mix: 1.0,
        },
      };
    case 'delay':
      return {
        id,
        type: 'delay',
        name: 'Ping-Pong Delay',
        enabled: true,
        params: {
          sync: true,
          syncRate: '1/8',
          timeSec: 0.25,
          feedback: 0.38,
          pingPong: true,
          toneCutoff: 5200,
          mix: 0.28,
        },
      };
    case 'reverb':
      return {
        id,
        type: 'reverb',
        name: 'Nebula Reverb',
        enabled: true,
        params: {
          decay: 2.4,
          preDelay: 0.02,
          damping: 7000,
          mix: 0.28,
        },
      };
    case 'compressor':
      return {
        id,
        type: 'compressor',
        name: 'Glue Compressor',
        enabled: true,
        params: {
          threshold: -18,
          ratio: 4,
          attack: 0.01,
          release: 0.18,
          knee: 8,
          makeupGain: 3,
        },
      };
    case 'lfotool':
      return {
        id,
        type: 'lfotool',
        name: 'LFO Tool',
        enabled: true,
        params: {
          sync: true,
          syncRate: '1/4',
          rateHz: 2.0,
          phase: 0,
          retriggerMidi: false,
          smoothMs: 4,
          volumeDepth: 0.85,
          panDepth: 0,
          filterDepth: 0,
          filterBaseCutoff: 2400,
          filterResonance: 2.5,
          filterType: 'lowpass',
          points: LFO_PRESETS['Sidechain Pump'].map((p) => ({ ...p })),
          presetName: 'Sidechain Pump',
          modTargets: [],
        },
      } as LFOToolDevice;
    case 'grossbeat':
      return {
        id,
        type: 'grossbeat',
        name: 'Gross Beat',
        enabled: true,
        params: {
          bars: 1,
          timeMix: 1.0,
          volumeMix: 1.0,
          attackMs: 4,
          releaseMs: 8,
          timeSlot: 1,
          volumeSlot: 0,
          timePoints: GROSS_BEAT_TIME_PRESETS[1].points.map((p) => ({ ...p })),
          volumePoints: GROSS_BEAT_VOLUME_PRESETS[0].points.map((p) => ({ ...p })),
        },
      } as GrossBeatDevice;
    case 'vst3':
      return {
        id,
        type: 'vst3',
        name: 'VST3 / AU Host',
        enabled: true,
        params: {
          pluginPath: '',
          pluginName: 'Select Plugin...',
          format: 'VST3',
          parameters: [],
          mix: 1.0,
        },
      };
  }
}
