/**
 * VideoPlayer.jsx — Video element + canvas overlay with COCO-SSD detection loop.
 *
 * Loads the COCO-SSD model, runs detection via requestVideoFrameCallback,
 * feeds detections through the SORT-style tracker, checks line crossings,
 * and draws annotated boxes + track IDs on the canvas overlay.
 */
import { useRef, useEffect, useCallback, useState } from 'react';
import { createTracker } from '../lib/tracker.js';
import { createLineCounter } from '../lib/lineCounter.js';
import { classColor } from '../lib/colors.js';

export default function VideoPlayer({
  videoSrc,
  classFilter,
  sampleRate,
  line,
  onLineChange,
  onTracks,
  onEvents,
  onCrossings,
  onFPS,
  onModelReady,
  onDetectedClasses,
  heatmapData,
  showHeatmap,
  onFileDrop,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const stageRef = useRef(null); // wrapper around video+canvas for alignment (B1)
  const modelRef = useRef(null);
  const trackerRef = useRef(null);
  const lineCounterRef = useRef(null);
  const rVFCRef = useRef(null);
  const lastDetectTimeRef = useRef(0);
  const fpsCounterRef = useRef({ frames: 0, lastTime: performance.now() });
  const knownTrackIdsRef = useRef(new Set());
  const lineDragRef = useRef(null); // which endpoint is being dragged
  const [modelLoading, setModelLoading] = useState(false);
  const [error, setError] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  // --- Load model on mount ---
  useEffect(() => {
    let cancelled = false;
    async function loadModel() {
      setModelLoading(true);
      setError(null);
      try {
        // Dynamic import — defers the 2.3MB TF.js bundle so the UI renders instantly
        const tf = await import('@tensorflow/tfjs');
        await import('@tensorflow/tfjs-backend-cpu');
        await import('@tensorflow/tfjs-backend-wasm').catch(() => {});
        const cocoSsd = await import('@tensorflow-models/coco-ssd');
        await tf.setBackend('wasm').catch(() => tf.setBackend('cpu'));
        await tf.ready();
        const model = await cocoSsd.load({ base: 'mobilenet_v2' });
        if (cancelled) return;
        modelRef.current = model;
        trackerRef.current = createTracker({ maxAge: 45, minIoU: 0.15, maxCentroidDist: 120 });
        lineCounterRef.current = createLineCounter({ cooldownMs: 800 });
        setModelLoading(false);
        onModelReady?.(true);
      } catch (err) {
        console.error('Model load error:', err);
        setError(`Failed to load COCO-SSD model: ${err.message}`);
        setModelLoading(false);
      }
    }
    loadModel();
    return () => { cancelled = true; };
  }, []);

  // --- Reset tracker when video source changes ---
  useEffect(() => {
    if (trackerRef.current) trackerRef.current.reset();
    if (lineCounterRef.current) lineCounterRef.current.reset();
    knownTrackIdsRef.current.clear();
  }, [videoSrc]);

  // --- B5: Cleanup rVFC on unmount ---
  useEffect(() => {
    return () => {
      const video = videoRef.current;
      if (video && video.cancelVideoFrameCallback && typeof rVFCRef.current === 'number') {
        video.cancelVideoFrameCallback(rVFCRef.current);
      } else if (typeof rVFCRef.current === 'number') {
        clearInterval(rVFCRef.current);
      }
    };
  }, []);

  // --- E2: Spacebar play/pause ---
  useEffect(() => {
    function handleKeydown(e) {
      if (e.code !== 'Space') return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const video = videoRef.current;
      if (!video || !videoSrc) return;
      e.preventDefault();
      if (video.paused) video.play();
      else video.pause();
    }
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [videoSrc]);

  // --- E1: Fullscreen change listener ---
  useEffect(() => {
    function handleFsChange() {
      setIsFullscreen(document.fullscreenElement !== null);
    }
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // --- Canvas sizing ---
  const resizeCanvas = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (w && h) {
      canvas.width = w;
      canvas.height = h;
    }
  }, []);

  // --- Detection loop ---
  const detectFrame = useCallback(async (now, metadata) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const model = modelRef.current;
    if (!video || !canvas || !model || video.paused || video.ended) {
      return;
    }

    // Throttle by sample rate
    const mediaTime = metadata?.mediaTime ?? video.currentTime;
    const minInterval = 1 / sampleRate;
    if (mediaTime - lastDetectTimeRef.current < minInterval) {
      // Re-register and skip
      if (video.requestVideoFrameCallback) {
        rVFCRef.current = video.requestVideoFrameCallback(detectFrameRef.current);
      }
      return;
    }
    lastDetectTimeRef.current = mediaTime;

    try {
      // Run detection (maxBoxes=50, minScore=0.35 — lower threshold catches partial/occluded objects)
      const detections = await model.detect(video, 50, 0.35);

      // Auto-detect classes: report ALL classes seen in this frame
      const frameClasses = new Set(detections.map((d) => d.class));
      if (frameClasses.size > 0) {
        onDetectedClasses?.(frameClasses);
      }

      // Track ALL detections (don't filter before tracking — class filter only controls visibility)
      const tracks = trackerRef.current.update(detections);

      // Check line crossings — B4: pass video.currentTime as videoTime
      if (line && lineCounterRef.current) {
        const newCrossings = lineCounterRef.current.check(tracks, line, video.currentTime);
        if (newCrossings.length > 0) {
          const events = newCrossings.map((c) => ({
            type: 'cross',
            trackId: c.trackId,
            class: c.class,
            direction: c.direction,
            timestamp: c.timestamp, // now video.currentTime, not performance.now()
            time: new Date().toLocaleTimeString(),
          }));
          onEvents?.(events);
        }
      }

      // Track enter/leave events
      const currentIds = new Set(tracks.map((t) => t.id));
      const newEvents = [];
      for (const id of currentIds) {
        if (!knownTrackIdsRef.current.has(id)) {
          const tr = tracks.find((t) => t.id === id);
          newEvents.push({
            type: 'enter',
            trackId: id,
            class: tr?.class || 'unknown',
            timestamp: video.currentTime,
            time: new Date().toLocaleTimeString(),
          });
        }
      }
      for (const id of knownTrackIdsRef.current) {
        if (!currentIds.has(id)) {
          newEvents.push({
            type: 'leave',
            trackId: id,
            class: '',
            timestamp: video.currentTime,
            time: new Date().toLocaleTimeString(),
          });
        }
      }
      knownTrackIdsRef.current = currentIds;
      if (newEvents.length > 0) onEvents?.(newEvents);

      // Draw — classFilter only controls VISIBILITY, not tracking
      drawOverlay(canvas, tracks, line, classFilter);

      // Callbacks — B6: onCrossings called ONCE per frame (not twice)
      onTracks?.(tracks);
      onCrossings?.(lineCounterRef.current?.getStats());

      // FPS
      const fc = fpsCounterRef.current;
      fc.frames++;
      const elapsed = performance.now() - fc.lastTime;
      if (elapsed >= 1000) {
        onFPS?.(Math.round((fc.frames * 1000) / elapsed));
        fc.frames = 0;
        fc.lastTime = performance.now();
      }
    } catch (err) {
      console.error('Detection error:', err);
    }

    // Schedule next frame — B2: use detectFrameRef to always call latest version
    if (video.requestVideoFrameCallback) {
      rVFCRef.current = video.requestVideoFrameCallback(detectFrameRef.current);
    }
  }, [classFilter, sampleRate, line, onTracks, onEvents, onCrossings, onFPS, onDetectedClasses, showHeatmap, heatmapData]);

  // --- B2: detectFrameRef always points to latest detectFrame ---
  const detectFrameRef = useRef(detectFrame);
  useEffect(() => {
    detectFrameRef.current = detectFrame;
  });

  // --- Start/stop detection loop on play/pause ---
  const handlePlay = useCallback(() => {
    setIsPlaying(true);
    resizeCanvas();
    const video = videoRef.current;
    if (!video) return;
    if (video.requestVideoFrameCallback) {
      rVFCRef.current = video.requestVideoFrameCallback(detectFrameRef.current);
    } else {
      // Fallback to interval
      const interval = setInterval(() => {
        if (video.paused || video.ended) return;
        detectFrameRef.current(performance.now(), { mediaTime: video.currentTime });
      }, 1000 / sampleRate);
      rVFCRef.current = interval;
    }
  }, [resizeCanvas, sampleRate]);

  const handlePause = useCallback(() => {
    setIsPlaying(false);
    const video = videoRef.current;
    if (!video) return;
    if (video.cancelVideoFrameCallback && typeof rVFCRef.current === 'number') {
      video.cancelVideoFrameCallback(rVFCRef.current);
    } else if (typeof rVFCRef.current === 'number') {
      // it's an interval ID
      clearInterval(rVFCRef.current);
    }
  }, []);

  // --- Draw overlay ---
  function drawOverlay(canvas, tracks, line, activeClassFilter) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // B3: Draw heatmap BEFORE tracks
    if (showHeatmap && heatmapData && heatmapData.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const pt of heatmapData) {
        const radius = Math.max(15, canvas.width / 50);
        const grad = ctx.createRadialGradient(pt[0], pt[1], 0, pt[0], pt[1], radius);
        grad.addColorStop(0, 'rgba(16, 185, 129, 0.08)');
        grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw tracks — only draw classes enabled in the filter (visibility only)
    for (const tr of tracks) {
      if (tr.missed > 0) continue; // skip lost tracks in drawing
      if (activeClassFilter && activeClassFilter.size > 0 && !activeClassFilter.has(tr.class)) continue; // hidden by filter
      const [x, y, w, h] = tr.bbox;
      const color = classColor(tr.class);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, canvas.width / 400);
      ctx.strokeRect(x, y, w, h);

      // Label background
      const label = `#${tr.id} ${tr.class} ${Math.round(tr.score * 100)}%`;
      ctx.font = `${Math.max(12, canvas.width / 60)}px 'JetBrains Mono', monospace`;
      const textW = ctx.measureText(label).width;
      const fontSize = Math.max(12, canvas.width / 60);
      ctx.fillStyle = color;
      ctx.fillRect(x, y - fontSize - 4, textW + 8, fontSize + 4);
      ctx.fillStyle = '#000';
      ctx.fillText(label, x + 4, y - 4);

      // Centroid dot
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(tr.centroid[0], tr.centroid[1], 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw counting line
    if (line) {
      const [p1, p2] = line;
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = Math.max(3, canvas.width / 300);
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Endpoints (draggable handles)
      for (const p of [p1, p2]) {
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(p[0], p[1], 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Direction labels
      const midX = (p1[0] + p2[0]) / 2;
      const midY = (p1[1] + p2[1]) / 2;
      ctx.fillStyle = '#10b981';
      ctx.font = `${Math.max(14, canvas.width / 50)}px 'JetBrains Mono', monospace`;
      ctx.fillText('↑', midX - 20, midY - 10);
      ctx.fillText('↓', midX + 12, midY - 10);
    }
  }

  // --- Line dragging ---
  const getCanvasPos = useCallback((e) => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return [(e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY];
  }, []);

  const handleMouseDown = useCallback((e) => {
    if (!line) return;
    const pos = getCanvasPos(e);
    // Check if near an endpoint
    for (let i = 0; i < 2; i++) {
      const p = line[i];
      const dx = pos[0] - p[0];
      const dy = pos[1] - p[1];
      if (Math.sqrt(dx * dx + dy * dy) < 20) {
        lineDragRef.current = i;
        return;
      }
    }
  }, [line, getCanvasPos]);

  const handleMouseMove = useCallback((e) => {
    if (lineDragRef.current === null || !line) return;
    const pos = getCanvasPos(e);
    const newLine = [...line];
    newLine[lineDragRef.current] = pos;
    onLineChange?.(newLine);
  }, [line, getCanvasPos, onLineChange]);

  const handleMouseUp = useCallback(() => {
    lineDragRef.current = null;
  }, []);

  // --- Default line position when video loads ---
  const handleLoadedMetadata = useCallback(() => {
    resizeCanvas();
    const video = videoRef.current;
    if (!line && video.videoWidth) {
      const cx = video.videoWidth / 2;
      onLineChange?.([[cx, video.videoHeight * 0.2], [cx, video.videoHeight * 0.8]]);
    }
  }, [line, onLineChange, resizeCanvas]);

  // --- E1: Fullscreen toggle ---
  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      stage.requestFullscreen();
    }
  }, []);

  // --- P3: Drag-and-drop file support ---
  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    setDragOver(true);
  }, []);
  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    setDragOver(false);
  }, []);
  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('video/') && onFileDrop) {
      onFileDrop(file);
    }
  }, [onFileDrop]);

  return (
    <div ref={containerRef} className="relative w-full h-full flex items-center justify-center bg-black rounded-xl overflow-hidden">
      {modelLoading && (
        <div className="absolute inset-0 flex items-center justify-center z-20 bg-neutral-950/80">
          <div className="text-center">
            <div className="inline-block w-10 h-10 border-3 border-accent-500 border-t-transparent rounded-full animate-spin mb-3"></div>
            <p className="text-neutral-400 text-sm">Loading COCO-SSD model…</p>
          </div>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center z-20 bg-neutral-950/80">
          <div className="text-center max-w-md p-6">
            <p className="text-red-400 font-medium mb-2">Model Error</p>
            <p className="text-neutral-400 text-sm">{error}</p>
          </div>
        </div>
      )}
      {!videoSrc && !modelLoading && (
        <div
          className={`absolute inset-0 flex items-center justify-center z-10 transition-colors ${dragOver ? 'bg-accent-500/10' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className={`text-center text-neutral-600 border-2 border-dashed rounded-2xl p-12 transition-colors ${dragOver ? 'border-accent-500 bg-accent-500/5' : 'border-neutral-800'}`}>
            <svg className="w-24 h-24 mx-auto mb-4 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
            <p className="text-xl font-medium text-neutral-400">Upload a video or paste a URL</p>
            <p className="text-sm mt-2 text-neutral-600">or drag and drop a video file here</p>
            <p className="text-xs mt-4 text-neutral-700">Detection runs entirely in your browser · CPU-only</p>
          </div>
        </div>
      )}
      {videoSrc && (
        <div
          ref={stageRef}
          className="relative flex items-center justify-center w-full h-full"
        >
          {/* B1: video and canvas in same relative wrapper, both object-contain */}
          <video
            ref={videoRef}
            src={videoSrc}
            onPlay={handlePlay}
            onPause={handlePause}
            onLoadedMetadata={handleLoadedMetadata}
            className="max-w-full max-h-full"
            controls
            playsInline
          />
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            className="absolute inset-0 w-full h-full object-contain cursor-pointer"
            style={{ pointerEvents: 'auto' }}
          />
          {/* Play-to-start prompt — shown when video is loaded but not playing */}
          {!isPlaying && !modelLoading && (
            <div
              className="absolute inset-0 flex items-center justify-center z-20 bg-black/40 cursor-pointer"
              onClick={() => videoRef.current?.play()}
            >
              <div className="text-center">
                <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-accent-600/90 hover:bg-accent-500 flex items-center justify-center transition-all hover:scale-110 shadow-lg shadow-accent-900/50">
                  <svg className="w-10 h-10 text-white ml-1" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
                <p className="text-neutral-200 text-lg font-medium">Press play to start detection</p>
                <p className="text-neutral-400 text-sm mt-1">Tracking and counting begin when the video plays</p>
                <p className="text-neutral-600 text-xs mt-3">Tip: press <kbd className="px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-300 font-mono text-[10px]">Space</kbd> to toggle play/pause</p>
              </div>
            </div>
          )}
          {/* E1: Fullscreen toggle button */}
          <button
            onClick={toggleFullscreen}
            className="absolute top-3 right-3 z-30 w-9 h-9 rounded-lg bg-neutral-900/70 hover:bg-neutral-800 text-neutral-300 hover:text-white flex items-center justify-center transition-all backdrop-blur opacity-0 hover:opacity-100 group-hover:opacity-100"
            style={{ opacity: 0.7 }}
            title="Toggle fullscreen"
          >
            {isFullscreen ? (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 9V4.5M9 9H4.5M9 9L3.5 3.5M15 9V4.5M15 9h4.5M15 9l5.5-5.5M9 15v4.5M9 15H4.5M9 15l-5.5 5.5M15 15v4.5M15 15h4.5M15 15l5.5 5.5" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
              </svg>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
