"""
DAWsome Local Python Backend (FastAPI)
Provides:
- Health & capabilities endpoint
- 4-Stem Audio Separation (HTDemucs + DSP fallback) with async progress polling
- 3-Mode Audio-to-MIDI (Melody, Harmony, Drums)
- macOS VST3 / AU Plugin scanning, parameter inspection, and Pedalboard processing
- MP3 export via lameenc (when installed)
"""
from __future__ import annotations

import base64
import io
import json
import threading
import uuid
from typing import Any, Dict, Optional

import numpy as np
import soundfile as sf
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from services.audio_to_midi import audio_to_midi
from services.stems import is_demucs_available, separate_stems
from services.vst_host import (
    PEDALBOARD_AVAILABLE,
    inspect_plugin_parameters,
    process_audio_with_plugin,
    scan_plugins,
)

app = FastAPI(title="DAWsome ML & DSP Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory job tracker for async stem separation
STEM_JOBS: Dict[str, Dict[str, Any]] = {}


def _is_mp3_available() -> bool:
    try:
        import lameenc  # noqa: F401
        return True
    except Exception:
        return False


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "demucs": is_demucs_available(),
        "pedalboard": PEDALBOARD_AVAILABLE,
        "mp3Export": _is_mp3_available(),
        "audioToMidi": True,
    }


@app.post("/api/stems/separate")
async def start_stem_separation(
    file: UploadFile = File(...),
    engine: str = Form("auto"),
):
    wav_bytes = await file.read()
    if not wav_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")

    job_id = str(uuid.uuid4())
    STEM_JOBS[job_id] = {
        "id": job_id,
        "status": "running",
        "progress": 5,
        "message": "Queued for stem separation...",
        "engine": None,
        "stems": {},
        "error": None,
    }

    def worker():
        def on_progress(pct: int, msg: str):
            STEM_JOBS[job_id]["progress"] = pct
            STEM_JOBS[job_id]["message"] = msg

        try:
            stems_dict, used_engine = separate_stems(
                wav_bytes, engine=engine, progress_cb=on_progress
            )
            STEM_JOBS[job_id]["stems"] = stems_dict
            STEM_JOBS[job_id]["engine"] = used_engine
            STEM_JOBS[job_id]["progress"] = 100
            STEM_JOBS[job_id]["status"] = "done"
        except Exception as exc:
            STEM_JOBS[job_id]["status"] = "error"
            STEM_JOBS[job_id]["error"] = str(exc)
            STEM_JOBS[job_id]["message"] = f"Error: {exc}"

    t = threading.Thread(target=worker, daemon=True)
    t.start()
    return {"jobId": job_id}


@app.get("/api/stems/jobs/{job_id}")
def get_stem_job(job_id: str):
    job = STEM_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Stem job not found")

    resp = {
        "id": job["id"],
        "status": job["status"],
        "progress": job["progress"],
        "message": job["message"],
        "engine": job["engine"],
        "error": job["error"],
    }
    if job["status"] == "done":
        resp["stems"] = {
            name: base64.b64encode(raw).decode("ascii")
            for name, raw in job["stems"].items()
        }
    return JSONResponse(resp)


@app.post("/api/audio-to-midi")
async def convert_audio_to_midi(
    file: UploadFile = File(...),
    mode: str = Form("melody"),
    bpm: float = Form(120.0),
):
    wav_bytes = await file.read()
    if not wav_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")

    try:
        notes = audio_to_midi(wav_bytes, mode=mode, bpm=bpm)
        return {
            "mode": mode,
            "bpm": bpm,
            "count": len(notes),
            "notes": notes,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/vst/plugins")
def list_vst_plugins():
    return {
        "available": PEDALBOARD_AVAILABLE,
        "plugins": scan_plugins(),
    }


@app.post("/api/vst/inspect")
def inspect_vst(payload: Dict[str, Any]):
    plugin_path = payload.get("path", "")
    if not plugin_path:
        raise HTTPException(status_code=400, detail="Missing plugin path")
    try:
        params = inspect_plugin_parameters(plugin_path)
        return {"path": plugin_path, "parameters": params}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/vst/process")
async def process_vst(
    file: UploadFile = File(...),
    pluginPath: str = Form(...),
    paramsJson: str = Form("{}"),
    mix: float = Form(1.0),
):
    wav_bytes = await file.read()
    if not wav_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")

    try:
        param_values = json.loads(paramsJson) if paramsJson else {}
    except Exception:
        param_values = {}

    try:
        processed = process_audio_with_plugin(
            wav_bytes, plugin_path=pluginPath, param_values=param_values, mix=mix
        )
        return Response(content=processed, media_type="audio/wav")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/export/mp3")
async def export_mp3(
    file: UploadFile = File(...),
    bitrate: int = Form(256),
):
    wav_bytes = await file.read()
    if not wav_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")

    try:
        import lameenc
    except Exception:
        raise HTTPException(status_code=501, detail="lameenc not installed for MP3 encoding")

    data, sr = sf.read(io.BytesIO(wav_bytes), dtype="float32", always_2d=True)
    pcm16 = np.clip(data * 32767.0, -32768, 32767).astype(np.int16)
    channels = min(2, pcm16.shape[1])
    if pcm16.shape[1] > 2:
        pcm16 = pcm16[:, :2]

    encoder = lameenc.Encoder()
    encoder.set_bit_rate(bitrate)
    encoder.set_in_sample_rate(sr)
    encoder.set_channels(channels)
    encoder.set_quality(2)

    mp3_data = encoder.encode(pcm16.tobytes()) + encoder.flush()
    return Response(content=bytes(mp3_data), media_type="audio/mpeg")
