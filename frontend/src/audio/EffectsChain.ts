import {
  AutoPanDevice,
  ChorusDevice,
  CompressorDevice,
  DelayDevice,
  Device,
  EQ3Device,
  EQ8Device,
  FilterDevice,
  GrossBeatDevice,
  LFOToolDevice,
  LimiterDevice,
  OTTDevice,
  PhaserDevice,
  ReverbDevice,
  SaturatorDevice,
  UtilityDevice,
} from '../types/daw';
import { syncRateToBeats } from '../utils/dawDefaults';

export interface DeviceLiveTelemetry {
  phase: number;
  value?: number;
  reductionDb?: number;
}

export interface ManagedDeviceNode {
  deviceId: string;
  type: Device['type'];
  input: AudioNode;
  output: AudioNode;
  update: (device: Device, bpm: number) => void;
  applyModulation?: (param: string, normalizedOffset: number) => void;
  onTransport?: (playing: boolean, beat: number, clearBuffer?: boolean) => void;
  onMidiRetrigger?: () => void;
  getTelemetry?: () => DeviceLiveTelemetry;
  dispose: () => void;
}

function makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const k = amount * 60;
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = k <= 0.01 ? x : ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function buildReverbImpulse(
  ctx: BaseAudioContext,
  decaySec: number,
  dampingHz: number
): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(Math.floor(sr * 0.2), Math.floor(sr * Math.min(8, decaySec)));
  const impulse = ctx.createBuffer(2, len, sr);
  const rc = 1 / (2 * Math.PI * Math.max(400, dampingHz));
  const dt = 1 / sr;
  const alpha = dt / (rc + dt);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 2.6);
      const white = (Math.random() * 2 - 1) * env;
      lp += alpha * (white - lp);
      data[i] = lp;
    }
  }
  return impulse;
}

export function createEffectDeviceNode(
  ctx: BaseAudioContext,
  device: Device,
  bpm: number,
  workletsReady: boolean,
  onModulate?: (sourceDeviceId: string, lfoValue: number) => void
): ManagedDeviceNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  if (device.type === 'eq3') {
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';

    const dry = ctx.createGain();
    const wet = ctx.createGain();

    input.connect(dry);
    dry.connect(output);

    input.connect(low);
    low.connect(mid);
    mid.connect(high);
    high.connect(wet);
    wet.connect(output);

    const update = (d: Device) => {
      const eq = d as EQ3Device;
      const now = ctx.currentTime;
      low.frequency.setTargetAtTime(eq.params.lowFreq, now, 0.015);
      low.gain.setTargetAtTime(eq.params.lowGain, now, 0.015);
      mid.frequency.setTargetAtTime(eq.params.midFreq, now, 0.015);
      mid.Q.setTargetAtTime(eq.params.midQ, now, 0.015);
      mid.gain.setTargetAtTime(eq.params.midGain, now, 0.015);
      high.frequency.setTargetAtTime(eq.params.highFreq, now, 0.015);
      high.gain.setTargetAtTime(eq.params.highGain, now, 0.015);
      wet.gain.setTargetAtTime(eq.enabled ? 1 : 0, now, 0.01);
      dry.gain.setTargetAtTime(eq.enabled ? 0 : 1, now, 0.01);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  if (device.type === 'filter') {
    const shaper = ctx.createWaveShaper();
    const filter = ctx.createBiquadFilter();
    const dry = ctx.createGain();
    const wet = ctx.createGain();

    input.connect(dry);
    dry.connect(output);

    input.connect(shaper);
    shaper.connect(filter);
    filter.connect(wet);
    wet.connect(output);

    let currentParams = { ...(device as FilterDevice).params };

    const update = (d: Device) => {
      const f = d as FilterDevice;
      currentParams = { ...f.params };
      const now = ctx.currentTime;
      filter.type = f.params.filterType;
      filter.frequency.setTargetAtTime(f.params.cutoff, now, 0.015);
      filter.Q.setTargetAtTime(f.params.resonance, now, 0.015);
      shaper.curve = makeDriveCurve(f.params.drive);
      const m = f.enabled ? f.params.mix : 0;
      wet.gain.setTargetAtTime(m, now, 0.01);
      dry.gain.setTargetAtTime(1 - m, now, 0.01);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      applyModulation: (param, offsetNorm) => {
        if (param === 'cutoff') {
          const target = Math.max(
            40,
            Math.min(19000, currentParams.cutoff * Math.pow(2, offsetNorm * 3.5))
          );
          filter.frequency.setTargetAtTime(target, ctx.currentTime, 0.015);
        } else if (param === 'resonance') {
          const target = Math.max(0.5, Math.min(20, currentParams.resonance + offsetNorm * 8));
          filter.Q.setTargetAtTime(target, ctx.currentTime, 0.015);
        }
      },
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  if (device.type === 'delay') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const delayL = ctx.createDelay(4.0);
    const delayR = ctx.createDelay(4.0);
    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    const toneL = ctx.createBiquadFilter();
    const toneR = ctx.createBiquadFilter();
    toneL.type = 'lowpass';
    toneR.type = 'lowpass';
    const merger = ctx.createChannelMerger(2);

    input.connect(dry);
    dry.connect(output);

    input.connect(delayL);
    delayL.connect(toneL);
    toneL.connect(fbL);

    // Ping-pong cross-feedback
    fbL.connect(delayR);
    delayR.connect(toneR);
    toneR.connect(fbR);
    fbR.connect(delayL);

    toneL.connect(merger, 0, 0);
    toneR.connect(merger, 0, 1);
    merger.connect(wet);
    wet.connect(output);

    let currentParams = { ...(device as DelayDevice).params };

    const update = (d: Device, currBpm: number) => {
      const dl = d as DelayDevice;
      currentParams = { ...dl.params };
      const now = ctx.currentTime;
      const t = dl.params.sync
        ? Math.min(3.5, (syncRateToBeats(dl.params.syncRate) * 60) / Math.max(20, currBpm))
        : Math.max(0.01, Math.min(3.5, dl.params.timeSec));

      delayL.delayTime.setTargetAtTime(t, now, 0.03);
      delayR.delayTime.setTargetAtTime(dl.params.pingPong ? t : t * 1.01, now, 0.03);
      const fb = Math.max(0, Math.min(0.92, dl.params.feedback));
      fbL.gain.setTargetAtTime(fb, now, 0.02);
      fbR.gain.setTargetAtTime(fb, now, 0.02);
      toneL.frequency.setTargetAtTime(dl.params.toneCutoff, now, 0.02);
      toneR.frequency.setTargetAtTime(dl.params.toneCutoff, now, 0.02);

      const m = dl.enabled ? dl.params.mix : 0;
      wet.gain.setTargetAtTime(m, now, 0.015);
      dry.gain.setTargetAtTime(1 - m * 0.45, now, 0.015);
    };
    update(device, bpm);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      applyModulation: (param, offsetNorm) => {
        if (param === 'mix') {
          const m = Math.max(0, Math.min(1, currentParams.mix + offsetNorm * 0.5));
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.02);
        } else if (param === 'feedback') {
          const fb = Math.max(0, Math.min(0.92, currentParams.feedback + offsetNorm * 0.4));
          fbL.gain.setTargetAtTime(fb, ctx.currentTime, 0.02);
          fbR.gain.setTargetAtTime(fb, ctx.currentTime, 0.02);
        }
      },
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  if (device.type === 'reverb') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const preDelay = ctx.createDelay(0.5);
    const convolver = ctx.createConvolver();

    input.connect(dry);
    dry.connect(output);

    input.connect(preDelay);
    preDelay.connect(convolver);
    convolver.connect(wet);
    wet.connect(output);

    let lastDecay = -1;
    let lastDamping = -1;
    let currentParams = { ...(device as ReverbDevice).params };

    const update = (d: Device) => {
      const rv = d as ReverbDevice;
      currentParams = { ...rv.params };
      const now = ctx.currentTime;
      preDelay.delayTime.setTargetAtTime(rv.params.preDelay, now, 0.02);
      if (
        Math.abs(rv.params.decay - lastDecay) > 0.15 ||
        Math.abs(rv.params.damping - lastDamping) > 300
      ) {
        convolver.buffer = buildReverbImpulse(ctx, rv.params.decay, rv.params.damping);
        lastDecay = rv.params.decay;
        lastDamping = rv.params.damping;
      }
      const m = rv.enabled ? rv.params.mix : 0;
      wet.gain.setTargetAtTime(m, now, 0.02);
      dry.gain.setTargetAtTime(1 - m * 0.4, now, 0.02);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      applyModulation: (param, offsetNorm) => {
        if (param === 'mix') {
          const m = Math.max(0, Math.min(1, currentParams.mix + offsetNorm * 0.5));
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.02);
        }
      },
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  if (device.type === 'compressor') {
    const comp = ctx.createDynamicsCompressor();
    const makeup = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();

    input.connect(dry);
    dry.connect(output);
    input.connect(comp);
    comp.connect(makeup);
    makeup.connect(wet);
    wet.connect(output);

    const update = (d: Device) => {
      const c = d as CompressorDevice;
      const now = ctx.currentTime;
      comp.threshold.setTargetAtTime(c.params.threshold, now, 0.015);
      comp.ratio.setTargetAtTime(c.params.ratio, now, 0.015);
      comp.attack.setTargetAtTime(c.params.attack, now, 0.015);
      comp.release.setTargetAtTime(c.params.release, now, 0.015);
      comp.knee.setTargetAtTime(c.params.knee, now, 0.015);
      makeup.gain.setTargetAtTime(Math.pow(10, c.params.makeupGain / 20), now, 0.015);
      wet.gain.setTargetAtTime(c.enabled ? 1 : 0, now, 0.01);
      dry.gain.setTargetAtTime(c.enabled ? 0 : 1, now, 0.01);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      getTelemetry: () => ({ phase: 0, reductionDb: comp.reduction }),
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  if (device.type === 'lfotool' && workletsReady && typeof AudioWorkletNode !== 'undefined') {
    const node = new AudioWorkletNode(ctx, 'lfo-tool-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    input.connect(node);
    node.connect(output);

    const telemetry: DeviceLiveTelemetry = { phase: 0, value: 1 };
    node.port.onmessage = (e) => {
      if (e.data && e.data.type === 'state') {
        telemetry.phase = e.data.phase;
        telemetry.value = e.data.value;
        if (onModulate) {
          onModulate(device.id, e.data.value);
        }
      }
    };

    const update = (d: Device, currBpm: number) => {
      const lfo = d as LFOToolDevice;
      node.port.postMessage({
        type: 'params',
        data: {
          enabled: lfo.enabled,
          bpm: currBpm,
          sync: lfo.params.sync,
          cycleBeats: syncRateToBeats(lfo.params.syncRate),
          rateHz: lfo.params.rateHz,
          phase: lfo.params.phase,
          smoothMs: lfo.params.smoothMs,
          volumeDepth: lfo.params.volumeDepth,
          panDepth: lfo.params.panDepth,
          filterDepth: lfo.params.filterDepth,
          filterBaseCutoff: lfo.params.filterBaseCutoff,
          filterResonance: lfo.params.filterResonance,
          filterType: lfo.params.filterType,
          points: lfo.params.points,
        },
      });
    };
    update(device, bpm);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      onTransport: (playing, beat) => {
        node.port.postMessage({ type: 'transport', playing, beat });
      },
      onMidiRetrigger: () => {
        node.port.postMessage({ type: 'retrigger' });
      },
      getTelemetry: () => telemetry,
      dispose: () => {
        node.port.onmessage = null;
        input.disconnect();
        node.disconnect();
        output.disconnect();
      },
    };
  }

  if (device.type === 'grossbeat' && workletsReady && typeof AudioWorkletNode !== 'undefined') {
    const node = new AudioWorkletNode(ctx, 'gross-beat-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    input.connect(node);
    node.connect(output);

    const telemetry: DeviceLiveTelemetry = { phase: 0 };
    node.port.onmessage = (e) => {
      if (e.data && e.data.type === 'state') {
        telemetry.phase = e.data.phase;
      }
    };

    const update = (d: Device, currBpm: number) => {
      const gb = d as GrossBeatDevice;
      node.port.postMessage({
        type: 'params',
        data: {
          enabled: gb.enabled,
          bpm: currBpm,
          bars: gb.params.bars,
          timeMix: gb.params.timeMix,
          volumeMix: gb.params.volumeMix,
          attackMs: gb.params.attackMs,
          releaseMs: gb.params.releaseMs,
          timePoints: gb.params.timePoints,
          volumePoints: gb.params.volumePoints,
        },
      });
    };
    update(device, bpm);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      onTransport: (playing, beat, clearBuffer) => {
        node.port.postMessage({ type: 'transport', playing, beat, clearBuffer });
      },
      getTelemetry: () => telemetry,
      dispose: () => {
        node.port.onmessage = null;
        input.disconnect();
        node.disconnect();
        output.disconnect();
      },
    };
  }

  // OTT 3-Band Multiband Dynamics (Ableton OTT / FL Soundgoodizer)
  if (device.type === 'ott') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const outGain = ctx.createGain();

    const lowLP = ctx.createBiquadFilter();
    lowLP.type = 'lowpass';
    lowLP.frequency.value = 250;
    const lowComp = ctx.createDynamicsCompressor();
    lowComp.threshold.value = -28;
    lowComp.ratio.value = 8;
    lowComp.knee.value = 6;
    const lowG = ctx.createGain();

    const midHP = ctx.createBiquadFilter();
    midHP.type = 'highpass';
    midHP.frequency.value = 250;
    const midLP = ctx.createBiquadFilter();
    midLP.type = 'lowpass';
    midLP.frequency.value = 2500;
    const midComp = ctx.createDynamicsCompressor();
    midComp.threshold.value = -26;
    midComp.ratio.value = 7;
    midComp.knee.value = 6;
    const midG = ctx.createGain();

    const hiHP = ctx.createBiquadFilter();
    hiHP.type = 'highpass';
    hiHP.frequency.value = 2500;
    const hiComp = ctx.createDynamicsCompressor();
    hiComp.threshold.value = -30;
    hiComp.ratio.value = 10;
    hiComp.knee.value = 6;
    const hiG = ctx.createGain();

    input.connect(dry);
    dry.connect(output);

    input.connect(lowLP);
    lowLP.connect(lowComp);
    lowComp.connect(lowG);
    lowG.connect(wet);

    input.connect(midHP);
    midHP.connect(midLP);
    midLP.connect(midComp);
    midComp.connect(midG);
    midG.connect(wet);

    input.connect(hiHP);
    hiHP.connect(hiComp);
    hiComp.connect(hiG);
    hiG.connect(wet);

    wet.connect(outGain);
    outGain.connect(output);

    let currParams = { ...(device as OTTDevice).params };
    const update = (d: Device) => {
      const o = d as OTTDevice;
      currParams = { ...o.params };
      const now = ctx.currentTime;
      const tScale = Math.max(0.1, Math.min(2.0, o.params.time));
      [lowComp, midComp, hiComp].forEach((c) => {
        c.attack.setTargetAtTime(0.008 * tScale, now, 0.02);
        c.release.setTargetAtTime(0.14 * tScale, now, 0.02);
      });
      // Upward-style makeup compensation per band
      lowG.gain.setTargetAtTime(Math.pow(10, (o.params.lowGain + 6) / 20), now, 0.02);
      midG.gain.setTargetAtTime(Math.pow(10, (o.params.midGain + 5.5) / 20), now, 0.02);
      hiG.gain.setTargetAtTime(Math.pow(10, (o.params.highGain + 7) / 20), now, 0.02);
      outGain.gain.setTargetAtTime(Math.pow(10, o.params.outGain / 20), now, 0.02);

      const m = o.enabled ? o.params.depth : 0;
      wet.gain.setTargetAtTime(m, now, 0.015);
      dry.gain.setTargetAtTime(1 - m, now, 0.015);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      applyModulation: (param, offsetNorm) => {
        if (param === 'mix' || param === 'depth') {
          const m = Math.max(0, Math.min(1, currParams.depth + offsetNorm * 0.5));
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.02);
          dry.gain.setTargetAtTime(1 - m, ctx.currentTime, 0.02);
        }
      },
      getTelemetry: () => ({
        phase: 0,
        reductionDb: (lowComp.reduction + midComp.reduction + hiComp.reduction) / 3,
      }),
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // Saturator / Waveshaper / Bitcrush (Ableton Saturator / FL Waveshaper)
  if (device.type === 'saturator') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const preGain = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.oversample = '2x';
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    const outG = ctx.createGain();

    input.connect(dry);
    dry.connect(output);
    input.connect(preGain);
    preGain.connect(shaper);
    shaper.connect(tone);
    tone.connect(outG);
    outG.connect(wet);
    wet.connect(output);

    const buildCurve = (mode: SaturatorDevice['params']['mode'], drive: number) => {
      const n = 2048;
      const curve = new Float32Array(new ArrayBuffer(n * 4));
      const amt = 1 + drive * 28;
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        if (mode === 'analog') {
          curve[i] = Math.tanh(x * (1 + drive * 8));
        } else if (mode === 'soft') {
          curve[i] = Math.sin((Math.PI / 2) * Math.max(-1, Math.min(1, x * (1 + drive * 4))));
        } else if (mode === 'hard') {
          curve[i] = Math.max(-1, Math.min(1, x * amt));
        } else if (mode === 'fold') {
          curve[i] = Math.sin(x * Math.PI * (1 + drive * 5));
        } else {
          // bitcrush staircase
          const steps = Math.max(3, Math.round(32 - drive * 28));
          curve[i] = Math.round(x * steps) / steps;
        }
      }
      return curve;
    };

    let currParams = { ...(device as SaturatorDevice).params };
    const update = (d: Device) => {
      const s = d as SaturatorDevice;
      currParams = { ...s.params };
      const now = ctx.currentTime;
      preGain.gain.setTargetAtTime(1 + s.params.drive * 3.5, now, 0.015);
      shaper.curve = buildCurve(s.params.mode, s.params.drive);
      tone.frequency.setTargetAtTime(s.params.tone, now, 0.02);
      outG.gain.setTargetAtTime(s.params.output, now, 0.015);
      const m = s.enabled ? s.params.mix : 0;
      wet.gain.setTargetAtTime(m, now, 0.015);
      dry.gain.setTargetAtTime(1 - m, now, 0.015);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      applyModulation: (param, offsetNorm) => {
        if (param === 'cutoff' || param === 'tone') {
          const target = Math.max(400, Math.min(19000, currParams.tone * Math.pow(2, offsetNorm * 3)));
          tone.frequency.setTargetAtTime(target, ctx.currentTime, 0.02);
        } else if (param === 'mix') {
          const m = Math.max(0, Math.min(1, currParams.mix + offsetNorm * 0.5));
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.02);
          dry.gain.setTargetAtTime(1 - m, ctx.currentTime, 0.02);
        }
      },
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // Chorus-Ensemble / Flanger (Dual LFO stereo modulated delay lines)
  if (device.type === 'chorus') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const delayL = ctx.createDelay(0.1);
    const delayR = ctx.createDelay(0.1);
    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    const lfoL = ctx.createOscillator();
    const lfoR = ctx.createOscillator();
    const depthL = ctx.createGain();
    const depthR = ctx.createGain();
    const merger = ctx.createChannelMerger(2);

    lfoL.type = 'sine';
    lfoR.type = 'triangle';
    lfoL.connect(depthL);
    lfoR.connect(depthR);
    depthL.connect(delayL.delayTime);
    depthR.connect(delayR.delayTime);
    lfoL.start();
    lfoR.start();

    input.connect(dry);
    dry.connect(output);

    input.connect(delayL);
    delayL.connect(fbL);
    fbL.connect(delayL);
    delayL.connect(merger, 0, 0);

    input.connect(delayR);
    delayR.connect(fbR);
    fbR.connect(delayR);
    delayR.connect(merger, 0, 1);

    merger.connect(wet);
    wet.connect(output);

    let currParams = { ...(device as ChorusDevice).params };
    const update = (d: Device) => {
      const c = d as ChorusDevice;
      currParams = { ...c.params };
      const now = ctx.currentTime;
      const isFlanger = c.params.mode === 'flanger';
      const isEnsemble = c.params.mode === 'ensemble';
      const baseDelay = isFlanger ? 0.004 : isEnsemble ? 0.018 : 0.012;
      const modSpan = isFlanger ? 0.003 : isEnsemble ? 0.008 : 0.005;

      delayL.delayTime.setTargetAtTime(baseDelay, now, 0.02);
      delayR.delayTime.setTargetAtTime(baseDelay * 1.18, now, 0.02);
      lfoL.frequency.setTargetAtTime(c.params.rateHz, now, 0.02);
      lfoR.frequency.setTargetAtTime(c.params.rateHz * (isEnsemble ? 1.27 : 1.07), now, 0.02);
      depthL.gain.setTargetAtTime(c.params.depth * modSpan, now, 0.02);
      depthR.gain.setTargetAtTime(c.params.depth * modSpan, now, 0.02);
      const fb = Math.max(0, Math.min(0.85, c.params.feedback));
      fbL.gain.setTargetAtTime(fb, now, 0.02);
      fbR.gain.setTargetAtTime(fb, now, 0.02);

      const m = c.enabled ? c.params.mix : 0;
      wet.gain.setTargetAtTime(m, now, 0.015);
      dry.gain.setTargetAtTime(1 - m * 0.4, now, 0.015);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      applyModulation: (param, offsetNorm) => {
        if (param === 'mix') {
          const m = Math.max(0, Math.min(1, currParams.mix + offsetNorm * 0.5));
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.02);
        }
      },
      dispose: () => {
        try {
          lfoL.stop();
          lfoR.stop();
        } catch {}
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // Utility Stereo M/S Width, Gain, Bass Mono & Phase Invert (Ableton Utility / Bitwig Tool)
  if (device.type === 'utility') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const gainNode = ctx.createGain();
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);

    // M/S Matrix: Mid = 0.5*(L+R), Side = 0.5*(L-R)
    const lToMid = ctx.createGain();
    const rToMid = ctx.createGain();
    const lToSide = ctx.createGain();
    const rToSide = ctx.createGain();
    lToMid.gain.value = 0.5;
    rToMid.gain.value = 0.5;
    lToSide.gain.value = 0.5;
    rToSide.gain.value = -0.5;

    const midBus = ctx.createGain();
    const sideBus = ctx.createGain();
    const bassMonoHP = ctx.createBiquadFilter();
    bassMonoHP.type = 'highpass';
    bassMonoHP.frequency.value = 20;

    const sideToR = ctx.createGain();
    sideToR.gain.value = -1;
    const outL = ctx.createGain();
    const outR = ctx.createGain();

    input.connect(dry);
    dry.connect(output);

    input.connect(gainNode);
    gainNode.connect(splitter);
    splitter.connect(lToMid, 0);
    splitter.connect(rToMid, 1);
    splitter.connect(lToSide, 0);
    splitter.connect(rToSide, 1);

    lToMid.connect(midBus);
    rToMid.connect(midBus);
    lToSide.connect(bassMonoHP);
    rToSide.connect(bassMonoHP);
    bassMonoHP.connect(sideBus);

    // Reconstruct L = Mid + Side, R = Mid - Side
    midBus.connect(outL);
    sideBus.connect(outL);
    midBus.connect(outR);
    sideBus.connect(sideToR);
    sideToR.connect(outR);

    outL.connect(merger, 0, 0);
    outR.connect(merger, 0, 1);
    merger.connect(wet);
    wet.connect(output);

    const update = (d: Device) => {
      const u = d as UtilityDevice;
      const now = ctx.currentTime;
      const linGain = Math.pow(10, u.params.gainDb / 20);
      gainNode.gain.setTargetAtTime(linGain, now, 0.015);
      sideBus.gain.setTargetAtTime(Math.max(0, Math.min(2, u.params.width)), now, 0.015);
      bassMonoHP.frequency.setTargetAtTime(
        u.params.bassMonoHz > 20 ? u.params.bassMonoHz : 10,
        now,
        0.02
      );
      outL.gain.setTargetAtTime(u.params.invertL ? -1 : 1, now, 0.01);
      outR.gain.setTargetAtTime(u.params.invertR ? -1 : 1, now, 0.01);
      wet.gain.setTargetAtTime(u.enabled ? 1 : 0, now, 0.01);
      dry.gain.setTargetAtTime(u.enabled ? 0 : 1, now, 0.01);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // EQ Eight — 8-Band Parametric EQ (Ableton EQ Eight / FL Parametric EQ 2)
  if (device.type === 'eq8') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const outG = ctx.createGain();
    const filters: BiquadFilterNode[] = [];
    for (let i = 0; i < 8; i++) {
      filters.push(ctx.createBiquadFilter());
    }

    input.connect(dry);
    dry.connect(output);

    let prev: AudioNode = input;
    for (const f of filters) {
      prev.connect(f);
      prev = f;
    }
    prev.connect(outG);
    outG.connect(wet);
    wet.connect(output);

    const update = (d: Device) => {
      const eq = d as EQ8Device;
      const now = ctx.currentTime;
      const scale = Math.max(0, Math.min(2, eq.params.scale ?? 1));
      eq.params.bands.forEach((b, idx) => {
        const f = filters[idx];
        if (!f) return;
        if (!b.enabled) {
          f.type = 'peaking';
          f.gain.setTargetAtTime(0, now, 0.015);
          return;
        }
        f.type = b.type;
        f.frequency.setTargetAtTime(Math.max(20, Math.min(20000, b.freq)), now, 0.015);
        f.Q.setTargetAtTime(Math.max(0.25, Math.min(12, b.q)), now, 0.015);
        f.gain.setTargetAtTime(b.gain * scale, now, 0.015);
      });
      outG.gain.setTargetAtTime(Math.pow(10, (eq.params.outGainDb ?? 0) / 20), now, 0.015);
      wet.gain.setTargetAtTime(eq.enabled ? 1 : 0, now, 0.01);
      dry.gain.setTargetAtTime(eq.enabled ? 0 : 1, now, 0.01);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // Brickwall Mastering Limiter (Ableton Limiter / FL Fruity Limiter)
  if (device.type === 'limiter') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const drive = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.ratio.value = 20;
    comp.attack.value = 0.001;
    comp.knee.value = 0;

    input.connect(dry);
    dry.connect(output);
    input.connect(drive);
    drive.connect(comp);
    comp.connect(wet);
    wet.connect(output);

    const update = (d: Device) => {
      const lim = d as LimiterDevice;
      const now = ctx.currentTime;
      drive.gain.setTargetAtTime(Math.pow(10, lim.params.driveDb / 20), now, 0.015);
      comp.threshold.setTargetAtTime(Math.min(-0.1, lim.params.ceilingDb), now, 0.015);
      comp.release.setTargetAtTime(Math.max(0.015, lim.params.releaseSec), now, 0.015);
      wet.gain.setTargetAtTime(lim.enabled ? 1 : 0, now, 0.01);
      dry.gain.setTargetAtTime(lim.enabled ? 0 : 1, now, 0.01);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      getTelemetry: () => ({ phase: 0, reductionDb: comp.reduction }),
      dispose: () => {
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // 6-Stage Allpass Phaser (Ableton Phaser-Flanger / Bitwig Phaser+)
  if (device.type === 'phaser') {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const fb = ctx.createGain();
    const stages: BiquadFilterNode[] = [];
    for (let i = 0; i < 6; i++) {
      const ap = ctx.createBiquadFilter();
      ap.type = 'allpass';
      ap.Q.value = 0.85;
      stages.push(ap);
    }
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoDepth = ctx.createGain();
    lfo.connect(lfoDepth);
    stages.forEach((ap) => lfoDepth.connect(ap.frequency));
    lfo.start();

    input.connect(dry);
    dry.connect(output);

    const sumIn = ctx.createGain();
    input.connect(sumIn);
    let prev: AudioNode = sumIn;
    for (const ap of stages) {
      prev.connect(ap);
      prev = ap;
    }
    prev.connect(fb);
    fb.connect(sumIn);
    prev.connect(wet);
    wet.connect(output);

    let currParams = { ...(device as PhaserDevice).params };
    const update = (d: Device) => {
      const ph = d as PhaserDevice;
      currParams = { ...ph.params };
      const now = ctx.currentTime;
      lfo.frequency.setTargetAtTime(ph.params.rateHz, now, 0.02);
      lfoDepth.gain.setTargetAtTime(ph.params.centerHz * 0.78 * ph.params.depth, now, 0.02);
      stages.forEach((ap, i) => {
        const spread = 1 + (i - 2.5) * 0.14;
        ap.frequency.setTargetAtTime(
          Math.max(80, Math.min(12000, ph.params.centerHz * spread)),
          now,
          0.02
        );
      });
      fb.gain.setTargetAtTime(Math.max(0, Math.min(0.88, ph.params.feedback)), now, 0.02);
      const m = ph.enabled ? ph.params.mix : 0;
      wet.gain.setTargetAtTime(m, now, 0.015);
      dry.gain.setTargetAtTime(1 - m * 0.45, now, 0.015);
    };
    update(device);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      applyModulation: (param, offsetNorm) => {
        if (param === 'mix') {
          const m = Math.max(0, Math.min(1, currParams.mix + offsetNorm * 0.5));
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.02);
        } else if (param === 'cutoff') {
          const target = Math.max(120, Math.min(8000, currParams.centerHz * Math.pow(2, offsetNorm * 2.5)));
          stages.forEach((ap) => ap.frequency.setTargetAtTime(target, ctx.currentTime, 0.02));
        }
      },
      dispose: () => {
        try {
          lfo.stop();
        } catch {}
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // Auto Pan / Stereo Tremolo (Ableton Auto Pan)
  if (device.type === 'autopan') {
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const gainL = ctx.createGain();
    const gainR = ctx.createGain();
    const lfoL = ctx.createOscillator();
    const lfoR = ctx.createOscillator();
    const modDepthL = ctx.createGain();
    const modDepthR = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();

    lfoL.connect(modDepthL);
    modDepthL.connect(gainL.gain);
    lfoR.connect(modDepthR);
    modDepthR.connect(gainR.gain);
    lfoL.start();
    lfoR.start();

    input.connect(dry);
    dry.connect(output);

    input.connect(splitter);
    splitter.connect(gainL, 0);
    splitter.connect(gainR, 1);
    gainL.connect(merger, 0, 0);
    gainR.connect(merger, 0, 1);
    merger.connect(wet);
    wet.connect(output);

    const update = (d: Device, currBpm: number) => {
      const ap = d as AutoPanDevice;
      const now = ctx.currentTime;
      const rateHz = ap.params.sync
        ? Math.max(0.05, currBpm / 60 / Math.max(0.125, syncRateToBeats(ap.params.syncRate)))
        : ap.params.rateHz;
      lfoL.type = ap.params.waveform;
      lfoR.type = ap.params.waveform;
      lfoL.frequency.setTargetAtTime(rateHz, now, 0.02);
      lfoR.frequency.setTargetAtTime(rateHz, now, 0.02);

      const amt = Math.max(0, Math.min(1, ap.params.amount)) * 0.5;
      // 180 deg = inverted R modulation (true stereo auto-pan); 0 deg = in-phase tremolo!
      const phaseCos = Math.cos((ap.params.phaseDeg * Math.PI) / 180);
      gainL.gain.setTargetAtTime(1 - amt, now, 0.02);
      gainR.gain.setTargetAtTime(1 - amt, now, 0.02);
      modDepthL.gain.setTargetAtTime(amt, now, 0.02);
      modDepthR.gain.setTargetAtTime(amt * phaseCos, now, 0.02);

      wet.gain.setTargetAtTime(ap.enabled ? 1 : 0, now, 0.01);
      dry.gain.setTargetAtTime(ap.enabled ? 0 : 1, now, 0.01);
    };
    update(device, bpm);

    return {
      deviceId: device.id,
      type: device.type,
      input,
      output,
      update,
      dispose: () => {
        try {
          lfoL.stop();
          lfoR.stop();
        } catch {}
        input.disconnect();
        output.disconnect();
      },
    };
  }

  // Fallback pass-through (also used for VST3/AU real-time pass-through before backend render)
  input.connect(output);
  return {
    deviceId: device.id,
    type: device.type,
    input,
    output,
    update: () => {},
    dispose: () => {
      input.disconnect();
      output.disconnect();
    },
  };
}
