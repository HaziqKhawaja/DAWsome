import { VSTParameterInfo, VSTPluginDescriptor } from '../types/daw';

export interface BackendHealth {
  status: string;
  demucs: boolean;
  pedalboard: boolean;
  mp3Export: boolean;
  audioToMidi: boolean;
}

export interface StemJobResponse {
  id: string;
  status: 'running' | 'done' | 'error';
  progress: number;
  message: string;
  engine?: string;
  error?: string;
  stems?: Record<'vocals' | 'drums' | 'bass' | 'other', string>; // base64 WAV
}

export interface AudioToMidiResponse {
  mode: string;
  bpm: number;
  count: number;
  notes: Array<{
    pitch: number;
    startBeat: number;
    durationBeats: number;
    velocity: number;
  }>;
}

const API_BASE = '/api';

export async function fetchBackendHealth(): Promise<BackendHealth | null> {
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function startStemSeparationJob(
  wavBlob: Blob,
  engine: 'auto' | 'demucs' | 'dsp' = 'auto'
): Promise<string> {
  const form = new FormData();
  form.append('file', wavBlob, 'clip.wav');
  form.append('engine', engine);
  const res = await fetch(`${API_BASE}/stems/separate`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Stem separation request failed (${res.status})`);
  }
  const data = await res.json();
  return data.jobId;
}

export async function pollStemJob(jobId: string): Promise<StemJobResponse> {
  const res = await fetch(`${API_BASE}/stems/jobs/${jobId}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch stem job (${res.status})`);
  }
  return await res.json();
}

export async function requestAudioToMidi(
  wavBlob: Blob,
  mode: 'melody' | 'harmony' | 'drums',
  bpm: number
): Promise<AudioToMidiResponse> {
  const form = new FormData();
  form.append('file', wavBlob, 'clip.wav');
  form.append('mode', mode);
  form.append('bpm', String(bpm));
  const res = await fetch(`${API_BASE}/audio-to-midi`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Audio-to-MIDI failed: ${txt}`);
  }
  return await res.json();
}

export async function fetchVstPlugins(): Promise<{
  available: boolean;
  plugins: VSTPluginDescriptor[];
}> {
  try {
    const res = await fetch(`${API_BASE}/vst/plugins`);
    if (!res.ok) return { available: false, plugins: [] };
    return await res.json();
  } catch {
    return { available: false, plugins: [] };
  }
}

export async function inspectVstPlugin(path: string): Promise<VSTParameterInfo[]> {
  const res = await fetch(`${API_BASE}/vst/inspect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Inspect VST failed: ${txt}`);
  }
  const data = await res.json();
  return data.parameters || [];
}

export async function processAudioWithVst(
  wavBlob: Blob,
  pluginPath: string,
  params: Record<string, string | number | boolean>,
  mix = 1.0
): Promise<ArrayBuffer> {
  const form = new FormData();
  form.append('file', wavBlob, 'input.wav');
  form.append('pluginPath', pluginPath);
  form.append('paramsJson', JSON.stringify(params));
  form.append('mix', String(mix));

  const res = await fetch(`${API_BASE}/vst/process`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`VST processing failed: ${txt}`);
  }
  return await res.arrayBuffer();
}

export async function convertWavToMp3(wavBlob: Blob, bitrate = 256): Promise<Blob> {
  const form = new FormData();
  form.append('file', wavBlob, 'mixdown.wav');
  form.append('bitrate', String(bitrate));
  const res = await fetch(`${API_BASE}/export/mp3`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(`MP3 export failed (${res.status})`);
  }
  return await res.blob();
}
