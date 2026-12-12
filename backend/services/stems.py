"""
Stem Separator Service for DAWsome.
Uses Demucs (htdemucs) when installed and available, with an automatic
DSP spectral/HPSS+band-splitting fallback so stem separation works instantaneously
even if neural weights haven't finished downloading or offline mode is used.
"""
from __future__ import annotations

import io
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable, Dict, Optional, Tuple

import librosa
import numpy as np
import soundfile as sf
from scipy import signal


def is_demucs_available() -> bool:
    try:
        import demucs  # noqa: F401
        import torch  # noqa: F401
        return True
    except Exception:
        return False


def _ensure_stereo(audio: np.ndarray) -> np.ndarray:
    if audio.ndim == 1:
        return np.stack([audio, audio], axis=0)
    # soundfile returns (samples, channels)
    if audio.shape[1] == 1:
        return np.repeat(audio.T, 2, axis=0)
    return audio.T[:2, :]


def _dsp_fallback_separate(
    wav_bytes: bytes,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> Tuple[Dict[str, bytes], str]:
    """
    Clean DSP 4-stem approximation (Vocals, Drums, Bass, Other) using
    Harmonic-Percussive Source Separation + Mid/Side & multiband filtering.
    """
    if progress_cb:
        progress_cb(15, "Analyzing audio spectrum (DSP Stem Engine)...")

    data, sr = sf.read(io.BytesIO(wav_bytes), dtype="float32", always_2d=True)
    stereo = data.T[:2, :]  # (2, N)
    if stereo.shape[0] == 1:
        stereo = np.repeat(stereo, 2, axis=0)

    # 1. Harmonic vs Percussive separation per channel
    if progress_cb:
        progress_cb(35, "Extracting percussive transients (Drums)...")

    harm_l, perc_l = librosa.effects.hpss(stereo[0], margin=(1.0, 2.5))
    harm_r, perc_r = librosa.effects.hpss(stereo[1], margin=(1.0, 2.5))
    harmonic = np.stack([harm_l, harm_r], axis=0)
    drums = np.stack([perc_l, perc_r], axis=0)

    # 2. Extract Bass from harmonic (< 220 Hz lowpass Linkwitz-Riley style)
    if progress_cb:
        progress_cb(55, "Isolating low-end sub & bass...")

    nyq = 0.5 * sr
    sos_bass = signal.butter(4, min(220.0 / nyq, 0.95), btype="lowpass", output="sos")
    bass = signal.sosfiltfilt(sos_bass, harmonic, axis=1)
    harm_high = harmonic - bass

    # 3. Separate Vocals (center-panned 250 Hz - 4.5 kHz) vs Other (sides + highs)
    if progress_cb:
        progress_cb(75, "Separating center vocal presence & instruments...")

    mid = 0.5 * (harm_high[0] + harm_high[1])
    side = 0.5 * (harm_high[0] - harm_high[1])

    sos_vox = signal.butter(
        3,
        [min(260.0 / nyq, 0.9), min(4800.0 / nyq, 0.95)],
        btype="bandpass",
        output="sos",
    )
    vox_mono = signal.sosfiltfilt(sos_vox, mid)
    vocals = np.stack([vox_mono, vox_mono], axis=0)

    other_mid = mid - vox_mono
    other = np.stack([other_mid + side, other_mid - side], axis=0)

    if progress_cb:
        progress_cb(90, "Encoding 4 separated stems to WAV...")

    stems_raw = {
        "vocals": vocals,
        "drums": drums,
        "bass": bass,
        "other": other,
    }
    stems_bytes: Dict[str, bytes] = {}
    for name, arr in stems_raw.items():
        buf = io.BytesIO()
        sf.write(buf, np.clip(arr.T, -1.0, 1.0), sr, format="WAV", subtype="PCM_16")
        stems_bytes[name] = buf.getvalue()

    if progress_cb:
        progress_cb(100, "Stem separation complete (DSP engine).")
    return stems_bytes, "dsp"


def separate_stems(
    wav_bytes: bytes,
    engine: str = "auto",
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> Tuple[Dict[str, bytes], str]:
    """
    Separate audio bytes into 4 stems: vocals, drums, bass, other.
    engine: 'auto' (Demucs if available else DSP), 'demucs', or 'dsp'.
    """
    use_demucs = (engine in ("auto", "demucs")) and is_demucs_available()

    if not use_demucs:
        return _dsp_fallback_separate(wav_bytes, progress_cb=progress_cb)

    tmpdir = tempfile.mkdtemp(prefix="dawsome_stems_")
    try:
        in_path = Path(tmpdir) / "input.wav"
        out_dir = Path(tmpdir) / "out"
        out_dir.mkdir(parents=True, exist_ok=True)

        # Normalize input to standard PCM WAV so Demucs always reads cleanly
        data, sr = sf.read(io.BytesIO(wav_bytes), dtype="float32", always_2d=True)
        sf.write(in_path, data, sr, format="WAV", subtype="PCM_16")

        if progress_cb:
            progress_cb(15, "Running HTDemucs neural 4-stem separation...")

        import torch

        device = "mps" if (hasattr(torch.backends, "mps") and torch.backends.mps.is_available()) else "cpu"

        cmd = [
            sys.executable,
            "-m",
            "demucs",
            "-n",
            "htdemucs",
            "-d",
            device,
            "-o",
            str(out_dir),
            str(in_path),
        ]

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )

        last_pct = 15
        if proc.stdout:
            for line in proc.stdout:
                line = line.strip()
                if "%" in line:
                    try:
                        pct_str = line.split("%")[0].strip().split()[-1]
                        pct = int(float(pct_str))
                        mapped = 15 + int(pct * 0.8)
                        if mapped > last_pct:
                            last_pct = min(95, mapped)
                            if progress_cb:
                                progress_cb(last_pct, f"HTDemucs separating ({pct}%)...")
                    except Exception:
                        pass

        ret = proc.wait()
        stem_folder = out_dir / "htdemucs" / "input"
        if ret != 0 or not stem_folder.exists():
            # Fallback to CPU if MPS failed, or DSP fallback
            if device == "mps":
                if progress_cb:
                    progress_cb(25, "Retrying HTDemucs on CPU...")
                cmd[cmd.index("mps")] = "cpu"
                ret = subprocess.call(cmd)
            if ret != 0 or not stem_folder.exists():
                if progress_cb:
                    progress_cb(30, "Demucs unavailable offline; switching to DSP stem engine...")
                return _dsp_fallback_separate(wav_bytes, progress_cb=progress_cb)

        stems_bytes: Dict[str, bytes] = {}
        for stem_name in ("vocals", "drums", "bass", "other"):
            stem_file = stem_folder / f"{stem_name}.wav"
            if stem_file.exists():
                stems_bytes[stem_name] = stem_file.read_bytes()

        if len(stems_bytes) < 4:
            return _dsp_fallback_separate(wav_bytes, progress_cb=progress_cb)

        if progress_cb:
            progress_cb(100, "HTDemucs 4-stem separation complete.")
        return stems_bytes, "htdemucs"
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
