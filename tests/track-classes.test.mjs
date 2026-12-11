import test from 'node:test';
import assert from 'node:assert/strict';
import { stabilizeTrackClasses } from '../src/track-classes.js';
import { readFileSync, existsSync } from 'node:fs';
import { createDetectionPatrol } from '../src/detections.js';

const sighting = (trackId, label, confidence) => ({ trackId, label, confidence, box: [0.1, 0.1, 0.3, 0.3] });

test('an isolated car/truck switch does not change the label of the tracked vehicle', () => {
  const input = [sighting(26, 'car', 0.8), sighting(26, 'truck', 0.32), sighting(26, 'car', 0.64)].map(detection => ({ detections: [detection] }));
  const frames = stabilizeTrackClasses(input);
  assert.deepEqual(frames.map(frame => frame.detections[0].label), ['car', 'car', 'car']);
  assert.equal(frames[1].detections[0].rawLabel, 'truck');
  assert.equal(frames[1].detections[0].rawConfidence, 0.32);
  assert.equal(frames[1].detections[0].confidence, 0.72);
  assert.equal(input[1].detections[0].label, 'truck');
  assert.deepEqual(stabilizeTrackClasses(frames), frames);
});

test('later evidence can correct an initially wrong label without changing another vehicle', () => {
  const frames = stabilizeTrackClasses([
    { detections: [sighting(1, 'car', 0.3), sighting(2, 'car', 0.7)] },
    { detections: [sighting(1, 'truck', 0.9), sighting(2, 'car', 0.8)] },
  ]);
  assert.equal(frames[0].detections[0].label, 'truck');
  assert.equal(frames[0].detections[1].label, 'car');
});

test('untracked detections remain per-frame observations', () => {
  const detection = { label: 'car', confidence: 0.7 };
  assert.deepEqual(stabilizeTrackClasses([{ detections: [detection] }])[0].detections[0], detection);
});

const example = 'artifacts/uploads/d506ecf8-ee88-44f6-afee-f50138a1cdca/patrol.json';
test('reported frames 8 and 9 of vehicle 26 resolve to the same car label', { skip: !existsSync(example) }, () => {
  const patrol = createDetectionPatrol(JSON.parse(readFileSync(example, 'utf8')));
  const frames = [patrol.frames[7], patrol.frames[8]];
  assert.deepEqual(frames.map(frame => frame.detections.find(d => d.trackId === 26).label), ['car', 'car']);
});
