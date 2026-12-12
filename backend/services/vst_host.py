"""
VST3 / Audio Unit (AU) Plugin Scanner & Processor using Spotify Pedalboard.
Scans standard macOS plugin directories, inspects real plugin parameters,
and processes audio clips offline through native VST3/AU plugins.
"""
from __future__ import annotations

import io
import os
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import soundfile as sf

try:
    from pedalboard import load_plugin
    PEDALBOARD_AVAILABLE = True
except Exception:
    PEDALBOARD_AVAILABLE = False


MAC_PLUGIN_DIRS = [
    ("/Library/Audio/Plug-Ins/VST3", "VST3", ".vst3"),
    (os.path.expanduser("~/Library/Audio/Plug-Ins/VST3"), "VST3", ".vst3"),
    ("/Library/Audio/Plug-Ins/Components", "AU", ".component"),
    (os.path.expanduser("~/Library/Audio/Plug-Ins/Components"), "AU", ".component"),
]


def scan_plugins() -> List[Dict[str, str]]:
    """Scan standard macOS VST3 and AU directories."""
    plugins: List[Dict[str, str]] = []
    seen_paths = set()

    for directory, fmt, ext in MAC_PLUGIN_DIRS:
        p = Path(directory)
        if not p.exists():
            continue
        try:
            for item in sorted(p.iterdir()):
                if item.suffix.lower() == ext and str(item) not in seen_paths:
                    seen_paths.add(str(item))
                    plugins.append({
                        "name": item.stem,
                        "path": str(item),
                        "format": fmt,
                    })
        except PermissionError:
            continue

    return plugins


def inspect_plugin_parameters(plugin_path: str) -> List[Dict[str, Any]]:
    """Load a VST3/AU plugin via Pedalboard and return its exposed parameters."""
    if not PEDALBOARD_AVAILABLE:
        raise RuntimeError("Pedalboard is not installed in backend.")
    if not os.path.exists(plugin_path):
        raise FileNotFoundError(f"Plugin not found at: {plugin_path}")

    plugin = load_plugin(plugin_path)
    params_out: List[Dict[str, Any]] = []

    for param_name, param_obj in plugin.parameters.items():
        try:
            raw_val = getattr(plugin, param_name)
        except Exception:
            raw_val = getattr(param_obj, "raw_value", 0.5)

        min_v = getattr(param_obj, "min_value", 0.0)
        max_v = getattr(param_obj, "max_value", 1.0)
        if min_v is None:
            min_v = 0.0
        if max_v is None:
            max_v = 1.0

        valid_values = None
        if hasattr(param_obj, "valid_values") and param_obj.valid_values:
            valid_values = [str(v) for v in param_obj.valid_values]

        num_val = 0.5
        if isinstance(raw_val, (int, float)):
            num_val = float(raw_val)
        elif isinstance(raw_val, bool):
            num_val = 1.0 if raw_val else 0.0
            min_v, max_v = 0.0, 1.0
        elif hasattr(param_obj, "raw_value"):
            try:
                num_val = float(param_obj.raw_value)
                min_v, max_v = 0.0, 1.0
            except Exception:
                num_val = 0.5

        params_out.append({
            "name": param_name,
            "displayName": getattr(param_obj, "name", param_name) or param_name,
            "value": num_val,
            "minValue": float(min_v) if isinstance(min_v, (int, float)) else 0.0,
            "maxValue": float(max_v) if isinstance(max_v, (int, float)) else 1.0,
            "unit": getattr(param_obj, "label", "") or "",
            "validValues": valid_values,
            "rawValue": raw_val if isinstance(raw_val, (str, int, float, bool)) else str(raw_val),
        })

        # Keep UI manageable for mega-plugins with hundreds of MIDI CC slots
        if len(params_out) >= 32:
            break

    return params_out


def process_audio_with_plugin(
    wav_bytes: bytes,
    plugin_path: str,
    param_values: Dict[str, Any],
    mix: float = 1.0,
) -> bytes:
    """Process WAV audio bytes through a native VST3/AU plugin and return processed WAV bytes."""
    if not PEDALBOARD_AVAILABLE:
        raise RuntimeError("Pedalboard is not installed in backend.")
    if not os.path.exists(plugin_path):
        raise FileNotFoundError(f"Plugin not found at: {plugin_path}")

    data, sr = sf.read(io.BytesIO(wav_bytes), dtype="float32", always_2d=True)
    # Pedalboard expects shape (channels, samples)
    audio_ch = data.T.copy()

    plugin = load_plugin(plugin_path)
    for name, val in param_values.items():
        if name in plugin.parameters:
            try:
                setattr(plugin, name, val)
            except Exception:
                try:
                    plugin.parameters[name].raw_value = float(val)
                except Exception:
                    pass

    wet = plugin(audio_ch, sample_rate=float(sr))
    if wet.shape != audio_ch.shape:
        min_len = min(wet.shape[1], audio_ch.shape[1])
        wet = wet[:, :min_len]
        audio_ch = audio_ch[:, :min_len]

    mix_clamped = float(np.clip(mix, 0.0, 1.0))
    out = audio_ch * (1.0 - mix_clamped) + wet * mix_clamped
    out = np.clip(out, -1.0, 1.0)

    buf = io.BytesIO()
    sf.write(buf, out.T, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()
