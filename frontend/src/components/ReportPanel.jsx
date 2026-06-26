/**
 * ReportPanel.jsx — GLM activity report generation + model switcher + cost readout.
 */
import { useState, useEffect } from 'react';
import { fetchModels, generateReport, calculateCost } from '../lib/openrouter.js';

export default function ReportPanel({ events, tracks, crossingStats, perClassCounts, uniqueCount }) {
  const [models, setModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState('z-ai/glm-5.2');
  const [report, setReport] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastUsage, setLastUsage] = useState(null);
  const [sessionCost, setSessionCost] = useState(0);
  const [sessionTokens, setSessionTokens] = useState({ prompt: 0, completion: 0 });
  const [modelSearch, setModelSearch] = useState(''); // E3
  const [copied, setCopied] = useState(false); // E4

  useEffect(() => {
    fetchModels()
      .then((data) => {
        setModels(data);
        // Ensure GLM 5.2 is present
        if (!data.find((m) => m.id === 'z-ai/glm-5.2')) {
          setModels([{ id: 'z-ai/glm-5.2', name: 'GLM 5.2', pricing: { prompt: '0.00000095', completion: '0.000003' } }, ...data]);
        }
      })
      .catch(() => {
        setModels([{ id: 'z-ai/glm-5.2', name: 'GLM 5.2', pricing: { prompt: '0.00000095', completion: '0.000003' } }]);
      });
  }, []);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    setReport('');

    // Build structured summary
    const summary = {
      sessionInfo: {
        totalEvents: events.length,
        totalUniqueTracks: uniqueCount,
        durationSec: events.length > 0 ? events[events.length - 1].timestamp : 0,
      },
      countsPerClass: perClassCounts,
      lineCrossings: crossingStats?.crossings?.map((c) => ({
        trackId: c.trackId,
        class: c.class,
        direction: c.direction,
        timestamp: c.timestamp,
      })) || [],
      crossingSummary: {
        up: crossingStats?.up || 0,
        down: crossingStats?.down || 0,
        total: crossingStats?.total || 0,
      },
      eventBreakdown: {
        entered: events.filter((e) => e.type === 'enter').length,
        left: events.filter((e) => e.type === 'leave').length,
        crossed: events.filter((e) => e.type === 'cross').length,
      },
    };

    // If no tracking data, show a helpful message instead of sending empty data
    if (uniqueCount === 0 && events.length === 0) {
      setError('No tracking data yet. Load a video, press play, and let detection run for a few seconds — then click Generate Report again.');
      setLoading(false);
      return;
    }

    try {
      const result = await generateReport(summary, selectedModel);
      setReport(result.report);
      setLastUsage(result.usage);
      setSessionTokens((prev) => ({
        prompt: prev.prompt + result.usage.prompt_tokens,
        completion: prev.completion + result.usage.completion_tokens,
      }));
      const modelData = models.find((m) => m.id === result.model) || models[0];
      const cost = calculateCost(result.usage, modelData?.pricing);
      setSessionCost((prev) => prev + cost);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const selectedModelData = models.find((m) => m.id === selectedModel);

  // E3: Filter models by search query
  const filteredModels = modelSearch.trim()
    ? models.filter((m) => {
        const q = modelSearch.toLowerCase();
        return (m.id || '').toLowerCase().includes(q) || (m.name || '').toLowerCase().includes(q);
      })
    : models;

  // E4: Copy report to clipboard
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Clipboard error:', err);
    }
  };

  return (
    <div className="panel flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 flex-shrink-0">
        <h3 className="text-sm font-semibold text-neutral-200">AI Activity Report</h3>
        <span className="text-xs font-mono text-accent-400">
          ${sessionCost.toFixed(6)}
        </span>
      </div>

      <div className="p-3 space-y-3 flex-1 overflow-y-auto">
        {/* Model switcher — E3: searchable */}
        <div>
          <label className="text-xs text-neutral-500 uppercase tracking-wider mb-1.5 block">Model</label>
          <input
            type="text"
            value={modelSearch}
            onChange={(e) => setModelSearch(e.target.value)}
            placeholder="Search models…"
            className="w-full bg-neutral-800 border border-neutral-700 rounded-lg px-3 py-1.5 text-sm text-neutral-200 placeholder-neutral-600 focus:outline-none focus:border-accent-500 mb-2"
          />
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="w-full bg-neutral-800 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:border-accent-500"
          >
            {filteredModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name || m.id} {m.pricing ? `($${(parseFloat(m.pricing.prompt) * 1e6).toFixed(2)}/M in)` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Generate button — always enabled, shows guidance if no data */}
        <button
          onClick={handleGenerate}
          disabled={loading}
          className="btn-accent w-full flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
              Generating…
            </>
          ) : (
            <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
              Generate Report
            </>
          )}
        </button>

        {/* Guidance when no tracking data yet */}
        {uniqueCount === 0 && !report && !loading && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 text-sm text-amber-400/90">
            <p className="font-medium mb-1">No tracking data yet</p>
            <p className="text-xs text-amber-400/70">
              Load a video (upload or paste URL), then press <strong>Play</strong> on the video player
              to start detection and tracking. Once objects are tracked, click <strong>Generate Report</strong>
              to get an AI activity summary.
            </p>
          </div>
        )}

        {/* Cost readout */}
        {lastUsage && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-neutral-800/50 rounded-lg p-2">
              <div className="text-xs text-neutral-500">Prompt</div>
              <div className="text-sm font-mono text-neutral-300">{lastUsage.prompt_tokens}</div>
            </div>
            <div className="bg-neutral-800/50 rounded-lg p-2">
              <div className="text-xs text-neutral-500">Completion</div>
              <div className="text-sm font-mono text-neutral-300">{lastUsage.completion_tokens}</div>
            </div>
            <div className="bg-neutral-800/50 rounded-lg p-2">
              <div className="text-xs text-neutral-500">Cost</div>
              <div className="text-sm font-mono text-accent-400">
                ${calculateCost(lastUsage, selectedModelData?.pricing).toFixed(6)}
              </div>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 text-sm text-red-400">
            <p className="font-medium mb-1">⚠ Report Error</p>
            <p className="text-xs">{error}</p>
          </div>
        )}

        {/* Report output — E4: copy-to-clipboard */}
        {report && (
          <div className="bg-neutral-800/30 rounded-lg p-4 flex-1 overflow-y-auto relative">
            <button
              onClick={handleCopy}
              className="absolute top-2 right-2 px-2 py-1 rounded-md bg-neutral-700/80 hover:bg-neutral-600 text-xs text-neutral-300 transition-colors flex items-center gap-1"
              title="Copy report"
            >
              {copied ? (
                <>
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  Copied!
                </>
              ) : (
                <>
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  Copy
                </>
              )}
            </button>
            <div className="prose prose-invert prose-sm max-w-none">
              <ReactMarkdown>{report}</ReactMarkdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Simple inline markdown renderer (avoids extra dependency)
function ReactMarkdown({ children }) {
  if (!children) return null;
  const lines = children.split('\n');
  const elements = [];
  let inList = false;
  let listItems = [];

  const flushList = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`list-${elements.length}`} className="list-disc list-inside space-y-1 my-2 text-neutral-300">
          {listItems}
        </ul>
      );
      listItems = [];
    }
  };

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('### ')) {
      flushList();
      elements.push(<h4 key={i} className="text-sm font-semibold text-accent-400 mt-3 mb-1">{trimmed.slice(4)}</h4>);
    } else if (trimmed.startsWith('## ')) {
      flushList();
      elements.push(<h3 key={i} className="text-base font-semibold text-neutral-100 mt-3 mb-1">{trimmed.slice(3)}</h3>);
    } else if (trimmed.startsWith('# ')) {
      flushList();
      elements.push(<h2 key={i} className="text-lg font-bold text-neutral-100 mt-3 mb-1">{trimmed.slice(2)}</h2>);
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      listItems.push(<li key={i} className="text-sm text-neutral-300">{renderInline(trimmed.slice(2))}</li>);
    } else if (trimmed === '') {
      flushList();
    } else if (/^\d+\.\s/.test(trimmed)) {
      flushList();
      elements.push(<p key={i} className="text-sm text-neutral-300 my-1">{renderInline(trimmed)}</p>);
    } else {
      flushList();
      elements.push(<p key={i} className="text-sm text-neutral-300 my-1">{renderInline(trimmed)}</p>);
    }
  });
  flushList();
  return <div>{elements}</div>;
}

function renderInline(text) {
  // Bold **text**
  const parts = [];
  let remaining = text;
  let key = 0;
  while (remaining.length > 0) {
    const boldMatch = remaining.match(/\*\*(.+?)\*\*/);
    if (boldMatch) {
      const idx = remaining.indexOf(boldMatch[0]);
      if (idx > 0) parts.push(<span key={key++}>{remaining.slice(0, idx)}</span>);
      parts.push(<strong key={key++} className="font-semibold text-neutral-100">{boldMatch[1]}</strong>);
      remaining = remaining.slice(idx + boldMatch[0].length);
    } else {
      parts.push(<span key={key++}>{remaining}</span>);
      break;
    }
  }
  return parts;
}
