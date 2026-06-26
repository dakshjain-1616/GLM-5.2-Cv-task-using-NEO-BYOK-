"""
TrackLab — Minimal FastAPI backend.

Endpoints:
  POST /api/proxy-video  — download a remote video URL and serve it same-origin
                           (avoids canvas tainting / CORS when drawing to <canvas>)
  POST /api/report       — relay a structured activity summary to OpenRouter
                           chat/completions (GLM 5.2 by default) and return text + usage
  GET  /api/models       — relay (cached) OpenRouter /models for the model switcher
  GET  /api/health       — liveness check

The OPENROUTER_API_KEY is read from the environment (or backend/.env).
Detection/tracking run entirely in the browser and do NOT need the key.
"""

import os
import time
import uuid
import tempfile
import json
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Load .env from backend/ directory if present
load_dotenv(Path(__file__).resolve().parent / ".env")

OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY", "").strip()
OPENROUTER_BASE = "https://openrouter.ai/api/v1"
DEFAULT_MODEL = "z-ai/glm-5.2"

app = FastAPI(title="TrackLab Backend", version="1.0.0")

# CORS — allow the Vite dev server
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Storage for proxied videos
# ---------------------------------------------------------------------------
PROXY_DIR = Path(tempfile.gettempdir()) / "tracklab_proxy"
PROXY_DIR.mkdir(parents=True, exist_ok=True)

# Map of proxy_id -> {path, filename, content_type}
_proxy_store: dict[str, dict] = {}

# Simple in-memory cache for /models (refreshed every 10 min)
_models_cache: dict = {"data": None, "ts": 0.0}
_MODELS_TTL = 600  # seconds


# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------
class ProxyRequest(BaseModel):
    url: str


class ReportRequest(BaseModel):
    summary: dict
    model: str = DEFAULT_MODEL
    temperature: float = 0.4
    max_tokens: int = 2048


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------
@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "openrouter_configured": bool(OPENROUTER_API_KEY),
        "default_model": DEFAULT_MODEL,
    }


# ---------------------------------------------------------------------------
# Video proxy
# ---------------------------------------------------------------------------
@app.post("/api/proxy-video")
async def proxy_video(req: ProxyRequest):
    """Download a remote video and serve it same-origin to avoid canvas tainting."""
    url = req.url.strip()
    if not url:
        raise HTTPException(status_code=400, detail="No URL provided")

    proxy_id = uuid.uuid4().hex[:12]
    try:
        async with httpx.AsyncClient(timeout=60.0, follow_redirects=True) as client:
            # B7: Stream to disk instead of loading entire video into memory
            async with client.stream("GET", url) as resp:
                resp.raise_for_status()
                content_type = resp.headers.get("content-type", "video/mp4")
                ext = ".mp4"
                if "webm" in content_type:
                    ext = ".webm"
                elif "ogg" in content_type:
                    ext = ".ogv"
                elif url.lower().endswith((".mov", ".m4v", ".avi")):
                    ext = Path(url).suffix.lower()[:5]

                filename = f"{proxy_id}{ext}"
                filepath = PROXY_DIR / filename
                with open(filepath, "wb") as f:
                    async for chunk in resp.aiter_bytes(chunk_size=65536):
                        f.write(chunk)
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=f"Remote returned {exc.response.status_code}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch video: {exc}")

    _proxy_store[proxy_id] = {
        "path": str(filepath),
        "filename": filename,
        "content_type": content_type,
    }
    return {"proxy_id": proxy_id, "url": f"/api/proxy/{filename}"}


@app.get("/api/proxy/{filename}")
async def serve_proxy(filename: str):
    """Serve a previously proxied video file."""
    proxy_id = Path(filename).stem
    entry = _proxy_store.get(proxy_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Proxied video not found or expired")
    path = Path(entry["path"])
    if not path.exists():
        raise HTTPException(status_code=404, detail="Proxied video file missing")
    return FileResponse(str(path), media_type=entry["content_type"], filename=entry["filename"])


# ---------------------------------------------------------------------------
# OpenRouter relay — models list
# ---------------------------------------------------------------------------
@app.get("/api/models")
async def list_models():
    """Relay OpenRouter /models (cached for 10 min). Returns id + pricing per model."""
    now = time.time()
    if _models_cache["data"] is not None and (now - _models_cache["ts"]) < _MODELS_TTL:
        return _models_cache["data"]

    if not OPENROUTER_API_KEY:
        # Return a minimal fallback list so the UI switcher still works
        fallback = {
            "data": [
                {"id": DEFAULT_MODEL, "name": "GLM 5.2", "pricing": {"prompt": "0.00000095", "completion": "0.000003"}, "context_length": 1048576},
            ]
        }
        _models_cache["data"] = fallback
        _models_cache["ts"] = now
        return fallback

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(
                f"{OPENROUTER_BASE}/models",
                headers={"Authorization": f"Bearer {OPENROUTER_API_KEY}"},
            )
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch models: {exc}")

    # Slim down: only id + pricing to keep payload small
    slim = []
    for m in data.get("data", []):
        slim.append({
            "id": m.get("id", ""),
            "name": m.get("name", m.get("id", "")),
            "pricing": m.get("pricing", {}),
            "context_length": m.get("context_length"),
        })
    result = {"data": slim}
    _models_cache["data"] = result
    _models_cache["ts"] = now
    return result


# ---------------------------------------------------------------------------
# OpenRouter relay — chat completion (activity report)
# ---------------------------------------------------------------------------
SYSTEM_PROMPT = """You are TrackLab's activity analyst. You receive a JSON summary of object tracking data from a computer-vision video analysis session (COCO-SSD detections + a SORT-style tracker). Your job is to produce a clear, readable, plain-language activity report.

Structure your report with these sections (use markdown):
1. **Overview** — one-paragraph summary of what happened in the video.
2. **Object Counts** — breakdown of detected object classes and total unique tracks.
3. **Line Crossings** — directional traffic across the counting line (if any), with peak direction.
4. **Notable Events & Anomalies** — anything unusual (sudden surges, long dwells, direction reversals).
5. **Peak Activity Window** — the busiest time segment and what was happening.
6. **Recommendations** — brief actionable insights (e.g. traffic flow, safety, staffing).

Be concise but specific. Use the actual numbers from the data. If a section has no data, say "No data" briefly. Do not invent numbers not present in the summary."""


@app.post("/api/report")
async def generate_report(req: ReportRequest):
    """Relay a structured summary to OpenRouter and return the activity report + usage."""
    if not OPENROUTER_API_KEY:
        raise HTTPException(
            status_code=400,
            detail="OPENROUTER_API_KEY is not configured. Add it to backend/.env to enable AI reports. Detection and tracking still work without it.",
        )

    user_content = (
        "Here is the tracking session summary as JSON. Write the activity report.\n\n"
        f"```json\n{json.dumps(req.summary, indent=2)}\n```"
    )

    payload = {
        "model": req.model or DEFAULT_MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_content},
        ],
        "temperature": req.temperature,
        "max_tokens": req.max_tokens,
    }
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        "HTTP-Referer": "http://localhost:5173",
        "X-Title": "TrackLab",
    }

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.post(
                f"{OPENROUTER_BASE}/chat/completions",
                json=payload,
                headers=headers,
            )
            resp.raise_for_status()
            data = resp.json()
    except httpx.HTTPStatusError as exc:
        detail = exc.response.text[:500] if exc.response else str(exc)
        raise HTTPException(status_code=502, detail=f"OpenRouter error {exc.response.status_code}: {detail}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"OpenRouter request failed: {exc}")

    choice = data.get("choices", [{}])[0]
    text = choice.get("message", {}).get("content", "")
    usage = data.get("usage", {})
    model_used = data.get("model", req.model)

    return {
        "report": text,
        "model": model_used,
        "usage": {
            "prompt_tokens": usage.get("prompt_tokens", 0),
            "completion_tokens": usage.get("completion_tokens", 0),
            "total_tokens": usage.get("total_tokens", 0),
        },
    }


# ---------------------------------------------------------------------------
# Serve frontend production build (if present) — used when not running Vite dev
# ---------------------------------------------------------------------------
_frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _frontend_dist.exists():
    app.mount("/", StaticFiles(directory=str(_frontend_dist), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
