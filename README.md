# DAWsome — Modern Neon Ableton-Style Studio

An Ableton-style Digital Audio Workstation built with **React + TypeScript + Web Audio / `AudioWorklet`** and a **local Python 3.12 ML & DSP backend** (`FastAPI`, `Demucs`, `Librosa`, `Spotify Pedalboard`, `lameenc`).

## Key Features

- **Arrangement View & Real-Time Audio Engine**: Multi-track Audio & MIDI lanes, neon waveforms, loop brace, snap-to-grid, metronome, live stereo peak metering, Undo/Redo, drag-and-drop audio import, WebMIDI controller input, QWERTY piano keyboard (`A–L`, `Z/X` octave), and live microphone/interface recording.
- **Built-In Instruments & Core FX**:
  - **Neon PolySynth** (dual oscillator + sub + ADSR + resonant multimode filter)
  - **Drum Rack 16** (16 velocity-sensitive pads with built-in synth kit + WAV sample drop)
  - **EQ Three**, **Auto Filter**, **Ping-Pong Delay**, **Nebula Reverb**, **Glue Compressor**
- **LFO Tool (`AudioWorklet`)**: Interactive multi-point Bezier/tension curve editor shaping Volume, Pan, and internal State-Variable Filter Cutoff/Resonance, tempo-synced or Hz free-run, MIDI retrigger, presets, and a **Modulation Routing Matrix** to modulate other devices in the rack.
- **Gross Beat (`AudioWorklet`)**: Dual tempo-synced **Time** (circular ring-buffer fractional delay for Half-Time, Tape Stop, Vinyl Scratch, 1/4 Repeat, 1/8 Stutter, Reverse) and **Volume** (Sidechain, Trance Gate, Pluck, Chop) drawable curve envelopes with 12+12 live preset slots and anti-click crossfading.
- **Render Clips**: **Freeze & Unfreeze**, **Flatten**, **Bounce Clip w/ FX to New Track**, and **Consolidate (`Cmd+J`)** via `OfflineAudioContext` (including `AudioWorklet` LFO Tool & Gross Beat and optional backend VST3/AU pass).
- **4-Stem Separator**: Splits any clip into aligned **Vocals, Drums, Bass, and Other** tracks using **HTDemucs** (with an instant DSP fallback option).
- **Audio-to-MIDI (3 Modes)**: **Melody** (monophonic pYIN), **Harmony** (polyphonic CQT chords), and **Drums** (multi-band transient classifier routed to Drum Rack).
- **macOS VST3 / AU Plugin Support**: Scans macOS VST3/AU directories via `pedalboard`, exposes real plugin parameters in the Device Rack, and processes/renders clips offline.
- **Project Save/Load & Export**: Self-contained `.dawsome` project packages (with embedded audio) and full-mixdown **WAV** & **MP3** export.

## Quick Start

```bash
./scripts/dev.sh
```

Then open **http://127.0.0.1:5173** in your browser.

## Keyboard Shortcuts

- `Space` — Play / Pause
- `Cmd+Z` / `Cmd+Shift+Z` — Undo / Redo
- `Cmd+D` — Duplicate selected clip
- `Cmd+E` — Split selected clip at playhead
- `Cmd+J` — Consolidate selected clip
- `Delete` / `Backspace` — Delete selected clip
- `A W S E D F T G Y H U J K` — QWERTY Piano (`Z` / `X` shift octave)
