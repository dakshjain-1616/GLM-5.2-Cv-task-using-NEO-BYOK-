/**
 * App.jsx — Root application: layout, state orchestration, video source controls.
 */
import { useState, useCallback, useRef, useEffect } from 'react';
import VideoPlayer from './components/VideoPlayer.jsx';
import HUD from './components/HUD.jsx';
import EventLog from './components/EventLog.jsx';
import ReportPanel from './components/ReportPanel.jsx';
import { DEFAULT_CLASSES } from './lib/colors.js';
import { proxyVideo, checkHealth } from './lib/openrouter.js';

export default function App() {
  // Video source
  const [videoSrc, setVideoSrc] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [sourceError, setSourceError] = useState(null);

  // Detection / tracking state
  const [modelReady, setModelReady] = useState(false);
  const [fps, setFps] = useState(0);
  const [tracks, setTracks] = useState([]);
  const [events, setEvents] = useState([]);
  const [crossingStats, setCrossingStats] = useState({ up: 0, down: 0, total: 0, crossings: [] });
  const [sampleRate, setSampleRate] = useState(10);
  const [line, setLine] = useState(null);
  const [uniqueCount, setUniqueCount] = useState(0);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [backendStatus, setBackendStatus] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false); // P5
  const [sidebarTab, setSidebarTab] = useState('hud'); // 'hud' | 'events' | 'report'

  // Class filter
  const [classFilter, setClassFilter] = useState(new Set(DEFAULT_CLASSES));
  // Auto-detected classes from the video (populated as detection runs)
  const [detectedClasses, setDetectedClasses] = useState(new Set());

  // Heatmap accumulator
  const heatmapRef = useRef([]);

  // Check backend health on mount
  useEffect(() => {
    checkHealth()
      .then((h) => setBackendStatus(h))
      .catch(() => setBackendStatus(null));
  }, []);

  // --- Track unique count ---
  const seenIdsRef = useRef(new Set());
  useEffect(() => {
    for (const tr of tracks) {
      seenIdsRef.current.add(tr.id);
    }
    setUniqueCount(seenIdsRef.current.size);
  }, [tracks]);

  // --- Per-class counts ---
  const perClassCounts = {};
  for (const tr of tracks) {
    perClassCounts[tr.class] = (perClassCounts[tr.class] || 0) + 1;
  }

  // --- Handlers ---
  const handleFileUpload = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSourceError(null);
    if (videoSrc?.startsWith('blob:')) URL.revokeObjectURL(videoSrc);
    const url = URL.createObjectURL(file);
    setVideoSrc(url);
    setEvents([]);
    setCrossingStats({ up: 0, down: 0, total: 0, crossings: [] });
    seenIdsRef.current.clear();
    heatmapRef.current = [];
    setDetectedClasses(new Set());
  }, [videoSrc]);

  const handleLoadUrl = useCallback(async () => {
    if (!urlInput.trim()) return;
    setLoadingUrl(true);
    setSourceError(null);
    try {
      const proxiedUrl = await proxyVideo(urlInput.trim());
      setVideoSrc(proxiedUrl);
      setEvents([]);
      setCrossingStats({ up: 0, down: 0, total: 0, crossings: [] });
      seenIdsRef.current.clear();
      heatmapRef.current = [];
      setDetectedClasses(new Set());
    } catch (err) {
      setSourceError(err.message);
    } finally {
      setLoadingUrl(false);
    }
  }, [urlInput]);

  const handleClassToggle = useCallback((cls) => {
    setClassFilter((prev) => {
      const next = new Set(prev);
      if (next.has(cls)) next.delete(cls);
      else next.add(cls);
      return next;
    });
  }, []);

  // Auto-detect classes: merge new classes from each frame into detectedClasses set
  const handleDetectedClasses = useCallback((frameClasses) => {
    setDetectedClasses((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const cls of frameClasses) {
        if (!next.has(cls)) {
          next.add(cls);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const handleEvents = useCallback((newEvents) => {
    setEvents((prev) => [...prev, ...newEvents].slice(-500));
  }, []);

  const handleTracks = useCallback((newTracks) => {
    setTracks(newTracks);
    // B3: Always accumulate heatmap data (not just when showHeatmap is true)
    for (const tr of newTracks) {
      if (tr.missed === 0 && tr.centroid) {
        heatmapRef.current.push(tr.centroid);
      }
    }
    if (heatmapRef.current.length > 5000) {
      heatmapRef.current = heatmapRef.current.slice(-5000);
    }
  }, []);

  // --- P3: Drag-and-drop file handler ---
  const handleFileDrop = useCallback((file) => {
    if (!file) return;
    setSourceError(null);
    if (videoSrc?.startsWith('blob:')) URL.revokeObjectURL(videoSrc);
    const url = URL.createObjectURL(file);
    setVideoSrc(url);
    setEvents([]);
    setCrossingStats({ up: 0, down: 0, total: 0, crossings: [] });
    seenIdsRef.current.clear();
    heatmapRef.current = [];
    setDetectedClasses(new Set());
  }, [videoSrc]);

  // --- CSV Export ---
  const handleExportCSV = useCallback(() => {
    const rows = [['Type', 'TrackID', 'Class', 'Direction', 'Timestamp', 'Time']];
    for (const ev of events) {
      rows.push([ev.type, ev.trackId, ev.class || '', ev.direction || '', ev.timestamp.toFixed(2), ev.time]);
    }
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tracklab_events_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [events]);

  return (
    <div className="h-screen flex flex-col bg-neutral-950 overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between px-5 py-2 border-b border-neutral-800 bg-neutral-900/50 backdrop-blur flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-accent-400 to-accent-600 flex items-center justify-center">
            <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-bold text-neutral-100 leading-tight">TrackLab</h1>
            <p className="text-xs text-neutral-500 leading-tight">CV Video Tracking Studio</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          {/* Backend status */}
          <div className="flex items-center gap-2 text-xs">
            <span className={`w-2 h-2 rounded-full ${backendStatus?.status === 'ok' ? 'bg-accent-500' : 'bg-neutral-600'} animate-pulse-slow`}></span>
            <span className="text-neutral-500">
              {backendStatus ? (backendStatus.openrouter_configured ? 'AI Ready' : 'Backend OK · No API Key') : 'Backend Offline'}
            </span>
          </div>
          {/* Model status */}
          <div className="flex items-center gap-2 text-xs">
            <span className={`w-2 h-2 rounded-full ${modelReady ? 'bg-accent-500' : 'bg-amber-500'} animate-pulse-slow`}></span>
            <span className="text-neutral-500">{modelReady ? 'Model Loaded' : 'Loading Model…'}</span>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 flex gap-3 p-3 overflow-hidden">
        {/* Left: video stage */}
        <div className="flex-1 flex flex-col gap-2 min-w-0">
          {/* Source controls */}
          <div className="panel p-2 flex items-center gap-2 flex-shrink-0">
            <label className="btn-ghost cursor-pointer flex items-center gap-2 text-sm">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              Upload Video
              <input type="file" accept="video/*" onChange={handleFileUpload} className="hidden" />
            </label>
            <div className="flex-1 flex items-center gap-2 min-w-[200px]">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLoadUrl()}
                placeholder="Paste direct video URL…"
                className="flex-1 bg-neutral-800 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 focus:outline-none focus:border-accent-500"
              />
              <button onClick={handleLoadUrl} disabled={loadingUrl || !urlInput.trim()} className="btn-accent text-sm">
                {loadingUrl ? 'Loading…' : 'Load URL'}
              </button>
            </div>
            <button onClick={handleExportCSV} disabled={events.length === 0} className="btn-ghost text-sm flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Export CSV
            </button>
            <button
              onClick={() => setShowHeatmap((v) => !v)}
              className={`btn text-sm flex items-center gap-2 ${showHeatmap ? 'bg-accent-600 text-white' : 'btn-ghost'}`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 18.657A8 8 0 016.343 7.343S7 9 9 10c0-2 .5-5 2.986-7C14 5 16.09 5.24 17 7.343 18.657 11 18 12 17.657 18.657z" />
              </svg>
              Heatmap
            </button>
          </div>

          {sourceError && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 text-sm text-red-400">
              ⚠ {sourceError}
            </div>
          )}

          {/* Video player — P1: emerald glow on video stage */}
          <div className="flex-1 min-h-0 panel overflow-hidden shadow-[0_0_50px_-12px_rgba(16,185,129,0.2)]">
            <VideoPlayer
              videoSrc={videoSrc}
              classFilter={classFilter}
              sampleRate={sampleRate}
              line={line}
              onLineChange={setLine}
              onTracks={handleTracks}
              onEvents={handleEvents}
              onCrossings={setCrossingStats}
              onFPS={setFps}
              onModelReady={setModelReady}
              onDetectedClasses={handleDetectedClasses}
              heatmapData={heatmapRef.current}
              showHeatmap={showHeatmap}
              onFileDrop={handleFileDrop}
            />
          </div>
        </div>

        {/* Right: sidebar — tabbed to fit viewport, collapsible */}
        <div className={`${sidebarCollapsed ? 'w-10' : 'w-80'} flex flex-col flex-shrink-0 transition-all duration-200 relative`}>
          <button
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="absolute -left-3 top-3 z-30 w-6 h-6 rounded-full bg-neutral-800 border border-neutral-700 text-neutral-400 hover:text-white flex items-center justify-center text-xs"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? '◀' : '▶'}
          </button>
          {!sidebarCollapsed && (
            <>
              {/* Tab bar */}
              <div className="flex gap-1 mb-2 flex-shrink-0">
                {[
                  { id: 'hud', label: 'Stats', icon: '📊' },
                  { id: 'events', label: 'Events', icon: '📋', badge: events.length },
                  { id: 'report', label: 'Report', icon: '🤖' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setSidebarTab(tab.id)}
                    className={`flex-1 px-2 py-2 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
                      sidebarTab === tab.id
                        ? 'bg-accent-600 text-white'
                        : 'bg-neutral-800/50 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200'
                    }`}
                  >
                    <span>{tab.icon}</span>
                    {tab.label}
                    {tab.badge != null && tab.badge > 0 && (
                      <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                        sidebarTab === tab.id ? 'bg-white/20' : 'bg-neutral-700'
                      }`}>{tab.badge}</span>
                    )}
                  </button>
                ))}
              </div>

              {/* Tab content — fills remaining height, internal scroll */}
              <div className="flex-1 min-h-0 overflow-hidden">
                {sidebarTab === 'hud' && (
                  <div className="h-full overflow-y-auto pr-1">
                    <HUD
                      fps={fps}
                      activeCount={tracks.filter((t) => t.missed === 0).length}
                      uniqueCount={uniqueCount}
                      crossingStats={crossingStats}
                      classFilter={classFilter}
                      onClassToggle={handleClassToggle}
                      sampleRate={sampleRate}
                      onSampleRateChange={setSampleRate}
                      perClassCounts={perClassCounts}
                      detectedClasses={detectedClasses}
                    />
                  </div>
                )}
                {sidebarTab === 'events' && (
                  <div className="h-full">
                    <EventLog events={events} />
                  </div>
                )}
                {sidebarTab === 'report' && (
                  <div className="h-full overflow-y-auto pr-1">
                    <ReportPanel
                      events={events}
                      tracks={tracks}
                      crossingStats={crossingStats}
                      perClassCounts={perClassCounts}
                      uniqueCount={uniqueCount}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
