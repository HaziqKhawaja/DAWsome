import { WavetableBank, WavetableDevice } from '../types/daw';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const NUM_HARMONICS = 32;

/**
 * Compute harmonic Fourier coefficients (imag array for Web Audio PeriodicWave)
 * for a given Wavetable Bank and morph position (0..1).
 */
export function computeWavetableHarmonics(
  bank: WavetableBank,
  position: number
): { real: Float32Array<ArrayBuffer>; imag: Float32Array<ArrayBuffer> } {
  const pos = Math.max(0, Math.min(1, position));
  const real = new Float32Array(new ArrayBuffer((NUM_HARMONICS + 1) * 4));
  const imag = new Float32Array(new ArrayBuffer((NUM_HARMONICS + 1) * 4));

  for (let n = 1; n <= NUM_HARMONICS; n++) {
    let amp = 0;
    if (bank === 'Basic Shapes') {
      // Morph: 0 = Sine -> 0.33 = Triangle -> 0.66 = Sawtooth -> 1.0 = Square
      const sine = n === 1 ? 1 : 0;
      const tri = n % 2 === 1 ? (n % 4 === 1 ? 1 : -1) / (n * n) : 0;
      const saw = (n % 2 === 1 ? 1 : -1) / n;
      const sqr = n % 2 === 1 ? 1 / n : 0;
      if (pos < 0.333) {
        const t = pos / 0.333;
        amp = sine * (1 - t) + tri * t;
      } else if (pos < 0.666) {
        const t = (pos - 0.333) / 0.333;
        amp = tri * (1 - t) + saw * t;
      } else {
        const t = (pos - 0.666) / 0.334;
        amp = saw * (1 - t) + sqr * t;
      }
    } else if (bank === 'PWM Acid') {
      // Variable pulse width duty cycle from 50% down to 6%
      const duty = 0.5 - pos * 0.44;
      amp = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
    } else if (bank === 'Digital Formant') {
      // Sweeping resonant vocal formant peak across harmonics 2..16
      const center = 2 + pos * 14;
      const spread = 2.2;
      const env = Math.exp(-Math.pow((n - center) / spread, 2));
      amp = (n === 1 ? 0.65 : 0) + (env * 0.85) / Math.sqrt(n);
    } else if (bank === 'Harmonic Glass') {
      // Crystalline odd/metallic upper partials fading in with position
      const highBoost = Math.pow(pos, 1.2);
      const isGlass = n === 1 || n === 3 || n === 5 || n === 7 || n === 11 || n === 14 || n === 19;
      amp = n === 1 ? 0.9 : isGlass ? (highBoost * 0.75) / Math.pow(n, 0.75) : 0;
    } else if (bank === 'Sub Growl') {
      // Deep sub + folding FM-like mid-bass harmonics
      const fold = 1 + pos * 6;
      amp = (n === 1 ? 1.0 : 0) + (Math.sin(n * fold * 0.6) * pos * 0.6) / Math.pow(n, 0.7);
    } else {
      // Organ Drawbars (Hammond-style 1, 2, 3, 4, 6, 8, 10, 12)
      const bars = [1, 2, 3, 4, 6, 8, 10, 12];
      const idx = bars.indexOf(n);
      if (idx >= 0) {
        const cutoffBar = 1 + pos * (bars.length - 1);
        amp = idx <= cutoffBar ? 0.8 / Math.sqrt(n) : 0;
      }
    }
    imag[n] = amp;
  }

  return { real, imag };
}

/**
 * Sample 1 cycle of the wavetable (for UI oscilloscope / 3D wavetable visualization)
 */
export function sampleWavetableCycle(
  bank: WavetableBank,
  position: number,
  samples = 96
): number[] {
  const { imag } = computeWavetableHarmonics(bank, position);
  const out = new Array<number>(samples).fill(0);
  let maxAbs = 0.001;
  for (let i = 0; i < samples; i++) {
    const phase = (i / samples) * Math.PI * 2;
    let sum = 0;
    for (let n = 1; n <= NUM_HARMONICS; n++) {
      if (Math.abs(imag[n]) > 1e-4) {
        sum += imag[n] * Math.sin(n * phase);
      }
    }
    out[i] = sum;
    if (Math.abs(sum) > maxAbs) maxAbs = Math.abs(sum);
  }
  return out.map((v) => v / maxAbs);
}

interface WavetableVoice {
  oscs: OscillatorNode[];
  subOsc: OscillatorNode;
  filter: BiquadFilterNode;
  ampGain: GainNode;
}

/**
 * Ableton Wavetable / FL Harmor / Bitwig Polymer-style Morphing Wavetable Synthesizer.
 */
export class WavetableSynth {
  public readonly output: GainNode;
  private ctx: BaseAudioContext;
  private params: WavetableDevice['params'];
  private liveVoices = new Map<number, WavetableVoice>();
  private cachedWave: PeriodicWave;
  private lastBank: WavetableBank;
  private lastPos: number;
  private modCutoffOffset = 0;
  private modPosOffset = 0;

  constructor(ctx: BaseAudioContext, params: WavetableDevice['params']) {
    this.ctx = ctx;
    this.params = { ...params };
    this.output = ctx.createGain();
    this.output.gain.value = params.gain;
    this.lastBank = params.bank;
    this.lastPos = params.position;
    this.cachedWave = this.buildPeriodicWave(params.bank, params.position);
  }

  private buildPeriodicWave(bank: WavetableBank, pos: number): PeriodicWave {
    const { real, imag } = computeWavetableHarmonics(bank, pos);
    return this.ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private refreshWaveIfNeeded() {
    const effPos = Math.max(0, Math.min(1, this.params.position + this.modPosOffset * 0.5));
    if (this.params.bank !== this.lastBank || Math.abs(effPos - this.lastPos) > 0.015) {
      this.cachedWave = this.buildPeriodicWave(this.params.bank, effPos);
      this.lastBank = this.params.bank;
      this.lastPos = effPos;
      this.liveVoices.forEach((v) => {
        v.oscs.forEach((o) => o.setPeriodicWave(this.cachedWave));
      });
    }
  }

  updateParams(params: WavetableDevice['params']) {
    this.params = { ...params };
    this.output.gain.setTargetAtTime(params.gain, this.ctx.currentTime, 0.015);
    this.refreshWaveIfNeeded();
    const cutoff = this.getEffectiveCutoff();
    this.liveVoices.forEach((v) => {
      v.filter.type = params.filterType;
      v.filter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.015);
      v.filter.Q.setTargetAtTime(params.filterResonance, this.ctx.currentTime, 0.015);
    });
  }

  applyModulation(param: string, offsetNorm: number) {
    if (param === 'cutoff' || param === 'filterCutoff') {
      this.modCutoffOffset = offsetNorm;
      const cutoff = this.getEffectiveCutoff();
      this.liveVoices.forEach((v) => {
        v.filter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.015);
      });
    } else if (param === 'resonance') {
      const target = Math.max(0.5, Math.min(20, this.params.filterResonance + offsetNorm * 8));
      this.liveVoices.forEach((v) => v.filter.Q.setTargetAtTime(target, this.ctx.currentTime, 0.015));
    } else if (param === 'mix' || param === 'position') {
      this.modPosOffset = offsetNorm;
      this.refreshWaveIfNeeded();
    } else if (param === 'gain') {
      const target = Math.max(0, Math.min(1.5, this.params.gain + offsetNorm * 0.5));
      this.output.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  private getEffectiveCutoff(): number {
    return Math.max(
      45,
      Math.min(19000, this.params.filterCutoff * Math.pow(2, this.modCutoffOffset * 3.5))
    );
  }

  private createVoice(midi: number, velocity: number, when: number): WavetableVoice {
    const p = this.params;
    const freq = midiToFreq(midi);
    const filter = this.ctx.createBiquadFilter();
    filter.type = p.filterType;
    filter.frequency.setValueAtTime(this.getEffectiveCutoff(), when);
    filter.Q.setValueAtTime(p.filterResonance, when);

    const ampGain = this.ctx.createGain();
    const peak = Math.max(0.04, velocity * 0.34);
    const atk = Math.max(0.004, p.attack);
    const dec = Math.max(0.015, p.decay);
    const sus = Math.max(0.001, p.sustain * peak);

    ampGain.gain.setValueAtTime(0.0001, when);
    ampGain.gain.linearRampToValueAtTime(peak, when + atk);
    ampGain.gain.exponentialRampToValueAtTime(sus, when + atk + dec);

    const voicesCount = Math.max(1, Math.min(5, p.unisonVoices));
    const oscs: OscillatorNode[] = [];
    const voiceNorm = 1 / Math.sqrt(voicesCount);

    for (let i = 0; i < voicesCount; i++) {
      const osc = this.ctx.createOscillator();
      osc.setPeriodicWave(this.cachedWave);
      osc.frequency.setValueAtTime(freq, when);
      const spread = voicesCount === 1 ? 0 : (i / (voicesCount - 1) - 0.5) * 2;
      osc.detune.setValueAtTime(spread * p.unisonDetune, when);

      const g = this.ctx.createGain();
      g.gain.value = voiceNorm;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = spread * 0.65;

      osc.connect(g);
      g.connect(pan);
      pan.connect(filter);
      osc.start(when);
      oscs.push(osc);
    }

    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(freq * 0.5, when);
    const subG = this.ctx.createGain();
    subG.gain.value = p.subLevel * 0.45;
    subOsc.connect(subG);
    subG.connect(filter);
    subOsc.start(when);

    filter.connect(ampGain);
    ampGain.connect(this.output);

    return { oscs, subOsc, filter, ampGain };
  }

  scheduleNote(midi: number, velocity: number, startTime: number, durationSec: number) {
    this.refreshWaveIfNeeded();
    const voice = this.createVoice(midi, velocity, startTime);
    const rel = Math.max(0.02, this.params.release);
    const endTime = startTime + Math.max(0.03, durationSec);

    voice.ampGain.gain.cancelScheduledValues(endTime);
    voice.ampGain.gain.setValueAtTime(Math.max(0.001, velocity * 0.3 * this.params.sustain), endTime);
    voice.ampGain.gain.exponentialRampToValueAtTime(0.0001, endTime + rel);

    const stopAt = endTime + rel + 0.03;
    voice.oscs.forEach((o) => o.stop(stopAt));
    voice.subOsc.stop(stopAt);
    voice.subOsc.onended = () => {
      voice.ampGain.disconnect();
      voice.filter.disconnect();
    };
  }

  noteOn(midi: number, velocity = 0.85) {
    this.noteOff(midi);
    this.refreshWaveIfNeeded();
    const voice = this.createVoice(midi, velocity, this.ctx.currentTime);
    this.liveVoices.set(midi, voice);
  }

  noteOff(midi: number) {
    const voice = this.liveVoices.get(midi);
    if (!voice) return;
    this.liveVoices.delete(midi);
    const now = this.ctx.currentTime;
    const rel = Math.max(0.02, this.params.release);
    voice.ampGain.gain.cancelScheduledValues(now);
    voice.ampGain.gain.setValueAtTime(Math.max(0.001, voice.ampGain.gain.value), now);
    voice.ampGain.gain.exponentialRampToValueAtTime(0.0001, now + rel);
    const stopAt = now + rel + 0.03;
    try {
      voice.oscs.forEach((o) => o.stop(stopAt));
      voice.subOsc.stop(stopAt);
    } catch {}
  }

  releaseAll() {
    Array.from(this.liveVoices.keys()).forEach((m) => this.noteOff(m));
  }
}
