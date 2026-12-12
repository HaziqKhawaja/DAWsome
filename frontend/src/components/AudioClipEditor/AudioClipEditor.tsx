import React, { useEffect, useRef } from 'react';
import {
  Drum,
  GitFork,
  Layers,
  Music2,
  Music4,
  RefreshCcw,
  Snowflake,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useDawStore } from '../../state/useDawStore';
import { AudioClip, Track } from '../../types/daw';
import { Knob } from '../common/Knob';

export const AudioClipEditor: React.FC<{ track: Track; clip: AudioClip }> = ({ track, clip }) => {
  const {
    assets,
    updateClip,
    reverseAudioClip,
    separateClipStems,
    convertClipAudioToMidi,
    bounceClipToNewTrack,
    consolidateClip,
    freezeTrack,
    flattenTrack,
    backendHealth,
  } = useDawStore();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const asset = assets[clip.audioAssetId];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !asset) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.clientWidth || 500;
    const h = canvas.clientHeight || 110;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#080c15';
    ctx.fillRect(0, 0, w, h);

    // Center line
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const peaks = clip.reversed ? [...asset.peaks].reverse() : asset.peaks;
    const mid = h / 2;
    const gainScale = Math.min(1.5, clip.gain || 1);

    ctx.fillStyle = `${clip.color}cc`;
    ctx.shadowColor = clip.color;
    ctx.shadowBlur = 6;
    const barW = Math.max(1, w / peaks.length);
    for (let i = 0; i < peaks.length; i++) {
      const amp = Math.min(1, peaks[i] * gainScale) * (h * 0.44);
      const x = (i / peaks.length) * w;
      ctx.fillRect(x, mid - amp, Math.max(1, barW - 0.5), Math.max(1.5, amp * 2));
    }
    ctx.shadowBlur = 0;
  }, [asset, clip.color, clip.gain, clip.reversed]);

  return (
    <div className="flex-1 flex gap-3 p-3 bg-[#090d16] overflow-x-auto overflow-y-hidden">
      {/* Left: Waveform & Clip DSP Parameters */}
      <div className="flex flex-col gap-2 min-w-[360px] flex-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: clip.color }} />
            <span className="text-xs font-semibold text-slate-100">{clip.name}</span>
            {asset && (
              <span className="text-[10px] font-mono text-slate-400">
                {asset.durationSec.toFixed(2)}s • {asset.sampleRate}Hz
              </span>
            )}
          </div>
          <button
            onClick={() => reverseAudioClip(track.id, clip.id)}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
              clip.reversed
                ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-violet-400/50'
            }`}
          >
            <RefreshCcw className="w-3 h-3" /> Reverse
          </button>
        </div>

        <canvas
          ref={canvasRef}
          className="w-full h-[96px] rounded-md border border-slate-800 block"
        />

        <div className="flex items-center gap-4 pt-0.5">
          <Knob
            label="Clip Gain"
            value={clip.gain}
            min={0}
            max={2}
            defaultValue={1}
            color="#22d3ee"
            size={34}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(gain) => updateClip(track.id, clip.id, { gain })}
          />
          <Knob
            label="Transpose"
            value={clip.pitchSemitones}
            min={-12}
            max={12}
            defaultValue={0}
            unit="st"
            color="#a855f7"
            size={34}
            onChange={(pitchSemitones) =>
              updateClip(track.id, clip.id, { pitchSemitones: Math.round(pitchSemitones) })
            }
          />
          <Knob
            label="Warp Rate"
            value={clip.playbackRate}
            min={0.5}
            max={2.0}
            defaultValue={1}
            unit="x"
            color="#10b981"
            size={34}
            onChange={(playbackRate) => updateClip(track.id, clip.id, { playbackRate })}
          />
          <Knob
            label="Fade In"
            value={clip.fadeInBeats}
            min={0}
            max={2}
            defaultValue={0}
            unit="b"
            color="#f59e0b"
            size={34}
            onChange={(fadeInBeats) => updateClip(track.id, clip.id, { fadeInBeats })}
          />
          <Knob
            label="Fade Out"
            value={clip.fadeOutBeats}
            min={0}
            max={2}
            defaultValue={0}
            unit="b"
            color="#f59e0b"
            size={34}
            onChange={(fadeOutBeats) => updateClip(track.id, clip.id, { fadeOutBeats })}
          />
        </div>
      </div>

      {/* Right: AI Stem Separator, Audio-to-MIDI, and Render Clips Cards */}
      <div className="flex gap-2.5 shrink-0">
        {/* Stem Separator Card */}
        <div className="w-[186px] bg-[#111726] border border-pink-500/35 rounded-lg p-2.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-pink-300 text-xs font-bold">
              <GitFork className="w-3.5 h-3.5" /> Stem Separator
            </div>
            <p className="text-[10px] text-slate-400 mt-1 leading-snug">
              Splits this clip into 4 aligned tracks: Vocals, Drums, Bass & Other.
            </p>
          </div>
          <div className="flex flex-col gap-1.5 mt-2">
            <button
              onClick={() => separateClipStems(track.id, clip.id, 'auto')}
              disabled={!backendHealth}
              className="w-full py-1.5 px-2 rounded bg-gradient-to-r from-pink-500 to-violet-500 text-white text-[11px] font-semibold hover:brightness-110 disabled:opacity-40 shadow-[0_0_12px_rgba(236,72,153,0.3)]"
            >
              4-Stem AI (HTDemucs)
            </button>
            <button
              onClick={() => separateClipStems(track.id, clip.id, 'dsp')}
              disabled={!backendHealth}
              className="w-full py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-medium disabled:opacity-40"
            >
              Instant DSP 4-Stem
            </button>
          </div>
        </div>

        {/* Audio-to-MIDI Card */}
        <div className="w-[186px] bg-[#111726] border border-cyan-500/35 rounded-lg p-2.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-cyan-300 text-xs font-bold">
              <Wand2 className="w-3.5 h-3.5" /> Audio to MIDI
            </div>
            <p className="text-[10px] text-slate-400 mt-1 leading-snug">
              Transcribe audio directly to a new playable MIDI track.
            </p>
          </div>
          <div className="flex flex-col gap-1 mt-2">
            <button
              onClick={() => convertClipAudioToMidi(track.id, clip.id, 'melody')}
              disabled={!backendHealth}
              className="flex items-center gap-1.5 py-1 px-2 rounded bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25 text-[10px] font-semibold disabled:opacity-40"
            >
              <Music2 className="w-3 h-3" /> Melody → PolySynth
            </button>
            <button
              onClick={() => convertClipAudioToMidi(track.id, clip.id, 'harmony')}
              disabled={!backendHealth}
              className="flex items-center gap-1.5 py-1 px-2 rounded bg-violet-500/15 border border-violet-400/40 text-violet-200 hover:bg-violet-500/25 text-[10px] font-semibold disabled:opacity-40"
            >
              <Music4 className="w-3 h-3" /> Harmony → Chords
            </button>
            <button
              onClick={() => convertClipAudioToMidi(track.id, clip.id, 'drums')}
              disabled={!backendHealth}
              className="flex items-center gap-1.5 py-1 px-2 rounded bg-rose-500/15 border border-rose-400/40 text-rose-200 hover:bg-rose-500/25 text-[10px] font-semibold disabled:opacity-40"
            >
              <Drum className="w-3 h-3" /> Drums → Drum Rack
            </button>
          </div>
        </div>

        {/* Render Clips Card */}
        <div className="w-[186px] bg-[#111726] border border-emerald-500/35 rounded-lg p-2.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-emerald-300 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" /> Render Clips
            </div>
            <p className="text-[10px] text-slate-400 mt-1 leading-snug">
              Bake LFO Tool, Gross Beat, FX & VSTs directly into crisp audio.
            </p>
          </div>
          <div className="flex flex-col gap-1 mt-2">
            <button
              onClick={() => bounceClipToNewTrack(track.id, clip.id)}
              className="flex items-center gap-1.5 py-1 px-2 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25 text-[10px] font-semibold"
            >
              <Layers className="w-3 h-3" /> Bounce Clip w/ FX
            </button>
            <button
              onClick={() => consolidateClip(track.id, clip.id)}
              className="flex items-center gap-1.5 py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-medium"
            >
              Consolidate (Cmd+J)
            </button>
            <div className="grid grid-cols-2 gap-1">
              <button
                onClick={() => freezeTrack(track.id)}
                className="flex items-center justify-center gap-1 py-1 rounded bg-sky-500/15 border border-sky-400/40 text-sky-200 hover:bg-sky-500/25 text-[10px] font-semibold"
              >
                <Snowflake className="w-3 h-3" /> Freeze
              </button>
              <button
                onClick={() => flattenTrack(track.id)}
                className="py-1 rounded bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 text-[10px] font-semibold"
              >
                Flatten
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
