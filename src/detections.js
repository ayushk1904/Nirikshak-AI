// The dashboard consumes normalized inference results from Python or WebGPU.
import { stabilizeTrackClasses } from './track-classes.js';
export const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

export function formatVideoTime(seconds) {
  const millis = Math.max(0, Math.round(seconds * 1000));
  return `${String(Math.floor(millis / 3600000)).padStart(2, '0')}:${String(Math.floor(millis / 60000) % 60).padStart(2, '0')}:${String(Math.floor(millis / 1000) % 60).padStart(2, '0')}.${String(millis % 1000).padStart(3, '0')}`;
}

const assetPath = path => typeof path === 'string' && (/^\.\/public\/inference\/[\w./-]+$/.test(path) || /^\/api\/jobs\/[a-f0-9-]{36}\/media\/(video\.mp4|frames\/frame-\d+\.jpg)$/.test(path)) && !path.includes('..');

export function objectAppearanceHistory(frames, sampleInterval, absenceSeconds = 1) {
  const objects = new Map();
  // A sparse evidence export cannot establish a disappearance between samples.
  const separation = Math.max(absenceSeconds, sampleInterval * 1.5);
  for (const frame of frames) {
    const seen = new Set();
    for (const detection of frame.detections) {
      const objectId = detection.objectId ?? detection.trackId;
      if (objectId === undefined || seen.has(objectId)) continue;
      seen.add(objectId);
      let object = objects.get(objectId);
      if (!object) {
        object = { objectId, label: detection.label, sightings: 0, appearances: [], possibleRepeat: false };
        objects.set(objectId, object);
      }
      object.sightings++;
      object.possibleRepeat ||= Boolean(detection.possibleRepeat);
      const previous = object.appearances.at(-1);
      if (!previous || frame.seconds - previous.lastSeconds >= separation) {
        object.appearances.push({ firstFrameId: frame.id, firstSeconds: frame.seconds, lastSeconds: frame.seconds, lastFrameId: frame.id });
      } else {
        previous.lastSeconds = frame.seconds;
        previous.lastFrameId = frame.id;
      }
    }
  }
  return [...objects.values()].map(object => ({ ...object, appearanceCount: object.appearances.length }));
}

export function createDetectionPatrol(data, { localAssetUrls = new Set() } = {}) {
  const validAsset = value => assetPath(value) || (typeof value === 'string' && value.startsWith('blob:') && localAssetUrls.has(value));
  if (data.schemaVersion !== 1 || !data.frames?.length || !validAsset(data.video?.url) || !Number.isFinite(data.video.duration) || data.video.duration <= 0 || !Number.isFinite(data.sampleInterval) || data.sampleInterval <= 0) throw new Error('Invalid detection manifest.');
  if (![data.video.width, data.video.height, data.video.fps, data.video.frameCount].every(value => Number.isFinite(value) && value > 0) || typeof data.model?.file !== 'string' || !Number.isFinite(data.model.confidenceThreshold) || data.model.confidenceThreshold <= 0 || data.model.confidenceThreshold > 1) throw new Error('Invalid video or model metadata.');
  let previousSeconds = -1;
  const preparedFrames = data.analysis?.status === 'processing' && data.tracking?.classConsistency === 'weighted-track-consensus' ? data.frames : stabilizeTrackClasses(data.frames);
  const frames = preparedFrames.map((sample, index) => {
    if (!Number.isFinite(sample.seconds) || sample.seconds <= previousSeconds || sample.seconds >= data.video.duration || !validAsset(sample.image) || !Array.isArray(sample.detections)) throw new Error('Invalid sampled frame.');
    previousSeconds = sample.seconds;
    const counts = Object.create(null);
    for (const detection of sample.detections) {
      if (typeof detection.label !== 'string' || !/^[a-zA-Z0-9 _-]+$/.test(detection.label) || !Number.isFinite(detection.confidence) || detection.confidence < 0 || detection.confidence > 1 || !Array.isArray(detection.box) || detection.box.length !== 4 || !detection.box.every(value => Number.isFinite(value) && value >= 0 && value <= 1) || detection.box[0] > detection.box[2] || detection.box[1] > detection.box[3]) throw new Error('Invalid object detection.');
      counts[detection.label] = (counts[detection.label] || 0) + 1;
      if (detection.trackId !== undefined && (!Number.isSafeInteger(detection.trackId) || detection.trackId <= 0)) throw new Error('Invalid object track ID.');
      if (detection.objectId !== undefined && (!Number.isSafeInteger(detection.objectId) || detection.objectId <= 0)) throw new Error('Invalid object identity ID.');
      if (detection.possibleRepeat !== undefined && typeof detection.possibleRepeat !== 'boolean') throw new Error('Invalid repeated object match.');
      if (detection.appearanceNumber !== undefined && (!Number.isSafeInteger(detection.appearanceNumber) || detection.appearanceNumber <= 0)) throw new Error('Invalid appearance number.');
    }
    const objects = Object.keys(counts);
    const caption = sample.detections.length ? `${sample.detections.length} detections: ${Object.entries(counts).map(([label, count]) => `${count} ${label}`).join(', ')}.` : 'No objects detected in this frame.';
    return { ...sample, id: index + 1, aspectRatio: data.video.width / data.video.height, date: 'VIDEO', time: formatVideoTime(sample.seconds), zone: 'Camera view', object: objects.join(', ') || 'None', objects, counts, caption, battery: null, altitude: null };
  });
  const classCounts = Object.create(null);
  for (const frame of frames) for (const [label, count] of Object.entries(frame.counts)) classCounts[label] = (classCounts[label] || 0) + count;
  const duration = data.video.duration;
  const midpoint = Math.floor(duration / 2);
  const timeRanges = ['All times', `${formatVideoTime(0)}–${formatVideoTime(midpoint)}`, `${formatVideoTime(midpoint)}–${formatVideoTime(duration)}`];
  const activityFrames = frames.filter((_, index) => index % Math.max(1, Math.floor(frames.length / 5)) === 0).slice(0, 5);
  const objectHistory = objectAppearanceHistory(frames, data.sampleInterval);
  const repeatedObjects = objectHistory.filter(object => object.appearanceCount >= 2);
  return {
    id: 'drone', kind: 'detections', name: data.runtime?.device === 'webgpu' ? 'Device analysis' : data.video.url.startsWith('/api/') ? 'Uploaded video' : 'Drone sample', description: `${frames.length} analyzed samples · ${duration.toFixed(1)}s drone video`,
    model: data.model, tracking: data.tracking, runtime: data.runtime, analysis: data.analysis, video: data.video, sampleInterval: data.sampleInterval, frames, timeRanges, classCounts,
    objectHistory, repeatedObjects,
    alerts: [], activity: activityFrames.map(frame => ({ frameId: frame.id, type: 'Detection', text: frame.caption })),
    questions: ['Which classes were detected?', 'When were the most detections visible?', 'Which objects appeared repeatedly?'],
    assistantSummary: `Recorded model results from ${frames.length} sampled frames. Counts describe detections, not unique objects or vehicle entries.`,
  };
}

export function sampleAtTime(frames, seconds) {
  let low = 0, high = frames.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (frames[middle].seconds <= seconds) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function answerDetectionQuestion(patrol, question) {
  if (/repeat|return|again/i.test(question)) {
    if (patrol.tracking?.method === 'browser-iou') return { text: 'Device GPU mode uses short-term box-overlap tracking. Choose a cloud mode for BoT-SORT/ReID and repeated-appearance analysis.', frames: [] };
    if (!patrol.objectHistory.length) return { text: 'This recording has no object IDs. Analyze it again to look for repeated appearances.', frames: [] };
    const repeated = patrol.repeatedObjects;
    return {
      text: repeated.length ? `${repeated.map(object => `${object.possibleRepeat ? 'Possible repeat: ' : ''}${object.label} #${object.objectId}: ${object.appearanceCount} appearances (${object.appearances.map(appearance => formatVideoTime(appearance.firstSeconds)).join(', ')})`).join('; ')}. An appearance starts after at least 1 second without an observation. Similar-looking objects can be confused; review the linked frames.` : 'No object has two separate appearances in the analyzed footage. Continuous visibility counts as one appearance; a new appearance requires at least 1 second without an observation.',
      frames: [...new Set(repeated.flatMap(object => object.appearances.map(appearance => appearance.firstFrameId)))],
    };
  }
  if (/most|when/i.test(question)) {
    const peak = patrol.frames.reduce((best, frame) => frame.detections.length > best.detections.length ? frame : best);
    return { text: `The highest sampled count was ${peak.detections.length} detections at ${peak.time}. This is a count within one sampled frame, not unique objects over the flight.`, frames: patrol.frames.filter(frame => Math.abs(frame.id - peak.id) <= 1).map(frame => frame.id) };
  }
  const confidence = patrol.tracking?.method === 'browser-iou' ? `Browser detections require ${Math.round(patrol.model.confidenceThreshold * 100)}% confidence. Tracks use box overlap and have no appearance reidentification; IDs can change after occlusion or camera motion.` : patrol.tracking ? `New tracks start at ${Math.round(patrol.model.confidenceThreshold * 100)}% confidence; lower-confidence observations can maintain an existing track. IDs are estimates within this video and can change after occlusion or leaving the view.` : `Results were sampled every ${patrol.sampleInterval}s at ${Math.round(patrol.model.confidenceThreshold * 100)}% confidence or higher.`;
  return { text: `${Object.keys(patrol.classCounts).length ? `Detected classes: ${Object.keys(patrol.classCounts).join(', ')}.` : 'No objects detected.'} ${confidence} Repeated sightings can be the same object; unique counts and entries are not calculated.`, frames: [...new Set([patrol.frames[0].id, patrol.frames.at(-1).id])] };
}

function overlayItems(frame) {
  return frame.detections.map((detection, index) => {
    const [left, top, right, bottom] = detection.box;
    const x1 = left * 1000, x2 = right * 1000, y1 = top * 1000 / frame.aspectRatio, y2 = bottom * 1000 / frame.aspectRatio;
    const objectId = detection.objectId ?? detection.trackId;
    const repeatLabel = detection.appearanceNumber >= 2 ? ` · Appearance ${detection.appearanceNumber}${detection.possibleRepeat ? '?' : ''}` : '';
    const label = `${detection.label}${objectId === undefined ? '' : ` #${objectId}`}${repeatLabel} ${Math.round(detection.confidence * 100)}%${detection.classification?.method === 'track-consensus' ? ' avg' : ''}`;
    const labelWidth = Math.min(260, label.length * 7 + 10);
    const textX = Math.max(0, Math.min(x1, 1000 - labelWidth));
    const labelY = Math.max(0, y1 - 22);
    const title = detection.classification?.method === 'track-consensus' ? `${label}. Class agreement ${Math.round(detection.classification.support * 100)}%. Original frame prediction: ${detection.rawLabel} ${Math.round(detection.rawConfidence * 100)}%.` : label;
    return { key: detection.trackId === undefined ? `detection-${index}` : `track-${detection.trackId}`, label, title, x1, y1, width: x2 - x1, height: y2 - y1, textX, labelY, labelWidth };
  });
}

export function detectionOverlay(frame) {
  return overlayItems(frame).map(item => `<g data-detection-key="${item.key}"><title>${escapeHtml(item.title)}</title><rect x="${item.x1}" y="${item.y1}" width="${item.width}" height="${item.height}" fill="none" stroke="#3fffc5" stroke-width="1.6" vector-effect="non-scaling-stroke"/><rect x="${item.textX}" y="${item.labelY}" width="${item.labelWidth}" height="22" rx="3" fill="#092f29" fill-opacity=".92"/><text x="${item.textX + 5}" y="${item.labelY + 15}" fill="#bcffe8" font-size="14" font-family="Arial, sans-serif">${escapeHtml(item.label)}</text></g>`).join('');
}

export function updateDetectionOverlay(svg, frame) {
  const existing = new Map([...svg.children].map(group => [group.dataset.detectionKey, group]));
  const set = (element, attributes) => {
    for (const [name, value] of Object.entries(attributes)) {
      if (element.getAttribute(name) !== String(value)) element.setAttribute(name, value);
    }
  };
  for (const item of overlayItems(frame)) {
    let group = existing.get(item.key);
    if (!group) {
      const create = name => svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', name);
      group = create('g');
      group.dataset.detectionKey = item.key;
      group.append(create('title'), create('rect'), create('rect'), create('text'));
      set(group.children[1], { fill: 'none', stroke: '#3fffc5', 'stroke-width': 1.6, 'vector-effect': 'non-scaling-stroke' });
      set(group.children[2], { height: 22, rx: 3, fill: '#092f29', 'fill-opacity': 0.92 });
      set(group.children[3], { fill: '#bcffe8', 'font-size': 14, 'font-family': 'Arial, sans-serif' });
      svg.append(group);
    }
    existing.delete(item.key);
    const [title, box, background, text] = group.children;
    set(box, { x: item.x1, y: item.y1, width: item.width, height: item.height });
    set(background, { x: item.textX, y: item.labelY, width: item.labelWidth });
    set(text, { x: item.textX + 5, y: item.labelY + 15 });
    if (title.textContent !== item.title) title.textContent = item.title;
    if (text.textContent !== item.label) text.textContent = item.label;
  }
  for (const group of existing.values()) group.remove();
}

export function detectionScene(frame) {
  return `<div class="recorded-scene" style="aspect-ratio:${frame.aspectRatio}"><img loading="lazy" src="${escapeHtml(frame.image)}" alt="Drone video sample at ${frame.time}"/><svg viewBox="0 0 1000 ${1000 / frame.aspectRatio}" preserveAspectRatio="none" aria-label="Detected object bounding boxes">${detectionOverlay(frame)}</svg></div>`;
}
