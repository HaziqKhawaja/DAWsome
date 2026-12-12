import { GridSynthDevice } from '../types/daw';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function makeWavefoldCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const gain = 1 + amount * 5;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.sin(x * Math.PI * gain * 0.5);
  }
  return curve;
}

interface GridVoice {
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  noise?: AudioBufferSourceNode;
  lfo: OscillatorNode;
  filter: BiquadFilterNode;
  ampGain: GainNode;
}

/**
 * Bitwig "The Grid" / Polymer inspired patchable polyphonic modular synthesizer.
 */
export class GridSynth {
  public readonly output: GainNode;
  private ctx: BaseAudioContext;
  private params: GridSynthDevice['params'];
  private liveVoices = new Map<number, GridVoice>();
  private noiseBuffer: AudioBuffer;
  private modCutoffOffset = 0;

  constructor(ctx: BaseAudioContext, params: GridSynthDevice['params']) {
    this.ctx = ctx;
    this.params = JSON.parse(JSON.stringify(params));
    this.output = ctx.createGain();
    this.output.gain.value = params.gain;

    // Shared 2-second white noise buffer for the Noise module
    const len = Math.floor(ctx.sampleRate * 2);
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  updateParams(params: GridSynthDevice['params']) {
    this.params = JSON.parse(JSON.stringify(params));
    this.output.gain.setTargetAtTime(params.gain, this.ctx.currentTime, 0.015);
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
    } else if (param === 'gain') {
      const target = Math.max(0, Math.min(1.5, this.params.gain + offsetNorm * 0.5));
      this.output.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  private getEffectiveCutoff(): number {
    return Math.max(
      45,
      Math.min(18500, this.params.filterCutoff * Math.pow(2, this.modCutoffOffset * 3.5))
    );
  }

  private createVoice(midi: number, velocity: number, when: number): GridVoice {
    const p = this.params;
    const freqA = midiToFreq(midi);
    const freqB = midiToFreq(midi + p.oscBDetune);

    const oscA = this.ctx.createOscillator();
    oscA.type = p.oscAWave;
    oscA.frequency.setValueAtTime(freqA, when);

    const oscB = this.ctx.createOscillator();
    oscB.type = p.oscBWave;
    oscB.frequency.setValueAtTime(freqB, when);

    const preFilter = this.ctx.createGain();
    const oscAGain = this.ctx.createGain();
    oscAGain.gain.value = 1 - p.oscBMix * 0.45;
    oscA.connect(oscAGain);
    oscAGain.connect(preFilter);

    if (p.patches.oscBToFm) {
      const fmGain = this.ctx.createGain();
      fmGain.gain.value = freqA * 0.65 * Math.max(0.1, p.oscBMix);
      oscB.connect(fmGain);
      fmGain.connect(oscA.frequency);
    } else {
      const oscBGain = this.ctx.createGain();
      oscBGain.gain.value = p.oscBMix;
      oscB.connect(oscBGain);
      oscBGain.connect(preFilter);
    }

    let noise: AudioBufferSourceNode | undefined;
    if (p.patches.noiseToFilter && p.noiseLevel > 0.01) {
      noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;
      const ng = this.ctx.createGain();
      ng.gain.value = p.noiseLevel * 0.45;
      noise.connect(ng);
      ng.connect(preFilter);
      noise.start(when);
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = p.filterType;
    filter.frequency.setValueAtTime(this.getEffectiveCutoff(), when);
    filter.Q.setValueAtTime(p.filterResonance, when);

    if (p.patches.foldEnabled && p.foldAmount > 0.02) {
      const folder = this.ctx.createWaveShaper();
      folder.curve = makeWavefoldCurve(p.foldAmount);
      preFilter.connect(folder);
      folder.connect(filter);
    } else {
      preFilter.connect(filter);
    }

    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(p.lfoRateHz, when);

    if (p.patches.lfoToCutoff && p.lfoDepth > 0.01) {
      const lfoCutG = this.ctx.createGain();
      lfoCutG.gain.value = this.getEffectiveCutoff() * 0.75 * p.lfoDepth;
      lfo.connect(lfoCutG);
      lfoCutG.connect(filter.frequency);
    }
    if (p.patches.lfoToPitch && p.lfoDepth > 0.01) {
      const lfoPitchG = this.ctx.createGain();
      lfoPitchG.gain.value = 35 * p.lfoDepth;
      lfo.connect(lfoPitchG);
      lfoPitchG.connect(oscA.detune);
    }

    const ampGain = this.ctx.createGain();
    const peak = Math.max(0.04, velocity * 0.34);
    const atk = Math.max(0.004, p.attack);
    const dec = Math.max(0.015, p.decay);
    const sus = Math.max(0.001, p.sustain * peak);

    ampGain.gain.setValueAtTime(0.0001, when);
    ampGain.gain.linearRampToValueAtTime(peak, when + atk);
    ampGain.gain.exponentialRampToValueAtTime(sus, when + atk + dec);

    filter.connect(ampGain);
    ampGain.connect(this.output);

    oscA.start(when);
    oscB.start(when);
    lfo.start(when);

    return { oscA, oscB, noise, lfo, filter, ampGain };
  }

  scheduleNote(midi: number, velocity: number, startTime: number, durationSec: number) {
    const voice = this.createVoice(midi, velocity, startTime);
    const rel = Math.max(0.02, this.params.release);
    const endTime = startTime + Math.max(0.03, durationSec);

    voice.ampGain.gain.cancelScheduledValues(endTime);
    voice.ampGain.gain.setValueAtTime(Math.max(0.001, velocity * 0.3 * this.params.sustain), endTime);
    voice.ampGain.gain.exponentialRampToValueAtTime(0.0001, endTime + rel);

    const stopAt = endTime + rel + 0.03;
    voice.oscA.stop(stopAt);
    voice.oscB.stop(stopAt);
    voice.lfo.stop(stopAt);
    voice.noise?.stop(stopAt);
    voice.oscA.onended = () => {
      voice.ampGain.disconnect();
      voice.filter.disconnect();
    };
  }

  noteOn(midi: number, velocity = 0.85) {
    this.noteOff(midi);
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
      voice.oscA.stop(stopAt);
      voice.oscB.stop(stopAt);
      voice.lfo.stop(stopAt);
      voice.noise?.stop(stopAt);
    } catch {}
  }

  releaseAll() {
    Array.from(this.liveVoices.keys()).forEach((m) => this.noteOff(m));
  }
}
