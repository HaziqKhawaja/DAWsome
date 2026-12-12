import { SimplerDevice } from '../types/daw';
import { audioAssets } from './AudioAssetRegistry';

interface SimplerVoice {
  src: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  ampGain: GainNode;
}

/**
 * Ableton Simpler / FL DirectWave / Bitwig Sampler chromatic audio sampler.
 */
export class SimplerInstrument {
  public readonly output: GainNode;
  private ctx: BaseAudioContext;
  private params: SimplerDevice['params'];
  private liveVoices = new Map<number, SimplerVoice>();
  private modCutoffOffset = 0;

  constructor(ctx: BaseAudioContext, params: SimplerDevice['params']) {
    this.ctx = ctx;
    this.params = { ...params };
    this.output = ctx.createGain();
    this.output.gain.value = params.gain;
  }

  updateParams(params: SimplerDevice['params']) {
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
      Math.min(19000, this.params.filterCutoff * Math.pow(2, this.modCutoffOffset * 3.5))
    );
  }

  private getBuffer(): AudioBuffer | undefined {
    if (this.params.audioAssetId) {
      const b = audioAssets.get(this.params.audioAssetId);
      if (b) return b;
    }
    // Fallback to first loaded starter asset so Simpler makes sound right away!
    return audioAssets.get('asset_starter_arp') || audioAssets.get('asset_starter_full');
  }

  private startVoice(midi: number, velocity: number, when: number): SimplerVoice | null {
    const buf = this.getBuffer();
    if (!buf) return null;

    const p = this.params;
    const rate = Math.pow(2, (midi - p.rootNote) / 12);
    const startSec = Math.max(0, Math.min(0.95, p.startNorm)) * buf.duration;
    const endSec = Math.max(startSec + 0.02, Math.min(1, p.endNorm) * buf.duration);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, when);
    if (p.loop) {
      src.loop = true;
      src.loopStart = startSec;
      src.loopEnd = endSec;
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(this.getEffectiveCutoff(), when);
    filter.Q.setValueAtTime(p.filterResonance, when);

    const ampGain = this.ctx.createGain();
    const peak = Math.max(0.05, velocity * 0.85);
    const atk = Math.max(0.003, p.attack);
    const dec = Math.max(0.01, p.decay);
    const sus = Math.max(0.001, p.sustain * peak);

    ampGain.gain.setValueAtTime(0.0001, when);
    ampGain.gain.linearRampToValueAtTime(peak, when + atk);
    ampGain.gain.exponentialRampToValueAtTime(sus, when + atk + dec);

    src.connect(filter);
    filter.connect(ampGain);
    ampGain.connect(this.output);

    if (p.loop) {
      src.start(when, startSec);
    } else {
      src.start(when, startSec, Math.max(0.02, endSec - startSec));
    }

    return { src, filter, ampGain };
  }

  scheduleNote(midi: number, velocity: number, startTime: number, durationSec: number) {
    const voice = this.startVoice(midi, velocity, startTime);
    if (!voice) return;
    const rel = Math.max(0.02, this.params.release);
    const endTime = startTime + Math.max(0.03, durationSec);

    voice.ampGain.gain.cancelScheduledValues(endTime);
    voice.ampGain.gain.setValueAtTime(Math.max(0.001, velocity * 0.8 * this.params.sustain), endTime);
    voice.ampGain.gain.exponentialRampToValueAtTime(0.0001, endTime + rel);

    try {
      voice.src.stop(endTime + rel + 0.03);
    } catch {}
    voice.src.onended = () => {
      voice.ampGain.disconnect();
      voice.filter.disconnect();
    };
  }

  noteOn(midi: number, velocity = 0.85) {
    this.noteOff(midi);
    const voice = this.startVoice(midi, velocity, this.ctx.currentTime);
    if (voice) this.liveVoices.set(midi, voice);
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
    try {
      voice.src.stop(now + rel + 0.03);
    } catch {}
  }

  releaseAll() {
    Array.from(this.liveVoices.keys()).forEach((m) => this.noteOff(m));
  }
}
