import { MidiNote, ScaleDevice } from '../types/daw';
import { uid } from './dawDefaults';
import { SCALES } from './midiFxUtils';

/**
 * Bjorklund Euclidean rhythm generator: evenly distributes `pulses` hits across `steps` slots
 * with optional step rotation.
 */
export function generateEuclideanPattern(
  pulses: number,
  steps: number,
  rotation = 0
): boolean[] {
  const n = Math.max(1, Math.min(64, Math.round(steps)));
  const k = Math.max(0, Math.min(n, Math.round(pulses)));
  if (k === 0) return new Array(n).fill(false);
  if (k === n) return new Array(n).fill(true);

  const pattern: boolean[] = [];
  for (let i = 0; i < n; i++) {
    // Bresenham / floor Euclidean distribution (mathematically identical to Bjorklund)
    const prev = Math.floor(((i - 1) * k) / n);
    const curr = Math.floor((i * k) / n);
    pattern.push(i === 0 ? true : curr > prev);
  }

  const rot = ((rotation % n) + n) % n;
  if (rot === 0) return pattern;
  return pattern.map((_, i) => pattern[(i - rot + n) % n]);
}

/**
 * FL Studio Riff Machine–inspired generative MIDI writer locked to the chosen Root & Scale.
 */
export function generateRiffMachineNotes(
  root: number,
  scaleName: ScaleDevice['params']['scaleName'],
  durationBeats: number,
  style: 'melody' | 'chords' | 'bassline' | 'arp'
): MidiNote[] {
  const scale = SCALES[scaleName] || SCALES.Minor;
  const scalePitch = (octaveBase: number, deg: number): number => {
    const oct = Math.floor(deg / scale.length);
    const idx = ((deg % scale.length) + scale.length) % scale.length;
    return Math.max(24, Math.min(88, octaveBase + root + oct * 12 + scale[idx]));
  };

  const notes: MidiNote[] = [];
  const totalBeats = Math.max(4, durationBeats);

  if (style === 'chords') {
    const prog = [0, 5, 3, 4]; // i - VI - iv - v (or I - vi - IV - V)
    const chordLen = 2;
    const count = Math.ceil(totalBeats / chordLen);
    for (let i = 0; i < count; i++) {
      const start = i * chordLen;
      if (start >= totalBeats) break;
      const deg = prog[i % prog.length];
      [deg, deg + 2, deg + 4, deg + 6].forEach((d, voiceIdx) => {
        notes.push({
          id: uid('n'),
          pitch: scalePitch(48, d),
          startBeat: start,
          durationBeats: Math.min(chordLen * 0.94, totalBeats - start),
          velocity: voiceIdx === 0 ? 0.84 : 0.72,
        });
      });
    }
    return notes;
  }

  if (style === 'bassline') {
    const prog = [0, 0, 5, 3, 4, 4, 2, 0];
    const rhythm = generateEuclideanPattern(5, 8, 0);
    const stepLen = 0.5;
    const totalSteps = Math.floor(totalBeats / stepLen);
    for (let s = 0; s < totalSteps; s++) {
      if (!rhythm[s % rhythm.length]) continue;
      const deg = prog[Math.floor(s / 4) % prog.length];
      notes.push({
        id: uid('n'),
        pitch: scalePitch(36, deg),
        startBeat: s * stepLen,
        durationBeats: stepLen * 0.85,
        velocity: s % 4 === 0 ? 0.94 : 0.76,
      });
    }
    return notes;
  }

  if (style === 'arp') {
    const stepLen = 0.25;
    const totalSteps = Math.floor(totalBeats / stepLen);
    const motif = [0, 2, 4, 6, 4, 2, 7, 4];
    for (let s = 0; s < totalSteps; s++) {
      const chordShift = Math.floor(s / 16) % 2 === 1 ? 3 : 0;
      const deg = motif[s % motif.length] + chordShift;
      notes.push({
        id: uid('n'),
        pitch: scalePitch(60, deg),
        startBeat: s * stepLen,
        durationBeats: stepLen * 0.85,
        velocity: s % 4 === 0 ? 0.9 : 0.68 + (s % 2) * 0.1,
      });
    }
    return notes;
  }

  // Melodic Riff (syncopated stepwise + leap phrasing)
  const rhythm = generateEuclideanPattern(9, 16, 1);
  const stepLen = 0.5;
  const totalSteps = Math.floor(totalBeats / stepLen);
  let currDeg = 0;
  for (let s = 0; s < totalSteps; s++) {
    if (!rhythm[s % rhythm.length]) continue;
    const move = [-2, -1, 1, 1, 2, 3][Math.floor(Math.random() * 6)];
    currDeg = Math.max(0, Math.min(9, currDeg + move));
    const dur = Math.random() > 0.65 ? 0.75 : 0.42;
    notes.push({
      id: uid('n'),
      pitch: scalePitch(60, currDeg),
      startBeat: s * stepLen,
      durationBeats: Math.min(dur, totalBeats - s * stepLen),
      velocity: s % 4 === 0 ? 0.92 : 0.7 + Math.random() * 0.2,
    });
  }
  return notes;
}
