import { DrumPadConfig, DrumRackDevice } from '../types/daw';
import { audioAssets } from './AudioAssetRegistry';

export class DrumRack {
  private ctx: BaseAudioContext;
  public output: GainNode;
  private params: DrumRackDevice['params'];
  private noiseBuffer: AudioBuffer;

  constructor(ctx: BaseAudioContext, params: DrumRackDevice['params']) {
    this.ctx = ctx;
    this.params = { ...params, pads: params.pads.map((p) => ({ ...p })) };
    this.output = ctx.createGain();
    this.output.gain.value = params.gain;
    this.noiseBuffer = this.createNoiseBuffer();
  }

  private createNoiseBuffer(): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const len = sr * 1.5;
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  updateParams(params: DrumRackDevice['params']) {
    this.params = { ...params, pads: params.pads.map((p) => ({ ...p })) };
    this.output.gain.setTargetAtTime(Math.max(0, params.gain), this.ctx.currentTime, 0.015);
  }

  triggerPad(midiNote: number, velocity = 0.9, time = this.ctx.currentTime) {
    const pad =
      this.params.pads.find((p) => p.note === midiNote) ||
      this.params.pads[midiNote % this.params.pads.length];
    if (!pad) return;

    const vel = Math.max(0.05, Math.min(1, velocity)) * pad.gain;
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pad.pan, time);
    panner.connect(this.output);

    if (pad.synthType === 'sample' && pad.audioAssetId) {
      const sampleBuf = audioAssets.get(pad.audioAssetId);
      if (sampleBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = sampleBuf;
        src.playbackRate.setValueAtTime(Math.pow(2, pad.pitch / 12), time);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(vel, time);
        src.connect(gain);
        gain.connect(panner);
        src.start(time);
        return;
      }
    }

    this.triggerSynthDrum(pad, vel, time, panner);
  }

  private triggerSynthDrum(
    pad: DrumPadConfig,
    vel: number,
    time: number,
    dest: AudioNode
  ) {
    const pitchMult = Math.pow(2, pad.pitch / 12);
    const dec = Math.max(0.04, pad.decay);

    switch (pad.synthType) {
      case 'kick': {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(160 * pitchMult, time);
        osc.frequency.exponentialRampToValueAtTime(42 * pitchMult, time + 0.085);
        osc.frequency.exponentialRampToValueAtTime(34 * pitchMult, time + dec);

        gain.gain.setValueAtTime(vel * 1.05, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + dec);

        // Punch click transient
        const click = this.ctx.createOscillator();
        const clickG = this.ctx.createGain();
        click.type = 'triangle';
        click.frequency.setValueAtTime(900 * pitchMult, time);
        click.frequency.exponentialRampToValueAtTime(120, time + 0.02);
        clickG.gain.setValueAtTime(vel * 0.35, time);
        clickG.gain.exponentialRampToValueAtTime(0.001, time + 0.025);

        osc.connect(gain);
        gain.connect(dest);
        click.connect(clickG);
        clickG.connect(dest);

        osc.start(time);
        osc.stop(time + dec + 0.02);
        click.start(time);
        click.stop(time + 0.03);
        break;
      }

      case 'snare': {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(1200 * pitchMult, time);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(vel * 0.65, time);
        ng.gain.exponentialRampToValueAtTime(0.001, time + dec);

        const body = this.ctx.createOscillator();
        body.type = 'triangle';
        body.frequency.setValueAtTime(210 * pitchMult, time);
        body.frequency.exponentialRampToValueAtTime(115 * pitchMult, time + 0.09);
        const bg = this.ctx.createGain();
        bg.gain.setValueAtTime(vel * 0.55, time);
        bg.gain.exponentialRampToValueAtTime(0.001, time + Math.min(0.16, dec));

        noise.connect(hp);
        hp.connect(ng);
        ng.connect(dest);
        body.connect(bg);
        bg.connect(dest);

        noise.start(time);
        noise.stop(time + dec + 0.02);
        body.start(time);
        body.stop(time + dec + 0.02);
        break;
      }

      case 'clap': {
        for (let b = 0; b < 3; b++) {
          const offset = b * 0.012;
          const noise = this.ctx.createBufferSource();
          noise.buffer = this.noiseBuffer;
          const bp = this.ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1400 * pitchMult, time + offset);
          bp.Q.setValueAtTime(1.4, time + offset);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(vel * (b === 2 ? 0.65 : 0.45), time + offset);
          g.gain.exponentialRampToValueAtTime(0.001, time + offset + (b === 2 ? dec : 0.03));
          noise.connect(bp);
          bp.connect(g);
          g.connect(dest);
          noise.start(time + offset);
          noise.stop(time + offset + dec + 0.02);
        }
        break;
      }

      case 'closedhat':
      case 'openhat': {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(6800 * pitchMult, time);
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(10200 * pitchMult, time);
        bp.Q.setValueAtTime(0.9, time);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vel * 0.42, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + dec);

        noise.connect(hp);
        hp.connect(bp);
        bp.connect(g);
        g.connect(dest);
        noise.start(time);
        noise.stop(time + dec + 0.02);
        break;
      }

      case 'tom': {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(175 * pitchMult, time);
        osc.frequency.exponentialRampToValueAtTime(85 * pitchMult, time + dec);
        g.gain.setValueAtTime(vel * 0.85, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + dec);
        osc.connect(g);
        g.connect(dest);
        osc.start(time);
        osc.stop(time + dec + 0.02);
        break;
      }

      case 'rim': {
        const osc = this.ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(520 * pitchMult, time);
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1700 * pitchMult, time);
        bp.Q.setValueAtTime(4, time);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vel * 0.65, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + 0.055);
        osc.connect(bp);
        bp.connect(g);
        g.connect(dest);
        osc.start(time);
        osc.stop(time + 0.07);
        break;
      }

      default: {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440 * pitchMult, time);
        osc.frequency.exponentialRampToValueAtTime(160 * pitchMult, time + dec);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vel * 0.65, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + dec);
        osc.connect(g);
        g.connect(dest);
        osc.start(time);
        osc.stop(time + dec + 0.02);
        break;
      }
    }
  }
}
