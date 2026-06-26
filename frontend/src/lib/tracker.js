/**
 * tracker.js — SORT-style IoU/centroid tracker (pure JS)
 *
 * Maintains persistent track IDs across frames by matching new detections
 * to existing tracks via IoU (greedy, descending) with centroid-distance
 * fallback. Unmatched detections spawn new tracks; unmatched tracks age
 * out after maxAge frames.
 */

let _nextId = 1;

export function createTracker({ maxAge = 30, minIoU = 0.2, maxCentroidDist = 80, historyLen = 30 } = {}) {
  const tracks = new Map(); // id -> track object

  function _centroid(bbox) {
    const [x, y, w, h] = bbox;
    return [x + w / 2, y + h / 2];
  }

  function _iou(a, b) {
    const [ax, ay, aw, ah] = a;
    const [bx, by, bw, bh] = b;
    const x1 = Math.max(ax, bx);
    const y1 = Math.max(ay, by);
    const x2 = Math.min(ax + aw, bx + bw);
    const y2 = Math.min(ay + ah, by + bh);
    const iw = Math.max(0, x2 - x1);
    const ih = Math.max(0, y2 - y1);
    const inter = iw * ih;
    const union = aw * ah + bw * bh - inter;
    return union > 0 ? inter / union : 0;
  }

  function _dist(a, b) {
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * Update tracker with new detections.
   * @param {Array<{bbox:[number,number,number,number], class:string, score:number}>} detections
   * @returns {Array<{id:number, bbox:number[], class:string, score:number, age:number, missed:number, centroid:number[], history:number[][]}>}
   */
  function update(detections) {
    const detList = detections.map((d) => ({
      ...d,
      centroid: _centroid(d.bbox),
      matched: false,
    }));

    const trackIds = [...tracks.keys()];
    const pairs = [];

    // Build all (track, det) candidate pairs with IoU
    for (const tid of trackIds) {
      const tr = tracks.get(tid);
      for (let di = 0; di < detList.length; di++) {
        const det = detList[di];
        const iou = _iou(tr.bbox, det.bbox);
        const cd = _dist(tr.centroid, det.centroid);
        // Use IoU if above threshold, else centroid distance as fallback
        if (iou >= minIoU) {
          pairs.push({ tid, di, score: iou, type: 'iou' });
        } else if (cd < maxCentroidDist) {
          pairs.push({ tid, di, score: 1 - cd / maxCentroidDist, type: 'centroid' });
        }
      }
    }

    // Greedy matching: sort by score descending, assign
    pairs.sort((a, b) => b.score - a.score);
    const matchedTracks = new Set();
    const matchedDets = new Set();
    for (const p of pairs) {
      if (matchedTracks.has(p.tid) || matchedDets.has(p.di)) continue;
      matchedTracks.add(p.tid);
      matchedDets.add(p.di);

      const tr = tracks.get(p.tid);
      const det = detList[p.di];
      // Lerp bbox for smoothing (0.6 new, 0.4 old)
      tr.bbox = tr.bbox.map((v, i) => v * 0.4 + det.bbox[i] * 0.6);
      tr.centroid = _centroid(tr.bbox);
      tr.class = det.class;
      tr.score = det.score;
      tr.missed = 0;
      tr.age++;
      tr.history.push([...tr.centroid]);
      if (tr.history.length > historyLen) tr.history.shift();
      det.matched = true;
    }

    // Unmatched detections → new tracks
    for (const det of detList) {
      if (det.matched) continue;
      const id = _nextId++;
      tracks.set(id, {
        id,
        bbox: [...det.bbox],
        centroid: det.centroid,
        class: det.class,
        score: det.score,
        age: 1,
        missed: 0,
        history: [det.centroid],
        firstSeen: performance.now(),
      });
    }

    // Unmatched tracks → increment missed, remove if too old
    const active = [];
    for (const tid of trackIds) {
      const tr = tracks.get(tid);
      if (!matchedTracks.has(tid)) {
        tr.missed++;
        tr.age++;
      }
      if (tr.missed > maxAge) {
        tracks.delete(tid);
      } else {
        active.push({
          id: tr.id,
          bbox: tr.bbox,
          class: tr.class,
          score: tr.score,
          age: tr.age,
          missed: tr.missed,
          centroid: tr.centroid,
          history: tr.history,
          firstSeen: tr.firstSeen,
        });
      }
    }
    return active;
  }

  function getAllTracks() {
    return [...tracks.values()].map((tr) => ({
      id: tr.id,
      bbox: tr.bbox,
      class: tr.class,
      score: tr.score,
      age: tr.age,
      missed: tr.missed,
      centroid: tr.centroid,
      history: tr.history,
      firstSeen: tr.firstSeen,
    }));
  }

  function reset() {
    tracks.clear();
    _nextId = 1;
  }

  return { update, getAllTracks, reset };
}
