import {
  AudioClip,
  Device,
  DrumRackDevice,
  FMSynthDevice,
  GridSynthDevice,
  LFOToolDevice,
  MasterTrack,
  MidiClip,
  PolySynthDevice,
  SimplerDevice,
  Track,
  WavetableDevice,
} from '../types/daw';
import { applySwingToBeat, evaluateAutomationPoints, evaluateLane } from '../utils/automationUtils';
import { applyMidiFxChain, isInstrumentType, isMidiFxType } from '../utils/midiFxUtils';
import { audioAssets } from './AudioAssetRegistry';
import { DrumRack } from './DrumRack';
import { createEffectDeviceNode, DeviceLiveTelemetry, ManagedDeviceNode } from './EffectsChain';
import { FMSynth } from './FMSynth';
import { GridSynth } from './GridSynth';
import { PolySynth } from './PolySynth';
import { SimplerInstrument } from './SimplerInstrument';
import { WavetableSynth } from './WavetableSynth';

interface TrackChannel {
  trackId: string;
  inputGain: GainNode;
  chainInput: GainNode;
  trackGain: GainNode;
  panner: StereoPannerNode;
  sendGains: Map<string, GainNode>;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
  splitter: ChannelSplitterNode;
  polySynth?: PolySynth;
  drumRack?: DrumRack;
  fmSynth?: FMSynth;
  simpler?: SimplerInstrument;
  gridSynth?: GridSynth;
  wavetableSynth?: WavetableSynth;
  instrumentDeviceId?: string;
  fxNodes: ManagedDeviceNode[];
  fxSignature: string;
  activeSources: Set<AudioBufferSourceNode>;
  devicesRef: Device[];
  destinationId: string; // 'trk_master' or parent submix trackId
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
  private masterSpectrumAnalyser: AnalyserNode | null = null;
  private masterFxNodes: ManagedDeviceNode[] = [];
  private masterFxSignature = '';
  private masterTrackSnapshot: MasterTrack | null = null;

  private channels = new Map<string, TrackChannel>();
  private tracksSnapshot: Track[] = [];
  private bpm = 124;
  private swingAmount = 0; // 0..100%
  private masterVolume = 0.85;
  private loopEnabled = false;
  private loopStartBeat = 0;
  private loopEndBeat = 16;
  private metronomeEnabled = false;

  // Ableton / Bitwig Session View Clip Launcher state
  private sessionPlaying = new Map<
    string,
    { slotIndex: number; clip: MidiClip | AudioClip; originAbsBeat: number }
  >();
  private sessionQueued = new Map<
    string,
    { slotIndex: number; clip: MidiClip | AudioClip | null; launchAbsBeat: number }
  >();
  private launchQuantizeBeats = 4; // 1 bar default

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

  // Meter scratch buffer & Bitwig universal modulator loop
  private meterData = new Float32Array(256);
  private modulatorTimer: number | null = null;
  private randomModCache = new Map<string, { lastStep: number; value: number }>();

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
      this.masterSpectrumAnalyser = this.ctx.createAnalyser();
      this.masterSpectrumAnalyser.fftSize = 1024;
      this.masterSpectrumAnalyser.smoothingTimeConstant = 0.78;

      this.masterChainInput.connect(this.masterGain);
      this.masterGain.connect(this.masterPanner);
      this.masterPanner.connect(this.masterLimiter);
      this.masterLimiter.connect(this.ctx.destination);
      this.masterLimiter.connect(splitter);
      this.masterLimiter.connect(this.masterSpectrumAnalyser);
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

      // Start continuous Bitwig Universal Device Modulator engine (30fps modulation dispatch)
      if (this.modulatorTimer === null) {
        this.modulatorTimer = window.setInterval(() => this.tickDeviceModulators(), 33);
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
    swingAmount?: number;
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
    if (typeof cfg.swingAmount === 'number') {
      this.swingAmount = Math.max(0, Math.min(100, cfg.swingAmount));
    }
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
      (d) => !isInstrumentType(d.type) && !isMidiFxType(d.type)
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
    const submixIds = new Set(tracks.filter((t) => t.type === 'submix').map((t) => t.id));
    const returnTracks = tracks.filter((t) => t.type === 'return');
    const returnIds = new Set(returnTracks.map((t) => t.id));

    for (const [id, ch] of this.channels.entries()) {
      if (!activeIds.has(id)) {
        this.disposeChannel(ch);
        this.channels.delete(id);
      }
    }

    // Pass 1: Ensure every track (including submixes & returns) has a channel created
    for (const track of tracks) {
      if (!this.channels.has(track.id)) {
        const ch = this.createChannel(track);
        this.channels.set(track.id, ch);
      }
    }

    // Pass 2: Route outputs (child -> parent submix chainInput, or -> masterChainInput) & wire Return Sends
    for (const track of tracks) {
      const ch = this.channels.get(track.id)!;
      const desiredDest =
        track.type !== 'submix' &&
        track.type !== 'return' &&
        track.parentSubmixId &&
        submixIds.has(track.parentSubmixId)
          ? track.parentSubmixId
          : 'trk_master';

      if (ch.destinationId !== desiredDest) {
        ch.panner.disconnect();
        if (desiredDest === 'trk_master') {
          ch.panner.connect(this.masterChainInput);
        } else {
          const parentCh = this.channels.get(desiredDest);
          ch.panner.connect(parentCh ? parentCh.chainInput : this.masterChainInput);
        }
        ch.panner.connect(ch.splitter);
        // Reconnect existing send gains after panner disconnect
        ch.sendGains.forEach((sg) => {
          ch.panner.connect(sg);
        });
        ch.destinationId = desiredDest;
      }

      // Sync Send routing to all Return Tracks (only for non-return tracks to avoid feedback loops)
      if (track.type !== 'return') {
        // Remove stale sends
        for (const [retId, sg] of ch.sendGains.entries()) {
          if (!returnIds.has(retId)) {
            sg.disconnect();
            ch.sendGains.delete(retId);
          }
        }
        // Connect / update active return sends
        const now = this.ctx.currentTime;
        for (const ret of returnTracks) {
          const retCh = this.channels.get(ret.id);
          if (!retCh) continue;
          let sg = ch.sendGains.get(ret.id);
          if (!sg) {
            sg = this.ctx.createGain();
            sg.gain.value = 0;
            ch.panner.connect(sg);
            sg.connect(retCh.chainInput);
            ch.sendGains.set(ret.id, sg);
          }
          const sendLevel = Math.max(0, Math.min(1, track.sends?.[ret.id] ?? 0));
          sg.gain.setTargetAtTime(sendLevel, now, 0.015);
        }
      }

      this.updateChannel(ch, track, anySolo, tracks);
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
      sendGains: new Map(),
      analyserL,
      analyserR,
      splitter,
      fxNodes: [],
      fxSignature: '',
      activeSources: new Set(),
      devicesRef: track.devices,
      destinationId: 'trk_master',
    };
  }

  private updateChannel(ch: TrackChannel, track: Track, anySolo: boolean, allTracks: Track[]) {
    const ctx = this.ctx!;
    ch.devicesRef = track.devices;

    let audible = true;
    if (track.type === 'return') {
      // Return buses remain audible when another track is soloed (unless muted themselves, or if a return itself is soloed)
      const anyReturnSolo = allTracks.some((t) => t.type === 'return' && t.solo);
      audible = anyReturnSolo ? track.solo && !track.muted : !track.muted;
    } else if (track.type === 'submix') {
      const hasSoloChild = allTracks.some((t) => t.parentSubmixId === track.id && t.solo);
      audible = anySolo ? (track.solo || hasSoloChild) && !track.muted : !track.muted;
    } else {
      const parentSubmix = track.parentSubmixId
        ? allTracks.find((t) => t.id === track.parentSubmixId)
        : undefined;
      const parentSoloed = Boolean(parentSubmix?.solo);
      audible = anySolo ? (track.solo || (parentSoloed && !track.muted)) : !track.muted;
    }

    const now = ctx.currentTime;
    ch.trackGain.gain.setTargetAtTime(audible ? track.volume : 0, now, 0.015);
    ch.panner.pan.setTargetAtTime(track.pan, now, 0.015);

    const instDev = !track.frozen
      ? track.devices.find((d) => isInstrumentType(d.type))
      : undefined;

    const clearInstruments = () => {
      ch.polySynth?.releaseAll();
      ch.polySynth?.output.disconnect();
      ch.drumRack?.output.disconnect();
      ch.fmSynth?.releaseAll();
      ch.fmSynth?.output.disconnect();
      ch.simpler?.releaseAll();
      ch.simpler?.output.disconnect();
      ch.gridSynth?.releaseAll();
      ch.gridSynth?.output.disconnect();
      ch.wavetableSynth?.releaseAll();
      ch.wavetableSynth?.output.disconnect();
      ch.polySynth = undefined;
      ch.drumRack = undefined;
      ch.fmSynth = undefined;
      ch.simpler = undefined;
      ch.gridSynth = undefined;
      ch.wavetableSynth = undefined;
    };

    if (instDev && instDev.type === 'polysynth') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.polySynth) {
        clearInstruments();
        ch.polySynth = new PolySynth(ctx, (instDev as PolySynthDevice).params);
        ch.polySynth.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.polySynth.updateParams((instDev as PolySynthDevice).params);
      }
    } else if (instDev && instDev.type === 'drumrack') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.drumRack) {
        clearInstruments();
        ch.drumRack = new DrumRack(ctx, (instDev as DrumRackDevice).params);
        ch.drumRack.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.drumRack.updateParams((instDev as DrumRackDevice).params);
      }
    } else if (instDev && instDev.type === 'fmsynth') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.fmSynth) {
        clearInstruments();
        ch.fmSynth = new FMSynth(ctx, (instDev as FMSynthDevice).params);
        ch.fmSynth.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.fmSynth.updateParams((instDev as FMSynthDevice).params);
      }
    } else if (instDev && instDev.type === 'simpler') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.simpler) {
        clearInstruments();
        ch.simpler = new SimplerInstrument(ctx, (instDev as SimplerDevice).params);
        ch.simpler.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.simpler.updateParams((instDev as SimplerDevice).params);
      }
    } else if (instDev && instDev.type === 'gridsynth') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.gridSynth) {
        clearInstruments();
        ch.gridSynth = new GridSynth(ctx, (instDev as GridSynthDevice).params);
        ch.gridSynth.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.gridSynth.updateParams((instDev as GridSynthDevice).params);
      }
    } else if (instDev && instDev.type === 'wavetable') {
      if (ch.instrumentDeviceId !== instDev.id || !ch.wavetableSynth) {
        clearInstruments();
        ch.wavetableSynth = new WavetableSynth(ctx, (instDev as WavetableDevice).params);
        ch.wavetableSynth.output.connect(ch.chainInput);
        ch.instrumentDeviceId = instDev.id;
      } else {
        ch.wavetableSynth.updateParams((instDev as WavetableDevice).params);
      }
    } else if (ch.instrumentDeviceId) {
      clearInstruments();
      ch.instrumentDeviceId = undefined;
    }

    const fxDevices = track.frozen
      ? []
      : track.devices.filter((d) => !isInstrumentType(d.type) && !isMidiFxType(d.type));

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
        if (ch.instrumentDeviceId === target.targetDeviceId) {
          ch.polySynth?.applyModulation(target.targetParam, amount);
          ch.fmSynth?.applyModulation(target.targetParam, amount);
          ch.simpler?.applyModulation(target.targetParam, amount);
          ch.gridSynth?.applyModulation(target.targetParam, amount);
          ch.wavetableSynth?.applyModulation(target.targetParam, amount);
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
    ch.sendGains.forEach((sg) => sg.disconnect());
    ch.sendGains.clear();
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
      ch.fmSynth?.releaseAll();
      ch.simpler?.releaseAll();
      ch.gridSynth?.releaseAll();
      ch.wavetableSynth?.releaseAll();
    });
  }

  private scheduleInstrumentNote(
    ch: TrackChannel,
    pitch: number,
    velocity: number,
    when: number,
    durSec: number
  ) {
    if (ch.polySynth) {
      ch.polySynth.scheduleNote(pitch, velocity, when, durSec);
    } else if (ch.fmSynth) {
      ch.fmSynth.scheduleNote(pitch, velocity, when, durSec);
    } else if (ch.simpler) {
      ch.simpler.scheduleNote(pitch, velocity, when, durSec);
    } else if (ch.gridSynth) {
      ch.gridSynth.scheduleNote(pitch, velocity, when, durSec);
    } else if (ch.wavetableSynth) {
      ch.wavetableSynth.scheduleNote(pitch, velocity, when, durSec);
    } else if (ch.drumRack) {
      ch.drumRack.triggerPad(pitch, velocity, when);
    }
  }

  // ==================== SESSION VIEW CLIP LAUNCHER ====================

  setLaunchQuantizeBeats(beats: number) {
    this.launchQuantizeBeats = Math.max(0, beats);
  }

  private computeNextQuantizedAbsBeat(): number {
    if (!this.isPlaying || this.launchQuantizeBeats <= 0.001) {
      return this.absBeat;
    }
    const q = this.launchQuantizeBeats;
    const next = Math.ceil((this.absBeat + 0.01) / q) * q;
    return next;
  }

  async launchSessionClip(trackId: string, slotIndex: number, clip: MidiClip | AudioClip) {
    await this.init();
    if (!this.isPlaying) {
      // Auto-start transport when launching a clip in Session View like Ableton!
      this.sessionPlaying.set(trackId, { slotIndex, clip, originAbsBeat: 0 });
      this.sessionQueued.delete(trackId);
      await this.play(this.currentBeat);
      return;
    }
    const launchAbs = this.computeNextQuantizedAbsBeat();
    if (launchAbs <= this.absBeat + 0.02) {
      this.activateSessionClipNow(trackId, slotIndex, clip, this.absBeat);
    } else {
      this.sessionQueued.set(trackId, { slotIndex, clip, launchAbsBeat: launchAbs });
    }
  }

  stopSessionTrack(trackId: string) {
    if (!this.isPlaying || this.launchQuantizeBeats <= 0.001) {
      this.sessionPlaying.delete(trackId);
      this.sessionQueued.delete(trackId);
      const ch = this.channels.get(trackId);
      if (ch) {
        ch.activeSources.forEach((s) => {
          try {
            s.stop();
          } catch {}
        });
        ch.activeSources.clear();
        ch.polySynth?.releaseAll();
      }
      return;
    }
    const launchAbs = this.computeNextQuantizedAbsBeat();
    this.sessionQueued.set(trackId, { slotIndex: -1, clip: null, launchAbsBeat: launchAbs });
  }

  stopAllSessionClips() {
    this.sessionPlaying.clear();
    this.sessionQueued.clear();
    this.stopAllActiveVoices();
  }

  private activateSessionClipNow(
    trackId: string,
    slotIndex: number,
    clip: MidiClip | AudioClip | null,
    originAbsBeat: number
  ) {
    const ch = this.channels.get(trackId);
    if (ch) {
      ch.activeSources.forEach((s) => {
        try {
          s.stop();
        } catch {}
      });
      ch.activeSources.clear();
      ch.polySynth?.releaseAll();
    }
    if (!clip) {
      this.sessionPlaying.delete(trackId);
    } else {
      this.sessionPlaying.set(trackId, { slotIndex, clip, originAbsBeat });
    }
  }

  getSessionTrackStatus(trackId: string): {
    playingSlot: number | null;
    queuedSlot: number | null;
    stopping: boolean;
    progress: number;
  } {
    const playing = this.sessionPlaying.get(trackId);
    const queued = this.sessionQueued.get(trackId);
    let progress = 0;
    if (playing && this.isPlaying) {
      const len = Math.max(0.25, playing.clip.durationBeats);
      const liveAbs = this.absBeat + Math.max(0, (this.ctx?.currentTime ?? 0) - this.lastTickTime) * (this.bpm / 60);
      progress = (((liveAbs - playing.originAbsBeat) % len) + len) % len / len;
    }
    return {
      playingSlot: playing ? playing.slotIndex : null,
      queuedSlot: queued && queued.clip ? queued.slotIndex : null,
      stopping: Boolean(queued && !queued.clip),
      progress,
    };
  }

  hasActiveSessionClips(): boolean {
    return this.sessionPlaying.size > 0 || this.sessionQueued.size > 0;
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

    // Evaluate real-time track automation envelopes at current playhead beat
    this.applyAutomationAtBeat(this.currentBeat, now);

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

    // 2. Process queued Session Clip transitions falling inside [chunkStartAbs, chunkEndAbs)
    const chunkEndAbs = chunkStartAbs + (songTo - songFrom);
    for (const [trackId, q] of Array.from(this.sessionQueued.entries())) {
      if (q.launchAbsBeat <= chunkEndAbs + EPS) {
        this.activateSessionClipNow(trackId, q.slotIndex, q.clip, q.launchAbsBeat);
        this.sessionQueued.delete(trackId);
      }
    }

    // 3. Schedule Track Clips (Session Clip overrides Arrangement clips on that track when active)
    for (const track of this.tracksSnapshot) {
      const ch = this.channels.get(track.id);
      if (!ch) continue;

      const activeSess = this.sessionPlaying.get(track.id);
      if (activeSess) {
        this.scheduleSessionClipChunk(
          ch,
          track,
          activeSess.clip,
          activeSess.originAbsBeat,
          chunkStartAbs,
          chunkEndAbs,
          baseTime,
          beatsPerSec
        );
        continue;
      }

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

  private scheduleSessionClipChunk(
    ch: TrackChannel,
    track: Track,
    clip: MidiClip | AudioClip,
    originAbsBeat: number,
    chunkStartAbs: number,
    chunkEndAbs: number,
    baseTime: number,
    beatsPerSec: number
  ) {
    const EPS = 1e-5;
    const loopLen = Math.max(0.25, clip.durationBeats);
    const absToAudioTime = (eventAbs: number) =>
      Math.max(this.ctx!.currentTime + 0.001, baseTime + (eventAbs - this.absBeat) / beatsPerSec);

    if (clip.type === 'midi' && !track.frozen) {
      const lfoRetrigger = track.devices.some(
        (d) => d.type === 'lfotool' && d.enabled && d.params.retriggerMidi
      );
      const now = this.ctx!.currentTime;
      const firstK = Math.max(0, Math.floor((chunkStartAbs - originAbsBeat) / loopLen) - 1);
      const lastK = Math.ceil((chunkEndAbs - originAbsBeat) / loopLen);
      for (let k = firstK; k <= lastK; k++) {
        const cycleAbs = originAbsBeat + k * loopLen;
        for (const note of clip.notes) {
          const noteAbs = applySwingToBeat(cycleAbs + note.startBeat, this.swingAmount);
          if (noteAbs < originAbsBeat - EPS) continue;
          if (noteAbs >= chunkStartAbs - EPS && noteAbs < chunkEndAbs - EPS) {
            const chance = note.chance ?? 1;
            if (chance < 0.999 && Math.random() > chance) continue;
            const when = absToAudioTime(noteAbs);
            const durSec = Math.max(0.03, Math.min(note.durationBeats, loopLen - note.startBeat) / beatsPerSec);
            const repeats = Math.max(1, Math.min(8, Math.round(note.repeats ?? 1)));
            const expanded = applyMidiFxChain(
              note.pitch,
              note.velocity,
              Math.min(note.durationBeats, loopLen - note.startBeat),
              track.devices
            );
            for (const ev of expanded) {
              const evWhen = when + ev.offsetBeats / beatsPerSec;
              const evDurSec = Math.max(0.03, ev.durationBeats / beatsPerSec);
              const subDur = evDurSec / repeats;
              for (let r = 0; r < repeats; r++) {
                const hitWhen = evWhen + r * subDur;
                const hitVel = r === 0 ? ev.velocity : Math.max(0.25, ev.velocity * (1 - r * 0.06));
                this.scheduleInstrumentNote(ch, ev.pitch, hitVel, hitWhen, Math.max(0.025, subDur * 0.92));
              }
            }
            if (lfoRetrigger) {
              const delayMs = Math.max(0, (when - now) * 1000);
              window.setTimeout(() => ch.fxNodes.forEach((fx) => fx.onMidiRetrigger?.()), delayMs);
            }
          }
        }
      }
    } else if (clip.type === 'audio') {
      const firstK = Math.max(0, Math.floor((chunkStartAbs - originAbsBeat) / loopLen));
      const lastK = Math.ceil((chunkEndAbs - originAbsBeat) / loopLen);
      for (let k = firstK; k <= lastK; k++) {
        const segAbs = originAbsBeat + k * loopLen;
        if (segAbs >= chunkStartAbs - EPS && segAbs < chunkEndAbs - EPS) {
          const when = absToAudioTime(segAbs);
          this.triggerAudioClip(ch, clip, when, 0, loopLen / beatsPerSec);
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

    const triggerNoteAt = (note: MidiClip['notes'][number], rawAbsStart: number, maxLimitBeat: number) => {
      const absStart = applySwingToBeat(rawAbsStart, this.swingAmount);
      if (absStart < clip.startBeat - EPS || absStart >= clipEnd - EPS) return;
      if (absStart >= songFrom - EPS && absStart < songTo - EPS) {
        // Bitwig-style Note Probability / Chance operator
        const chance = note.chance ?? 1;
        if (chance < 0.999 && Math.random() > chance) return;

        const when = beatToAudioTime(absStart);
        let maxEndBeat = Math.min(clipEnd, maxLimitBeat);
        if (this.loopEnabled && absStart < this.loopEndBeat) {
          maxEndBeat = Math.min(maxEndBeat, this.loopEndBeat);
        }
        const clampedDurBeats = Math.max(0.05, Math.min(note.durationBeats, maxEndBeat - absStart));

        // Expand note through Track MIDI FX chain (Scale -> Chord -> Arpeggiator) + Bitwig Ratchets
        const repeats = Math.max(1, Math.min(8, Math.round(note.repeats ?? 1)));
        const expanded = applyMidiFxChain(note.pitch, note.velocity, clampedDurBeats, track.devices);

        for (const ev of expanded) {
          const evWhen = when + ev.offsetBeats / beatsPerSec;
          const evDurSec = Math.max(0.03, ev.durationBeats / beatsPerSec);
          const subDurSec = evDurSec / repeats;
          for (let r = 0; r < repeats; r++) {
            const hitWhen = evWhen + r * subDurSec;
            const hitVel = r === 0 ? ev.velocity : Math.max(0.25, ev.velocity * (1 - r * 0.06));
            this.scheduleInstrumentNote(ch, ev.pitch, hitVel, hitWhen, Math.max(0.025, subDurSec * 0.92));
          }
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
    const track = this.tracksSnapshot.find((t) => t.id === trackId);
    // Apply Scale & Chord live MIDI FX (non-arp) when playing keyboard!
    const liveDevs = (track?.devices || []).filter((d) => d.type === 'scale' || d.type === 'chord');
    const expanded = applyMidiFxChain(midi, velocity, 1, liveDevs);
    for (const ev of expanded) {
      if (ch.polySynth) {
        ch.polySynth.noteOn(ev.pitch, ev.velocity);
      } else if (ch.fmSynth) {
        ch.fmSynth.noteOn(ev.pitch, ev.velocity);
      } else if (ch.simpler) {
        ch.simpler.noteOn(ev.pitch, ev.velocity);
      } else if (ch.gridSynth) {
        ch.gridSynth.noteOn(ev.pitch, ev.velocity);
      } else if (ch.wavetableSynth) {
        ch.wavetableSynth.noteOn(ev.pitch, ev.velocity);
      } else if (ch.drumRack) {
        ch.drumRack.triggerPad(ev.pitch, ev.velocity);
      }
    }
    if (track?.devices.some((d) => d.type === 'lfotool' && d.enabled && d.params.retriggerMidi)) {
      ch.fxNodes.forEach((fx) => fx.onMidiRetrigger?.());
    }
  }

  liveNoteOff(trackId: string, midi: number) {
    const ch = this.channels.get(trackId);
    if (!ch) return;
    const track = this.tracksSnapshot.find((t) => t.id === trackId);
    const liveDevs = (track?.devices || []).filter((d) => d.type === 'scale' || d.type === 'chord');
    const expanded = applyMidiFxChain(midi, 0.8, 1, liveDevs);
    for (const ev of expanded) {
      ch.polySynth?.noteOff(ev.pitch);
      ch.fmSynth?.noteOff(ev.pitch);
      ch.simpler?.noteOff(ev.pitch);
      ch.gridSynth?.noteOff(ev.pitch);
      ch.wavetableSynth?.noteOff(ev.pitch);
    }
  }

  // ==================== BITWIG UNIVERSAL DEVICE MODULATORS ENGINE ====================

  private tickDeviceModulators() {
    if (!this.ctx) return;
    const tSec = this.ctx.currentTime;
    const beat = this.getPlayheadBeat();

    const evalDeviceModulators = (
      devices: Device[],
      dispatch: (deviceId: string, param: string, bipolarOffset: number) => void
    ) => {
      for (const dev of devices) {
        if (!dev.enabled || !dev.modulators || dev.modulators.length === 0) continue;
        // Accumulate modulation offsets per parameter on this device
        const totals = new Map<string, number>();

        for (const mod of dev.modulators) {
          if (!mod.enabled) continue;
          let bipolar = 0;

          if (mod.type === 'lfo') {
            const ph = (tSec * Math.max(0.05, mod.rateHz)) % 1;
            const wf = mod.waveform || 'sine';
            if (wf === 'sine') bipolar = Math.sin(ph * Math.PI * 2);
            else if (wf === 'triangle') bipolar = 1 - 4 * Math.abs(ph - 0.5);
            else if (wf === 'saw') bipolar = ph * 2 - 1;
            else bipolar = ph < 0.5 ? 1 : -1;
          } else if (mod.type === 'random') {
            const step = Math.floor(tSec * Math.max(0.1, mod.rateHz));
            let cached = this.randomModCache.get(mod.id);
            if (!cached || cached.lastStep !== step) {
              cached = { lastStep: step, value: Math.random() * 2 - 1 };
              this.randomModCache.set(mod.id, cached);
            }
            bipolar = cached.value;
          } else if (mod.type === 'audioSidechain' && mod.sourceTrackId) {
            const [l, r] = this.getTrackMeter(mod.sourceTrackId);
            const env = Math.min(1, Math.max(l, r) * 1.45);
            bipolar = env; // 0..1 envelope -> negative depth ducks!
          } else if (mod.type === 'steps' && mod.steps && mod.steps.length > 0) {
            const stepIdx = Math.floor(beat * 4) % mod.steps.length;
            bipolar = (mod.steps[Math.max(0, stepIdx)] ?? 0.5) * 2 - 1;
          } else if (mod.type === 'macro') {
            bipolar = (mod.macroValue ?? 0.5) * 2 - 1;
          }

          const prev = totals.get(mod.targetParam) ?? 0;
          totals.set(mod.targetParam, Math.max(-1, Math.min(1, prev + bipolar * mod.amount)));
        }

        totals.forEach((offset, param) => {
          dispatch(dev.id, param, offset);
        });
      }
    };

    for (const track of this.tracksSnapshot) {
      const ch = this.channels.get(track.id);
      if (!ch) continue;

      // Apply Ableton/Bitwig Track 8-Macro Perform Rack mappings
      if (track.macroRack?.enabled && track.macroRack.mappings.length > 0) {
        for (const map of track.macroRack.mappings) {
          const val = track.macroRack.values[map.macroIndex] ?? 0.5;
          const offset = (val * 2 - 1) * map.amount;
          if (ch.instrumentDeviceId === map.deviceId) {
            ch.polySynth?.applyModulation(map.param === 'cutoff' ? 'filterCutoff' : map.param, offset);
            ch.fmSynth?.applyModulation(map.param, offset);
            ch.simpler?.applyModulation(map.param, offset);
            ch.gridSynth?.applyModulation(map.param, offset);
            ch.wavetableSynth?.applyModulation(map.param, offset);
          } else {
            const fx = ch.fxNodes.find((n) => n.deviceId === map.deviceId);
            fx?.applyModulation?.(map.param, offset);
          }
        }
      }

      evalDeviceModulators(track.devices, (deviceId, param, offset) => {
        if (ch.instrumentDeviceId === deviceId) {
          ch.polySynth?.applyModulation(param === 'cutoff' ? 'filterCutoff' : param, offset);
          ch.fmSynth?.applyModulation(param, offset);
          ch.simpler?.applyModulation(param, offset);
          ch.gridSynth?.applyModulation(param, offset);
          ch.wavetableSynth?.applyModulation(param, offset);
        } else {
          const fx = ch.fxNodes.find((n) => n.deviceId === deviceId);
          fx?.applyModulation?.(param, offset);
        }
      });
    }

    if (this.masterTrackSnapshot) {
      evalDeviceModulators(this.masterTrackSnapshot.devices, (deviceId, param, offset) => {
        const fx = this.masterFxNodes.find((n) => n.deviceId === deviceId);
        fx?.applyModulation?.(param, offset);
      });
    }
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

  private applyAutomationAtBeat(beat: number, now: number) {
    // Master Tempo Automation (60..200 BPM live curve!)
    if (
      this.masterTrackSnapshot?.tempoAutomationEnabled &&
      this.masterTrackSnapshot.tempoAutomation &&
      this.masterTrackSnapshot.tempoAutomation.length > 0
    ) {
      const norm = evaluateAutomationPoints(this.masterTrackSnapshot.tempoAutomation, beat);
      if (norm !== null) {
        this.bpm = Math.max(60, Math.min(200, Math.round((60 + norm * 140) * 10) / 10));
      }
    }

    const anySolo = this.tracksSnapshot.some((t) => t.solo);
    const returnTracks = this.tracksSnapshot.filter((t) => t.type === 'return');
    const retAId = returnTracks[0]?.id;
    const retBId = returnTracks[1]?.id;

    for (const track of this.tracksSnapshot) {
      if (!track.automationLanes || track.automationLanes.length === 0) continue;
      const ch = this.channels.get(track.id);
      if (!ch) continue;

      const parentSubmix = track.parentSubmixId
        ? this.tracksSnapshot.find((t) => t.id === track.parentSubmixId)
        : undefined;
      const audible =
        track.type === 'return'
          ? !track.muted
          : track.type === 'submix'
            ? anySolo
              ? (track.solo || this.tracksSnapshot.some((t) => t.parentSubmixId === track.id && t.solo)) &&
                !track.muted
              : !track.muted
            : anySolo
              ? track.solo || (Boolean(parentSubmix?.solo) && !track.muted)
              : !track.muted;

      for (const lane of track.automationLanes) {
        const val = evaluateLane(lane, beat);
        if (val === null) continue;

        if (lane.target === 'volume') {
          ch.trackGain.gain.setTargetAtTime(audible ? val * 1.5 : 0, now, 0.02);
        } else if (lane.target === 'pan') {
          ch.panner.pan.setTargetAtTime(val * 2 - 1, now, 0.02);
        } else if (lane.target === 'sendA' && retAId) {
          const sg = ch.sendGains.get(retAId);
          sg?.gain.setTargetAtTime(val, now, 0.02);
        } else if (lane.target === 'sendB' && retBId) {
          const sg = ch.sendGains.get(retBId);
          sg?.gain.setTargetAtTime(val, now, 0.02);
        } else if (lane.target === 'device:cutoff') {
          const bipolar = val * 2 - 1;
          if (ch.polySynth) ch.polySynth.applyModulation('filterCutoff', bipolar);
          const filterNode = ch.fxNodes.find((n) => n.type === 'filter');
          filterNode?.applyModulation?.('cutoff', bipolar);
        } else if (lane.target === 'device:mix') {
          const bipolar = val * 2 - 1;
          const fxNode = ch.fxNodes.find((n) => n.type === 'delay' || n.type === 'reverb' || n.type === 'filter');
          fxNode?.applyModulation?.('mix', bipolar);
        }
      }
    }
  }

  // ==================== TELEMETRY & METERING ====================

  getMasterSpectrum(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.masterSpectrumAnalyser) return false;
    this.masterSpectrumAnalyser.getByteFrequencyData(target);
    return true;
  }

  getMasterWaveform(target: Float32Array<ArrayBuffer>): boolean {
    if (!this.masterSpectrumAnalyser) return false;
    this.masterSpectrumAnalyser.getFloatTimeDomainData(target);
    return true;
  }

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
