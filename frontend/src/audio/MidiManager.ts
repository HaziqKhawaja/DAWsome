import { audioEngine } from './AudioEngine';
import { useDawStore } from '../state/useDawStore';
import { MidiClip } from '../types/daw';

// Standard Ableton-style computer keyboard piano mapping (starting at C4 = 60)
const QWERTY_MAP: Record<string, number> = {
  a: 60, // C4
  w: 61, // C#4
  s: 62, // D4
  e: 63, // D#4
  d: 64, // E4
  f: 65, // F4
  t: 66, // F#4
  g: 67, // G4
  y: 68, // G#4
  h: 69, // A4
  u: 70, // A#4
  j: 71, // B4
  k: 72, // C5
  o: 73, // C#5
  l: 74, // D5
};

class MidiManager {
  private heldKeys = new Set<string>();
  private activeRecordNotes = new Map<string, { pitch: number; startBeat: number; velocity: number; trackId: string; clipId: string }>();
  private octaveOffset = 0;

  async initWebMidi() {
    if (!('requestMIDIAccess' in navigator)) return;
    try {
      const access = await (navigator as any).requestMIDIAccess();
      const bindInputs = () => {
        const names: string[] = [];
        access.inputs.forEach((input: any) => {
          names.push(input.name || 'MIDI Device');
          input.onmidimessage = (evt: any) => this.handleMidiMessage(evt.data);
        });
        useDawStore.getState().setMidiInputs(names);
      };
      bindInputs();
      access.onstatechange = bindInputs;
    } catch {
      // User denied or browser blocked WebMIDI
    }
  }

  private getTargetMidiTrackId(): string | null {
    const s = useDawStore.getState();
    const armed = s.tracks.find((t) => t.armed && t.type === 'midi' && !t.frozen);
    if (armed) return armed.id;
    const sel = s.tracks.find((t) => t.id === s.selectedTrackId && t.type === 'midi' && !t.frozen);
    return sel?.id ?? null;
  }

  private handleMidiMessage(data: Uint8Array) {
    if (!data || data.length < 2) return;
    const status = data[0] & 0xf0;
    const channel = data[0] & 0x0f;
    const d1 = data[1];
    const d2 = data.length > 2 ? data[2] / 127 : 0.85;

    if (status === 0x90 && d2 > 0) {
      this.triggerNoteOn(d1, d2);
    } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
      this.triggerNoteOff(d1);
    } else if (status === 0xb0) {
      // Hardware MIDI CC Learn & Live Control Change dispatch!
      useDawStore.getState().handleIncomingMidiCC(d1, d2, channel);
    }
  }

  triggerNoteOn(midiNote: number, velocity = 0.85) {
    const trackId = this.getTargetMidiTrackId();
    if (!trackId) return;
    audioEngine.liveNoteOn(trackId, midiNote, velocity);

    const s = useDawStore.getState();
    if (s.isRecording && s.isPlaying) {
      const beat = audioEngine.getPlayheadBeat();
      const trk = s.tracks.find((t) => t.id === trackId);
      if (!trk) return;
      let clip = trk.clips.find(
        (c): c is MidiClip =>
          c.type === 'midi' && beat >= c.startBeat && beat < c.startBeat + c.durationBeats
      );
      let clipId = clip?.id;
      if (!clipId) {
        const startBar = Math.floor(beat / 4) * 4;
        clipId = s.addMidiClip(trackId, startBar, 8);
      }
      this.activeRecordNotes.set(`${trackId}:${midiNote}`, {
        pitch: midiNote,
        startBeat: beat,
        velocity,
        trackId,
        clipId,
      });
    }
  }

  triggerNoteOff(midiNote: number) {
    const trackId = this.getTargetMidiTrackId();
    if (trackId) {
      audioEngine.liveNoteOff(trackId, midiNote);
    }
    const key = `${trackId}:${midiNote}`;
    const rec = this.activeRecordNotes.get(key);
    if (rec) {
      this.activeRecordNotes.delete(key);
      const s = useDawStore.getState();
      const trk = s.tracks.find((t) => t.id === rec.trackId);
      const clip = trk?.clips.find((c) => c.id === rec.clipId);
      if (clip) {
        const endBeat = audioEngine.getPlayheadBeat();
        const relStart = Math.max(0, rec.startBeat - clip.startBeat);
        const dur = Math.max(0.125, endBeat - rec.startBeat);
        s.addMidiNote(rec.trackId, rec.clipId, {
          pitch: rec.pitch,
          startBeat: Math.round(relStart * 8) / 8,
          durationBeats: Math.round(dur * 8) / 8,
          velocity: rec.velocity,
        });
      }
    }
  }

  handleKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const s = useDawStore.getState();
    if (!s.qwertyMidiEnabled) return;

    const k = e.key.toLowerCase();
    if (k === 'z') {
      this.octaveOffset = Math.max(-2, this.octaveOffset - 1);
      s.notify(`QWERTY Piano Octave: C${4 + this.octaveOffset}`, 'info');
      return;
    }
    if (k === 'x') {
      this.octaveOffset = Math.min(2, this.octaveOffset + 1);
      s.notify(`QWERTY Piano Octave: C${4 + this.octaveOffset}`, 'info');
      return;
    }

    if (QWERTY_MAP[k] !== undefined && !this.heldKeys.has(k)) {
      this.heldKeys.add(k);
      this.triggerNoteOn(QWERTY_MAP[k] + this.octaveOffset * 12, 0.85);
    }
  };

  handleKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (this.heldKeys.has(k)) {
      this.heldKeys.delete(k);
      if (QWERTY_MAP[k] !== undefined) {
        this.triggerNoteOff(QWERTY_MAP[k] + this.octaveOffset * 12);
      }
    }
  };
}

export const midiManager = new MidiManager();
