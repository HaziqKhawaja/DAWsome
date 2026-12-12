import React, { useEffect, useRef, useState } from 'react';
import { Activity, Gauge, Waves } from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { ResizeHandle, useResizableNumber } from '../common/ResizeHandle';

export const MasterAnalyzer: React.FC = () => {
  const specRef = useRef<HTMLCanvasElement | null>(null);
  const scopeRef = useRef<HTMLCanvasElement | null>(null);
  const [scopeWidth, setScopeWidth, resetScopeWidth] = useResizableNumber(
    'masterAnalyzer.scopeWidth',
    360,
    180,
    720
  );
  const [meterWidth, setMeterWidth, resetMeterWidth] = useResizableNumber(
    'masterAnalyzer.meterWidth',
    196,
    150,
    320
  );
  const scopeStartRef = useRef(scopeWidth);
  const meterStartRef = useRef(meterWidth);
  const [loudness, setLoudness] = useState({
    lufs: -60,
    peakDb: -60,
    peakHoldDb: -60,
    correlation: 1,
    l: 0,
    r: 0,
  });

  useEffect(() => {
    const freqData = new Uint8Array(new ArrayBuffer(512));
    const waveData = new Float32Array(new ArrayBuffer(1024 * 4));
    let raf = 0;
    let peakHold = -60;
    let frameCount = 0;

    const draw = () => {
      frameCount++;
      // 1. Draw Real-Time FFT Spectrum Analyzer
      const spec = specRef.current;
      if (spec) {
        const dpr = window.devicePixelRatio || 1;
        const cw = Math.max(60, Math.floor(spec.clientWidth * dpr));
        const ch = Math.max(40, Math.floor(spec.clientHeight * dpr));
        if (spec.width !== cw || spec.height !== ch) {
          spec.width = cw;
          spec.height = ch;
        }
        const ctx = spec.getContext('2d');
        if (ctx) {
          const w = spec.width;
          const h = spec.height;
          ctx.clearRect(0, 0, w, h);

          ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
          ctx.lineWidth = 1;
          for (let y = 1; y <= 3; y++) {
            const py = (h / 4) * y;
            ctx.beginPath();
            ctx.moveTo(0, py);
            ctx.lineTo(w, py);
            ctx.stroke();
          }

          const hasData = audioEngine.getMasterSpectrum(freqData);
          if (hasData) {
            const grad = ctx.createLinearGradient(0, h, 0, 0);
            grad.addColorStop(0, 'rgba(34, 211, 238, 0.15)');
            grad.addColorStop(0.6, 'rgba(168, 85, 247, 0.45)');
            grad.addColorStop(1, 'rgba(244, 63, 94, 0.75)');

            ctx.beginPath();
            ctx.moveTo(0, h);
            const bars = 96;
            for (let i = 0; i < bars; i++) {
              const frac = i / (bars - 1);
              const bin = Math.min(freqData.length - 1, Math.floor(Math.pow(frac, 2.2) * (freqData.length - 1)));
              const val = freqData[bin] / 255;
              const x = frac * w;
              const y = h - val * (h - 10);
              ctx.lineTo(x, y);
            }
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            ctx.beginPath();
            for (let i = 0; i < bars; i++) {
              const frac = i / (bars - 1);
              const bin = Math.min(freqData.length - 1, Math.floor(Math.pow(frac, 2.2) * (freqData.length - 1)));
              const val = freqData[bin] / 255;
              const x = frac * w;
              const y = h - val * (h - 10);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 1.8;
            ctx.stroke();
          }
        }
      }

      // 2. Draw Real-Time Zero-Crossing Waveform Oscilloscope + compute RMS/LUFS
      const scope = scopeRef.current;
      const hasWave = audioEngine.getMasterWaveform(waveData);
      if (scope) {
        const dpr = window.devicePixelRatio || 1;
        const cw = Math.max(60, Math.floor(scope.clientWidth * dpr));
        const ch = Math.max(40, Math.floor(scope.clientHeight * dpr));
        if (scope.width !== cw || scope.height !== ch) {
          scope.width = cw;
          scope.height = ch;
        }
        const ctx = scope.getContext('2d');
        if (ctx) {
          const w = scope.width;
          const h = scope.height;
          ctx.clearRect(0, 0, w, h);

          ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.stroke();

          if (hasWave) {
            let startIdx = 0;
            for (let i = 1; i < 300; i++) {
              if (waveData[i - 1] < 0 && waveData[i] >= 0) {
                startIdx = i;
                break;
              }
            }
            ctx.beginPath();
            const samples = 512;
            for (let i = 0; i < samples; i++) {
              const x = (i / (samples - 1)) * w;
              const v = waveData[startIdx + i] || 0;
              const y = h / 2 - v * (h * 0.44);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = '#a855f7';
            ctx.lineWidth = 2;
            ctx.shadowColor = '#a855f7';
            ctx.shadowBlur = 6;
            ctx.stroke();
            ctx.shadowBlur = 0;
          }
        }
      }

      // 3. Update LUFS / RMS / Peak Hold / Stereo Balance Telemetry (~15fps for crisp UI readouts)
      if (frameCount % 4 === 0) {
        const [ml, mr] = audioEngine.getMasterMeter();
        let sumSq = 0;
        let maxAbs = 0;
        if (hasWave) {
          for (let i = 0; i < waveData.length; i++) {
            const v = waveData[i];
            sumSq += v * v;
            if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
          }
        }
        const rms = Math.sqrt(sumSq / Math.max(1, waveData.length));
        const lufs = rms > 0.0005 ? Math.max(-60, 20 * Math.log10(rms) - 0.7) : -60;
        const peakDb = maxAbs > 0.0005 ? Math.max(-60, 20 * Math.log10(maxAbs)) : -60;
        if (peakDb > peakHold) peakHold = peakDb;
        else peakHold = Math.max(peakDb, peakHold - 0.15);

        const balanceDiff = Math.abs(ml - mr);
        const corr = ml + mr < 0.01 ? 1 : Math.max(-1, Math.min(1, 1 - balanceDiff * 1.4));
        setLoudness({ lufs, peakDb, peakHoldDb: peakHold, correlation: corr, l: ml, r: mr });
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex-1 flex gap-1.5 p-3 bg-[#090d16] overflow-hidden min-h-0">
      {/* FFT Spectrum Card */}
      <div className="flex-1 rounded-lg border border-cyan-500/35 bg-[#0d1322] p-2.5 flex flex-col gap-1.5 min-w-[160px] min-h-0">
        <div className="flex items-center justify-between text-[10px] shrink-0">
          <span className="font-bold text-cyan-300 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" /> Master FFT Spectrum (20 Hz — 20 kHz)
          </span>
          <div className="flex gap-4 font-mono text-[9px] text-slate-500">
            <span>60Hz</span>
            <span>250Hz</span>
            <span>1kHz</span>
            <span>4kHz</span>
            <span>16kHz</span>
          </div>
        </div>
        <canvas
          ref={specRef}
          width={640}
          height={180}
          className="w-full flex-1 min-h-0 rounded bg-[#070a12] border border-slate-800/80"
        />
      </div>

      <ResizeHandle
        direction="horizontal"
        accent="violet"
        title="Drag to resize FFT Spectrum vs Oscilloscope (double-click to reset)"
        onDragStart={() => {
          scopeStartRef.current = scopeWidth;
        }}
        onDragDelta={(dx) => {
          setScopeWidth(Math.max(180, Math.min(720, scopeStartRef.current - dx)));
        }}
        onDoubleClick={resetScopeWidth}
      />

      {/* Oscilloscope Card */}
      <div
        style={{ width: scopeWidth }}
        className="shrink-0 rounded-lg border border-violet-500/35 bg-[#0d1322] p-2.5 flex flex-col gap-1.5 min-w-0 min-h-0"
      >
        <div className="flex items-center justify-between text-[10px] shrink-0">
          <span className="font-bold text-violet-300 flex items-center gap-1.5">
            <Waves className="w-3.5 h-3.5" /> Oscilloscope
          </span>
          <span className="font-mono text-[9px] text-slate-500">Zero-Cross Lock</span>
        </div>
        <canvas
          ref={scopeRef}
          width={400}
          height={180}
          className="w-full flex-1 min-h-0 rounded bg-[#070a12] border border-slate-800/80"
        />
      </div>

      <ResizeHandle
        direction="horizontal"
        accent="emerald"
        title="Drag to resize Loudness & Phase Meter width (double-click to reset)"
        onDragStart={() => {
          meterStartRef.current = meterWidth;
        }}
        onDragDelta={(dx) => {
          setMeterWidth(Math.max(150, Math.min(320, meterStartRef.current - dx)));
        }}
        onDoubleClick={resetMeterWidth}
      />

      {/* Pro LUFS / True Peak / Stereo Phase Correlation Meter */}
      <div
        style={{ width: meterWidth }}
        className="shrink-0 rounded-lg border border-emerald-500/35 bg-[#0d1322] p-2.5 flex flex-col justify-between gap-2 overflow-y-auto"
      >
        <div className="text-[10px] font-bold text-emerald-300 flex items-center gap-1.5">
          <Gauge className="w-3.5 h-3.5" /> Loudness & Phase
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div className="p-1.5 rounded bg-slate-950 border border-slate-800">
            <div className="text-[8px] uppercase text-slate-500">Short LUFS</div>
            <div className="font-mono text-sm font-bold text-cyan-300">
              {loudness.lufs <= -59 ? '-∞' : loudness.lufs.toFixed(1)}
            </div>
          </div>
          <div className="p-1.5 rounded bg-slate-950 border border-slate-800">
            <div className="text-[8px] uppercase text-slate-500">Peak Hold</div>
            <div
              className={`font-mono text-sm font-bold ${
                loudness.peakHoldDb > -1 ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {loudness.peakHoldDb <= -59 ? '-∞' : `${loudness.peakHoldDb.toFixed(1)}`}
            </div>
          </div>
        </div>

        {/* Stereo Phase Correlation Bar (-1 .. 0 .. +1) */}
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-[8px] font-mono text-slate-400">
            <span>-1 (Out)</span>
            <span className="text-emerald-300 font-bold">Phase +{loudness.correlation.toFixed(2)}</span>
            <span>+1 (Mono)</span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-950 border border-slate-800 relative overflow-hidden">
            <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-slate-600" />
            <div
              className="absolute top-0 bottom-0 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]"
              style={{ left: `calc(${((loudness.correlation + 1) / 2) * 100}% - 5px)` }}
            />
          </div>
        </div>

        {/* Stereo L/R RMS Bar */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 text-[8px] font-mono text-slate-400">
            <span>L</span>
            <div className="flex-1 h-2 bg-slate-950 rounded overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-rose-500"
                style={{ width: `${Math.min(100, loudness.l * 100)}%` }}
              />
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[8px] font-mono text-slate-400">
            <span>R</span>
            <div className="flex-1 h-2 bg-slate-950 rounded overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-rose-500"
                style={{ width: `${Math.min(100, loudness.r * 100)}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
