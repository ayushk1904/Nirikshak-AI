import { formatVideoTime, objectAppearanceHistory } from './detections.js';
import { analyzedVideoSeconds, detectionPlaybackReady } from './video-playback.js';

const aliases = [
  [/\b(?:pedestrians?)\b/, ['pedestrian']], [/\b(?:people|persons?|humans?)\b/, ['pedestrian', 'people']],
  [/\b(?:cars?|automobiles?)\b/, ['car']], [/\b(?:trucks?|lorries|lorry)\b/, ['truck']],
  [/\b(?:vans?)\b/, ['van']], [/\b(?:buses|bus)\b/, ['bus']],
  [/\b(?:motorcycles?|motorbikes?|motors?)\b/, ['motor']], [/\b(?:bicycles?|cycles?)\b/, ['bicycle']],
  [/\b(?:bikes?)\b/, ['bicycle', 'motor']], [/__awning__/, ['awning-tricycle']],
  [/\b(?:tricycles?)\b/, ['tricycle']],
  [/\b(?:vehicles?|traffic)\b/, ['bicycle', 'car', 'van', 'truck', 'tricycle', 'awning-tricycle', 'bus', 'motor']],
];
const help = 'I can answer questions about detected classes, per-frame counts, first/last sightings, timestamps, track IDs and repeated appearances. Try “How many cars were visible?” or “What was detected at 00:10?”. I cannot infer unrecorded details from the video.';
const unique = values => [...new Set(values)];
const classLabel = labels => labels.length ? labels.join(' / ') : 'object';

export function chatCoverage(patrol) {
  if (!patrol?.frames?.length) return 'No analyzed frames yet.';
  const count = patrol.frames.length;
  return detectionPlaybackReady(patrol) ? `${count} analyzed frames · Complete` : `${count} analyzed frames · ${analyzedVideoSeconds(patrol).toFixed(1)} of ${patrol.video.duration.toFixed(1)}s available`;
}

function clockSeconds(value) {
  const parts = value.split(':').map(Number);
  if (parts.some(number => !Number.isFinite(number)) || parts.slice(1).some(number => number >= 60)) throw new Error('Use a valid video timestamp such as 00:10 or 01:02:03.');
  return parts.reduce((total, number) => total * 60 + number, 0);
}

function timeScope(text, duration) {
  const clocks = [...text.matchAll(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?\b/g)].map(match => clockSeconds(match[0]));
  const units = [...text.matchAll(/\b(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m)\b/g)].map(match => Number(match[1]) * (match[2].startsWith('m') ? 60 : 1));
  const simpleRange = /\b(?:between|from)\s+(\d+(?:\.\d+)?)\s+(?:and|to|through)\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m)\b/.exec(text);
  let scope = null;
  if (simpleRange) {
    const scale = simpleRange[3].startsWith('m') ? 60 : 1;
    scope = { range: [Number(simpleRange[1]) * scale, Number(simpleRange[2]) * scale] };
  } else {
    const values = clocks.length ? clocks : units;
    if (values.length >= 2 && /\b(?:between|from|to|through)\b|\d\s*[-–]\s*\d/.test(text)) scope = { range: values.slice(0, 2) };
    else if (values.length) {
      const value = values.reduce((sum, number) => sum + number, 0);
      scope = /\bfirst\s+\d/.test(text) ? { range: [0, value] } : /\blast\s+\d/.test(text) ? { range: [duration - value, duration] }
        : /\bafter\b/.test(text) ? { range: [value, duration] } : /\bbefore\b/.test(text) ? { range: [0, value] } : { point: value };
    } else {
      const at = /\bat\s+(\d+(?:\.\d+)?)\b/.exec(text);
      if (at) scope = { point: Number(at[1]) };
    }
  }
  if (scope) {
    const values = scope.range || [scope.point];
    if (values.some(number => number < 0 || number > duration + 1e-6) || (scope.range && values[0] > values[1])) throw new Error(`Choose a time between 00:00 and ${formatVideoTime(duration)}; the start must be before the end.`);
  }
  return scope;
}

function intentFor(text) {
  if (/\b(?:repeat\w*|return\w*|again|reappear\w*)\b/.test(text)) return 'repeat';
  if (/\b(?:unique|distinct|different)\b/.test(text)) return 'unique';
  if (/\bfirst\b/.test(text)) return 'first';
  if (/\blast\b/.test(text)) return 'last';
  if (/\b(?:most|peak|maximum|max|busiest|highest)\b/.test(text)) return 'peak';
  if (/\b(?:confidence|confident|threshold)\b/.test(text)) return 'confidence';
  if (/\b(?:where|position|located)\b/.test(text)) return 'position';
  if (/\b(?:how many|count|number of|total)\b/.test(text)) return 'count';
  if (/\bwhen\b/.test(text)) return 'sightings';
  if (/\b(?:is|are|was|were) there\b|\bdid you (?:detect|see|find)\b/.test(text)) return 'presence';
  if (/\b(?:classes|objects|detected|summary|summarize|overview)\b/.test(text)) return 'classes';
  return null;
}

/** Deterministic, free-text answers computed only from this recording's results. */
export function answerDetectionChat(patrol, question, { currentFrameId, context } = {}) {
  const query = String(question || '').trim();
  const reply = (text, frames = [], next = context) => ({ text, frames: unique(frames).slice(0, 6), context: next || null });
  if (!query) return reply('Type a detection question to begin.');
  if (query.length > 500) return reply('Keep your question within 500 characters.');
  if (patrol?.kind !== 'detections' || !patrol.frames?.length) return reply('Analyze a recording first. I answer from its detection results.');
  const text = query.toLowerCase().replace(/[’']/g, '').replace(/awning[ -]tricycles?/g, '__awning__');
  if (/\b(?:hello|hi|hey|help)\b/.test(text) && text.split(/\s+/).length <= 4) return reply(help);
  if (/\b(?:colou?r|speed|kmh|km\/h|mph|license|number plate|identity|gender|age|intent|reason|why|gps|address|weather|weapon|accident|crash)\b/.test(text)
      || /\b(?:red|blue|green|white|black|yellow|silver)\s+(?:car|truck|van|bus|vehicle|bike)/.test(text)) return reply('These detection results do not establish colors, speed, identity, event causes or other unrecorded attributes. I can check trained object classes, counts and timestamps instead.');
  const supported = patrol.model.classes || ['pedestrian', 'people', 'bicycle', 'car', 'van', 'truck', 'tricycle', 'awning-tricycle', 'bus', 'motor'];
  let labels = unique(aliases.flatMap(([pattern, classes]) => pattern.test(text) ? classes : [])).filter(label => supported.includes(label));
  const explicitLabels = labels.length > 0;
  const followup = /^(?:and\b|what about\b|how about\b)|\b(?:they|them|those|it|their|same object)\b/.test(text);
  const subject = /^(?:what about|how about|and)\s+(?:(?:the|a|an)\s+)?([a-z-]+)/.exec(text)?.[1];
  if (!explicitLabels && subject && !['them', 'those', 'it', 'they', 'their', 'these', 'that', 'at', 'between', 'after', 'before', 'first', 'last', 'how', 'when', 'where', 'what', 'now', 'current', 'this', 'total', 'unique', 'same', 'objects', 'object', 'frames', 'frame', 'detections', 'classes'].includes(subject)) return reply(help);
  if (!labels.length && followup) labels = context?.labels || [];
  const identityMatch = /\b(track|object)\s*(?:id\s*)?#?\s*(\d+)\b|#(\d+)\b/.exec(text);
  const identity = identityMatch ? { kind: identityMatch[1] || 'display', id: Number(identityMatch[2] || identityMatch[3]) } : followup && !explicitLabels ? context?.identity : null;
  const frameMatch = /\bframe\s*#?\s*(\d+)\b/.exec(text);
  let scope;
  try { scope = timeScope(text, patrol.video.duration) || (followup ? context?.scope : null); }
  catch (error) { return reply(error.message); }
  let intent = intentFor(text);
  if (followup && !intent) intent = context?.intent;
  if (scope?.range && /\b(?:first|last)\s+\d/.test(text) && ['first', 'last'].includes(intent)) intent = /\b(?:how many|count|total)\b/.test(text) ? 'count' : 'sightings';
  const explicitFrame = frameMatch || /\b(?:current|selected|this)\s+(?:frame|moment)|\bnow\b/.test(text) || scope?.point !== undefined;
  if (!intent && explicitFrame) intent = 'frame';
  const generic = /\b(?:objects?|class|classes|anything|detections?|video|footage|recording|frames?)\b/.test(text);
  if (!intent || (!labels.length && !identity && !generic && !explicitFrame && !followup && intent !== 'confidence')) return reply(help);
  const next = { intent, labels, identity, scope };
  const identityName = identity ? `${identity.kind === 'display' ? 'ID' : identity.kind} #${identity.id}` : '';
  const name = labels.length ? `${classLabel(labels)}${identity ? ` ${identityName}` : ''}` : identity ? identityName : 'object';
  const matches = detection => (!labels.length || labels.includes(detection.label)) && (!identity || (identity.kind === 'track' ? detection.trackId : identity.kind === 'object' ? detection.objectId : detection.objectId ?? detection.trackId) === identity.id);
  let frames = patrol.frames;
  if (scope?.range) frames = frames.filter(frame => frame.seconds >= scope.range[0] - 1e-6 && frame.seconds <= scope.range[1] + 1e-6);
  if (explicitFrame) {
    let frame;
    if (frameMatch) frame = patrol.frames.find(item => item.id === Number(frameMatch[1]));
    else if (scope?.point !== undefined) {
      const point = Math.min(scope.point, patrol.video.duration - 1e-8);
      frame = patrol.frames.findLast(item => item.seconds <= point + 1e-6);
      if (frame && point > (frame.endSeconds ?? frame.seconds + patrol.sampleInterval) + 1e-6) frame = null;
    } else frame = patrol.frames.find(item => item.id === currentFrameId) || patrol.frames[0];
    if (!frame) return reply('That frame or timestamp is not available in the analyzed results yet. Check analysis progress or choose an analyzed time.');
    frames = [frame];
  }
  const partial = detectionPlaybackReady(patrol) ? '' : ' Analysis is incomplete; this covers analyzed frames only.';
  const scopeText = scope?.range ? ` between ${formatVideoTime(scope.range[0])} and ${formatVideoTime(scope.range[1])}` : '';
  const respond = (message, evidence = []) => reply(message + scopeText + '.' + partial, evidence, next);
  if (!frames.length) return respond('No analyzed frames are available in that range');
  const observations = frames.map(frame => ({ frame, detections: frame.detections.filter(matches) }));
  const visible = observations.filter(item => item.detections.length);
  const peak = observations.reduce((best, item) => item.detections.length > best.detections.length ? item : best);
  if (intent === 'confidence') return respond(`The configured threshold for new detections/tracks is ${Math.round(patrol.model.confidenceThreshold * 100)}%. Scores marked “avg” are mean scores supporting a track's consensus class, not a guarantee that the class is correct`, [frames[0].id]);
  if (intent === 'repeat') {
    if (patrol.tracking?.method === 'browser-iou') return reply('Device GPU uses short-term overlap tracking. Select a cloud mode for BoT-SORT/ReID and repeated-appearance analysis.', [], next);
    const scoped = observations.map(({ frame, detections }) => ({ ...frame, detections }));
    const history = objectAppearanceHistory(scoped, patrol.sampleInterval);
    if (!history.length) return respond('The matching results have no object/track IDs, so repeated appearances cannot be established');
    const repeated = history.filter(item => item.appearanceCount >= 2);
    if (!repeated.length) return respond(`No repeated appearances were found for ${name} in the analyzed frames`);
    const shown = repeated.slice(0, 4);
    return respond(shown.map(item => `${item.possibleRepeat ? 'Possible match: ' : ''}${item.label} #${item.objectId}: ${item.appearanceCount} appearances, starting ${item.appearances.slice(0, 3).map(appearance => formatVideoTime(appearance.firstSeconds)).join(', ')}`).join('; ')
      + `${repeated.length > shown.length ? `; ${repeated.length - shown.length} more repeat candidates` : ''}. Matches are estimates; review the evidence`, shown.flatMap(item => item.appearances.map(appearance => appearance.firstFrameId)));
  }
  if (intent === 'unique') {
    const ids = unique(visible.flatMap(item => item.detections.map(detection => detection.objectId ?? detection.trackId)).filter(id => id !== undefined));
    if (!ids.length) return respond('These results do not have matching object/track IDs. Unique real-world objects cannot be counted reliably');
    const untracked = visible.some(item => item.detections.some(detection => detection.trackId === undefined && detection.objectId === undefined));
    return respond(`${ids.length} estimated ${name} IDs were observed${untracked ? '; some observations have no ID' : ''}. This is not a verified count of unique real-world objects; IDs can split or swap${patrol.tracking?.method === 'browser-iou' ? ', especially with browser overlap tracking' : ''}`, visible.slice(0, 3).map(item => item.frame.id));
  }
  if (intent === 'count' && /\bframes?\b/.test(text) && !frameMatch && !labels.length && !identity) return respond(`${frames.length} analyzed frames are available`, [frames[0].id, frames.at(-1).id]);
  if (!visible.length) return respond(`No ${name} detections were recorded in these analyzed frames`, [frames[0].id]);
  if (intent === 'count' && /\b(?:classes|class types|types)\b/.test(text)) return respond(`${unique(visible.flatMap(item => item.detections.map(detection => detection.label))).length} detected classes: ${unique(visible.flatMap(item => item.detections.map(detection => detection.label))).join(', ')}`, [visible[0].frame.id, visible.at(-1).frame.id]);
  if (intent === 'first' || intent === 'last') {
    const item = intent === 'first' ? visible[0] : visible.at(-1);
    return respond(`The ${intent} recorded ${name} detection is at ${formatVideoTime(item.frame.seconds)}`, [item.frame.id]);
  }
  if (intent === 'peak' || intent === 'count') {
    const total = visible.reduce((sum, item) => sum + item.detections.length, 0);
    const prefix = intent === 'count' && /\btotal\b/.test(text) ? `${total} ${name} observations across ${frames.length} analyzed frames. ` : '';
    return respond(`${prefix}The maximum per-frame count is ${peak.detections.length} ${name} ${peak.detections.length === 1 ? 'detection' : 'detections'} at ${formatVideoTime(peak.frame.seconds)}. Matching detections occur in ${visible.length} ${visible.length === 1 ? 'frame' : 'frames'}; repeated observations are not unique objects`, [peak.frame.id, visible[0].frame.id, visible.at(-1).frame.id]);
  }
  if (intent === 'sightings' || intent === 'presence') return respond(`${name} detections were recorded in ${visible.length} analyzed frames, first at ${formatVideoTime(visible[0].frame.seconds)} and last at ${formatVideoTime(visible.at(-1).frame.seconds)}. These sightings do not establish continuous visibility`, [visible[0].frame.id, visible.at(-1).frame.id]);
  if (intent === 'position') {
    const item = explicitFrame ? visible[0] : visible.find(item => item.frame.id === currentFrameId) || visible[0];
    const descriptions = item.detections.slice(0, 6).map(detection => {
      const x = (detection.box[0] + detection.box[2]) / 2, y = (detection.box[1] + detection.box[3]) / 2;
      const column = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : 'center', row = y < 1 / 3 ? 'upper' : y > 2 / 3 ? 'lower' : 'middle';
      return `${detection.label}${detection.trackId ? ` #${detection.objectId ?? detection.trackId}` : ''}: ${row === 'middle' && column === 'center' ? 'center' : `${row}-${column}`}`;
    });
    return respond(`At ${formatVideoTime(item.frame.seconds)}, image positions are ${descriptions.join('; ')}${item.detections.length > 6 ? `; ${item.detections.length - 6} additional detections` : ''}. These are positions within the video frame, not real-world locations`, [item.frame.id]);
  }
  const counts = new Map();
  for (const item of visible) for (const detection of item.detections) counts.set(detection.label, (counts.get(detection.label) || 0) + 1);
  if (explicitFrame) return respond(`At ${formatVideoTime(frames[0].seconds)}: ${[...counts].map(([label, count]) => `${count} ${label} ${count === 1 ? 'detection' : 'detections'}`).join(', ')}`, [frames[0].id]);
  return respond(`Detected classes: ${[...counts.keys()].join(', ')}. These are recorded model detections; counts do not establish unique objects`, [visible[0].frame.id, peak.frame.id, visible.at(-1).frame.id]);
}
