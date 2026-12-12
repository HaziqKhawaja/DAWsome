/**
 * DAWsome LFO Tool AudioWorkletProcessor
 * Sample-accurate multi-point curve evaluator with:
 * - Volume shaping
 * - Stereo Pan shaping
 * - Built-in stereo State-Variable Filter (LP / HP / BP) cutoff modulation
 * - Tempo-sync, Free Hz, Phase offset, MIDI Retrigger, and Anti-click smoothing
 * - Live phase/value telemetry back to UI & Modulation Routing Matrix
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

class LFOToolProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = true;
    this.bpm = 120;
    this.sync = true;
    this.cycleBeats = 1; // 1/4 note
    this.rateHz = 2.0;
    this.phaseOffset = 0;
    this.smoothMs = 4;
    this.volumeDepth = 0.85;
    this.panDepth = 0;
    this.filterDepth = 0;
    this.filterBaseCutoff = 2400;
    this.filterResonance = 2.5;
    this.filterType = 'lowpass';
    this.points = [
      { x: 0, y: 0.02, tension: -0.4 },
      { x: 0.5, y: 1, tension: 0 },
      { x: 1, y: 0.02, tension: 0 },
    ];

    this.phase = 0;
    this.smoothedVal = 1.0;
    this.isPlaying = false;

    // SVF state per channel (L, R)
    this.ic1 = [0, 0];
    this.ic2 = [0, 0];
    this.frameCounter = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'params') {
        const d = msg.data;
        if (typeof d.enabled === 'boolean') this.enabled = d.enabled;
        if (typeof d.bpm === 'number') this.bpm = d.bpm;
        if (typeof d.sync === 'boolean') this.sync = d.sync;
        if (typeof d.cycleBeats === 'number') this.cycleBeats = d.cycleBeats;
        if (typeof d.rateHz === 'number') this.rateHz = d.rateHz;
        if (typeof d.phase === 'number') this.phaseOffset = d.phase;
        if (typeof d.smoothMs === 'number') this.smoothMs = d.smoothMs;
        if (typeof d.volumeDepth === 'number') this.volumeDepth = d.volumeDepth;
        if (typeof d.panDepth === 'number') this.panDepth = d.panDepth;
        if (typeof d.filterDepth === 'number') this.filterDepth = d.filterDepth;
        if (typeof d.filterBaseCutoff === 'number') this.filterBaseCutoff = d.filterBaseCutoff;
        if (typeof d.filterResonance === 'number') this.filterResonance = d.filterResonance;
        if (typeof d.filterType === 'string') this.filterType = d.filterType;
        if (Array.isArray(d.points)) {
          this.points = d.points.slice().sort((a, b) => a.x - b.x);
        }
      } else if (msg.type === 'transport') {
        this.isPlaying = !!msg.playing;
        if (typeof msg.beat === 'number' && this.sync && this.cycleBeats > 0) {
          this.phase = ((msg.beat / this.cycleBeats) % 1 + 1) % 1;
        }
      } else if (msg.type === 'retrigger') {
        this.phase = 0;
      }
    };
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
    const cycleSec = this.sync
      ? (this.cycleBeats * 60) / Math.max(20, this.bpm)
      : 1 / Math.max(0.05, this.rateHz);
    const phaseInc = 1 / Math.max(1, cycleSec * sr);

    const smoothCoeff =
      this.smoothMs <= 0.1
        ? 1.0
        : 1.0 - Math.exp(-1.0 / (Math.max(0.0002, this.smoothMs * 0.001) * sr));

    const useFilter = this.enabled && this.filterDepth > 0.001;
    const Q = Math.max(0.5, Math.min(18, this.filterResonance));
    const k = 1.0 / Q;

    let lastPhase = this.phase;
    let lastVal = this.smoothedVal;

    for (let i = 0; i < numFrames; i++) {
      const sL = inL ? inL[i] : 0;
      const sR = inR ? inR[i] : 0;

      const evalPhase = (this.phase + this.phaseOffset) % 1;
      const rawVal = evalCurve(this.points, evalPhase);
      this.smoothedVal += (rawVal - this.smoothedVal) * smoothCoeff;
      const val = this.smoothedVal;

      if (!this.enabled) {
        outL[i] = sL;
        if (output[1]) outR[i] = sR;
      } else {
        let procL = sL;
        let procR = sR;

        // 1. State-Variable Filter (Cytomic / Andrew Simper TPT SVF)
        if (useFilter) {
          const minHz = 60;
          const maxHz = Math.min(sr * 0.44, 18000);
          // Exponential sweep around base cutoff driven by LFO val (0..1)
          const baseLog = Math.log2(Math.max(minHz, Math.min(maxHz, this.filterBaseCutoff)));
          const modOctaves = (val - 0.5) * 6.5 * this.filterDepth;
          const cutoff = Math.max(minHz, Math.min(maxHz, Math.pow(2, baseLog + modOctaves)));
          const g = Math.tan((Math.PI * cutoff) / sr);
          const a1 = 1.0 / (1.0 + g * (g + k));
          const a2 = g * a1;
          const a3 = g * a2;

          for (let ch = 0; ch < 2; ch++) {
            const v0 = ch === 0 ? procL : procR;
            const v3 = v0 - this.ic2[ch];
            const v1 = a1 * this.ic1[ch] + a2 * v3;
            const v2 = this.ic2[ch] + a2 * this.ic1[ch] + a3 * v3;
            this.ic1[ch] = 2 * v1 - this.ic1[ch];
            this.ic2[ch] = 2 * v2 - this.ic2[ch];

            let filtered = v2; // lowpass
            if (this.filterType === 'highpass') {
              filtered = v0 - k * v1 - v2;
            } else if (this.filterType === 'bandpass') {
              filtered = v1;
            }
            if (ch === 0) procL = filtered;
            else procR = filtered;
          }
        }

        // 2. Volume shaping
        const volGain = 1.0 - this.volumeDepth * (1.0 - val);

        // 3. Pan shaping (-1..1)
        const pan = Math.max(-1, Math.min(1, (val * 2 - 1) * this.panDepth));
        const panAngle = ((pan + 1) * Math.PI) / 4;
        const panL = Math.cos(panAngle) * 1.41421356;
        const panR = Math.sin(panAngle) * 1.41421356;

        outL[i] = procL * volGain * (this.panDepth !== 0 ? panL : 1.0);
        if (output[1]) {
          outR[i] = procR * volGain * (this.panDepth !== 0 ? panR : 1.0);
        }
      }

      lastPhase = evalPhase;
      lastVal = val;

      this.phase += phaseInc;
      if (this.phase >= 1.0) this.phase -= 1.0;
    }

    this.frameCounter += numFrames;
    if (this.frameCounter >= 1400) {
      this.frameCounter = 0;
      this.port.postMessage({ type: 'state', phase: lastPhase, value: lastVal });
    }

    return true;
  }
}

registerProcessor('lfo-tool-processor', LFOToolProcessor);
