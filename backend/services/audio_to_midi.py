"""
Audio-to-MIDI Service for DAWsome.
Supports three Ableton-style conversion modes:
- melody: Monophonic pitch tracking (pYIN + onset segmentation)
- harmony: Polyphonic chord & multi-note detection (CQT harmonic salience + onset segmentation)
- drums: Multi-band transient detection & spectral classification (Kick 36, Snare 38, Closed Hat 42, Open Hat 46, Perc 45)
"""
from __future__ import annotations

import io
from typing import Any, Dict, List

import librosa
import numpy as np
import soundfile as sf


def _load_mono(wav_bytes: bytes, target_sr: int = 22050) -> tuple[np.ndarray, int]:
    data, sr = sf.read(io.BytesIO(wav_bytes), dtype="float32", always_2d=True)
    mono = np.mean(data, axis=1)
    if sr != target_sr:
        mono = librosa.resample(mono, orig_sr=sr, target_sr=target_sr)
        sr = target_sr
    return mono, sr


def _sec_to_beats(sec: float, bpm: float) -> float:
    return (sec * bpm) / 60.0


def convert_melody(wav_bytes: bytes, bpm: float = 120.0) -> List[Dict[str, Any]]:
    y, sr = _load_mono(wav_bytes, 22050)
    if len(y) < 512 or np.max(np.abs(y)) < 1e-4:
        return []

    hop_length = 256
    f0, voiced_flag, voiced_prob = librosa.pyin(
        y,
        fmin=librosa.note_to_hz("C2"),
        fmax=librosa.note_to_hz("C7"),
        sr=sr,
        hop_length=hop_length,
    )
    rms = librosa.feature.rms(y=y, hop_length=hop_length)[0]
    rms_norm = rms / (np.max(rms) + 1e-6)

    # Also detect onsets to split repeated identical notes
    onset_frames = set(
        librosa.onset.onset_detect(y=y, sr=sr, hop_length=hop_length, backtrack=True).tolist()
    )

    times = librosa.frames_to_time(np.arange(len(f0)), sr=sr, hop_length=hop_length)
    midi_frames = np.where(np.isfinite(f0) & (voiced_prob > 0.35), np.round(librosa.hz_to_midi(f0)), -1).astype(int)

    notes: List[Dict[str, Any]] = []
    curr_pitch = -1
    curr_start = 0.0
    curr_vel_sum = 0.0
    curr_count = 0

    def flush(end_time: float):
        nonlocal curr_pitch, curr_start, curr_vel_sum, curr_count
        if curr_pitch >= 24 and curr_count > 0:
            dur_sec = end_time - curr_start
            if dur_sec >= 0.055:
                vel = float(np.clip((curr_vel_sum / curr_count) * 1.15, 0.25, 1.0))
                notes.append({
                    "pitch": int(np.clip(curr_pitch, 24, 108)),
                    "startBeat": round(_sec_to_beats(curr_start, bpm), 4),
                    "durationBeats": round(max(0.125, _sec_to_beats(dur_sec, bpm)), 4),
                    "velocity": round(vel, 3),
                })
        curr_pitch = -1
        curr_vel_sum = 0.0
        curr_count = 0

    for i, pitch in enumerate(midi_frames):
        t = float(times[i])
        is_onset = i in onset_frames
        if pitch < 0:
            flush(t)
        elif curr_pitch < 0:
            curr_pitch = int(pitch)
            curr_start = t
            curr_vel_sum = float(rms_norm[min(i, len(rms_norm) - 1)])
            curr_count = 1
        elif abs(pitch - curr_pitch) >= 1 or (is_onset and (t - curr_start) > 0.08):
            flush(t)
            curr_pitch = int(pitch)
            curr_start = t
            curr_vel_sum = float(rms_norm[min(i, len(rms_norm) - 1)])
            curr_count = 1
        else:
            curr_vel_sum += float(rms_norm[min(i, len(rms_norm) - 1)])
            curr_count += 1

    if len(times) > 0:
        flush(float(times[-1]) + hop_length / sr)

    return notes


def convert_harmony(wav_bytes: bytes, bpm: float = 120.0) -> List[Dict[str, Any]]:
    """
    Polyphonic note / chord transcription via Constant-Q Transform (1 bin per semitone)
    combined with harmonic-percussive pre-filtering and onset segmentation.
    """
    y, sr = _load_mono(wav_bytes, 22050)
    if len(y) < 512 or np.max(np.abs(y)) < 1e-4:
        return []

    y_harm = librosa.effects.harmonic(y, margin=2.0)
    hop_length = 512
    fmin = librosa.note_to_hz("C2")  # MIDI 36
    n_bins = 60  # C2 (36) to B6 (95)

    C = np.abs(
        librosa.cqt(
            y_harm,
            sr=sr,
            hop_length=hop_length,
            fmin=fmin,
            n_bins=n_bins,
            bins_per_octave=12,
        )
    )
    if C.size == 0 or np.max(C) < 1e-5:
        return []

    C_db = librosa.amplitude_to_db(C, ref=np.max)
    # Detect chord/note segment boundaries
    onset_frames = librosa.onset.onset_detect(
        y=y_harm, sr=sr, hop_length=hop_length, backtrack=True, delta=0.05
    )
    boundaries = sorted(set([0] + onset_frames.tolist() + [C.shape[1]]))
    times = librosa.frames_to_time(np.arange(C.shape[1] + 1), sr=sr, hop_length=hop_length)

    notes: List[Dict[str, Any]] = []
    for seg_idx in range(len(boundaries) - 1):
        start_f = boundaries[seg_idx]
        end_f = boundaries[seg_idx + 1]
        if end_f - start_f < 2:
            continue

        seg_mag = np.median(C[:, start_f:end_f], axis=1)
        seg_db = np.median(C_db[:, start_f:end_f], axis=1)
        peak_db = float(np.max(seg_db))
        if peak_db < -28.0:
            continue

        # Local maxima across semitone bins above relative threshold
        candidates = []
        for b in range(n_bins):
            val = seg_db[b]
            left = seg_db[b - 1] if b > 0 else -100.0
            right = seg_db[b + 1] if b < n_bins - 1 else -100.0
            if val >= left and val >= right and val >= max(peak_db - 14.0, -24.0):
                # Suppress strong octave/12th overtone if fundamental is stronger
                is_overtone = False
                if b >= 12 and seg_db[b - 12] > val + 2.0:
                    is_overtone = True
                if b >= 19 and seg_db[b - 19] > val + 4.0:
                    is_overtone = True
                if not is_overtone:
                    candidates.append((b, float(seg_mag[b]), float(val)))

        # Keep up to top 5 polyphonic voices per segment
        candidates.sort(key=lambda x: x[2], reverse=True)
        top_voices = candidates[:5]

        start_sec = float(times[start_f])
        end_sec = float(times[min(end_f, len(times) - 1)])
        dur_sec = max(0.08, end_sec - start_sec)
        max_mag = float(np.max(C)) + 1e-6

        for b, mag, _ in top_voices:
            pitch = 36 + b
            vel = float(np.clip(0.35 + 0.65 * (mag / max_mag), 0.25, 1.0))
            notes.append({
                "pitch": int(pitch),
                "startBeat": round(_sec_to_beats(start_sec, bpm), 4),
                "durationBeats": round(max(0.125, _sec_to_beats(dur_sec, bpm)), 4),
                "velocity": round(vel, 3),
            })

    notes.sort(key=lambda n: (n["startBeat"], n["pitch"]))

    # Merge adjacent identical pitches separated by tiny gaps (< 0.08 beats)
    merged: List[Dict[str, Any]] = []
    for n in notes:
        found = False
        for prev in reversed(merged):
            if prev["pitch"] == n["pitch"]:
                prev_end = prev["startBeat"] + prev["durationBeats"]
                if n["startBeat"] - prev_end <= 0.08:
                    new_end = max(prev_end, n["startBeat"] + n["durationBeats"])
                    prev["durationBeats"] = round(new_end - prev["startBeat"], 4)
                    prev["velocity"] = round(max(prev["velocity"], n["velocity"]), 3)
                    found = True
                break
        if not found:
            merged.append(n)

    return merged


def convert_drums(wav_bytes: bytes, bpm: float = 120.0) -> List[Dict[str, Any]]:
    """
    Transient + multi-band spectral classifier mapping hits to Drum Rack GM notes:
    - 36: Kick (strong sub/low energy < 160 Hz)
    - 38: Snare (strong mid body 180-2200 Hz + noise crack)
    - 42: Closed Hi-Hat (dominant high energy > 4500 Hz, short decay)
    - 46: Open Hi-Hat (dominant high energy > 4500 Hz, longer tail)
    - 45: Tom / Perc (mid-low tonal transient)
    """
    y, sr = _load_mono(wav_bytes, 22050)
    if len(y) < 512 or np.max(np.abs(y)) < 1e-4:
        return []

    y_perc = librosa.effects.percussive(y, margin=2.0)
    hop_length = 256
    onset_env = librosa.onset.onset_strength(y=y_perc, sr=sr, hop_length=hop_length)
    onset_frames = librosa.onset.onset_detect(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=hop_length,
        backtrack=True,
        wait=int(0.045 * sr / hop_length),
        delta=0.07,
    )

    if len(onset_frames) == 0:
        return []

    max_env = float(np.max(onset_env)) + 1e-6
    notes: List[Dict[str, Any]] = []

    win_samples = int(0.08 * sr)
    tail_samples = int(0.18 * sr)

    for frame in onset_frames:
        start_sample = int(frame * hop_length)
        start_sec = start_sample / sr
        seg = y[start_sample : start_sample + win_samples]
        if len(seg) < 64:
            continue

        peak_amp = float(np.max(np.abs(seg)))
        if peak_amp < 0.015:
            continue

        # FFT energy bands
        spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg)))) ** 2
        freqs = np.fft.rfftfreq(len(seg), 1.0 / sr)
        total_e = float(np.sum(spec)) + 1e-9

        low_e = float(np.sum(spec[(freqs >= 30) & (freqs < 170)])) / total_e
        mid_e = float(np.sum(spec[(freqs >= 170) & (freqs < 2800)])) / total_e
        high_e = float(np.sum(spec[freqs >= 2800])) / total_e

        # Check tail length for open vs closed hi-hat
        tail_seg = y[start_sample + win_samples : start_sample + tail_samples]
        tail_ratio = (float(np.sqrt(np.mean(tail_seg ** 2))) if len(tail_seg) > 32 else 0.0) / (
            float(np.sqrt(np.mean(seg ** 2))) + 1e-6
        )

        strength = float(onset_env[min(frame, len(onset_env) - 1)]) / max_env
        velocity = float(np.clip(0.35 + 0.65 * max(strength, peak_amp), 0.25, 1.0))
        start_beat = round(_sec_to_beats(start_sec, bpm), 4)

        triggered = []
        if low_e > 0.36:
            triggered.append(36)  # Kick
        if high_e > 0.35 and low_e < 0.45:
            triggered.append(46 if tail_ratio > 0.35 else 42)  # Open / Closed Hat
        if mid_e > 0.34 and (high_e > 0.12 or low_e < 0.35):
            if 36 not in triggered or mid_e > 0.48:
                triggered.append(38 if high_e > 0.14 else 45)  # Snare or Tom

        if not triggered:
            if low_e >= mid_e and low_e >= high_e:
                triggered.append(36)
            elif high_e >= mid_e:
                triggered.append(42)
            else:
                triggered.append(38)

        for pitch in triggered:
            notes.append({
                "pitch": pitch,
                "startBeat": start_beat,
                "durationBeats": 0.25 if pitch != 46 else 0.5,
                "velocity": round(velocity, 3),
            })

    return notes


def audio_to_midi(wav_bytes: bytes, mode: str = "melody", bpm: float = 120.0) -> List[Dict[str, Any]]:
    mode_l = mode.lower()
    if mode_l == "harmony":
        return convert_harmony(wav_bytes, bpm=bpm)
    if mode_l == "drums":
        return convert_drums(wav_bytes, bpm=bpm)
    return convert_melody(wav_bytes, bpm=bpm)
