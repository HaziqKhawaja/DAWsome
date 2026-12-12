import { FMSynthDevice } from '../types/daw';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface FMVoice {
  midi: number;
  carrier: OscillatorNode;
  modulator: OscillatorNode;
  modGain: GainNode;
  filter: BiquadFilterNode;
  ampGain: GainNode;
}

/**
 * Ableton Operator / FL Sytrus / Bitwig Phase-4 inspired 2-Op FM Synthesizer.
 */
export class FMSynth {
  public readonly output: GainNode;
  private ctx: BaseAudioContext;
  private params: FMSynthDevice['params'];
  private liveVoices = new Map<number, FMVoice>();
  private modCutoffOffset = 0;

  constructor(ctx: BaseAudioContext, params: FMSynthDevice['params']) {
    this.ctx = ctx;
    this.params = { ...params };
    this.output = ctx.createGain();
    this.output.gain.value = params.gain;
  }

  updateParams(params: FMSynthDevice['params']) {
    this.params = { ...params };
    this.output.gain.setTargetAtTime(params.gain, this.ctx.currentTime, 0.015);
    const cutoff = this.getEffectiveCutoff();
    this.liveVoices.forEach((v) => {
      v.filter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.015);
      v.filter.Q.setTargetAtTime(params.filterResonance, this.ctx.currentTime, 0.015);
    });
  }

  applyModulation(param: string, offsetNorm: number) {
    if (param === 'filterCutoff' || param === 'cutoff') {
      this.modCutoffOffset = offsetNorm;
      const cutoff = this.getEffectiveCutoff();
      this.liveVoices.forEach((v) => {
        v.filter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.015);
      });
    } else if (param === 'gain') {
      const target = Math.max(0, Math.min(1.5, this.params.gain + offsetNorm * 0.5));
      this.output.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  private getEffectiveCutoff(): number {
    return Math.max(
      50,
      Math.min(18500, this.params.filterCutoff * Math.pow(2, this.modCutoffOffset * 3.5))
    );
  }

  private createVoice(midi: number, velocity: number, when: number): FMVoice {
    const p = this.params;
    const freq = midiToFreq(midi);

    const carrier = this.ctx.createOscillator();
    carrier.type = p.carrierWave;
    carrier.frequency.setValueAtTime(freq, when);

    const modulator = this.ctx.createOscillator();
    modulator.type = p.modWave;
    modulator.frequency.setValueAtTime(freq * Math.max(0.25, p.fmRatio), when);

    const modGain = this.ctx.createGain();
    const peakIndex = Math.max(0, p.fmIndex * (0.4 + velocity * 0.6));
    modGain.gain.setValueAtTime(Math.max(0.01, peakIndex), when);
    modGain.gain.exponentialRampToValueAtTime(
      Math.max(0.01, peakIndex * 0.15),
      when + Math.max(0.02, p.modDecay)
    );

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(this.getEffectiveCutoff(), when);
    filter.Q.setValueAtTime(p.filterResonance, when);

    const ampGain = this.ctx.createGain();
    const peakAmp = Math.max(0.04, velocity * 0.36);
    const atk = Math.max(0.003, p.attack);
    const dec = Math.max(0.01, p.decay);
    const sus = Math.max(0.001, p.sustain * peakAmp);

    ampGain.gain.setValueAtTime(0.0001, when);
    ampGain.gain.linearRampToValueAtTime(peakAmp, when + atk);
    ampGain.gain.exponentialRampToValueAtTime(sus, when + atk + dec);

    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(filter);
    filter.connect(ampGain);
    ampGain.connect(this.output);

    carrier.start(when);
    modulator.start(when);

    return { midi, carrier, modulator, modGain, filter, ampGain };
  }

  scheduleNote(midi: number, velocity: number, startTime: number, durationSec: number) {
    const voice = this.createVoice(midi, velocity, startTime);
    const rel = Math.max(0.02, this.params.release);
    const endTime = startTime + Math.max(0.03, durationSec);

    voice.ampGain.gain.cancelScheduledValues(endTime);
    voice.ampGain.gain.setValueAtTime(Math.max(0.001, velocity * 0.32 * this.params.sustain), endTime);
    voice.ampGain.gain.exponentialRampToValueAtTime(0.0001, endTime + rel);

    const stopAt = endTime + rel + 0.03;
    voice.carrier.stop(stopAt);
    voice.modulator.stop(stopAt);
    voice.carrier.onended = () => {
      voice.ampGain.disconnect();
      voice.filter.disconnect();
      voice.modGain.disconnect();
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
      voice.carrier.stop(stopAt);
      voice.modulator.stop(stopAt);
    } catch {}
  }

  releaseAll() {
    Array.from(this.liveVoices.keys()).forEach((m) => this.noteOff(m));
  }
}
