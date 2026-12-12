import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../../audio/AudioEngine';
import { useDawStore } from '../../state/useDawStore';
import { EQ8Band, EQ8Device } from '../../types/daw';
import { Knob } from '../common/Knob';

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_DB = -18;
const MAX_DB = 18;
const W = 310;
const H = 136;

const BAND_COLORS = [
  '#f43f5e',
  '#f97316',
  '#f59e0b',
  '#84cc16',
  '#10b981',
  '#22d3ee',
  '#3b82f6',
  '#a855f7',
];

function freqToX(freq: number): number {
  const norm = Math.log(Math.max(MIN_FREQ, Math.min(MAX_FREQ, freq)) / MIN_FREQ) / Math.log(MAX_FREQ / MIN_FREQ);
  return norm * W;
}

function xToFreq(x: number): number {
  const norm = Math.max(0, Math.min(1, x / W));
  return MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, norm);
}

function dbToY(db: number): number {
  const norm = (db - MIN_DB) / (MAX_DB - MIN_DB);
  return H - Math.max(0, Math.min(1, norm)) * H;
}

function yToDb(y: number): number {
  const norm = 1 - Math.max(0, Math.min(1, y / H));
  return MIN_DB + norm * (MAX_DB - MIN_DB);
}

// Fast visual magnitude response approximation per biquad band in dB
function bandGainAtFreq(band: EQ8Band, f: number, scale: number): number {
  if (!band.enabled) return 0;
  const ratio = f / Math.max(20, band.freq);
  const logDist = Math.log2(ratio);
  const q = Math.max(0.3, band.q);
  if (band.type === 'peaking') {
    const bw = 1 / q;
    return band.gain * scale * Math.exp(-Math.pow(logDist / Math.max(0.15, bw), 2) * 1.4);
  }
  if (band.type === 'lowshelf') {
    const s = 1 / (1 + Math.exp(logDist * 3.2 * Math.sqrt(q)));
    return band.gain * scale * s;
  }
  if (band.type === 'highshelf') {
    const s = 1 / (1 + Math.exp(-logDist * 3.2 * Math.sqrt(q)));
    return band.gain * scale * s;
  }
  if (band.type === 'highpass') {
    return ratio < 1 ? Math.max(-24, 12 * logDist) : 0;
  }
  if (band.type === 'lowpass') {
    return ratio > 1 ? Math.max(-24, -12 * logDist) : 0;
  }
  return 0;
}

export const EQ8UI: React.FC<{ trackId: string; device: EQ8Device }> = ({ trackId, device }) => {
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const [selectedBandId, setSelectedBandId] = useState<number>(3);
  const [dragId, setDragId] = useState<number | null>(null);
  const fftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const p = device.params;
  const bands = p.bands;
  const selectedBand = bands.find((b) => b.id === selectedBandId) || bands[0];

  const updateBand = (id: number, patch: Partial<EQ8Band>) => {
    updateDeviceParams(trackId, device.id, {
      bands: bands.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  // Real-time FFT backdrop behind EQ curve (Ableton EQ Eight / FL Parametric EQ 2 style)
  useEffect(() => {
    const freqData = new Uint8Array(new ArrayBuffer(512));
    let raf = 0;
    const tick = () => {
      const canvas = fftCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, W, H);
          if (audioEngine.getMasterSpectrum(freqData)) {
            ctx.beginPath();
            ctx.moveTo(0, H);
            const steps = 72;
            for (let i = 0; i < steps; i++) {
              const frac = i / (steps - 1);
              const bin = Math.min(freqData.length - 1, Math.floor(Math.pow(frac, 2.2) * (freqData.length - 1)));
              const val = freqData[bin] / 255;
              ctx.lineTo(frac * W, H - val * (H * 0.85));
            }
            ctx.lineTo(W, H);
            ctx.closePath();
            ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
            ctx.fill();
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Build composite EQ curve SVG path
  const curveSamples = 90;
  const pts: string[] = [];
  for (let i = 0; i <= curveSamples; i++) {
    const x = (i / curveSamples) * W;
    const f = xToFreq(x);
    let totalDb = 0;
    for (const b of bands) totalDb += bandGainAtFreq(b, f, p.scale ?? 1);
    const y = dbToY(Math.max(MIN_DB, Math.min(MAX_DB, totalDb)));
    pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  const curvePath = pts.join(' ');
  const fillPath = `${curvePath} L ${W} ${H / 2} L 0 ${H / 2} Z`;

  return (
    <div className="flex items-stretch gap-2.5">
      {/* Interactive 8-Band Frequency Response + FFT Canvas */}
      <div className="relative rounded-md border border-sky-500/35 bg-[#070b14] overflow-hidden shrink-0" style={{ width: W, height: H }}>
        <canvas ref={fftCanvasRef} width={W} height={H} className="absolute inset-0 pointer-events-none" />
        <svg
          ref={svgRef}
          width={W}
          height={H}
          className="relative z-10 block"
          onPointerMove={(e) => {
            if (dragId === null || !svgRef.current) return;
            const rect = svgRef.current.getBoundingClientRect();
            const freq = Math.round(xToFreq(e.clientX - rect.left));
            const gain = Math.round(yToDb(e.clientY - rect.top) * 10) / 10;
            updateBand(dragId, { freq, gain, enabled: true });
          }}
          onPointerUp={() => setDragId(null)}
          onPointerLeave={() => setDragId(null)}
        >
          {/* Frequency Grid Lines */}
          {[50, 100, 250, 500, 1000, 2500, 5000, 10000].map((hz) => (
            <g key={hz}>
              <line x1={freqToX(hz)} y1={0} x2={freqToX(hz)} y2={H} stroke="rgba(148,163,184,0.12)" />
              <text x={freqToX(hz) + 2} y={H - 3} fill="rgba(148,163,184,0.45)" fontSize={7} fontFamily="monospace">
                {hz >= 1000 ? `${hz / 1000}k` : hz}
              </text>
            </g>
          ))}
          {/* 0dB line */}
          <line x1={0} y1={H / 2} x2={W} y2={H / 2} stroke="rgba(148,163,184,0.28)" strokeDasharray="3 3" />

          {/* EQ Area + Composite Curve */}
          <path d={fillPath} fill="rgba(34, 211, 238, 0.14)" className="pointer-events-none" />
          <path d={curvePath} fill="none" stroke="#38bdf8" strokeWidth={2} className="pointer-events-none" />

          {/* Draggable 8-Band Handles */}
          {bands.map((b, idx) => {
            const cx = freqToX(b.freq);
            const cy = dbToY(b.type === 'highpass' || b.type === 'lowpass' ? 0 : b.gain * (p.scale ?? 1));
            const col = BAND_COLORS[idx % BAND_COLORS.length];
            const isSel = b.id === selectedBandId;
            return (
              <g
                key={b.id}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as Element).setPointerCapture(e.pointerId);
                  setSelectedBandId(b.id);
                  setDragId(b.id);
                }}
                onWheel={(e) => {
                  e.preventDefault();
                  const nextQ = Math.max(0.3, Math.min(12, b.q + (e.deltaY < 0 ? 0.2 : -0.2)));
                  updateBand(b.id, { q: Math.round(nextQ * 10) / 10 });
                }}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 8 : 6.5}
                  fill={b.enabled ? col : '#1e293b'}
                  fillOpacity={b.enabled ? 0.9 : 0.65}
                  stroke={isSel ? '#ffffff' : '#090d16'}
                  strokeWidth={isSel ? 1.8 : 1.2}
                />
                <text
                  x={cx}
                  y={cy + 3}
                  textAnchor="middle"
                  fill={b.enabled ? '#090d16' : '#94a3b8'}
                  fontSize={8}
                  fontWeight="bold"
                  className="pointer-events-none"
                >
                  {b.id}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Band Inspector + Band Selector Pills */}
      <div className="flex flex-col justify-between gap-1.5 w-[168px]">
        <div className="grid grid-cols-4 gap-1">
          {bands.map((b, idx) => (
            <button
              key={b.id}
              onClick={() => setSelectedBandId(b.id)}
              onDoubleClick={() => updateBand(b.id, { enabled: !b.enabled })}
              style={{
                borderColor: b.id === selectedBandId ? BAND_COLORS[idx] : undefined,
              }}
              className={`py-0.5 rounded text-[9px] font-bold border transition-colors ${
                b.enabled
                  ? 'bg-slate-800 text-slate-100 border-slate-700'
                  : 'bg-slate-950 text-slate-600 border-slate-800'
              }`}
              title={`Band ${b.id} (${b.type}) — Click to edit, Double-click to toggle`}
            >
              {b.id}
            </button>
          ))}
        </div>

        {selectedBand && (
          <>
            <div className="flex items-center gap-1">
              <button
                onClick={() => updateBand(selectedBand.id, { enabled: !selectedBand.enabled })}
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                  selectedBand.enabled
                    ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                    : 'bg-slate-900 border-slate-700 text-slate-500'
                }`}
              >
                B{selectedBand.id} {selectedBand.enabled ? 'ON' : 'OFF'}
              </button>
              <select
                value={selectedBand.type}
                onChange={(e) => updateBand(selectedBand.id, { type: e.target.value as EQ8Band['type'] })}
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[9px] text-cyan-200"
              >
                <option value="highpass">HPF</option>
                <option value="lowshelf">Low Shelf</option>
                <option value="peaking">Bell</option>
                <option value="highshelf">High Shelf</option>
                <option value="lowpass">LPF</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-1">
              <Knob
                label="Freq"
                value={selectedBand.freq}
                min={20}
                max={20000}
                log
                size={32}
                color="#38bdf8"
                format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`)}
                onChange={(v) => updateBand(selectedBand.id, { freq: Math.round(v) })}
              />
              <Knob
                label="Gain"
                value={selectedBand.gain}
                min={-18}
                max={18}
                step={0.1}
                size={32}
                color="#22d3ee"
                format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
                onChange={(v) => updateBand(selectedBand.id, { gain: v })}
              />
              <Knob
                label="Q"
                value={selectedBand.q}
                min={0.3}
                max={12}
                step={0.1}
                size={32}
                color="#a855f7"
                format={(v) => v.toFixed(1)}
                onChange={(v) => updateBand(selectedBand.id, { q: v })}
              />
              <Knob
                label="Scale"
                value={p.scale ?? 1}
                min={0}
                max={2}
                step={0.05}
                size={32}
                color="#f59e0b"
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateDeviceParams(trackId, device.id, { scale: v })}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};
