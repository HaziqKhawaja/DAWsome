import {
  CompressorDevice,
  DelayDevice,
  Device,
  EQ3Device,
  FilterDevice,
  GrossBeatDevice,
  LFOToolDevice,
  ReverbDevice,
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
