import {
  ArpeggiatorDevice,
  ChordDevice,
  Device,
  DeviceType,
  ScaleDevice,
} from '../types/daw';
import { syncRateToBeats } from './dawDefaults';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALES: Record<ScaleDevice['params']['scaleName'], number[]> = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'Harmonic Minor': [0, 2, 3, 5, 7, 8, 11],
  'Pentatonic Minor': [0, 3, 5, 7, 10],
  'Pentatonic Major': [0, 2, 4, 7, 9],
  Blues: [0, 3, 5, 6, 7, 10],
};

export const CHORD_PRESETS: Record<string, number[]> = {
  Major: [0, 4, 7],
  Minor: [0, 3, 7],
  Maj7: [0, 4, 7, 11],
  Min7: [0, 3, 7, 10],
  Dom7: [0, 4, 7, 10],
  Sus4: [0, 5, 7],
  'Power 5th': [0, 7, 12],
  'Octave Stack': [0, 12, -12],
  'Add9 Minor': [0, 3, 7, 14],
};

export function isInstrumentType(type: DeviceType): boolean {
  return (
    type === 'polysynth' ||
    type === 'drumrack' ||
    type === 'fmsynth' ||
    type === 'simpler' ||
    type === 'gridsynth' ||
    type === 'wavetable'
  );
}

export function isMidiFxType(type: DeviceType): boolean {
  return type === 'arpeggiator' || type === 'chord' || type === 'scale';
}

export function quantizePitchToScale(
  pitch: number,
  root: number,
  scaleName: ScaleDevice['params']['scaleName']
): number {
  const intervals = SCALES[scaleName] || SCALES.Minor;
  const rel = ((pitch - root) % 12 + 12) % 12;
  if (intervals.includes(rel)) return pitch;
  let bestDiff = 99;
  for (const iv of intervals) {
    const d1 = iv - rel;
    const d2 = iv - 12 - rel;
    const d3 = iv + 12 - rel;
    for (const d of [d1, d2, d3]) {
      if (Math.abs(d) < Math.abs(bestDiff)) bestDiff = d;
    }
  }
  return Math.max(0, Math.min(127, pitch + bestDiff));
}

export interface ExpandedMidiEvent {
  pitch: number;
  velocity: number;
  offsetBeats: number;
  durationBeats: number;
}

/**
 * Runs a single incoming/sequenced MIDI note through a track's enabled MIDI FX chain
 * (Scale -> Chord -> Arpeggiator in their exact rack order).
 */
export function applyMidiFxChain(
  pitch: number,
  velocity: number,
  durationBeats: number,
  devices: Device[]
): ExpandedMidiEvent[] {
  let events: ExpandedMidiEvent[] = [
    { pitch, velocity, offsetBeats: 0, durationBeats },
  ];

  const midiDevs = devices.filter((d) => d.enabled && isMidiFxType(d.type));
  if (midiDevs.length === 0) return events;

  for (const dev of midiDevs) {
    if (dev.type === 'scale') {
      const sc = dev as ScaleDevice;
      events = events.map((ev) => ({
        ...ev,
        pitch: quantizePitchToScale(ev.pitch, sc.params.root, sc.params.scaleName),
      }));
    } else if (dev.type === 'chord') {
      const ch = dev as ChordDevice;
      const out: ExpandedMidiEvent[] = [];
      for (const ev of events) {
        ch.params.intervals.forEach((semi, idx) => {
          const p = Math.max(0, Math.min(127, ev.pitch + semi));
          out.push({
            ...ev,
            pitch: p,
            velocity: idx === 0 ? ev.velocity : Math.max(0.15, ev.velocity * ch.params.velocityScale),
          });
        });
      }
      events = out;
    } else if (dev.type === 'arpeggiator') {
      const arp = dev as ArpeggiatorDevice;
      const stepBeats = Math.max(0.0625, syncRateToBeats(arp.params.rate));
      const basePitches = Array.from(new Set(events.map((e) => e.pitch))).sort((a, b) => a - b);
      const pool: number[] = [];
      for (let oct = 0; oct < arp.params.octaves; oct++) {
        for (const bp of basePitches) {
          const p = bp + oct * 12;
          if (p <= 127) pool.push(p);
        }
      }
      if (pool.length === 0) continue;

      let seq = [...pool];
      if (arp.params.style === 'down') {
        seq = [...pool].reverse();
      } else if (arp.params.style === 'updown' && pool.length > 1) {
        seq = [...pool, ...pool.slice(1, -1).reverse()];
      }

      const maxDur = Math.max(...events.map((e) => e.offsetBeats + e.durationBeats));
      const baseVel = events[0]?.velocity ?? velocity;
      const stepsCount = Math.max(1, Math.ceil(maxDur / stepBeats));
      const out: ExpandedMidiEvent[] = [];
      for (let s = 0; s < stepsCount; s++) {
        const off = s * stepBeats;
        if (off >= maxDur - 1e-4) break;
        const p =
          arp.params.style === 'random'
            ? seq[Math.floor(Math.random() * seq.length)]
            : seq[s % seq.length];
        out.push({
          pitch: p,
          velocity: baseVel,
          offsetBeats: off,
          durationBeats: Math.min(stepBeats * arp.params.gate, maxDur - off),
        });
      }
      events = out;
    }
  }

  return events;
}
