import {
  AudioClip,
  Device,
  DrumRackDevice,
  LFOToolDevice,
  MasterTrack,
  MidiClip,
  PolySynthDevice,
  Track,
} from '../types/daw';
import { audioAssets } from './AudioAssetRegistry';
import { DrumRack } from './DrumRack';
import { createEffectDeviceNode, DeviceLiveTelemetry, ManagedDeviceNode } from './EffectsChain';
import { PolySynth } from './PolySynth';

interface TrackChannel {
  trackId: string;
  inputGain: GainNode;
  chainInput: GainNode;
  trackGain: GainNode;
  panner: StereoPannerNode;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
  splitter: ChannelSplitterNode;
  polySynth?: PolySynth;
  drumRack?: DrumRack;
  instrumentDeviceId?: string;
  fxNodes: ManagedDeviceNode[];
  fxSignature: string;
  activeSources: Set<AudioBufferSourceNode>;
  devicesRef: Device[];
}

export class AudioEngine {
  public ctx: AudioContext | null = null;
  private workletsReady = false;

  // Master Bus Chain: tracks -> masterChainInput -> masterFxNodes -> masterGain -> masterPanner -> masterLimiter -> destination
  private masterChainInput: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private masterPanner: StereoPannerNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private masterAnalyserL: AnalyserNode | null = null;
  private masterAnalyserR: AnalyserNode | null = null;
  private masterFxNodes: ManagedDeviceNode[] = [];
  private masterFxSignature = '';
  private masterTrackSnapshot: MasterTrack | null = null;

  private channels = new Map<string, TrackChannel>();
  private tracksSnapshot: Track[] = [];
  private bpm = 124;
  private masterVolume = 0.85;
  private loopEnabled = true;
  private loopStartBeat = 0;
  private loopEndBeat = 16;
  private metronomeEnabled = false;

  // Continuous loop-aware lookahead transport scheduler
  private isPlaying = false;
  private currentBeat = 0;
  private anchorBeat = 0; // beat where play() started
  private absBeat = 0; // monotonic beats elapsed since play()
  private scheduledAbsBeat = 0; // monotonic beats scheduled so far
  private lastTickTime = 0;
  private schedulerTimer: number | null = null;
  private lastMetronomeAbsInt = -1;

  // Live audio recording state
  private mediaStream: MediaStream | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordStartBeat = 0;
  private recordTrackId: string | null = null;

  // Meter scratch buffer
  private meterData = new Float32Array(256);

  async init(): Promise<AudioContext> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.masterChainInput = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterPanner = this.ctx.createStereoPanner();
      this.masterPanner.pan.value = 0;

      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -1.5;
      this.masterLimiter.knee.value = 3;
      this.masterLimiter.ratio.value = 16;
      this.masterLimiter.attack.value = 0.002;
      this.masterLimiter.release.value = 0.08;

      const splitter = this.ctx.createChannelSplitter(2);
      this.masterAnalyserL = this.ctx.createAnalyser();
      this.masterAnalyserR = this.ctx.createAnalyser();
      this.masterAnalyserL.fftSize = 256;
      this.masterAnalyserR.fftSize = 256;

      this.masterChainInput.connect(this.masterGain);
      this.masterGain.connect(this.masterPanner);
      this.masterPanner.connect(this.masterLimiter);
      this.masterLimiter.connect(this.ctx.destination);
      this.masterLimiter.connect(splitter);
      splitter.connect(this.masterAnalyserL, 0);
      splitter.connect(this.masterAnalyserR, 1);

      try {
        await Promise.all([
          this.ctx.audioWorklet.addModule('/worklets/lfo-tool-processor.js'),
          this.ctx.audioWorklet.addModule('/worklets/gross-beat-processor.js'),
        ]);
        this.workletsReady = true;
      } catch (err) {
        console.warn('AudioWorklet modules failed to load:', err);
        this.workletsReady = false;
      }

      if (this.masterTrackSnapshot) {
        this.syncMaster(this.masterTrackSnapshot);
      }
      if (this.tracksSnapshot.length > 0) {
        this.syncTracks(this.tracksSnapshot);
      }
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  getContext(): AudioContext | null {
    return this.ctx;
  }

  isReady(): boolean {
    return !!this.ctx && this.workletsReady;
  }

  setTransportConfig(cfg: {
    bpm: number;
    loopEnabled: boolean;
    loopStartBeat: number;
    loopEndBeat: number;
    metronomeEnabled: boolean;
    masterVolume: number;
  }) {
    const bpmChanged = Math.abs(cfg.bpm - this.bpm) > 0.001;
    const loopChanged =
      cfg.loopEnabled !== this.loopEnabled ||
      Math.abs(cfg.loopStartBeat - this.loopStartBeat) > 1e-4 ||
      Math.abs(cfg.loopEndBeat - this.loopEndBeat) > 1e-4;

    // Re-anchor playhead BEFORE changing loop flags so turning Loop OFF never teleports playhead off-screen!
    if (loopChanged && this.ctx) {
      const liveBeat = this.getPlayheadBeat();
      this.currentBeat = liveBeat;
      if (this.isPlaying) {
        this.anchorBeat = liveBeat;
        this.absBeat = 0;
        this.scheduledAbsBeat = 0;
        this.lastTickTime = this.ctx.currentTime;
      }
    }

    this.bpm = cfg.bpm;
    this.loopEnabled = cfg.loopEnabled;
    this.loopStartBeat = cfg.loopStartBeat;
    this.loopEndBeat = Math.max(cfg.loopStartBeat + 1, cfg.loopEndBeat);
    this.metronomeEnabled = cfg.metronomeEnabled;
    this.masterVolume = cfg.masterVolume;

    if (this.masterGain && this.ctx && !this.masterTrackSnapshot?.muted) {
      this.masterGain.gain.setTargetAtTime(cfg.masterVolume, this.ctx.currentTime, 0.015);
    }

    if (bpmChanged) {
      this.channels.forEach((ch) => {
        ch.fxNodes.forEach((fx) => {
          const dev = ch.devicesRef.find((d) => d.id === fx.deviceId);
          if (dev) fx.update(dev, this.bpm);
        });
      });
      if (this.masterTrackSnapshot) {
        this.masterFxNodes.forEach((fx) => {
          const dev = this.masterTrackSnapshot!.devices.find((d) => d.id === fx.deviceId);
          if (dev) fx.update(dev, this.bpm);
        });
      }
    }
  }

  syncMaster(master: MasterTrack) {
    this.masterTrackSnapshot = master;
    this.masterVolume = master.volume;
    if (!this.ctx || !this.masterChainInput || !this.masterGain || !this.masterPanner) return;

    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(master.muted ? 0 : master.volume, now, 0.015);
    this.masterPanner.pan.setTargetAtTime(master.pan, now, 0.015);

    const fxDevices = master.devices.filter(
      (d) => d.type !== 'polysynth' && d.type !== 'drumrack'
    );
    const sig =
      fxDevices.map((d) => `${d.id}:${d.type}`).join('|') + (this.workletsReady ? ':w1' : ':w0');

    if (sig !== this.masterFxSignature) {
      this.masterChainInput.disconnect();
      this.masterFxNodes.forEach((n) => n.dispose());
      this.masterFxNodes = [];

      const onLfoModulate = (sourceDeviceId: string, lfoValue: number) => {
        const lfoDev = this.masterTrackSnapshot?.devices.find(
          (d) => d.id === sourceDeviceId && d.type === 'lfotool'
        ) as LFOToolDevice | undefined;
        if (!lfoDev || !lfoDev.enabled || !lfoDev.params.modTargets.length) return;
        const bipolar = lfoValue * 2 - 1;
        for (const target of lfoDev.params.modTargets) {
          const targetNode = this.masterFxNodes.find((n) => n.deviceId === target.targetDeviceId);
          targetNode?.applyModulation?.(target.targetParam, bipolar * target.amount);
        }
      };

      let prev: AudioNode = this.masterChainInput;
      for (const dev of fxDevices) {
        const managed = createEffectDeviceNode(
          this.ctx,
          dev,
          this.bpm,
          this.workletsReady,
          onLfoModulate
        );
        prev.connect(managed.input);
        prev = managed.output;
        this.masterFxNodes.push(managed);
      }
      prev.connect(this.masterGain);
      this.masterFxSignature = sig;
    } else {
      fxDevices.forEach((dev, idx) => {
        const node = this.masterFxNodes[idx];
        if (node) node.update(dev, this.bpm);
      });
    }
  }

  syncTracks(tracks: Track[]) {
    this.tracksSnapshot = tracks;
    if (!this.ctx || !this.masterChainInput) return;

    const anySolo = tracks.some((t) => t.solo);
    const activeIds = new Set(tracks.map((t) => t.id));

    for (const [id, ch] of this.channels.entries()) {
      if (!activeIds.has(id)) {
        this.disposeChannel(ch);
        this.channels.delete(id);
      }
    }

    for (const track of tracks) {
      let ch = this.channels.get(track.id);
      if (!ch) {
        ch = this.createChannel(track);
        this.channels.set(track.id, ch);
      }
      this.updateChannel(ch, track, anySolo);
    }
  }

  private createChannel(track: Track): TrackChannel {
    const ctx = this.ctx!;
    const inputGain = ctx.createGain();
    const chainInput = ctx.createGain();
    const trackGain = ctx.createGain();
    const panner = ctx.createStereoPanner();
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    analyserL.fftSize = 256;
    analyserR.fftSize = 256;

    inputGain.connect(chainInput);
    trackGain.connect(panner);
    panner.connect(this.masterChainInput!);
    panner.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);

    return {
      trackId: track.id,
      inputGain,
      chainInput,
      trackGain,
      panner,
      analyserL,
      analyserR,
      splitter,
      fxNodes: [],
      fxSignature: '',
      activeSources: new Set(),
      devicesRef: track.devices,
    };
  }

  private updateChannel(ch: TrackChannel, track: Track, anySolo: boolean) {
    const ctx = this.ctx!;
    ch.devicesRef = track.devices;

    const audible = anySolo ? track.solo : !track.muted;
    const now = ctx.currentTime;
    ch.trackGain.gain.setTargetAtTime(audible ? track.volume : 0, now, 0.015);
    ch.panner.pan.setTargetAtTime(track.pan, now, 0.015);

    const instDev = !track.frozen
      ? track.devices.find((d) => d.type === 'polysynth' || d.type === 'drumrack')
      : undefined;

    if (instDev && instDev.type === 'polysynth') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.polySynth) {
        ch.polySynth?.releaseAll();
        ch.polySynth?.output.disconnect();
        ch.drumRack?.output.disconnect();
        ch.drumRack = undefined;
        ch.polySynth = new PolySynth(ctx, (instDev as PolySynthDevice).params);
        ch.polySynth.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.polySynth.updateParams((instDev as PolySynthDevice).params);
      }
    } else if (instDev && instDev.type === 'drumrack') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.drumRack) {
        ch.polySynth?.releaseAll();
        ch.polySynth?.output.disconnect();
        ch.polySynth = undefined;
        ch.drumRack?.output.disconnect();
        ch.drumRack = new DrumRack(ctx, (instDev as DrumRackDevice).params);
        ch.drumRack.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.drumRack.updateParams((instDev as DrumRackDevice).params);
      }
    } else if (ch.instrumentDeviceId) {
      ch.polySynth?.releaseAll();
      ch.polySynth?.output.disconnect();
      ch.drumRack?.output.disconnect();
      ch.polySynth = undefined;
      ch.drumRack = undefined;
      ch.instrumentDeviceId = undefined;
    }

    const fxDevices = track.frozen
      ? []
      : track.devices.filter((d) => d.type !== 'polysynth' && d.type !== 'drumrack');

    const sig =
      fxDevices.map((d) => `${d.id}:${d.type}`).join('|') + (this.workletsReady ? ':w1' : ':w0');
    if (sig !== ch.fxSignature) {
      this.rebuildFxChain(ch, fxDevices);
      ch.fxSignature = sig;
    } else {
      fxDevices.forEach((dev, idx) => {
        const node = ch.fxNodes[idx];
        if (node) node.update(dev, this.bpm);
      });
    }
  }

  private rebuildFxChain(ch: TrackChannel, fxDevices: Device[]) {
    const ctx = this.ctx!;
    ch.chainInput.disconnect();
    ch.fxNodes.forEach((n) => n.dispose());
    ch.fxNodes = [];

    const onLfoModulate = (sourceDeviceId: string, lfoValue: number) => {
      const lfoDev = ch.devicesRef.find(
        (d) => d.id === sourceDeviceId && d.type === 'lfotool'
      ) as LFOToolDevice | undefined;
      if (!lfoDev || !lfoDev.enabled || !lfoDev.params.modTargets.length) return;

      const bipolar = lfoValue * 2 - 1;
      for (const target of lfoDev.params.modTargets) {
        const amount = bipolar * target.amount;
        if (ch.instrumentDeviceId === target.targetDeviceId && ch.polySynth) {
          ch.polySynth.applyModulation(target.targetParam, amount);
        } else {
          const targetNode = ch.fxNodes.find((n) => n.deviceId === target.targetDeviceId);
          targetNode?.applyModulation?.(target.targetParam, amount);
        }
      }
    };

    let prev: AudioNode = ch.chainInput;
    for (const dev of fxDevices) {
      const managed = createEffectDeviceNode(ctx, dev, this.bpm, this.workletsReady, onLfoModulate);
      prev.connect(managed.input);
      prev = managed.output;
      ch.fxNodes.push(managed);
    }
    prev.connect(ch.trackGain);
  }

  private disposeChannel(ch: TrackChannel) {
    ch.activeSources.forEach((s) => {
      try {
        s.stop();
      } catch {}
    });
    ch.activeSources.clear();
    ch.polySynth?.releaseAll();
    ch.fxNodes.forEach((n) => n.dispose());
    ch.inputGain.disconnect();
    ch.chainInput.disconnect();
    ch.trackGain.disconnect();
    ch.panner.disconnect();
  }

  // ==================== LOOP-AWARE SAMPLE-ACCURATE TRANSPORT ====================

  private mapAbsBeatToSongBeat(absBeatVal: number): number {
    const raw = this.anchorBeat + absBeatVal;
    if (this.loopEnabled && raw >= this.loopEndBeat) {
      const span = Math.max(0.25, this.loopEndBeat - this.loopStartBeat);
      return this.loopStartBeat + (((raw - this.loopStartBeat) % span) + span) % span;
    }
    return raw;
  }

  private notifyAllWorkletsTransport(playing: boolean, beat: number, clearBuffer = false) {
    this.channels.forEach((ch) => {
      ch.fxNodes.forEach((fx) => fx.onTransport?.(playing, beat, clearBuffer));
    });
    this.masterFxNodes.forEach((fx) => fx.onTransport?.(playing, beat, clearBuffer));
  }

  async play(fromBeat?: number) {
    await this.init();
    if (!this.ctx) return;

    if (typeof fromBeat === 'number') {
      this.currentBeat = Math.max(0, fromBeat);
    }
    if (this.loopEnabled && this.currentBeat >= this.loopEndBeat) {
      this.currentBeat = this.loopStartBeat;
    } else if (!this.loopEnabled && this.currentBeat >= 127.95) {
      // If playhead is at or beyond the end of the 32-bar timeline, return cleanly to 1.1.1
      this.currentBeat = 0;
    }

    this.stopAllActiveVoices();
    this.isPlaying = true;
    const headroomSec = 0.015;
    this.anchorBeat = this.currentBeat;
    this.absBeat = 0;
    this.scheduledAbsBeat = 0;
    this.lastTickTime = this.ctx.currentTime + headroomSec;
    this.lastMetronomeAbsInt = -1;

    this.notifyAllWorkletsTransport(true, this.currentBeat, true);

    // Immediately trigger mid-clip audio overlapping start position
    this.scheduleOverlappingAudioClips(this.currentBeat, this.ctx.currentTime + headroomSec);

    // Schedule initial lookahead window immediately so beat 0.0 NEVER misses!
    this.schedulerTick();

    if (this.schedulerTimer !== null) window.clearInterval(this.schedulerTimer);
    this.schedulerTimer = window.setInterval(() => this.schedulerTick(), 20);
  }

  pause() {
    if (this.isPlaying) {
      this.currentBeat = this.getPlayheadBeat();
    }
    this.isPlaying = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.stopAllActiveVoices();
    this.notifyAllWorkletsTransport(false, this.currentBeat, false);
  }

  stop() {
    const wasPlaying = this.isPlaying;
    this.pause();
    if (!wasPlaying) {
      // Double-stop always returns to 1.1.1
      this.currentBeat = 0;
    } else {
      this.currentBeat = this.loopEnabled ? this.loopStartBeat : 0;
    }
  }

  seek(beat: number) {
    const clamped = Math.max(0, Math.min(128, beat));
    const wasPlaying = this.isPlaying;
    if (wasPlaying) {
      this.play(clamped);
    } else {
      this.currentBeat = clamped;
    }
  }

  nudgePlayhead(deltaBeats: number) {
    const curr = this.getPlayheadBeat();
    const target = Math.max(0, Math.min(124, Math.round((curr + deltaBeats) * 4) / 4));
    this.seek(target);
  }

  getPlayheadBeat(): number {
    if (!this.isPlaying || !this.ctx) return this.currentBeat;
    const elapsedSec = Math.max(0, this.ctx.currentTime - this.lastTickTime);
    const beatsPerSec = this.bpm / 60;
    return this.mapAbsBeatToSongBeat(this.absBeat + elapsedSec * beatsPerSec);
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private stopAllActiveVoices() {
    this.channels.forEach((ch) => {
      ch.activeSources.forEach((src) => {
        try {
          src.stop();
        } catch {}
      });
      ch.activeSources.clear();
      ch.polySynth?.releaseAll();
    });
  }

  private schedulerTick() {
    if (!this.isPlaying || !this.ctx) return;
    const now = this.ctx.currentTime;
    const beatsPerSec = this.bpm / 60;

    if (now > this.lastTickTime) {
      const elapsedSec = now - this.lastTickTime;
      this.absBeat += elapsedSec * beatsPerSec;
      this.lastTickTime = now;
    }

    this.currentBeat = this.mapAbsBeatToSongBeat(this.absBeat);

    // Clamp cleanly if un-looped playback reaches the end of the 32-bar arrangement
    if (!this.loopEnabled && this.currentBeat >= 128) {
      this.pause();
      this.currentBeat = 0;
      return;
    }

    const lookaheadSec = 0.14;
    const targetAbsBeat = this.absBeat + lookaheadSec * beatsPerSec;
    const baseTime = this.lastTickTime;

    // Schedule continuously across loop wrap boundaries with zero gap & zero skipped notes!
    let guard = 0;
    while (this.scheduledAbsBeat < targetAbsBeat && guard < 8) {
      guard++;
      const chunkStartAbs = this.scheduledAbsBeat;
      const songFrom = this.mapAbsBeatToSongBeat(chunkStartAbs);

      let maxChunkBeats = targetAbsBeat - chunkStartAbs;
      let wrapsAfter = false;

      if (this.loopEnabled && songFrom < this.loopEndBeat) {
        const distToLoopEnd = this.loopEndBeat - songFrom;
        if (distToLoopEnd <= maxChunkBeats + 1e-6) {
          maxChunkBeats = distToLoopEnd;
          wrapsAfter = true;
        }
      }

      const songTo = songFrom + maxChunkBeats;
      if (maxChunkBeats > 1e-6) {
        this.scheduleWindow(
          songFrom,
          songTo,
          chunkStartAbs,
          baseTime,
          beatsPerSec
        );
        this.scheduledAbsBeat = chunkStartAbs + maxChunkBeats;
      } else {
        break;
      }

      if (wrapsAfter) {
        // Snap cleanly to next loop cycle start and schedule any overlapping audio clips at loopStartBeat
        const wrapTime = baseTime + (this.scheduledAbsBeat - this.absBeat) / beatsPerSec;
        this.scheduleOverlappingAudioClips(this.loopStartBeat, Math.max(now + 0.002, wrapTime));
        const delayMs = Math.max(0, (wrapTime - now) * 1000);
        window.setTimeout(() => {
          if (this.isPlaying) {
            this.notifyAllWorkletsTransport(true, this.loopStartBeat, false);
          }
        }, delayMs);
      }
    }
  }

  private scheduleWindow(
    songFrom: number,
    songTo: number,
    chunkStartAbs: number,
    baseTime: number,
    beatsPerSec: number
  ) {
    const EPS = 1e-5;

    const beatToAudioTime = (songBeat: number) => {
      const eventAbs = chunkStartAbs + (songBeat - songFrom);
      return Math.max(this.ctx!.currentTime + 0.001, baseTime + (eventAbs - this.absBeat) / beatsPerSec);
    };

    // 1. Metronome click
    if (this.metronomeEnabled) {
      const firstBeatInt = Math.ceil(songFrom - EPS);
      for (let b = firstBeatInt; b < songTo - EPS; b++) {
        const absClick = Math.round(chunkStartAbs + (b - songFrom));
        if (absClick !== this.lastMetronomeAbsInt) {
          this.lastMetronomeAbsInt = absClick;
          const time = beatToAudioTime(b);
          this.triggerMetronomeClick(time, ((b % 4) + 4) % 4 === 0);
        }
      }
    }

    // 2. Schedule Track Clips
    for (const track of this.tracksSnapshot) {
      const ch = this.channels.get(track.id);
      if (!ch) continue;

      for (const clip of track.clips) {
        if (clip.muted) continue;

        if (clip.type === 'midi' && !track.frozen) {
          this.scheduleMidiClipWindow(ch, track, clip, songFrom, songTo, beatToAudioTime, beatsPerSec);
        } else if (clip.type === 'audio') {
          const clipEnd = clip.startBeat + clip.durationBeats;
          if (clipEnd <= songFrom - EPS || clip.startBeat >= songTo - EPS) continue;

          if (clip.loop) {
            const loopLen = Math.max(0.25, clip.loopLengthBeats || clip.durationBeats);
            const firstK = Math.max(0, Math.floor((songFrom - clip.startBeat) / loopLen));
            for (let k = firstK; k < 256; k++) {
              const segStart = clip.startBeat + k * loopLen;
              if (segStart >= clipEnd - EPS || segStart >= songTo - EPS) break;
              if (segStart >= songFrom - EPS) {
                const segDurBeats = Math.min(loopLen, clipEnd - segStart);
                const when = beatToAudioTime(segStart);
                this.triggerAudioClip(ch, clip, when, 0, segDurBeats / beatsPerSec);
              }
            }
          } else if (clip.startBeat >= songFrom - EPS && clip.startBeat < songTo - EPS) {
            const when = beatToAudioTime(clip.startBeat);
            this.triggerAudioClip(ch, clip, when, 0);
          }
        }
      }
    }
  }

  private scheduleOverlappingAudioClips(beatPos: number, when: number) {
    const beatsPerSec = this.bpm / 60;
    for (const track of this.tracksSnapshot) {
      const ch = this.channels.get(track.id);
      if (!ch) continue;
      for (const clip of track.clips) {
        if (clip.muted || clip.type !== 'audio') continue;
        const clipEnd = clip.startBeat + clip.durationBeats;
        if (clip.startBeat < beatPos - 1e-4 && clipEnd > beatPos + 1e-4) {
          if (clip.loop) {
            const loopLen = Math.max(0.25, clip.loopLengthBeats || clip.durationBeats);
            const k = Math.floor((beatPos - clip.startBeat) / loopLen);
            const segStart = clip.startBeat + k * loopLen;
            const segDurBeats = Math.min(loopLen, clipEnd - segStart);
            const skipSec = (beatPos - segStart) / beatsPerSec;
            this.triggerAudioClip(ch, clip, when, skipSec, segDurBeats / beatsPerSec);
          } else {
            const skipSec = (beatPos - clip.startBeat) / beatsPerSec;
            this.triggerAudioClip(ch, clip, when, skipSec);
          }
        }
      }
    }
  }

  private scheduleMidiClipWindow(
    ch: TrackChannel,
    track: Track,
    clip: MidiClip,
    songFrom: number,
    songTo: number,
    beatToAudioTime: (songBeat: number) => number,
    beatsPerSec: number
  ) {
    const EPS = 1e-5;
    const clipEnd = clip.startBeat + clip.durationBeats;
    if (clipEnd <= songFrom - EPS || clip.startBeat >= songTo - EPS) return;

    const lfoRetrigger = track.devices.some(
      (d) => d.type === 'lfotool' && d.enabled && d.params.retriggerMidi
    );
    const now = this.ctx!.currentTime;
    const slip = clip.contentOffsetBeats || 0;

    const triggerNoteAt = (note: MidiClip['notes'][number], absStart: number, maxLimitBeat: number) => {
      if (absStart < clip.startBeat - EPS || absStart >= clipEnd - EPS) return;
      if (absStart >= songFrom - EPS && absStart < songTo - EPS) {
        const when = beatToAudioTime(absStart);
        let maxEndBeat = Math.min(clipEnd, maxLimitBeat);
        if (this.loopEnabled && absStart < this.loopEndBeat) {
          maxEndBeat = Math.min(maxEndBeat, this.loopEndBeat);
        }
        const clampedDurBeats = Math.max(0.05, Math.min(note.durationBeats, maxEndBeat - absStart));
        const durSec = Math.max(0.03, clampedDurBeats / beatsPerSec);

        if (ch.polySynth) {
          ch.polySynth.scheduleNote(note.pitch, note.velocity, when, durSec);
        } else if (ch.drumRack) {
          ch.drumRack.triggerPad(note.pitch, note.velocity, when);
        }

        if (lfoRetrigger) {
          const delayMs = Math.max(0, (when - now) * 1000);
          window.setTimeout(() => {
            ch.fxNodes.forEach((fx) => fx.onMidiRetrigger?.());
          }, delayMs);
        }
      }
    };

    if (clip.loop) {
      const loopLen = Math.max(0.25, clip.loopLengthBeats || clip.durationBeats);
      const firstK = Math.max(0, Math.floor((songFrom - clip.startBeat) / loopLen) - 1);
      const lastK = Math.ceil((Math.min(songTo, clipEnd) - clip.startBeat) / loopLen);
      for (let k = firstK; k <= lastK; k++) {
        const cycleStart = clip.startBeat + k * loopLen;
        if (cycleStart >= clipEnd - EPS) break;
        for (const note of clip.notes) {
          const relInCycle = (((note.startBeat + slip) % loopLen) + loopLen) % loopLen;
          const absStart = cycleStart + relInCycle;
          triggerNoteAt(note, absStart, cycleStart + loopLen);
        }
      }
    } else {
      for (const note of clip.notes) {
        const absStart = clip.startBeat + note.startBeat + slip;
        triggerNoteAt(note, absStart, clipEnd);
      }
    }
  }

  private triggerAudioClip(
    ch: TrackChannel,
    clip: AudioClip,
    when: number,
    extraSkipSec: number,
    overrideDurSec?: number
  ) {
    if (!this.ctx) return;
    const rawBuf = audioAssets.get(clip.audioAssetId);
    if (!rawBuf) return;

    const beatsPerSec = this.bpm / 60;
    const totalPlaySec = overrideDurSec ?? clip.durationBeats / beatsPerSec;
    const remainSec = totalPlaySec - extraSkipSec;
    if (remainSec <= 0.005) return;

    let playBuf = rawBuf;
    if (clip.reversed) {
      const rev = this.ctx.createBuffer(rawBuf.numberOfChannels, rawBuf.length, rawBuf.sampleRate);
      for (let c = 0; c < rawBuf.numberOfChannels; c++) {
        const s = rawBuf.getChannelData(c);
        const d = rev.getChannelData(c);
        for (let i = 0; i < s.length; i++) d[i] = s[s.length - 1 - i];
      }
      playBuf = rev;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = playBuf;
    const rate = Math.max(
      0.25,
      Math.min(4.0, (clip.playbackRate || 1) * Math.pow(2, (clip.pitchSemitones || 0) / 12))
    );
    src.playbackRate.setValueAtTime(rate, when);

    const clipGain = this.ctx.createGain();
    const baseGain = clip.gain ?? 1;
    const fadeInSec = (clip.fadeInBeats || 0) / beatsPerSec;
    const fadeOutSec = (clip.fadeOutBeats || 0) / beatsPerSec;

    if (fadeInSec > 0.005 && extraSkipSec < fadeInSec) {
      const startGain = baseGain * (extraSkipSec / fadeInSec);
      clipGain.gain.setValueAtTime(Math.max(0.0001, startGain), when);
      clipGain.gain.linearRampToValueAtTime(baseGain, when + (fadeInSec - extraSkipSec));
    } else {
      clipGain.gain.setValueAtTime(baseGain, when);
    }

    if (fadeOutSec > 0.005 && remainSec > fadeOutSec) {
      clipGain.gain.setValueAtTime(baseGain, when + remainSec - fadeOutSec);
      clipGain.gain.linearRampToValueAtTime(0.0001, when + remainSec);
    }

    src.connect(clipGain);
    clipGain.connect(ch.inputGain);

    let baseOffset = clip.offsetSec || 0;
    if (clip.loop && playBuf.duration > 0) {
      baseOffset = ((baseOffset % playBuf.duration) + playBuf.duration) % playBuf.duration;
    }
    const bufOffset = Math.max(0, baseOffset + extraSkipSec * rate);
    if (bufOffset < playBuf.duration) {
      src.start(when, bufOffset, Math.min(remainSec * rate, playBuf.duration - bufOffset));
      ch.activeSources.add(src);
      src.onended = () => {
        ch.activeSources.delete(src);
        clipGain.disconnect();
      };
    }
  }

  private triggerMetronomeClick(time: number, accent: boolean) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, time);
    g.gain.setValueAtTime(accent ? 0.22 : 0.13, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.05);
  }

  // ==================== LIVE MIDI / AUDITION ====================

  async liveNoteOn(trackId: string, midi: number, velocity = 0.85) {
    await this.init();
    const ch = this.channels.get(trackId);
    if (!ch) return;
    if (ch.polySynth) {
      ch.polySynth.noteOn(midi, velocity);
    } else if (ch.drumRack) {
      ch.drumRack.triggerPad(midi, velocity);
    }
    const track = this.tracksSnapshot.find((t) => t.id === trackId);
    if (track?.devices.some((d) => d.type === 'lfotool' && d.enabled && d.params.retriggerMidi)) {
      ch.fxNodes.forEach((fx) => fx.onMidiRetrigger?.());
    }
  }

  liveNoteOff(trackId: string, midi: number) {
    const ch = this.channels.get(trackId);
    ch?.polySynth?.noteOff(midi);
  }

  // ==================== LIVE AUDIO RECORDING ====================

  async startAudioRecording(trackId: string, startBeat: number): Promise<void> {
    await this.init();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone / audio input API is not available in this browser.');
    }
    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.recordedChunks = [];
    this.recordStartBeat = startBeat;
    this.recordTrackId = trackId;
    this.mediaRecorder = new MediaRecorder(this.mediaStream);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.recordedChunks.push(e.data);
    };
    this.mediaRecorder.start(100);
  }

  async stopAudioRecording(): Promise<{
    trackId: string;
    startBeat: number;
    buffer: AudioBuffer;
  } | null> {
    if (!this.mediaRecorder || !this.recordTrackId || !this.ctx) return null;
    const trackId = this.recordTrackId;
    const startBeat = this.recordStartBeat;

    return new Promise((resolve) => {
      const rec = this.mediaRecorder!;
      rec.onstop = async () => {
        try {
          const blob = new Blob(this.recordedChunks, { type: rec.mimeType || 'audio/webm' });
          const arr = await blob.arrayBuffer();
          const decoded = await this.ctx!.decodeAudioData(arr);
          this.mediaStream?.getTracks().forEach((t) => t.stop());
          this.mediaStream = null;
          this.mediaRecorder = null;
          this.recordTrackId = null;
          resolve({ trackId, startBeat, buffer: decoded });
        } catch (err) {
          console.error('Failed to decode recorded audio:', err);
          resolve(null);
        }
      };
      rec.stop();
    });
  }

  // ==================== TELEMETRY & METERING ====================

  private getAnalyserPeak(analyser: AnalyserNode | null): number {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(this.meterData);
    let max = 0;
    for (let i = 0; i < this.meterData.length; i++) {
      const v = Math.abs(this.meterData[i]);
      if (v > max) max = v;
    }
    return Math.min(1.2, max);
  }

  getMasterMeter(): [number, number] {
    return [
      this.getAnalyserPeak(this.masterAnalyserL),
      this.getAnalyserPeak(this.masterAnalyserR),
    ];
  }

  getTrackMeter(trackId: string): [number, number] {
    const ch = this.channels.get(trackId);
    if (!ch) return [0, 0];
    return [this.getAnalyserPeak(ch.analyserL), this.getAnalyserPeak(ch.analyserR)];
  }

  getDeviceTelemetry(trackId: string, deviceId: string): DeviceLiveTelemetry | null {
    if (trackId === 'trk_master') {
      const fx = this.masterFxNodes.find((n) => n.deviceId === deviceId);
      return fx?.getTelemetry ? fx.getTelemetry() : null;
    }
    const ch = this.channels.get(trackId);
    if (!ch) return null;
    const fx = ch.fxNodes.find((n) => n.deviceId === deviceId);
    return fx?.getTelemetry ? fx.getTelemetry() : null;
  }
}

export const audioEngine = new AudioEngine();
