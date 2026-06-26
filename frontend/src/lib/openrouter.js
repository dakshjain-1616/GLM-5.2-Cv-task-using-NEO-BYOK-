/**
 * openrouter.js — Frontend API client for TrackLab backend endpoints.
 */

const API_BASE = '/api';

/**
 * Proxy a remote video URL through the backend (avoids canvas tainting).
 * @param {string} url
 * @returns {Promise<string>} proxied video URL (same-origin)
 */
export async function proxyVideo(url) {
  const resp = await fetch(`${API_BASE}/proxy-video`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: 'Proxy failed' }));
    throw new Error(err.detail || `Proxy error ${resp.status}`);
  }
  const data = await resp.json();
  return data.url;
}

/**
 * Fetch available models from OpenRouter (via backend relay).
 * @returns {Promise<Array<{id, name, pricing, context_length}>>}
 */
export async function fetchModels() {
  const resp = await fetch(`${API_BASE}/models`);
  if (!resp.ok) throw new Error('Failed to fetch models');
  const data = await resp.json();
  return data.data || [];
}

/**
 * Generate an activity report via GLM (through backend relay).
 * @param {Object} summary — structured tracking summary
 * @param {string} model — model ID (default z-ai/glm-5.2)
 * @returns {Promise<{report, model, usage}>}
 */
export async function generateReport(summary, model = 'z-ai/glm-5.2') {
  const resp = await fetch(`${API_BASE}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ summary, model }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: 'Report generation failed' }));
    throw new Error(err.detail || `Report error ${resp.status}`);
  }
  return resp.json();
}

/**
 * Check backend health / OpenRouter configuration status.
 * @returns {Promise<{status, openrouter_configured, default_model}>}
 */
export async function checkHealth() {
  const resp = await fetch(`${API_BASE}/health`);
  if (!resp.ok) throw new Error('Backend unreachable');
  return resp.json();
}

/**
 * Calculate cost in USD from usage + pricing.
 * @param {{prompt_tokens, completion_tokens}} usage
 * @param {{prompt, completion}} pricing — per-token USD strings from OpenRouter
 * @returns {number} cost in USD
 */
export function calculateCost(usage, pricing) {
  const promptCost = (usage.prompt_tokens || 0) * parseFloat(pricing?.prompt || 0);
  const completionCost = (usage.completion_tokens || 0) * parseFloat(pricing?.completion || 0);
  return promptCost + completionCost;
}
