export function letterboxGeometry(width, height, inputWidth, inputHeight) {
  const scale = Math.min(inputWidth / width, inputHeight / height);
  const resizedWidth = Math.round(width * scale), resizedHeight = Math.round(height * scale);
  return { scale, resizedWidth, resizedHeight, left: Math.round((inputWidth - resizedWidth) / 2 - 0.1),
    top: Math.round((inputHeight - resizedHeight) / 2 - 0.1) };
}

export function detectorShapes(width, height, classes, batch = 4) {
  const scale = 960 / Math.max(width, height);
  const inputWidth = Math.ceil(Math.round(width * scale) / 32) * 32;
  const inputHeight = Math.ceil(Math.round(height * scale) / 32) * 32;
  const anchors = [8, 16, 32].reduce((sum, stride) => sum + inputWidth / stride * inputHeight / stride, 0);
  return { shape: [batch, 3, inputHeight, inputWidth], outputShape: [batch, classes + 4, anchors] };
}

export function overlap(a, b) {
  const area = box => Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1]);
  const intersection = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return intersection / Math.max(1e-12, area(a) + area(b) - intersection);
}

// YOLO11's raw output is [1, 4 + classes, anchors], with sigmoid class scores.
export function decodeDetections(data, anchors, classes, geometry, width, height, threshold = 0.25, iouThreshold = 0.7) {
  if (data.length !== anchors * (classes.length + 4)) throw new Error('Unexpected detector output shape.');
  const candidates = [];
  for (let index = 0; index < anchors; index++) {
    let classId = 0, confidence = data[4 * anchors + index];
    for (let label = 1; label < classes.length; label++) {
      const score = data[(4 + label) * anchors + index];
      if (score > confidence) { confidence = score; classId = label; }
    }
    if (!Number.isFinite(confidence) || confidence < threshold) continue;
    const x = data[index], y = data[anchors + index], w = data[2 * anchors + index], h = data[3 * anchors + index];
    const clip = value => Math.max(0, Math.min(1, value));
    const box = [clip((x - w / 2 - geometry.left) / geometry.scale / width), clip((y - h / 2 - geometry.top) / geometry.scale / height),
      clip((x + w / 2 - geometry.left) / geometry.scale / width), clip((y + h / 2 - geometry.top) / geometry.scale / height)];
    if (!box.every(Number.isFinite) || box[2] <= box[0] || box[3] <= box[1]) continue;
    candidates.push({ classId, label: classes[classId], confidence, box });
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  const selected = [];
  // Bound pathological outputs while matching Ultralytics' class-aware NMS.
  for (const detection of candidates.slice(0, 30_000)) {
    if (!selected.some(other => other.classId === detection.classId && overlap(other.box, detection.box) > iouThreshold)) selected.push(detection);
    if (selected.length === 300) break;
  }
  return selected;
}

// Lightweight association for browser analysis. This is deliberately distinct
// from cloud BoT-SORT/ReID; it does not assert identities after disappearance.
export class BrowserTracks {
  constructor() { this.tracks = []; this.nextId = 1; }
  update(detections, seconds) {
    this.tracks = this.tracks.filter(track => seconds - track.seconds < 0.5);
    const matches = [];
    for (const [index, detection] of detections.entries()) for (const track of this.tracks) {
      const score = overlap(detection.box, track.box);
      if (score >= 0.3) matches.push({ index, track, score });
    }
    matches.sort((a, b) => b.score - a.score);
    const assigned = new Map(), used = new Set();
    for (const match of matches) if (!assigned.has(match.index) && !used.has(match.track)) { assigned.set(match.index, match.track); used.add(match.track); }
    return detections.map((detection, index) => {
      let track = assigned.get(index);
      if (!track) { track = { id: this.nextId++, votes: new Map(), observations: 0 }; this.tracks.push(track); }
      Object.assign(track, { box: detection.box, seconds });
      const vote = track.votes.get(detection.label) || { weight: 0, count: 0, classId: detection.classId, label: detection.label };
      vote.weight += detection.confidence; vote.count++; track.observations++;
      track.votes.set(detection.label, vote);
      const winner = [...track.votes.values()].reduce((best, item) => item.weight > best.weight ? item : best);
      const total = [...track.votes.values()].reduce((sum, item) => sum + item.weight, 0);
      return { ...detection, trackId: track.id, rawClassId: detection.classId, rawLabel: detection.label, rawConfidence: detection.confidence,
        classId: winner.classId, label: winner.label, confidence: winner.weight / winner.count,
        classification: { method: 'track-consensus', support: winner.weight / total, observations: track.observations } };
    });
  }
}
