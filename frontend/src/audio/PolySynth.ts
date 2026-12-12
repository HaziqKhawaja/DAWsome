import { PolySynthDevice } from '../types/daw';
import { midiNoteToFreq } from '../utils/audioUtils';

interface ActiveVoice {
  stop: (time?: number) => void;
  filter: BiquadFilterNode;
}

export class PolySynth {
  private ctx: BaseAudioContext;
  public output: GainNode;
  private params: PolySynthDevice['params'];
  private liveVoices = new Map<number, ActiveVoice>();
  private cutoffModOffset = 0;

  constructor(ctx: BaseAudioContext, params: PolySynthDevice['params']) {
    this.ctx = ctx;
    this.params = { ...params };
    this.output = ctx.createGain();
    this.output.gain.value = params.gain;
  }

  updateParams(params: PolySynthDevice['params']) {
    this.params = { ...params };
    const now = this.ctx.currentTime;
    this.output.gain.setTargetAtTime(Math.max(0, params.gain), now, 0.015);
    this.liveVoices.forEach((v) => {
      v.filter.type = params.filterType;
      v.filter.Q.setTargetAtTime(params.filterResonance, now, 0.02);
      const targetCutoff = Math.max(40, Math.min(19000, params.filterCutoff + this.cutoffModOffset));
      v.filter.frequency.setTargetAtTime(targetCutoff, now, 0.02);
    });
  }

  applyModulation(param: string, offsetNormalized: number) {
    if (param === 'filterCutoff') {
      this.cutoffModOffset = offsetNormalized * 8000;
      const now = this.ctx.currentTime;
      const target = Math.max(40, Math.min(19000, this.params.filterCutoff + this.cutoffModOffset));
      this.liveVoices.forEach((v) => {
        v.filter.frequency.setTargetAtTime(target, now, 0.015);
      });
    } else if (param === 'gain') {
      const target = Math.max(0, Math.min(1.5, this.params.gain * (1 + offsetNormalized * 0.6)));
      this.output.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  /** Trigger a scheduled note (used by arrangement playback & offline rendering) */
  scheduleNote(midi: number, velocity: number, startTime: number, durationSec: number) {
    const p = this.params;
    const freq = midiNoteToFreq(midi);
    const vel = Math.max(0.05, Math.min(1, velocity));

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();

    osc1.type = p.osc1Wave;
    osc2.type = p.osc2Wave;
    sub.type = 'sine';

    osc1.frequency.setValueAtTime(freq, startTime);
    osc2.frequency.setValueAtTime(freq, startTime);
    osc2.detune.setValueAtTime(p.detuneCents, startTime);
    sub.frequency.setValueAtTime(freq * 0.5, startTime);

    const g1 = this.ctx.createGain();
    const g2 = this.ctx.createGain();
    const gSub = this.ctx.createGain();
    g1.gain.value = (1 - p.oscMix) * 0.55;
    g2.gain.value = p.oscMix * 0.55;
    gSub.gain.value = p.subLevel * 0.45;

    const filter = this.ctx.createBiquadFilter();
    filter.type = p.filterType;
    filter.Q.setValueAtTime(p.filterResonance, startTime);
    const baseCut = Math.max(40, Math.min(19000, p.filterCutoff + this.cutoffModOffset));
    const peakCut = Math.max(40, Math.min(19000, baseCut + p.filterEnvAmount * vel));
    const susCut = Math.max(40, Math.min(19000, baseCut + p.filterEnvAmount * p.sustain * vel));

    const atk = Math.max(0.003, p.attack);
    const dec = Math.max(0.01, p.decay);
    const rel = Math.max(0.015, p.release);

    filter.frequency.setValueAtTime(baseCut, startTime);
    filter.frequency.linearRampToValueAtTime(peakCut, startTime + atk);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, susCut), startTime + atk + dec);

    const amp = this.ctx.createGain();
    const peakAmp = vel * 0.42;
    const susAmp = Math.max(0.0001, peakAmp * Math.max(0.01, p.sustain));
    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.linearRampToValueAtTime(peakAmp, startTime + atk);
    amp.gain.exponentialRampToValueAtTime(susAmp, startTime + atk + dec);

    const noteOffTime = startTime + Math.max(0.02, durationSec);
    amp.gain.setValueAtTime(susAmp, noteOffTime);
    amp.gain.exponentialRampToValueAtTime(0.0001, noteOffTime + rel);
    filter.frequency.setValueAtTime(Math.max(40, susCut), noteOffTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, baseCut), noteOffTime + rel);

    osc1.connect(g1);
    osc2.connect(g2);
    sub.connect(gSub);
    g1.connect(filter);
    g2.connect(filter);
    gSub.connect(filter);
    filter.connect(amp);
    amp.connect(this.output);

    osc1.start(startTime);
    osc2.start(startTime);
    sub.start(startTime);

    const stopAt = noteOffTime + rel + 0.03;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    sub.stop(stopAt);
  }

  /** Live MIDI / Piano Roll audition noteOn */
  noteOn(midi: number, velocity = 0.85) {
    this.noteOff(midi);
    const now = this.ctx.currentTime;
    const p = this.params;
    const freq = midiNoteToFreq(midi);
    const vel = Math.max(0.05, Math.min(1, velocity));

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();

    osc1.type = p.osc1Wave;
    osc2.type = p.osc2Wave;
    sub.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.setValueAtTime(p.detuneCents, now);
    sub.frequency.setValueAtTime(freq * 0.5, now);

    const g1 = this.ctx.createGain();
    const g2 = this.ctx.createGain();
    const gSub = this.ctx.createGain();
    g1.gain.value = (1 - p.oscMix) * 0.55;
    g2.gain.value = p.oscMix * 0.55;
    gSub.gain.value = p.subLevel * 0.45;

    const filter = this.ctx.createBiquadFilter();
    filter.type = p.filterType;
    filter.Q.setValueAtTime(p.filterResonance, now);
    const baseCut = Math.max(40, Math.min(19000, p.filterCutoff + this.cutoffModOffset));
    const peakCut = Math.max(40, Math.min(19000, baseCut + p.filterEnvAmount * vel));
    const susCut = Math.max(40, Math.min(19000, baseCut + p.filterEnvAmount * p.sustain * vel));

    const atk = Math.max(0.003, p.attack);
    const dec = Math.max(0.01, p.decay);
    filter.frequency.setValueAtTime(baseCut, now);
    filter.frequency.linearRampToValueAtTime(peakCut, now + atk);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, susCut), now + atk + dec);

    const amp = this.ctx.createGain();
    const peakAmp = vel * 0.42;
    const susAmp = Math.max(0.0001, peakAmp * Math.max(0.01, p.sustain));
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peakAmp, now + atk);
    amp.gain.exponentialRampToValueAtTime(susAmp, now + atk + dec);

    osc1.connect(g1);
    osc2.connect(g2);
    sub.connect(gSub);
    g1.connect(filter);
    g2.connect(filter);
    gSub.connect(filter);
    filter.connect(amp);
    amp.connect(this.output);

    osc1.start(now);
    osc2.start(now);
    sub.start(now);

    this.liveVoices.set(midi, {
      filter,
      stop: (t = this.ctx.currentTime) => {
        const rel = Math.max(0.015, this.params.release);
        amp.gain.cancelScheduledValues(t);
        amp.gain.setValueAtTime(Math.max(0.0001, amp.gain.value), t);
        amp.gain.exponentialRampToValueAtTime(0.0001, t + rel);
        osc1.stop(t + rel + 0.03);
        osc2.stop(t + rel + 0.03);
        sub.stop(t + rel + 0.03);
      },
    });
  }

  noteOff(midi: number) {
    const v = this.liveVoices.get(midi);
    if (v) {
      v.stop(this.ctx.currentTime);
      this.liveVoices.delete(midi);
    }
  }

  releaseAll() {
    this.liveVoices.forEach((v) => v.stop(this.ctx.currentTime));
    this.liveVoices.clear();
  }
}
