/**
 * HUD.jsx — Live statistics, auto-detected class filter, sample-rate control, crossing tally, live analysis.
 */
import { useState, useMemo } from 'react';
import { DEFAULT_CLASSES, ALL_COCO_CLASSES, classColor } from '../lib/colors.js';

export default function HUD({
  fps,
  activeCount,
  uniqueCount,
  crossingStats,
  classFilter,
  onClassToggle,
  onAddClass,
  sampleRate,
  onSampleRateChange,
  perClassCounts,
  detectedClasses,
}) {
  const [showAllClasses, setShowAllClasses] = useState(false);

  // Sort detected classes by count descending
  const sortedDetected = useMemo(() => {
    const arr = Array.from(detectedClasses || []);
    arr.sort((a, b) => (perClassCounts?.[b] || 0) - (perClassCounts?.[a] || 0));
    return arr;
  }, [detectedClasses, perClassCounts]);

  // Classes that are in ALL_COCO_CLASSES but not yet detected
  const undetectedClasses = useMemo(() => {
    return ALL_COCO_CLASSES.filter((c) => !detectedClasses?.has(c));
  }, [detectedClasses]);

  return (
    <div className="panel p-3 space-y-3">
      {/* Stats grid */}
      <div className="grid grid-cols-4 gap-2">
        <div className="bg-neutral-800/50 rounded-lg p-2 text-center">
          <div className="text-[10px] text-neutral-500 uppercase tracking-wider mb-0.5">FPS</div>
          <div className="stat-value text-accent-400 text-base">{fps}</div>
        </div>
        <div className="bg-neutral-800/50 rounded-lg p-2 text-center">
          <div className="text-[10px] text-neutral-500 uppercase tracking-wider mb-0.5">Active</div>
          <div className="stat-value text-white text-base">{activeCount}</div>
        </div>
        <div className="bg-neutral-800/50 rounded-lg p-2 text-center">
          <div className="text-[10px] text-neutral-500 uppercase tracking-wider mb-0.5">Unique</div>
          <div className="stat-value text-white text-base">{uniqueCount}</div>
        </div>
        <div className="bg-neutral-800/50 rounded-lg p-2 text-center">
          <div className="text-[10px] text-neutral-500 uppercase tracking-wider mb-0.5">Cross</div>
          <div className="stat-value text-accent-400 text-base">{crossingStats?.total || 0}</div>
        </div>
      </div>

      {/* Crossing tally */}
      <div className="flex gap-2">
        <div className="flex-1 bg-neutral-800/50 rounded-lg p-2 text-center">
          <div className="text-xl font-mono font-bold text-accent-400">↑ {crossingStats?.up || 0}</div>
          <div className="text-[10px] text-neutral-500 mt-0.5">Upward</div>
        </div>
        <div className="flex-1 bg-neutral-800/50 rounded-lg p-2 text-center">
          <div className="text-xl font-mono font-bold text-sky-400">↓ {crossingStats?.down || 0}</div>
          <div className="text-[10px] text-neutral-500 mt-0.5">Downward</div>
        </div>
      </div>

      {/* Sample rate slider */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs text-neutral-500 uppercase tracking-wider">Sample Rate</label>
          <span className="text-xs font-mono text-accent-400">{sampleRate} fps</span>
        </div>
        <input
          type="range"
          min="1"
          max="30"
          step="1"
          value={sampleRate}
          onChange={(e) => onSampleRateChange(Number(e.target.value))}
          className="w-full accent-accent-500"
        />
        <div className="flex justify-between text-[10px] text-neutral-600 mt-1">
          <span>1 fps (fast)</span>
          <span>30 fps (smooth)</span>
        </div>
      </div>

      {/* Class filter — auto-detected classes from the video */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-neutral-500 uppercase tracking-wider">Class Filter</span>
          {sortedDetected.length > 0 && (
            <span className="text-xs text-accent-400 font-mono">{sortedDetected.length} detected</span>
          )}
        </div>

        {sortedDetected.length === 0 ? (
          <div className="text-xs text-neutral-600 italic py-3 text-center bg-neutral-800/30 rounded-lg">
            Classes will appear here as objects are detected in the video…
          </div>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {sortedDetected.map((cls) => {
              const enabled = classFilter.has(cls);
              const count = perClassCounts?.[cls] || 0;
              return (
                <label
                  key={cls}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                    enabled ? 'bg-neutral-800' : 'hover:bg-neutral-800/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={() => onClassToggle(cls)}
                    className="w-3.5 h-3.5 accent-accent-500"
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: classColor(cls) }}
                  />
                  <span className={`text-sm flex-1 capitalize ${enabled ? 'text-neutral-200' : 'text-neutral-500'}`}>
                    {cls}
                  </span>
                  {count > 0 && (
                    <span className="text-xs font-mono text-accent-400 bg-accent-500/10 px-1.5 py-0.5 rounded">
                      {count}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        )}

        {/* Collapsible: all 80 COCO classes (for manual toggle) */}
        <button
          onClick={() => setShowAllClasses((v) => !v)}
          className="w-full mt-2 text-xs text-neutral-500 hover:text-neutral-400 transition-colors flex items-center justify-center gap-1 py-1.5"
        >
          {showAllClasses ? '▲ Hide' : '▼ Show all 80 classes'}
        </button>
        {showAllClasses && (
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 mt-1 border-t border-neutral-800 pt-2">
            {undetectedClasses.map((cls) => {
              const enabled = classFilter.has(cls);
              return (
                <label
                  key={cls}
                  className={`flex items-center gap-2 px-2 py-1 rounded-md cursor-pointer transition-colors ${
                    enabled ? 'bg-neutral-800' : 'hover:bg-neutral-800/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={() => onClassToggle(cls)}
                    className="w-3.5 h-3.5 accent-accent-500"
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0 opacity-50"
                    style={{ backgroundColor: classColor(cls) }}
                  />
                  <span className={`text-sm flex-1 capitalize ${enabled ? 'text-neutral-300' : 'text-neutral-600'}`}>
                    {cls}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Live analysis — per-class breakdown */}
      {sortedDetected.length > 0 && (
        <div>
          <div className="text-xs text-neutral-500 uppercase tracking-wider mb-2">Live Analysis</div>
          <div className="space-y-1.5">
            {sortedDetected.slice(0, 6).map((cls) => {
              const count = perClassCounts?.[cls] || 0;
              const maxCount = Math.max(...sortedDetected.map((c) => perClassCounts?.[c] || 0), 1);
              const pct = (count / maxCount) * 100;
              return (
                <div key={cls} className="flex items-center gap-2">
                  <span className="text-xs text-neutral-400 capitalize w-20 truncate">{cls}</span>
                  <div className="flex-1 h-2 bg-neutral-800 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: classColor(cls) }}
                    />
                  </div>
                  <span className="text-xs font-mono text-neutral-300 w-6 text-right">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
