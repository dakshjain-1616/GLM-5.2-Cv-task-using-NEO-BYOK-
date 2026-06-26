# TrackLab — In-Browser CV Video Tracking Studio

> 🤖 **Built autonomously using [NEO](https://heyneo.com) — Your Autonomous AI Engineering Agent.**
> The plan, the code, the fixes, and these docs were all produced by NEO driving GLM 5.2 through its Bring Your Own Key feature.

[![Built with NEO](https://img.shields.io/badge/Built%20autonomously%20with-NEO-10B981?style=for-the-badge)](https://heyneo.com)
[![VS Code Extension](https://img.shields.io/badge/VS%20Code-Neo%20Extension-007ACC?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://marketplace.visualstudio.com/items?itemName=NeoResearchInc.heyneo)
[![Cursor Extension](https://img.shields.io/badge/Cursor-Neo%20Extension-000000?style=for-the-badge&logo=cursor&logoColor=white)](https://marketplace.cursorapi.com/items/?itemName=NeoResearchInc.heyneo)
[![Neo MCP Docs](https://img.shields.io/badge/Neo%20MCP-Docs-6E56CF?style=for-the-badge)](https://docs.heyneo.com/neo-mcp)

A localhost computer-vision video tracking studio. Upload a video or paste a direct video URL, and TrackLab runs **TensorFlow.js COCO-SSD object detection** entirely in your browser (CPU-only), draws bounding boxes with **persistent track IDs** via a SORT-style IoU/centroid tracker, counts **directional line crossings**, logs events, and generates a **plain-language activity report** using **GLM 5.2** via OpenRouter.

## Features

- 🎥 **In-browser detection** — TensorFlow.js COCO-SSD (`mobilenet_v2`), no GPU required
- 🏷️ **Persistent tracking** — SORT-style IoU/centroid tracker with stable IDs across frames
- 📊 **Live HUD** — processing FPS, active/unique counts, per-class breakdown
- 🚦 **Class filter** — toggle which COCO classes to detect/track
- 📏 **Draggable line counter** — directional (↑/↓) crossing tally
- 📝 **Event log** — timestamped enter/cross/leave events
- 🤖 **AI activity report** — GLM 5.2 via OpenRouter turns tracking data into a readable report
- 💰 **Cost readout** — per-request + session token cost (BYOK)
- 📤 **CSV export** — export tracks + events
- 🔥 **Heatmap overlay** — accumulated centroid density

## Quick Start

```bash
# 1. (Optional) Add your OpenRouter API key for AI reports
cp .env.example backend/.env
# Edit backend/.env and set OPENROUTER_API_KEY=sk-or-...

# 2. Launch
bash start.sh
```

This installs Python + Node deps, starts the FastAPI backend (port 8000) and Vite frontend (port 5173), and opens your browser.

> **Detection and tracking work without an API key.** Only the AI report panel needs `OPENROUTER_API_KEY`.

## Setup (Manual)

If you prefer to set up manually instead of using `start.sh`:

```bash
# Backend
python3 -m venv venv
source venv/bin/activate
pip install -r backend/requirements.txt

# Frontend
cd frontend
npm install
cd ..
```

## Environment Variables

| Variable | Location | Required | Purpose |
|----------|----------|----------|---------|
| `OPENROUTER_API_KEY` | `backend/.env` | No (only for AI reports) | OpenRouter API access for GLM 5.2 reports |

Create `backend/.env` from the template:

```bash
cp .env.example backend/.env
# Then edit backend/.env:
# OPENROUTER_API_KEY=sk-or-v1-your-key-here
```

## Usage Guide

1. **Launch**: Run `bash start.sh` — opens `http://localhost:5173` automatically.
2. **Load a video**: Either click "Upload Video" to select a local file, or paste a direct video URL and click "Load URL" (the backend proxies it to avoid CORS/canvas tainting).
3. **Play the video**: Click play on the video controls. Detection starts automatically.
4. **Watch detections**: Bounding boxes with persistent track IDs appear over objects. Each class gets a distinct color.
5. **Filter classes**: Use the class filter panel on the right to toggle which COCO classes are detected/tracked.
6. **Count crossings**: Drag the green line endpoints to position the counting line across a lane or path. The ↑/↓ tally updates live as objects cross.
7. **View events**: The event log shows timestamped enter/cross/leave events with track IDs and classes.
8. **Generate AI report**: Click "Generate Report" to send the tracking summary to GLM 5.2 via OpenRouter. The report appears in the panel with per-request and session cost.
9. **Export CSV**: Click "Export CSV" to download all events as a CSV file.
10. **Heatmap**: Toggle the heatmap button to see accumulated centroid density overlaid on the video.

## Architecture

```
Browser (React/Vite/Tailwind)
  ├─ VideoPlayer     — <video> + overlay <canvas>, rVFC detection loop
  ├─ Tracker         — SORT-style IoU/centroid tracker (pure JS)
  ├─ LineCounter     — draggable virtual line, directional crossing tally
  ├─ EventLog        — timestamped events (enter/cross/leave)
  ├─ HUD             — live FPS, counts, class filter, sample-rate
  └─ ReportPanel     — GLM report + model switcher + cost readout
        │
        ▼  (fetch)
FastAPI backend (port 8000)
  ├─ POST /api/proxy-video  → downloads URL, serves same-origin
  ├─ POST /api/report       → relays summary to OpenRouter chat/completions
  ├─ GET  /api/models       → cached OpenRouter model list for switcher
  └─ GET  /api/health       → liveness + OpenRouter config status
```

### Why a backend at all?
1. **Video proxy** — cross-origin videos taint the canvas, blocking detection. The proxy serves remote videos same-origin.
2. **OpenRouter relay** — keeps your API key server-side; the frontend never sees it.
3. **Models list** — cached relay of OpenRouter `/models` for the model switcher.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, Vite 6, Tailwind CSS 3 |
| CV / Detection | @tensorflow-models/coco-ssd, @tensorflow/tfjs (WASM/CPU backend) |
| Tracking | Custom SORT-style IoU/centroid tracker (pure JS) |
| Backend | FastAPI, uvicorn, httpx |
| AI | GLM 5.2 (`z-ai/glm-5.2`) via OpenRouter |

## Project Structure

```
tracklab/
├── backend/
│   ├── main.py              # FastAPI app (proxy, report relay, models)
│   ├── requirements.txt     # Python deps
│   └── .env                 # OPENROUTER_API_KEY (you create this)
├── frontend/
│   ├── src/
│   │   ├── App.jsx          # Root app, layout, state orchestration
│   │   ├── main.jsx         # React entry point
│   │   ├── index.css        # Tailwind directives + custom styles
│   │   ├── components/
│   │   │   ├── VideoPlayer.jsx  # Video + canvas overlay, detection loop
│   │   │   ├── HUD.jsx          # Live stats, class filter, sample-rate
│   │   │   ├── EventLog.jsx     # Timestamped event timeline
│   │   │   └── ReportPanel.jsx  # GLM report + model switcher + cost
│   │   └── lib/
│   │       ├── tracker.js       # SORT-style IoU/centroid tracker
│   │       ├── lineCounter.js   # Line-crossing detection logic
│   │       ├── openrouter.js    # Frontend API client
│   │       └── colors.js        # Class color mapping
│   ├── tailwind.config.js   # Dark theme + emerald accent
│   ├── vite.config.js       # Vite config with API proxy
│   ├── postcss.config.js
│   ├── index.html
│   └── package.json
├── start.sh                 # One-command launcher
├── .env.example             # OPENROUTER_API_KEY template
├── plans/plan.md            # Project plan
└── README.md                # This file
```

## Notes

- **CPU-only**: Uses the `mobilenet_v2` base for better accuracy on CPU. Runs on the WASM backend with a plain-CPU fallback (no WebGL/GPU).
- **GLM 5.2**: Model ID `z-ai/glm-5.2` on OpenRouter (~$0.95/1M input, ~$3/1M output tokens, 1M context window).
- **No torch/CUDA** anywhere — all vision runs in-browser via TensorFlow.js.
- **Sample rate**: Adjustable from 1–30 fps. Lower rates = faster processing but choppier tracking. Default 10 fps.
- **Tracker**: Greedy IoU matching (threshold 0.15) with centroid-distance fallback (120px). Tracks age out after 45 missed frames. Box positions are lerped (0.6 new / 0.4 old) for smooth visual rendering.
