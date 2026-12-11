import test from 'node:test';
import assert from 'node:assert/strict';
import { createDetectionPatrol, formatVideoTime, sampleAtTime, detectionOverlay } from '../src/detections.js';
import { filterFrames, answerQuestion } from '../src/data.js';

const detection = label => ({ label, confidence: 0.8, box: [0.1, 0.2, 0.3, 0.4] });
const manifest = () => ({
  schemaVersion: 1, sampleInterval: 0.5,
  model: { file: 'custom.pt', confidenceThreshold: 0.25 },
  video: { url: './public/inference/video.mp4', duration: 2, width: 1920, height: 1080, fps: 30, frameCount: 60 },
  frames: [
    { seconds: 0, image: './public/inference/frames/1.jpg', detections: [detection('car'), detection('pedestrian')] },
    { seconds: 0.5, image: './public/inference/frames/2.jpg', detections: [detection('car'), detection('car'), detection('pedestrian')] },
    { seconds: 1, image: './public/inference/frames/3.jpg', detections: [] },
  ],
});

test('real patrol supports multiple object classes in the same sample and an empty frame', () => {
  const p = createDetectionPatrol(manifest());
  assert.deepEqual(filterFrames(p.frames, 'pedestrian').map(f => f.id), [1, 2]);
  assert.deepEqual(filterFrames(p.frames, 'car', '00:00:00.500–00:00:01.000').map(f => f.id), [2]);
  assert.deepEqual(filterFrames(p.frames, 'No object').map(f => f.id), [3]);
  assert.equal(p.frames[0].battery, null);
  assert.equal(p.frames[0].altitude, null);
  assert.deepEqual(p.alerts, []);
});

test('seeking uses the most recent analyzed frame and clamps to clip boundaries', () => {
  const { frames } = createDetectionPatrol(manifest());
  assert.equal(sampleAtTime(frames, 0), 0);
  assert.equal(sampleAtTime(frames, 0.499), 0);
  assert.equal(sampleAtTime(frames, 0.5), 1);
  assert.equal(sampleAtTime(frames, 1.9), 2);
  assert.equal(formatVideoTime(3600.125), '01:00:00.125');
});

test('answers cite actual samples and do not equate detections with unique vehicles or entries', () => {
  const p = createDetectionPatrol(manifest());
  const peak = answerQuestion(p, p.questions[1]);
  assert.match(peak.text, /3 detections at 00:00:00.500/);
  assert.deepEqual(peak.frames, [1, 2, 3]);
  const classes = answerQuestion(p, p.questions[0]);
  assert.match(classes.text, /car, pedestrian/);
  assert.match(classes.text, /unique counts and entries are not calculated/);
  assert.deepEqual(classes.frames, [1, 3]);
});

test('bad or unordered detections fail before the dashboard uses them', () => {
  const outside = manifest();
  outside.frames[0].detections[0].box[2] = 1.1;
  assert.throws(() => createDetectionPatrol(outside), /Invalid object detection/);
  const unordered = manifest();
  unordered.frames[1].seconds = 0;
  assert.throws(() => createDetectionPatrol(unordered), /Invalid sampled frame/);
  const missing = manifest();
  missing.video.width = 0;
  assert.throws(() => createDetectionPatrol(missing), /Invalid video/);
});

test('normalized boxes retain source coordinates in the video overlay', () => {
  const p = createDetectionPatrol(manifest());
  const overlay = detectionOverlay(p.frames[0]);
  assert.match(overlay, /x="100" y="112.5" width="200" height="112.5"/);
  assert.match(overlay, /car 80%/);
  assert.match(overlay, /pedestrian 80%/);
});

test('tracked sightings retain IDs across samples and display them without claiming unique counts', () => {
  const data = manifest();
  data.tracking = { method: 'botsort', reidentification: true, scope: 'video' };
  data.frames[0].detections[0].trackId = 7;
  data.frames[1].detections[0].trackId = 7;
  const p = createDetectionPatrol(data);
  assert.equal(p.frames[0].detections[0].trackId, p.frames[1].detections[0].trackId);
  assert.match(detectionOverlay(p.frames[1]), /car #7 80%/);
  assert.match(answerQuestion(p, p.questions[0]).text, /IDs are estimates within this video/);
  assert.match(answerQuestion(p, p.questions[0]).text, /unique counts and entries are not calculated/);
  data.frames[1].detections[0].trackId = '<script>';
  assert.throws(() => createDetectionPatrol(data), /Invalid object track ID/);
});

function appearanceManifest(sightings) {
  const data = manifest();
  data.sampleInterval = 0.1;
  data.video.duration = 12;
  data.frames = sightings.map(([seconds, ids], index) => ({
    seconds, image: `./public/inference/frames/${index + 1}.jpg`,
    detections: ids.map(identity => ({ ...detection('car'), ...identity })),
  }));
  return data;
}

test('repeat appearances require disappearance and return, rather than many continuous frames', () => {
  const p = createDetectionPatrol(appearanceManifest([
    [0, [{ trackId: 7 }]], [0.1, [{ trackId: 7 }]], [0.2, []], [0.5, [{ trackId: 7 }]],
  ]));
  assert.equal(p.objectHistory[0].sightings, 3);
  assert.equal(p.objectHistory[0].appearanceCount, 1);
  assert.deepEqual(p.repeatedObjects, []);
  assert.match(answerQuestion(p, p.questions[2]).text, /No object has two separate appearances/);
});

test('two and three separate appearances include evidence links at the actual return times', () => {
  const p = createDetectionPatrol(appearanceManifest([
    [0, [{ trackId: 7 }]], [0.1, [{ trackId: 7 }]], [1, []],
    [2, [{ trackId: 7 }]], [2.1, [{ trackId: 7 }]], [4, [{ trackId: 7 }]],
  ]));
  assert.equal(p.repeatedObjects.length, 1);
  assert.equal(p.repeatedObjects[0].appearanceCount, 3);
  const answer = answerQuestion(p, p.questions[2]);
  assert.match(answer.text, /car #7: 3 appearances/);
  assert.match(answer.text, /00:00:00.000, 00:00:02.000, 00:00:04.000/);
  assert.deepEqual(answer.frames, [1, 4, 6]);
});

test('a similar class alone is not a repeat, while a possible appearance match remains marked', () => {
  const separate = createDetectionPatrol(appearanceManifest([[0, [{ trackId: 1 }]], [2, [{ trackId: 2 }]]]));
  assert.equal(separate.repeatedObjects.length, 0);
  const p = createDetectionPatrol(appearanceManifest([
    [0, [{ trackId: 1, objectId: 1 }]],
    [2, [{ trackId: 8, objectId: 1, possibleRepeat: true, appearanceNumber: 2 }]],
  ]));
  assert.equal(p.repeatedObjects[0].appearanceCount, 2);
  assert.match(answerQuestion(p, p.questions[2]).text, /Possible repeat: car #1/);
  assert.match(detectionOverlay(p.frames[1]), /car #1 · Appearance 2\?/);
});

test('untracked recordings report that repeat appearances need another analysis', () => {
  const p = createDetectionPatrol(manifest());
  const answer = answerQuestion(p, p.questions[2]);
  assert.match(answer.text, /no object IDs/);
  assert.deepEqual(answer.frames, []);
});
