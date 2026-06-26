# TrackLab — In-Browser CV Video Tracking Studio

## Goal
A localhost app where a user uploads a video or pastes a direct video URL, sees TensorFlow.js COCO-SSD detection with persistent track IDs drawn over the video, counts objects and tallies directional line crossings, and gets a plain-language activity report from GLM 5.2 (via OpenRouter). CPU-only, zero install beyond npm/pip.

## Research Summary
- **GLM 5.2 on OpenRouter**: model ID `z-ai/glm-5.2`. Pricing ~$0.95/1M input, ~$3/1M output tokens. 1M context, 32K max output. Confirmed at https://openrouter.ai/z-ai/glm-5.2.
- **OpenRouter API**: OpenAI-compatible. Base `https://openrouter.ai/api/v1`. `POST /chat/completions` with `Authorization: Bearer <key>`. Response includes `usage.prompt_tokens` / `usage.completion_tokens` (native tokenizer). `GET /models` returns all models with `pricing.prompt` / `pricing.completion` (per-token USD strings) for the live model switcher + cost readout.
- **COCO-SSD** (`@tensorflow-models/coco-ssd`): `cocoSsd.load({base:'lite_mobilenet_v2'})` → `model.detect(videoEl, maxBoxes, minScore)` returns `[{bbox:[x,y,w,h], class, score}]`. 80 COCO classes. Runs on CPU via `@tensorflow/tfjs` WebGL/WASM backend. `@tensorflow/tfjs-backend-cpu` as guaranteed fallback.
- **requestVideoFrameCallback**: `video.requestVideoFrameCallback(cb)` fires per composited frame; `cb(now, metadata)` gives `metadata.mediaTime`. Use it to drive the detection loop with a sample-rate throttle (compare mediaTime delta against 1/targetFPS). Fallback to `setInterval` if rVFC unavailable.
- **Canvas taint / CORS**: drawing a cross-origin video to canvas taints it and blocks `getImageData`. The FastAPI URL proxy downloads the remote video and serves it same-origin so canvas stays clean. Uploaded files are served same-origin already.

## Approach
**Frontend (React + Vite + Tailwind)** is the hero — all CV runs in-browser. **Backend (FastAPI)** is minimal: a URL proxy endpoint and an OpenRouter relay (keeps the API key server-side, avoids CORS, lets the frontend stay key-free). One `start.sh` launches both and opens the browser.

### Architecture
```
Browser (React/Vite)
  ├─ VideoPlayer  — <video> + overlay <canvas>, rVFC detection loop
  ├─ Tracker      — SORT-style IoU/centroid tracker (pure JS module)
  ├─ LineCounter  — draggable virtual line, directional crossing tally
  ├─ EventLog     — timestamped events (enter/cross/leave)
  ├─ HUD          — live FPS, counts, class filter, sample-rate slider
  └─ ReportPanel  — GLM activity report + model switcher + cost readout
        │
        ▼  (fetch)
FastAPI backend
  ├─ POST /api/proxy-video  → downloads URL, serves /proxy/<id>.mp4 same-origin
  ├─ POST /api/report       → relays structured summary to OpenRouter chat/completions
  └─ GET  /api/models       → relays OpenRouter /models (cached) for switcher
```

### Tracker design (SORT-style, pure JS)
- Maintain `tracks: Map<id, {bbox, class, history, age, missed}>`.
- Each frame: match new detections to existing tracks by IoU (greedy, descending). Unmatched detections → new track (incrementing ID). Unmatched tracks → `missed++`; remove after `maxAge` (e.g. 30 frames).
- Store last N centroid positions per track for direction vector (line-crossing logic) and dwell-time estimation.
- Line crossing: when a track's centroid segment intersects the user line, register a crossing with direction (sign of cross-product) and timestamp. Dedupe by track+line within a cooldown.

### GLM report payload (structured → natural language)
Send a JSON summary: `{countsPerClass, totalUniqueTracks, lineCrossings:[{trackId,class,direction,timestamp}], dwellTimes, durationSec, peakWindow}`. System prompt instructs the model to produce a readable activity report (what happened, peak windows, notable events, anomalies). Display in a polished report panel with markdown rendering.

### Cost readout (BYOK, same as eval tool)
- Per-request: `usage.prompt_tokens * pricing.prompt + usage.completion_tokens * pricing.completion` → USD.
- Session total: accumulate across requests, show in HUD.
- Model switcher: dropdown populated from `GET /api/models`, showing model ID + per-1M-token pricing. Default `z-ai/glm-5.2`.

### Visual design
- Dark theme, single accent color (emerald/teal — not default Tailwind blue). Video-first layout: annotated canvas is the hero, full-screen capable.
- HUD overlays: live FPS, active count, total unique, crossing tally (↑/↓). Smooth box animation (lerp bbox positions between frames to reduce jitter).
- Event timeline: scrollable, color-coded by event type. Report panel: slide-in card with markdown.
- Strong typography (Inter), generous spacing, crafted counters with monospace digits.

## Subtasks

### Phase 1 — Project scaffold & backend
1. **Scaffold repo structure** — create `backend/`, `frontend/`, `start.sh`, `README.md`, `.env.example`. Vite React app in `frontend/`, FastAPI app in `backend/`. (verify: `ls` shows structure, `package.json` + `requirements.txt` present)
2. **FastAPI backend** — `backend/main.py` with: `POST /api/proxy-video` (download URL → serve same-origin), `POST /api/report` (relay to OpenRouter chat/completions, return text + usage), `GET /api/models` (relay+cache OpenRouter /models). Load `OPENROUTER_API_KEY` from env; clear 400/500 errors if missing. (verify: `uvicorn` starts, `curl /api/models` returns JSON, `/api/report` returns a report for a mock payload)
3. **start.sh launcher** — installs npm + pip deps if missing, starts backend (uvicorn) and frontend (vite) in background, opens browser to localhost:5173. (verify: `bash start.sh` brings up both servers)

### Phase 2 — Frontend core & CV pipeline
4. **Frontend scaffold + Tailwind theme** — Vite React app, Tailwind configured with dark theme + emerald accent, Inter font, base layout shell (header, video stage, side panels). (verify: `npm run dev` shows styled shell)
5. **VideoPlayer component** — `<video>` element with upload + URL input, overlay `<canvas>` sized to video, fullscreen toggle. Wire URL input to `/api/proxy-video`. (verify: upload a video → plays; URL → proxies and plays)
6. **COCO-SSD detection loop** — load model on mount, `requestVideoFrameCallback` loop with sample-rate throttle, downscale input for speed, draw boxes on canvas (color by class, label class+score). Show live processing FPS. (verify: play a traffic video → boxes appear on vehicles/people, FPS counter updates)
7. **Tracker module** — pure-JS SORT-style IoU/centroid tracker with persistent IDs, short history per track, lerp smoothing for box drawing. (verify: boxes show stable IDs that follow objects across frames, not flickering)
8. **Class filter + HUD** — multi-select of COCO classes (default person/car/truck/bus/bicycle/motorcycle), filter detections before tracking. HUD with live counts (active per class, total unique). (verify: toggling a class off removes its boxes and from counts)
9. **Line-crossing counter** — draggable line on canvas (two endpoints), directional crossing detection via centroid-segment intersection, live ↑/↓ tally HUD. (verify: drag line across a lane, vehicles crossing increment the correct direction)
10. **Event log** — timestamped events (entered frame, crossed line w/ direction, left frame) with track ID + class, scrollable timeline. (verify: events appear in real time as objects enter/cross/leave)

### Phase 3 — GLM report layer
11. **Report panel + model switcher** — "Generate Report" button sends structured summary to `/api/report`, renders markdown response in a slide-in panel. Model switcher dropdown from `/api/models` with pricing. Per-request + session cost readout. (verify: with OPENROUTER_API_KEY set, clicking generate produces a readable activity report; cost updates; switching model changes the model used)

### Phase 4 — Polish & nice-to-haves
12. **Polish pass** — smooth box animation, responsive layout, fullscreen demo mode, loading states, error toasts (esp. missing API key), graceful handling of large/slow videos (cap resolution, drop frames if behind). (verify: UI looks premium, no freezes on a long video)
13. **CSV export** — export tracks + events as CSV. (verify: downloads a valid CSV)
14. **Activity heatmap** — accumulate centroid positions, render a translucent heatmap overlay toggle. (verify: toggle shows heat concentration over time)

## Deliverables
| File Path | Description |
|-----------|-------------|
| `/home/azureuser/glm5_22222/backend/main.py` | FastAPI: video proxy, OpenRouter report relay, models list |
| `/home/azureuser/glm5_22222/backend/requirements.txt` | Python deps (fastapi, uvicorn, httpx, python-dotenv) |
| `/home/azureuser/glm5_22222/frontend/src/App.jsx` | Root app, layout, state orchestration |
| `/home/azureuser/glm5_22222/frontend/src/components/VideoPlayer.jsx` | Video + canvas overlay, detection loop |
| `/home/azureuser/glm5_22222/frontend/src/lib/tracker.js` | SORT-style IoU/centroid tracker |
| `/home/azureuser/glm5_22222/frontend/src/lib/lineCounter.js` | Line-crossing detection logic |
| `/home/azureuser/glm5_22222/frontend/src/components/HUD.jsx` | Live FPS, counts, class filter, sample-rate |
| `/home/azureuser/glm5_22222/frontend/src/components/EventLog.jsx` | Timestamped event timeline |
| `/home/azureuser/glm5_22222/frontend/src/components/ReportPanel.jsx` | GLM report display + model switcher + cost |
| `/home/azureuser/glm5_22222/frontend/src/lib/openrouter.js` | Frontend API client for backend endpoints |
| `/home/azureuser/glm5_22222/frontend/tailwind.config.js` | Dark theme + emerald accent config |
| `/home/azureuser/glm5_22222/start.sh` | One-command launcher (install + start both + open browser) |
| `/home/azureuser/glm5_22222/.env.example` | OPENROUTER_API_KEY template |
| `/home/azureuser/glm5_22222/README.md` | Setup, usage, architecture docs |

## Evaluation Criteria
- Runs on CPU-only machine; UI on localhost via `bash start.sh`
- Upload or URL a traffic/street video → boxes with persistent track IDs follow vehicles and people
- Class filter works (toggle classes on/off)
- Draggable counting line works with live directional tally (↑/↓)
- GLM 5.2 produces a readable activity report from tracked results; model switchable with per-request + session cost shown
- Detection/tracking work without OPENROUTER_API_KEY (report feature shows clear error)
- No tab freezes on large/slow videos (frame sampling + resolution cap)

## Notes
- **OPENROUTER_API_KEY**: must be in `backend/.env` (or exported). Detection/tracking are fully functional without it; only the report feature requires it.
- **CPU-only**: COCO-SSD `lite_mobilenet_v2` base is the lightest; WASM backend preferred over WebGL for CPU. Downscale input to ≤480px width for speed.
- **No torch/CUDA** anywhere — all vision is TF.js in-browser.
- **YOLO seam**: tracker and detector are decoupled (`detect(videoEl) → detections[]`); swapping COCO-SSD for onnxruntime-web YOLO only requires implementing the same `detect()` interface. Not built now, but the seam is clean.
