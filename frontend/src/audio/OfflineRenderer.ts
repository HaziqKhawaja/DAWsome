import { processAudioWithVst } from '../api/backendClient';
import {
  AudioClip,
  Clip,
  DrumRackDevice,
  FMSynthDevice,
  GridSynthDevice,
  MasterTrack,
  MidiClip,
  PolySynthDevice,
  SimplerDevice,
  Track,
  VST3Device,
  WavetableDevice,
} from '../types/daw';
import { encodeAudioBufferToWav } from '../utils/audioUtils';
import { applySwingToBeat, evaluateLane } from '../utils/automationUtils';
import { applyMidiFxChain, isInstrumentType, isMidiFxType } from '../utils/midiFxUtils';
import { audioAssets } from './AudioAssetRegistry';
import { DrumRack } from './DrumRack';
import { createEffectDeviceNode } from './EffectsChain';
import { FMSynth } from './FMSynth';
import { GridSynth } from './GridSynth';
import { PolySynth } from './PolySynth';
import { SimplerInstrument } from './SimplerInstrument';
import { WavetableSynth } from './WavetableSynth';

async function createOfflineCtx(durationSec: number, sampleRate = 44100): Promise<{
  ctx: OfflineAudioContext;
  workletsReady: boolean;
}> {
  const frames = Math.max(sampleRate, Math.ceil(durationSec * sampleRate));
  const ctx = new OfflineAudioContext(2, frames, sampleRate);
  let workletsReady = false;
  try {
    if (ctx.audioWorklet) {
      await Promise.all([
        ctx.audioWorklet.addModule('/worklets/lfo-tool-processor.js'),
        ctx.audioWorklet.addModule('/worklets/gross-beat-processor.js'),
      ]);
      workletsReady = true;
    }
  } catch (err) {
    console.warn('Offline AudioWorklets failed to load, continuing with built-in FX:', err);
  }
  return { ctx, workletsReady };
}

function scheduleTrackIntoOffline(
  ctx: OfflineAudioContext,
  track: Track,
  clips: Clip[],
  startBeat: number,
  endBeat: number,
  bpm: number,
  workletsReady: boolean,
  destination: AudioNode,
  includeFx = true,
  swingAmount = 0,
  returnInputs?: Map<string, AudioNode>,
  returnTrackIds?: string[]
) {
  const beatsPerSec = bpm / 60;
  const inputGain = ctx.createGain();
  const trackGain = ctx.createGain();
  trackGain.gain.value = includeFx ? track.volume : 1.0;
  const panner = ctx.createStereoPanner();
  panner.pan.value = includeFx ? track.pan : 0;

  // Instrument
  let polySynth: PolySynth | undefined;
  let drumRack: DrumRack | undefined;
  let fmSynth: FMSynth | undefined;
  let simpler: SimplerInstrument | undefined;
  let gridSynth: GridSynth | undefined;
  let wavetableSynth: WavetableSynth | undefined;

  if (!track.frozen) {
    const inst = track.devices.find((d) => isInstrumentType(d.type));
    if (inst?.type === 'polysynth') {
      polySynth = new PolySynth(ctx, (inst as PolySynthDevice).params);
      polySynth.output.connect(inputGain);
    } else if (inst?.type === 'drumrack') {
      drumRack = new DrumRack(ctx, (inst as DrumRackDevice).params);
      drumRack.output.connect(inputGain);
    } else if (inst?.type === 'fmsynth') {
      fmSynth = new FMSynth(ctx, (inst as FMSynthDevice).params);
      fmSynth.output.connect(inputGain);
    } else if (inst?.type === 'simpler') {
      simpler = new SimplerInstrument(ctx, (inst as SimplerDevice).params);
      simpler.output.connect(inputGain);
    } else if (inst?.type === 'gridsynth') {
      gridSynth = new GridSynth(ctx, (inst as GridSynthDevice).params);
      gridSynth.output.connect(inputGain);
    } else if (inst?.type === 'wavetable') {
      wavetableSynth = new WavetableSynth(ctx, (inst as WavetableDevice).params);
      wavetableSynth.output.connect(inputGain);
    }
  }

  // FX Chain
  let tail: AudioNode = inputGain;
  if (includeFx && !track.frozen) {
    const fxDevs = track.devices.filter(
      (d) => !isInstrumentType(d.type) && !isMidiFxType(d.type) && d.type !== 'vst3'
    );
    for (const dev of fxDevs) {
      const node = createEffectDeviceNode(ctx, dev, bpm, workletsReady);
      node.onTransport?.(true, startBeat, true);
      tail.connect(node.input);
      tail = node.output;
    }
  }

  tail.connect(trackGain);
  trackGain.connect(panner);
  panner.connect(destination);

  // Wire Sends to Return Bus inputs (offline mixdown!)
  const sendGainNodes = new Map<string, GainNode>();
  if (includeFx && returnInputs && returnTrackIds) {
    for (const retId of returnTrackIds) {
      const retIn = returnInputs.get(retId);
      if (!retIn) continue;
      const lvl = Math.max(0, Math.min(1, track.sends?.[retId] ?? 0));
      const hasAutoSend =
        (retId === returnTrackIds[0] && track.automationLanes?.some((l) => l.target === 'sendA' && l.enabled && l.points.length > 0)) ||
        (retId === returnTrackIds[1] && track.automationLanes?.some((l) => l.target === 'sendB' && l.enabled && l.points.length > 0));
      if (lvl > 0.001 || hasAutoSend) {
        const sg = ctx.createGain();
        sg.gain.value = lvl;
        panner.connect(sg);
        sg.connect(retIn);
        sendGainNodes.set(retId, sg);
      }
    }
  }

  // Schedule offline track automation curves (sampled every 1/4 beat)
  if (includeFx && track.automationLanes && track.automationLanes.length > 0) {
    const stepBeats = 0.25;
    for (const lane of track.automationLanes) {
      if (!lane.enabled || lane.points.length === 0) continue;
      for (let b = startBeat; b <= endBeat; b += stepBeats) {
        const v = evaluateLane(lane, b);
        if (v === null) continue;
        const t = (b - startBeat) / beatsPerSec;
        if (lane.target === 'volume') {
          trackGain.gain.linearRampToValueAtTime(v * 1.5, t);
        } else if (lane.target === 'pan') {
          panner.pan.linearRampToValueAtTime(v * 2 - 1, t);
        } else if (lane.target === 'sendA' && returnTrackIds?.[0]) {
          sendGainNodes.get(returnTrackIds[0])?.gain.linearRampToValueAtTime(v, t);
        } else if (lane.target === 'sendB' && returnTrackIds?.[1]) {
          sendGainNodes.get(returnTrackIds[1])?.gain.linearRampToValueAtTime(v, t);
        }
      }
    }
  }

  // Schedule clips
  for (const clip of clips) {
    if (clip.muted) continue;
    const clipEnd = clip.startBeat + clip.durationBeats;
    if (clipEnd <= startBeat || clip.startBeat >= endBeat) continue;

    if (clip.type === 'midi' && !track.frozen) {
      const mc = clip as MidiClip;
      const slip = mc.contentOffsetBeats || 0;
      const scheduleNote = (note: MidiClip['notes'][number], rawAbsStart: number, limitEnd: number) => {
        const absStart = applySwingToBeat(rawAbsStart, swingAmount);
        if (absStart < Math.max(startBeat, mc.startBeat) || absStart >= Math.min(clipEnd, endBeat)) return;
        const chance = note.chance ?? 1;
        if (chance < 0.999 && Math.random() > chance) return;
        const when = (absStart - startBeat) / beatsPerSec;
        const durBeats = Math.max(0.05, Math.min(note.durationBeats, Math.min(clipEnd, limitEnd) - absStart));
        const repeats = Math.max(1, Math.min(8, Math.round(note.repeats ?? 1)));
        const expanded = applyMidiFxChain(note.pitch, note.velocity, durBeats, track.devices);
        for (const ev of expanded) {
          const evWhen = when + ev.offsetBeats / beatsPerSec;
          const evDurSec = Math.max(0.03, ev.durationBeats / beatsPerSec);
          const subDurSec = evDurSec / repeats;
          for (let r = 0; r < repeats; r++) {
            const hitWhen = evWhen + r * subDurSec;
            const hitVel = r === 0 ? ev.velocity : Math.max(0.25, ev.velocity * (1 - r * 0.06));
            if (polySynth) {
              polySynth.scheduleNote(ev.pitch, hitVel, hitWhen, Math.max(0.025, subDurSec * 0.92));
            } else if (fmSynth) {
              fmSynth.scheduleNote(ev.pitch, hitVel, hitWhen, Math.max(0.025, subDurSec * 0.92));
            } else if (simpler) {
              simpler.scheduleNote(ev.pitch, hitVel, hitWhen, Math.max(0.025, subDurSec * 0.92));
            } else if (gridSynth) {
              gridSynth.scheduleNote(ev.pitch, hitVel, hitWhen, Math.max(0.025, subDurSec * 0.92));
            } else if (wavetableSynth) {
              wavetableSynth.scheduleNote(ev.pitch, hitVel, hitWhen, Math.max(0.025, subDurSec * 0.92));
            } else if (drumRack) {
              drumRack.triggerPad(ev.pitch, hitVel, hitWhen);
            }
          }
        }
      };

      if (mc.loop) {
        const loopLen = Math.max(0.25, mc.loopLengthBeats || mc.durationBeats);
        const totalCycles = Math.ceil(mc.durationBeats / loopLen);
        for (let k = 0; k < totalCycles; k++) {
          const cycleStart = mc.startBeat + k * loopLen;
          for (const note of mc.notes) {
            const rel = (((note.startBeat + slip) % loopLen) + loopLen) % loopLen;
            scheduleNote(note, cycleStart + rel, cycleStart + loopLen);
          }
        }
      } else {
        for (const note of mc.notes) {
          scheduleNote(note, mc.startBeat + note.startBeat + slip, clipEnd);
        }
      }
    } else if (clip.type === 'audio') {
      const ac = clip as AudioClip;
      const rawBuf = audioAssets.get(ac.audioAssetId);
      if (!rawBuf) continue;

      let playBuf = rawBuf;
      if (ac.reversed) {
        const rev = ctx.createBuffer(rawBuf.numberOfChannels, rawBuf.length, rawBuf.sampleRate);
        for (let c = 0; c < rawBuf.numberOfChannels; c++) {
          const s = rawBuf.getChannelData(c);
          const d = rev.getChannelData(c);
          for (let i = 0; i < s.length; i++) d[i] = s[s.length - 1 - i];
        }
        playBuf = rev;
      }

      const rate = Math.max(
        0.25,
        Math.min(4.0, (ac.playbackRate || 1) * Math.pow(2, (ac.pitchSemitones || 0) / 12))
      );

      const scheduleAudioSegment = (segStartBeat: number, segEndBeat: number, isFirst: boolean, isLast: boolean) => {
        const visibleStart = Math.max(startBeat, segStartBeat);
        const visibleEnd = Math.min(endBeat, segEndBeat);
        const skipSec = (visibleStart - segStartBeat) / beatsPerSec;
        const playSec = (visibleEnd - visibleStart) / beatsPerSec;
        if (playSec <= 0.005) return;

        const when = (visibleStart - startBeat) / beatsPerSec;
        const src = ctx.createBufferSource();
        src.buffer = playBuf;
        src.playbackRate.setValueAtTime(rate, when);

        const g = ctx.createGain();
        const baseGain = ac.gain ?? 1;
        const fadeInSec = isFirst ? (ac.fadeInBeats || 0) / beatsPerSec : 0;
        const fadeOutSec = isLast ? (ac.fadeOutBeats || 0) / beatsPerSec : 0;

        if (fadeInSec > 0.005 && skipSec < fadeInSec) {
          g.gain.setValueAtTime(Math.max(0.0001, baseGain * (skipSec / fadeInSec)), when);
          g.gain.linearRampToValueAtTime(baseGain, when + (fadeInSec - skipSec));
        } else {
          g.gain.setValueAtTime(baseGain, when);
        }
        if (fadeOutSec > 0.005 && playSec > fadeOutSec) {
          g.gain.setValueAtTime(baseGain, when + playSec - fadeOutSec);
          g.gain.linearRampToValueAtTime(0.0001, when + playSec);
        }

        src.connect(g);
        g.connect(inputGain);

        let baseOff = ac.offsetSec || 0;
        if (ac.loop && playBuf.duration > 0) {
          baseOff = ((baseOff % playBuf.duration) + playBuf.duration) % playBuf.duration;
        }
        const bufOffset = Math.max(0, baseOff + skipSec * rate);
        if (bufOffset < playBuf.duration) {
          src.start(when, bufOffset, Math.min(playSec * rate, playBuf.duration - bufOffset));
        }
      };

      if (ac.loop) {
        const loopLen = Math.max(0.25, ac.loopLengthBeats || ac.durationBeats);
        const totalCycles = Math.ceil(ac.durationBeats / loopLen);
        for (let k = 0; k < totalCycles; k++) {
          const segStart = ac.startBeat + k * loopLen;
          const segEnd = Math.min(clipEnd, segStart + loopLen);
          scheduleAudioSegment(segStart, segEnd, k === 0, k === totalCycles - 1);
        }
      } else {
        scheduleAudioSegment(ac.startBeat, clipEnd, true, true);
      }
    }
  }
}

async function applyTrackVstChainBackend(
  buffer: AudioBuffer,
  track: Track,
  decodeCtx: BaseAudioContext
): Promise<AudioBuffer> {
  const vstDevs = track.devices.filter(
    (d): d is VST3Device => d.type === 'vst3' && d.enabled && Boolean(d.params.pluginPath)
  );
  if (vstDevs.length === 0) return buffer;

  let current = buffer;
  for (const vst of vstDevs) {
    const wavArr = encodeAudioBufferToWav(current);
    const wavBlob = new Blob([wavArr], { type: 'audio/wav' });
    const paramMap: Record<string, string | number | boolean> = {};
    vst.params.parameters.forEach((p) => {
      paramMap[p.name] = p.rawValue !== undefined ? p.rawValue : p.value;
    });
    const processedArr = await processAudioWithVst(
      wavBlob,
      vst.params.pluginPath,
      paramMap,
      vst.params.mix
    );
    current = await decodeCtx.decodeAudioData(processedArr.slice(0));
  }
  return current;
}

/**
 * Render a specific clip (with full track instrument + FX + optional VST3/AU chain)
 * Used for Render/Bounce Clip, Freeze, and Audio-to-MIDI / Stem prep on MIDI clips.
 */
export async function renderClipOffline(
  track: Track,
  clip: Clip,
  bpm: number,
  options: { includeFx?: boolean; tailSec?: number; decodeCtx?: BaseAudioContext } = {}
): Promise<AudioBuffer> {
  const includeFx = options.includeFx ?? true;
  const tailSec = options.tailSec ?? (includeFx ? 0.5 : 0.05);
  const beatsPerSec = bpm / 60;
  const durSec = clip.durationBeats / beatsPerSec + tailSec;

  const { ctx, workletsReady } = await createOfflineCtx(durSec, 44100);
  scheduleTrackIntoOffline(
    ctx,
    track,
    [clip],
    clip.startBeat,
    clip.startBeat + clip.durationBeats,
    bpm,
    workletsReady,
    ctx.destination,
    includeFx
  );
  let rendered = await ctx.startRendering();
  if (includeFx && options.decodeCtx) {
    try {
      rendered = await applyTrackVstChainBackend(rendered, track, options.decodeCtx);
    } catch (err) {
      console.warn('Backend VST render skipped:', err);
    }
  }
  return rendered;
}

/**
 * Render an entire track's clips over [startBeat, endBeat] (for Freeze & Flatten / Consolidate)
 */
export async function renderTrackRangeOffline(
  track: Track,
  startBeat: number,
  endBeat: number,
  bpm: number,
  options: { includeFx?: boolean; tailSec?: number; decodeCtx?: BaseAudioContext } = {}
): Promise<AudioBuffer> {
  const includeFx = options.includeFx ?? true;
  const tailSec = options.tailSec ?? (includeFx ? 0.75 : 0.05);
  const beatsPerSec = bpm / 60;
  const durSec = Math.max(0.2, (endBeat - startBeat) / beatsPerSec + tailSec);

  const { ctx, workletsReady } = await createOfflineCtx(durSec, 44100);
  scheduleTrackIntoOffline(
    ctx,
    track,
    track.clips,
    startBeat,
    endBeat,
    bpm,
    workletsReady,
    ctx.destination,
    includeFx
  );
  let rendered = await ctx.startRendering();
  if (includeFx && options.decodeCtx) {
    try {
      rendered = await applyTrackVstChainBackend(rendered, track, options.decodeCtx);
    } catch (err) {
      console.warn('Backend VST render skipped:', err);
    }
  }
  return rendered;
}

/**
 * Render the entire arrangement mixdown to a stereo AudioBuffer
 */
export async function renderFullMixdownOffline(
  tracks: Track[],
  startBeat: number,
  endBeat: number,
  bpm: number,
  masterTrack: MasterTrack,
  swingAmount = 0
): Promise<AudioBuffer> {
  const beatsPerSec = bpm / 60;
  const durSec = Math.max(0.5, (endBeat - startBeat) / beatsPerSec + 1.0);
  const { ctx, workletsReady } = await createOfflineCtx(durSec, 44100);

  const masterBusInput = ctx.createGain();
  const masterGain = ctx.createGain();
  masterGain.gain.value = masterTrack.muted ? 0 : masterTrack.volume;
  const masterPan = ctx.createStereoPanner();
  masterPan.pan.value = masterTrack.pan;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.2;
  limiter.ratio.value = 16;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  let tail: AudioNode = masterBusInput;
  for (const dev of masterTrack.devices) {
    if (dev.type === 'polysynth' || dev.type === 'drumrack' || dev.type === 'vst3') continue;
    const node = createEffectDeviceNode(ctx, dev, bpm, workletsReady);
    node.onTransport?.(true, startBeat, true);
    tail.connect(node.input);
    tail = node.output;
  }

  tail.connect(masterGain);
  masterGain.connect(masterPan);
  masterPan.connect(limiter);
  limiter.connect(ctx.destination);

  const anySolo = tracks.some((t) => t.solo);

  // Build Return Bus nodes first so tracks & submixes can send into them
  const returnInputs = new Map<string, AudioNode>();
  const returnTracks = tracks.filter((t) => t.type === 'return');
  const returnTrackIds = returnTracks.map((t) => t.id);
  const anyReturnSolo = returnTracks.some((t) => t.solo);

  for (const ret of returnTracks) {
    const retAudible = anyReturnSolo ? ret.solo && !ret.muted : !ret.muted;
    const retIn = ctx.createGain();
    let retTail: AudioNode = retIn;
    for (const dev of ret.devices) {
      if (dev.type === 'polysynth' || dev.type === 'drumrack' || dev.type === 'vst3') continue;
      const node = createEffectDeviceNode(ctx, dev, bpm, workletsReady);
      node.onTransport?.(true, startBeat, true);
      retTail.connect(node.input);
      retTail = node.output;
    }
    const retGain = ctx.createGain();
    retGain.gain.value = retAudible ? ret.volume : 0;
    const retPan = ctx.createStereoPanner();
    retPan.pan.value = ret.pan;
    retTail.connect(retGain);
    retGain.connect(retPan);
    retPan.connect(masterBusInput);
    returnInputs.set(ret.id, retIn);
  }

  // Build Submix bus nodes next so child tracks can sum into them
  const submixInputs = new Map<string, AudioNode>();
  for (const track of tracks) {
    if (track.type !== 'submix') continue;
    const hasSoloChild = tracks.some((t) => t.parentSubmixId === track.id && t.solo);
    const subAudible = anySolo ? (track.solo || hasSoloChild) && !track.muted : !track.muted;

    const subIn = ctx.createGain();
    let subTail: AudioNode = subIn;
    for (const dev of track.devices) {
      if (dev.type === 'polysynth' || dev.type === 'drumrack' || dev.type === 'vst3') continue;
      const node = createEffectDeviceNode(ctx, dev, bpm, workletsReady);
      node.onTransport?.(true, startBeat, true);
      subTail.connect(node.input);
      subTail = node.output;
    }
    const subGain = ctx.createGain();
    subGain.gain.value = subAudible ? track.volume : 0;
    const subPan = ctx.createStereoPanner();
    subPan.pan.value = track.pan;

    subTail.connect(subGain);
    subGain.connect(subPan);
    subPan.connect(masterBusInput);
    for (const retId of returnTrackIds) {
      const lvl = Math.max(0, Math.min(1, track.sends?.[retId] ?? 0));
      if (lvl > 0.001 && returnInputs.has(retId)) {
        const sg = ctx.createGain();
        sg.gain.value = lvl;
        subPan.connect(sg);
        sg.connect(returnInputs.get(retId)!);
      }
    }
    submixInputs.set(track.id, subIn);
  }

  for (const track of tracks) {
    if (track.type === 'submix' || track.type === 'return') continue;
    const parentSubmix = track.parentSubmixId
      ? tracks.find((t) => t.id === track.parentSubmixId)
      : undefined;
    const parentSoloed = Boolean(parentSubmix?.solo);
    const audible = anySolo ? (track.solo || (parentSoloed && !track.muted)) : !track.muted;
    if (!audible) continue;

    const dest =
      track.parentSubmixId && submixInputs.has(track.parentSubmixId)
        ? submixInputs.get(track.parentSubmixId)!
        : masterBusInput;

    scheduleTrackIntoOffline(
      ctx,
      track,
      track.clips,
      startBeat,
      endBeat,
      bpm,
      workletsReady,
      dest,
      true,
      swingAmount,
      returnInputs,
      returnTrackIds
    );
  }

  return await ctx.startRendering();
}
