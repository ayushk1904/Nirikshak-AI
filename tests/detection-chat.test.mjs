import test from 'node:test';
import assert from 'node:assert/strict';
import { createDetectionPatrol } from '../src/detections.js';
import { answerDetectionChat, chatCoverage } from '../src/detection-chat.js';
import { detectionChatView, chatMessage } from '../src/detection-chat-view.js';

const detection = (label, id, extra = {}) => ({ label, classId: { car: 3, pedestrian: 0, bus: 8, truck: 5 }[label], confidence: 0.9,
  box: [0.1, 0.1, 0.3, 0.3], trackId: id, objectId: id, ...extra });
function fixture() {
  const car = id => detection('car', id);
  const sightings = [
    [car(7), detection('pedestrian', 21)],
    [car(7), car(8), detection('pedestrian', 21), detection('bus', 12)],
    [car(7), detection('bus', 12)], [],
    [detection('car', 99, { objectId: 7, possibleRepeat: true })],
    [detection('truck', 9)], [detection('truck', 9), car(8)], [],
    [detection('bus', 120, { objectId: 12 })],
    [detection('car', 200, { objectId: 7, possibleRepeat: true })], [], [],
  ];
  return createDetectionPatrol({ schemaVersion: 1, sampleInterval: 0.5, model: { file: 'skyPeak.pt', confidenceThreshold: 0.25 },
    video: { file: 'flight.mp4', url: './public/inference/video.mp4', duration: 6, fps: 2, width: 1000, height: 1000, frameCount: 12 },
    tracking: { method: 'botsort', reidentification: true }, analysis: { status: 'complete' },
    frames: sightings.map((detections, index) => ({ seconds: index / 2, image: `./public/inference/frames/${index}.jpg`, detections })),
  });
}

test('free-text counts cite the busiest frame and distinguish repeated observations from unique objects', () => {
  const patrol = fixture();
  const result = answerDetectionChat(patrol, 'How many cars were visible?');
  assert.match(result.text, /maximum per-frame count is 2 car detections at 00:00:00.500/);
  assert.match(result.text, /6 frames; repeated observations are not unique objects/);
  assert.equal(result.frames[0], 2);
  assert.match(answerDetectionChat(patrol, 'What is the total number of car detections?').text, /7 car observations/);
  assert.match(answerDetectionChat(patrol, 'How many unique cars?').text, /2 estimated car IDs.*not a verified count/);
});

test('class aliases, absent classes and unsupported objects do not fabricate observations', () => {
  const patrol = fixture();
  assert.match(answerDetectionChat(patrol, 'When were buses first seen?').text, /00:00:00.500/);
  assert.match(answerDetectionChat(patrol, 'How many people?').text, /1 pedestrian \/ people detection/);
  assert.match(answerDetectionChat(patrol, 'Were there vans?').text, /No van detections were recorded/);
  assert.match(answerDetectionChat(patrol, 'Were dogs detected?').text, /I can answer questions/);
  assert.match(answerDetectionChat(patrol, 'How many classes were detected?').text, /4 detected classes/);
});

test('timestamp, range and selected-frame answers use only the requested evidence', () => {
  const patrol = fixture();
  const at = answerDetectionChat(patrol, 'What was detected at 00:00.500?');
  assert.deepEqual(at.frames, [2]); assert.match(at.text, /2 car detections.*1 pedestrian detection.*1 bus detection/);
  const range = answerDetectionChat(patrol, 'How many cars between 2 and 3 seconds?');
  assert.match(range.text, /maximum per-frame count is 1/);
  assert.ok(range.frames.every(id => [5, 7].includes(id)));
  assert.match(answerDetectionChat(patrol, 'What is in frame 4?').text, /No object detections/);
  assert.deepEqual(answerDetectionChat(patrol, 'What is in this frame?', { currentFrameId: 2 }).frames, [2]);
  assert.match(answerDetectionChat(patrol, 'How many analyzed frames?').text, /12 analyzed frames/);
});

test('first/last sightings and IDs retain correct video timestamps', () => {
  const patrol = fixture();
  assert.deepEqual(answerDetectionChat(patrol, 'When did the bus last appear?').frames, [9]);
  assert.match(answerDetectionChat(patrol, 'When did track 99 first appear?').text, /00:00:02.000/);
  assert.match(answerDetectionChat(patrol, 'When was object 7 last seen?').text, /00:00:04.500/);
  assert.match(answerDetectionChat(patrol, 'Where are cars at 00:00?').text, /upper-left/);
});

test('follow-up class questions retain intent while unknown classes cannot inherit a different class', () => {
  const patrol = fixture();
  const first = answerDetectionChat(patrol, 'How many cars?');
  const next = answerDetectionChat(patrol, 'What about trucks?', { context: first.context });
  assert.match(next.text, /1 truck detection at 00:00:02.500/);
  assert.match(answerDetectionChat(patrol, 'What about dogs?', { context: first.context }).text, /I can answer questions/);
  const object = answerDetectionChat(patrol, 'When was object 7 first seen?');
  assert.match(answerDetectionChat(patrol, 'What about buses?', { context: object.context }).text, /first recorded bus detection is at 00:00:00.500/);
});

test('repeat answers retain possible-match caveats and respect browser tracking limits', () => {
  const patrol = fixture();
  const result = answerDetectionChat(patrol, 'Which cars appeared repeatedly?');
  assert.match(result.text, /Possible match: car #7: 3 appearances/);
  assert.ok(result.frames.every(id => patrol.frames.some(frame => frame.id === id)));
  patrol.tracking.method = 'browser-iou';
  assert.match(answerDetectionChat(patrol, 'Did any cars return?').text, /Select a cloud mode/);
});

test('incomplete analysis is identified and unavailable or invalid times are rejected', () => {
  const patrol = fixture(); patrol.frames = patrol.frames.slice(0, 3); patrol.analysis.status = 'processing';
  assert.match(answerDetectionChat(patrol, 'How many cars?').text, /Analysis is incomplete/);
  assert.match(answerDetectionChat(patrol, 'What is at 4 seconds?').text, /not available.*yet/);
  assert.match(answerDetectionChat(patrol, 'What is at 7 seconds?').text, /Choose a time between/);
  assert.match(answerDetectionChat(patrol, 'What is at 00:99?').text, /valid video timestamp/);
  assert.match(chatCoverage(patrol), /of 6.0s available/);
});

test('unsupported attributes and oversized questions receive grounded limitations', () => {
  const patrol = fixture();
  for (const query of ['How many red cars?', 'What is the car speed?', 'Why did the truck stop?', 'What is the license plate?']) assert.match(answerDetectionChat(patrol, query).text, /do not establish/);
  assert.match(answerDetectionChat(patrol, 'x'.repeat(501)).text, /500 characters/);
  assert.match(answerDetectionChat(null, 'How many cars?').text, /Analyze a recording first/);
});

test('chat UI escapes user/model text and drafts, provides keyboard input, and only links existing evidence', () => {
  const patrol = fixture();
  const message = chatMessage({ role: 'user', text: '<img src=x onerror=alert(1)>', frames: [2, 999] }, patrol);
  assert.doesNotMatch(message, /<img/); assert.match(message, /&lt;img/);
  assert.match(message, /#overview\/frame\/2/); assert.doesNotMatch(message, /frame\/999/);
  const markup = detectionChatView(patrol, { draft: '</textarea><script>alert(1)</script>' });
  assert.doesNotMatch(markup, /<script>/); assert.match(markup, /&lt;\/textarea&gt;/);
  assert.match(markup, /role="log"/); assert.match(markup, /maxlength="500"/);
  assert.match(markup, /Detection chat/); assert.doesNotMatch(markup, /Quick questions|data-action="ask"/);
});
