import test from 'node:test';
import assert from 'node:assert/strict';
import { validateVideo, createUploadController } from '../src/upload.js';

test('upload validation accepts MP4 names with spaces and rejects empty, oversized, and other files', () => {
  assert.equal(validateVideo({ name: 'Drone flight (2).MP4', size: 4000 }), '');
  assert.match(validateVideo({ name: 'video.txt', size: 10 }), /MP4/);
  assert.match(validateVideo({ name: 'video.mp4', size: 0 }), /empty/);
  assert.match(validateVideo({ name: 'video.mp4', size: 1024 ** 3 + 1 }), /1 GB/);
});

test('a completed video session can reopen without uploading or running inference again', async t => {
  const jobId = 'd506ecf8-ee88-44f6-afee-f50138a1cdca';
  const manifest = { frames: [{ seconds: 0 }, { seconds: 19.9666667 }], analysis: { status: 'complete' } };
  const calls = [], received = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options?.method || 'GET']);
    const result = url.endsWith('/results') ? manifest : { id: jobId, name: 'whole-flight.mp4', status: 'complete', progress: 1, sampleCount: 2 };
    return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } });
  });
  const controller = createUploadController({ onUpdate() {}, onResults(data, first) { received.push([data, first]); } });
  await controller.resume(jobId);
  assert.equal(controller.state.phase, 'complete');
  assert.equal(controller.state.name, 'whole-flight.mp4');
  assert.deepEqual(received, [[manifest, true]]);
  assert.ok(calls.every(([, method]) => method === 'GET'));
});

test('a missing resumed session reports a failure and allows a fresh upload', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: 'This video session was not found.' }), { status: 404, headers: { 'content-type': 'application/json' } }));
  const controller = createUploadController({ onUpdate() {}, onResults() {} });
  await controller.resume('d506ecf8-ee88-44f6-afee-f50138a1cdca');
  assert.equal(controller.state.phase, 'failed');
  assert.equal(controller.state.jobId, null);
  assert.match(controller.state.error, /not found/);
});

test('processing downloads only new frames and completion refreshes corrected earlier labels', async t => {
  const id = 'd506ecf8-ee88-44f6-afee-f50138a1cdca';
  let stage = 0;
  const scheduled = [], requests = [], received = [];
  t.mock.method(globalThis, 'setTimeout', callback => { scheduled.push(callback); return scheduled.length; });
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    let body;
    if (url.includes('/results')) {
      body = stage === 0 ? { frames: [{ seconds: 0, label: 'truck' }] }
        : stage === 1 ? { frameOffset: 1, totalFrames: 2, frames: [{ seconds: 0.1, label: 'car' }] }
        : { frames: [{ seconds: 0, label: 'car' }, { seconds: 0.1, label: 'car' }] };
    } else body = { name: 'clip.mp4', status: stage === 2 ? 'complete' : 'processing', progress: stage / 2, sampleCount: stage ? 2 : 1 };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  });
  const controller = createUploadController({ onUpdate() {}, onResults(data) { received.push(data); } });
  await controller.resume(id);
  stage = 1;
  await scheduled.shift()();
  assert.deepEqual(received[1].frames.map(frame => frame.seconds), [0, 0.1]);
  assert.ok(requests.includes(`/api/jobs/${id}/results?after=1`));
  stage = 2;
  await scheduled.shift()();
  assert.deepEqual(received[2].frames.map(frame => frame.label), ['car', 'car']);
  assert.equal(controller.state.phase, 'complete');
  assert.equal(scheduled.length, 0);
});
