/**
 * WAV encoding, decoding, peak extraction, and base64 conversion utilities.
 */

export function encodeAudioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return arrayBuffer;
}

export function extractWaveformPeaks(buffer: AudioBuffer, numBins = 600): number[] {
  const length = buffer.length;
  if (length === 0) return new Array(numBins).fill(0);
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const step = Math.max(1, Math.floor(length / numBins));
  const peaks: number[] = [];

  for (let i = 0; i < numBins; i++) {
    const start = i * step;
    const end = Math.min(length, start + step);
    let maxVal = 0;
    for (let j = start; j < end; j += Math.max(1, Math.floor((end - start) / 32))) {
      const v = Math.max(Math.abs(ch0[j]), Math.abs(ch1[j]));
      if (v > maxVal) maxVal = v;
    }
    peaks.push(Math.min(1, maxVal));
  }
  return peaks;
}

export function sliceAudioBuffer(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  offsetSec: number,
  durationSec: number,
  reversed = false
): AudioBuffer {
  const sr = source.sampleRate;
  const startSample = Math.max(0, Math.floor(offsetSec * sr));
  const numSamples = Math.max(1, Math.floor(durationSec * sr));
  const out = ctx.createBuffer(source.numberOfChannels, numSamples, sr);

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const src = source.getChannelData(ch);
    const dst = out.getChannelData(ch);
    for (let i = 0; i < numSamples; i++) {
      const idx = reversed
        ? startSample + (numSamples - 1 - i)
        : startSample + i;
      dst[i] = idx >= 0 && idx < src.length ? src[idx] : 0;
    }
  }
  return out;
}

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function midiNoteToName(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const octave = Math.floor(midi / 12) - 1;
  return `${names[midi % 12]}${octave}`;
}

export function midiNoteToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Synthesize a rich starter audio loop (chords + bass + percussion)
 * so the user can test Stem Separation, Audio-to-MIDI, LFO Tool, and Gross Beat right away!
 */
export function generateStarterAudioBuffer(
  ctx: BaseAudioContext,
  kind: 'full-loop' | 'synth-arp' | 'drum-break',
  bpm = 124
): AudioBuffer {
  const sr = ctx.sampleRate;
  const beats = 8; // 2 bars
  const durationSec = (beats * 60) / bpm;
  const length = Math.floor(durationSec * sr);
  const buf = ctx.createBuffer(2, length, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);

  const beatSec = 60 / bpm;

  // Helper to add a note
  const addTone = (
    startSec: number,
    durSec: number,
    freq: number,
    amp: number,
    pan: number,
    harmonics = 4
  ) => {
    const startIdx = Math.floor(startSec * sr);
    const endIdx = Math.min(length, Math.floor((startSec + durSec) * sr));
    const gainL = amp * Math.cos(((pan + 1) * Math.PI) / 4);
    const gainR = amp * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = startIdx; i < endIdx; i++) {
      const t = (i - startIdx) / sr;
      const env =
        Math.min(1, t / 0.012) * Math.exp(-t / Math.max(0.08, durSec * 0.65));
      let sample = 0;
      for (let h = 1; h <= harmonics; h++) {
        sample += Math.sin(2 * Math.PI * freq * h * t) / (h * 1.15);
      }
      sample *= env * 0.55;
      L[i] += sample * gainL;
      R[i] += sample * gainR;
    }
  };

  const addKick = (startSec: number, amp = 0.72) => {
    const startIdx = Math.floor(startSec * sr);
    const dur = 0.34;
    const endIdx = Math.min(length, Math.floor((startSec + dur) * sr));
    let phase = 0;
    for (let i = startIdx; i < endIdx; i++) {
      const t = (i - startIdx) / sr;
      const f = 48 + 115 * Math.exp(-t * 28);
      phase += (2 * Math.PI * f) / sr;
      const env = Math.exp(-t * 9.5);
      const s = Math.tanh(Math.sin(phase) * 1.6) * env * amp;
      L[i] += s;
      R[i] += s;
    }
  };

  const addSnare = (startSec: number, amp = 0.48) => {
    const startIdx = Math.floor(startSec * sr);
    const dur = 0.2;
    const endIdx = Math.min(length, Math.floor((startSec + dur) * sr));
    let seed = startIdx + 1337;
    for (let i = startIdx; i < endIdx; i++) {
      const t = (i - startIdx) / sr;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const noise = (seed / 0xffffffff) * 2 - 1;
      const tone = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 26);
      const s = (noise * Math.exp(-t * 16) * 0.75 + tone * 0.6) * amp;
      L[i] += s;
      R[i] += s;
    }
  };

  const addHat = (startSec: number, amp = 0.22, open = false) => {
    const startIdx = Math.floor(startSec * sr);
    const dur = open ? 0.24 : 0.06;
    const endIdx = Math.min(length, Math.floor((startSec + dur) * sr));
    let seed = startIdx + 9001;
    let prev = 0;
    for (let i = startIdx; i < endIdx; i++) {
      const t = (i - startIdx) / sr;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const n = (seed / 0xffffffff) * 2 - 1;
      const hp = n - prev * 0.85;
      prev = n;
      const s = hp * Math.exp(-t * (open ? 12 : 42)) * amp;
      L[i] += s * 0.85;
      R[i] += s * 1.15;
    }
  };

  if (kind === 'drum-break' || kind === 'full-loop') {
    for (let b = 0; b < beats; b++) {
      if (b % 2 === 0 || b === 3.5) addKick(b * beatSec, 0.7);
      if (b % 2 === 1) addSnare(b * beatSec, 0.45);
      addHat(b * beatSec, 0.16, false);
      addHat((b + 0.5) * beatSec, 0.22, b % 4 === 3);
    }
    addKick(2.75 * beatSec, 0.55);
    addKick(6.5 * beatSec, 0.6);
  }

  if (kind === 'synth-arp' || kind === 'full-loop') {
    // Rich Am7 -> Fmaj7 -> Dm7 -> Em7 chord pad + bass + lead melody
    const chords = [
      { beat: 0, bass: 45, notes: [57, 60, 64, 67] }, // Am7
      { beat: 2, bass: 41, notes: [53, 57, 60, 64] }, // Fmaj7
      { beat: 4, bass: 50, notes: [57, 62, 65, 69] }, // Dm7
      { beat: 6, bass: 40, notes: [55, 59, 64, 67] }, // Em7
    ];
    for (const c of chords) {
      addTone(c.beat * beatSec, 1.9 * beatSec, midiNoteToFreq(c.bass), 0.36, 0, 2);
      c.notes.forEach((n, idx) => {
        const pan = ((idx / (c.notes.length - 1)) - 0.5) * 0.9;
        addTone(c.beat * beatSec, 1.85 * beatSec, midiNoteToFreq(n), 0.14, pan, 4);
      });
    }
    if (kind === 'synth-arp') {
      const arp = [69, 72, 76, 79, 76, 72, 74, 72, 69, 72, 76, 81, 79, 76, 74, 71];
      arp.forEach((n, i) => {
        addTone(i * 0.5 * beatSec, 0.42 * beatSec, midiNoteToFreq(n), 0.24, (i % 2 === 0 ? -0.35 : 0.35), 5);
      });
    }
  }

  // Soft-clip normalize
  for (let i = 0; i < length; i++) {
    L[i] = Math.tanh(L[i] * 0.95);
    R[i] = Math.tanh(R[i] * 0.95);
  }
  return buf;
}
