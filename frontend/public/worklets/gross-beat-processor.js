/**
 * DAWsome Gross Beat AudioWorkletProcessor
 * Real-time sample-accurate circular ring-buffer time manipulation + volume gating:
 * - Time Curve (y=1 => real-time 0 delay, y=0 => 1 full cycle back)
 *   Supports Half-Time, Tape Stop, Vinyl Scratch, Beat Repeat/Stutter, Reverse, Pitch Dips.
 * - Fractional cubic/linear interpolation with discontinuity de-click crossfade.
 * - Volume Curve with independent attack & release anti-click envelope follower.
 */

function evalCurve(points, phase) {
  if (!points || points.length === 0) return 1.0;
  const p = ((phase % 1) + 1) % 1;
  if (p <= points[0].x) return points[0].y;
  const last = points[points.length - 1];
  if (p >= last.x) return last.y;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (p >= a.x && p <= b.x) {
      const span = b.x - a.x;
      if (span <= 1e-6) return b.y;
      let t = (p - a.x) / span;
      const tension = a.tension || 0;
      if (Math.abs(tension) > 0.001) {
        const exp = tension > 0 ? 1 + tension * 3 : 1 / (1 - tension * 3);
        t = Math.pow(t, exp);
      }
      return a.y + (b.y - a.y) * t;
    }
  }
  return last.y;
}

class GrossBeatProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = true;
    this.bpm = 120;
    this.bars = 1; // 1, 2, or 4 bars
    this.timeMix = 1.0;
    this.volumeMix = 1.0;
    this.attackMs = 4;
    this.releaseMs = 8;

    this.timePoints = [
      { x: 0, y: 1, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ];
    this.volumePoints = [
      { x: 0, y: 1, tension: 0 },
      { x: 1, y: 1, tension: 0 },
    ];

    // 16 seconds ring buffer (handles 4 bars down to 60 BPM at 48kHz)
    this.bufSize = Math.ceil(sampleRate * 18);
    this.ringL = new Float32Array(this.bufSize);
    this.ringR = new Float32Array(this.bufSize);
    this.writeIdx = 0;

    this.phase = 0;
    this.volEnv = 1.0;

    // Crossfade state for discontinuity jumps in time curve (e.g., beat repeat / stutter)
    this.prevDelay = 0;
    this.xfadeSamples = 0;
    this.xfadeLen = Math.max(32, Math.floor(sampleRate * 0.006));
    this.oldDelay = 0;

    this.frameCounter = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'params') {
        const d = msg.data;
        if (typeof d.enabled === 'boolean') this.enabled = d.enabled;
        if (typeof d.bpm === 'number') this.bpm = d.bpm;
        if (typeof d.bars === 'number') this.bars = d.bars;
        if (typeof d.timeMix === 'number') this.timeMix = d.timeMix;
        if (typeof d.volumeMix === 'number') this.volumeMix = d.volumeMix;
        if (typeof d.attackMs === 'number') this.attackMs = d.attackMs;
        if (typeof d.releaseMs === 'number') this.releaseMs = d.releaseMs;
        if (Array.isArray(d.timePoints)) {
          this.timePoints = d.timePoints.slice().sort((a, b) => a.x - b.x);
        }
        if (Array.isArray(d.volumePoints)) {
          this.volumePoints = d.volumePoints.slice().sort((a, b) => a.x - b.x);
        }
      } else if (msg.type === 'transport') {
        if (typeof msg.beat === 'number') {
          const cycleBeats = Math.max(1, this.bars * 4);
          this.phase = ((msg.beat / cycleBeats) % 1 + 1) % 1;
        }
        if (msg.clearBuffer) {
          this.ringL.fill(0);
          this.ringR.fill(0);
        }
      }
    };
  }

  readInterp(ring, readPos) {
    const N = this.bufSize;
    let pos = readPos % N;
    if (pos < 0) pos += N;
    const i0 = Math.floor(pos);
    const i1 = (i0 + 1) % N;
    const frac = pos - i0;
    return ring[i0] + (ring[i1] - ring[i0]) * frac;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const numFrames = output[0].length;
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;
    const outL = output[0];
    const outR = output[1] || output[0];

    const sr = sampleRate;
    const cycleBeats = Math.max(1, this.bars * 4);
    const cycleSec = (cycleBeats * 60) / Math.max(20, this.bpm);
    const cycleSamples = Math.min(this.bufSize - 64, Math.max(64, cycleSec * sr));
    const phaseInc = 1.0 / cycleSamples;

    const atkCoeff =
      1.0 - Math.exp(-1.0 / (Math.max(0.0005, this.attackMs * 0.001) * sr));
    const relCoeff =
      1.0 - Math.exp(-1.0 / (Math.max(0.0005, this.releaseMs * 0.001) * sr));

    let lastPhase = this.phase;

    for (let i = 0; i < numFrames; i++) {
      const sL = inL ? inL[i] : 0;
      const sR = inR ? inR[i] : 0;

      // Always write into ring buffer so toggling Gross Beat on has immediate audio history
      this.ringL[this.writeIdx] = sL;
      this.ringR[this.writeIdx] = sR;

      if (!this.enabled) {
        outL[i] = sL;
        if (output[1]) outR[i] = sR;
      } else {
        // 1. Time Curve -> delay samples
        const timeY = Math.max(0, Math.min(1, evalCurve(this.timePoints, this.phase)));
        const targetDelay = (1.0 - timeY) * cycleSamples;

        // Detect sharp discontinuity (> 60 samples jump in 1 sample) for de-click crossfade
        if (Math.abs(targetDelay - this.prevDelay) > 60) {
          this.oldDelay = this.prevDelay;
          this.xfadeSamples = this.xfadeLen;
        }
        this.prevDelay = targetDelay;

        const readPos = this.writeIdx - targetDelay;
        let wetL = this.readInterp(this.ringL, readPos);
        let wetR = this.readInterp(this.ringR, readPos);

        if (this.xfadeSamples > 0) {
          const alpha = 1.0 - this.xfadeSamples / this.xfadeLen;
          const oldPos = this.writeIdx - this.oldDelay;
          const oL = this.readInterp(this.ringL, oldPos);
          const oR = this.readInterp(this.ringR, oldPos);
          wetL = oL * (1.0 - alpha) + wetL * alpha;
          wetR = oR * (1.0 - alpha) + wetR * alpha;
          this.xfadeSamples--;
        }

        const timeOutL = sL * (1.0 - this.timeMix) + wetL * this.timeMix;
        const timeOutR = sR * (1.0 - this.timeMix) + wetR * this.timeMix;

        // 2. Volume Curve with attack/release smoothing
        const targetVol = Math.max(0, Math.min(1, evalCurve(this.volumePoints, this.phase)));
        const coeff = targetVol > this.volEnv ? atkCoeff : relCoeff;
        this.volEnv += (targetVol - this.volEnv) * coeff;

        const volGain = 1.0 - this.volumeMix * (1.0 - this.volEnv);

        outL[i] = timeOutL * volGain;
        if (output[1]) outR[i] = timeOutR * volGain;
      }

      this.writeIdx++;
      if (this.writeIdx >= this.bufSize) this.writeIdx = 0;

      lastPhase = this.phase;
      this.phase += phaseInc;
      if (this.phase >= 1.0) this.phase -= 1.0;
    }

    this.frameCounter += numFrames;
    if (this.frameCounter >= 1400) {
      this.frameCounter = 0;
      this.port.postMessage({ type: 'state', phase: lastPhase });
    }

    return true;
  }
}

registerProcessor('gross-beat-processor', GrossBeatProcessor);
