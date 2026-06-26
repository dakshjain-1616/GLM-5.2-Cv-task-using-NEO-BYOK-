/**
 * lineCounter.js — Draggable line-crossing counter
 *
 * Detects when a track's centroid segment (previous → current position)
 * intersects the user-defined counting line. Direction is determined by
 * the sign of the 2D cross product.
 */

/**
 * Create a line counter.
 * @param {Object} opts
 * @param {number} opts.cooldownMs — Minimum time between crossings for the same track.
 */
export function createLineCounter({ cooldownMs = 1000 } = {}) {
  // trackId -> last centroid position [x, y]
  const _prevPositions = new Map();
  // trackId -> last crossing timestamp
  const _lastCrossing = new Map();

  let _crossings = []; // {trackId, class, direction, timestamp, point}
  let _upCount = 0;
  let _downCount = 0;

  /**
   * Process active tracks and detect crossings.
   * @param {Array} tracks — active tracks from tracker.update()
   * @param {[[number,number],[number,number]]} line — two endpoints [[x1,y1],[x2,y2]]
   * @returns {Array} new crossings this frame
   */
  function check(tracks, line, videoTime) {
    if (!line) return [];
    const [p1, p2] = line;
    const newCrossings = [];

    for (const tr of tracks) {
      // Only process actively-detected tracks (not aged-out ones with stale positions)
      if (tr.missed > 0) continue;

      const prev = _prevPositions.get(tr.id);
      const curr = tr.centroid;

      if (prev && curr) {
        const intersects = _segmentsIntersect(prev, curr, p1, p2);
        if (intersects) {
          // Use videoTime for cooldown so it's consistent with timestamp
          const now = videoTime != null ? videoTime : performance.now();
          const lastT = _lastCrossing.get(tr.id) || -Infinity;
          if (now - lastT > cooldownMs / 1000) { // cooldownMs is in ms, videoTime is in seconds
            // Direction: cross product of line vector and movement vector
            const lineVec = [p2[0] - p1[0], p2[1] - p1[1]];
            const moveVec = [curr[0] - prev[0], curr[1] - prev[1]];
            const cross = lineVec[0] * moveVec[1] - lineVec[1] * moveVec[0];
            const direction = cross > 0 ? 'down' : 'up';

            const crossing = {
              trackId: tr.id,
              class: tr.class,
              direction,
              timestamp: videoTime != null ? videoTime : performance.now(),
              point: _lineIntersection(prev, curr, p1, p2),
            };
            _crossings.push(crossing);
            if (direction === 'up') _upCount++;
            else _downCount++;
            newCrossings.push(crossing);
            _lastCrossing.set(tr.id, now);
          }
        }
      }

      // Update previous position for next frame's crossing detection
      _prevPositions.set(tr.id, curr);
    }

    // Clean up stale positions for tracks no longer active
    const activeIds = new Set(tracks.map((t) => t.id));
    for (const id of _prevPositions.keys()) {
      if (!activeIds.has(id)) _prevPositions.delete(id);
    }
    for (const id of _lastCrossing.keys()) {
      if (!activeIds.has(id)) _lastCrossing.delete(id);
    }

    return newCrossings;
  }

  function _segmentsIntersect(a, b, c, d) {
    const d1 = _cross2(c, d, a);
    const d2 = _cross2(c, d, b);
    const d3 = _cross2(a, b, c);
    const d4 = _cross2(a, b, d);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
        ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
      return true;
    }
    return false;
  }

  function _cross2(o, a, b) {
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  }

  function _lineIntersection(a, b, c, d) {
    const a1 = b[1] - a[1];
    const b1 = a[0] - b[0];
    const c1 = a1 * a[0] + b1 * a[1];
    const a2 = d[1] - c[1];
    const b2 = c[0] - d[0];
    const c2 = a2 * c[0] + b2 * c[1];
    const det = a1 * b2 - a2 * b1;
    if (det === 0) return [a[0], a[1]];
    return [(b2 * c1 - b1 * c2) / det, (a1 * c2 - a2 * c1) / det];
  }

  function getStats() {
    return { up: _upCount, down: _downCount, total: _upCount + _downCount, crossings: [..._crossings] };
  }

  function reset() {
    _prevPositions.clear();
    _lastCrossing.clear();
    _crossings = [];
    _upCount = 0;
    _downCount = 0;
  }

  return { check, getStats, reset };
}
