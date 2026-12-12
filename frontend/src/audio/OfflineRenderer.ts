import { processAudioWithVst } from '../api/backendClient';
import {
  AudioClip,
  Clip,
  DrumRackDevice,
  MasterTrack,
  MidiClip,
  PolySynthDevice,
  Track,
  VST3Device,
} from '../types/daw';
import { encodeAudioBufferToWav } from '../utils/audioUtils';
import { audioAssets } from './AudioAssetRegistry';
import { DrumRack } from './DrumRack';
import { createEffectDeviceNode } from './EffectsChain';
import { PolySynth } from './PolySynth';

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
  includeFx = true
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

  if (!track.frozen) {
    const inst = track.devices.find((d) => d.type === 'polysynth' || d.type === 'drumrack');
    if (inst?.type === 'polysynth') {
      polySynth = new PolySynth(ctx, (inst as PolySynthDevice).params);
      polySynth.output.connect(inputGain);
    } else if (inst?.type === 'drumrack') {
      drumRack = new DrumRack(ctx, (inst as DrumRackDevice).params);
      drumRack.output.connect(inputGain);
    }
  }

  // FX Chain
  let tail: AudioNode = inputGain;
  if (includeFx && !track.frozen) {
    const fxDevs = track.devices.filter(
      (d) => d.type !== 'polysynth' && d.type !== 'drumrack' && d.type !== 'vst3'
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

  // Schedule clips
  for (const clip of clips) {
    if (clip.muted) continue;
    const clipEnd = clip.startBeat + clip.durationBeats;
    if (clipEnd <= startBeat || clip.startBeat >= endBeat) continue;

    if (clip.type === 'midi' && !track.frozen) {
      const mc = clip as MidiClip;
      const slip = mc.contentOffsetBeats || 0;
      const scheduleNote = (note: MidiClip['notes'][number], absStart: number, limitEnd: number) => {
        if (absStart < Math.max(startBeat, mc.startBeat) || absStart >= Math.min(clipEnd, endBeat)) return;
        const when = (absStart - startBeat) / beatsPerSec;
        const durBeats = Math.max(0.05, Math.min(note.durationBeats, Math.min(clipEnd, limitEnd) - absStart));
        const durSec = Math.max(0.03, durBeats / beatsPerSec);
        if (polySynth) {
          polySynth.scheduleNote(note.pitch, note.velocity, when, durSec);
        } else if (drumRack) {
          drumRack.triggerPad(note.pitch, note.velocity, when);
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
  masterTrack: MasterTrack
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
  for (const track of tracks) {
    const audible = anySolo ? track.solo : !track.muted;
    if (!audible) continue;
    scheduleTrackIntoOffline(
      ctx,
      track,
      track.clips,
      startBeat,
      endBeat,
      bpm,
      workletsReady,
      masterBusInput,
      true
    );
  }

  return await ctx.startRendering();
}
