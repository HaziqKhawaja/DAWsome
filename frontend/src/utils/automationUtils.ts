import { AutomationLane, AutomationPoint, AutomationTarget } from '../types/daw';

export interface AutomationTargetMeta {
  target: AutomationTarget;
  label: string;
  shortLabel: string;
  color: string;
  defaultNorm: number;
  formatValue: (norm: number) => string;
}

export const AUTOMATION_TARGETS: AutomationTargetMeta[] = [
  {
    target: 'volume',
    label: 'Track Volume',
    shortLabel: 'Vol',
    color: '#22d3ee',
    defaultNorm: 0.67, // ~1.0 gain out of 1.5
    formatValue: (n) => {
      const gain = n * 1.5;
      if (gain <= 0.001) return '-∞ dB';
      const db = 20 * Math.log10(gain);
      return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
    },
  },
  {
    target: 'pan',
    label: 'Track Pan',
    shortLabel: 'Pan',
    color: '#a855f7',
    defaultNorm: 0.5,
    formatValue: (n) => {
      const p = Math.round((n * 2 - 1) * 50);
      return p === 0 ? 'C' : p < 0 ? `${Math.abs(p)}L` : `${p}R`;
    },
  },
  {
    target: 'sendA',
    label: 'Send A (Reverb)',
    shortLabel: 'Send A',
    color: '#34d399',
    defaultNorm: 0,
    formatValue: (n) => `${Math.round(n * 100)}%`,
  },
  {
    target: 'sendB',
    label: 'Send B (Delay)',
    shortLabel: 'Send B',
    color: '#f59e0b',
    defaultNorm: 0,
    formatValue: (n) => `${Math.round(n * 100)}%`,
  },
  {
    target: 'device:cutoff',
    label: 'Filter Cutoff',
    shortLabel: 'Cutoff',
    color: '#ec4899',
    defaultNorm: 0.65,
    formatValue: (n) => {
      const hz = 60 * Math.pow(18000 / 60, n);
      return hz >= 1000 ? `${(hz / 1000).toFixed(1)}kHz` : `${Math.round(hz)}Hz`;
    },
  },
  {
    target: 'device:mix',
    label: 'FX Wet Mix',
    shortLabel: 'FX Mix',
    color: '#60a5fa',
    defaultNorm: 0.5,
    formatValue: (n) => `${Math.round(n * 100)}%`,
  },
];

export function getAutomationMeta(target: AutomationTarget): AutomationTargetMeta {
  return AUTOMATION_TARGETS.find((m) => m.target === target) || AUTOMATION_TARGETS[0];
}

export function evaluateAutomationPoints(points: AutomationPoint[], beat: number): number | null {
  if (!points || points.length === 0) return null;
  if (points.length === 1) return points[0].value;
  const sorted = [...points].sort((a, b) => a.beat - b.beat);
  if (beat <= sorted[0].beat) return sorted[0].value;
  if (beat >= sorted[sorted.length - 1].beat) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (beat >= a.beat && beat <= b.beat) {
      const span = Math.max(1e-6, b.beat - a.beat);
      const t = (beat - a.beat) / span;
      return a.value + (b.value - a.value) * t;
    }
  }
  return sorted[sorted.length - 1].value;
}

export function evaluateLane(lane: AutomationLane | undefined, beat: number): number | null {
  if (!lane || !lane.enabled || lane.points.length === 0) return null;
  return evaluateAutomationPoints(lane.points, beat);
}

/**
 * Apply classic 16th-note MPC / Ableton / FL swing (0..100%) to a beat timestamp.
 * Shifts offbeat 16th notes (0.25, 0.75, 1.25, ...) later by up to ~0.165 beats.
 */
export function applySwingToBeat(beat: number, swingPercent: number): number {
  if (!swingPercent || swingPercent <= 0.1) return beat;
  const fracHalfBeat = ((beat % 0.5) + 0.5) % 0.5;
  // Peak swing around 0.25 (odd 16th), tapering smoothly to 0 at 0.0 and 0.5
  const weight = 1 - Math.min(1, Math.abs(fracHalfBeat - 0.25) / 0.16);
  if (weight <= 0) return beat;
  const maxDelayBeats = 0.165 * (Math.min(100, Math.max(0, swingPercent)) / 100);
  return beat + weight * maxDelayBeats;
}

export function normToCutoffHz(norm: number): number {
  return 60 * Math.pow(18000 / 60, Math.max(0, Math.min(1, norm)));
}
