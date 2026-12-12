import test from 'node:test';
import assert from 'node:assert/strict';
import { validateVideo, createUploadController } from '../src/upload.js';

test('upload validation accepts MP4 names with spaces and rejects empty, oversized, and other files', () => {
  assert.equal(validateVideo({ name: 'Drone flight (2).MP4', size: 4000 }), '');
  assert.match(validateVideo({ name: 'video.txt', size: 10 }), /MP4/);
  assert.match(validateVideo({ name: 'video.mp4', size: 0 }), /empty/);
  assert.match(validateVideo({ name: 'video.mp4', size: 1024 ** 3 + 1 }), /1 GB/);
  assert.equal(validateVideo({ name: 'one-gigabyte.mp4', size: 1024 ** 3 }), '');
});

test('a GPU-capable visitor keeps cloud tracking and gets a compressed detailed upload by default on Hugging Face', async t => {
  let preparedMode, browserCalls = 0;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    return new Response(JSON.stringify({ available: true, runtime: 'zerogpu', maxUploadBytes: 1024 ** 3, chunkUploadBytes: 4 * 1024 ** 2 }), { headers: { 'content-type': 'application/json' } });
  });
  const controller = createUploadController({ browserSupported: () => true, onUpdate() {}, onResults() {},
    async browserAnalyze() { browserCalls++; },
    async prepare(file, { mode }) { preparedMode = mode; throw new Error('Preparation fixture stopped before transfer.'); },
  });
  await controller.checkHealth();
  await controller.upload(new File(['source video'], 'large.mp4'));
  assert.equal(preparedMode, 'detailed');
  assert.equal(browserCalls, 0);
  assert.deepEqual(calls, ['/api/health']);
  assert.equal(controller.state.phase, 'failed');
  controller.reset();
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

test('the original video is playable before upload finishes and its URL is released on reset', async t => {
  const old = globalThis.XMLHttpRequest;
  t.after(() => { if (old === undefined) delete globalThis.XMLHttpRequest; else globalThis.XMLHttpRequest = old; });
  let sent = false;
  const originalFetch = globalThis.fetch;
  globalThis.XMLHttpRequest = class {
    upload = {};
    open() {}
    setRequestHeader() {}
    send() { sent = true; }
    abort() { this.onabort(); }
  };
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.startsWith('blob:')) return originalFetch(url);
    return new Response(JSON.stringify({ available: true, maxUploadBytes: 1024 ** 3 }), { headers: { 'content-type': 'application/json' } });
  });
  const file = new File(['original footage'], 'flight.mp4', { type: 'video/mp4' });
  const controller = createUploadController({ onUpdate() {}, onResults() {} });
  await controller.checkHealth();
  const upload = controller.upload(file);
  assert.equal(sent, true);
  assert.equal(controller.state.phase, 'uploading');
  assert.match(controller.state.previewUrl, /^blob:/);
  const preview = controller.state.previewUrl;
  assert.equal(await (await originalFetch(preview)).text(), 'original footage');
  const revoked = [];
  const revoke = URL.revokeObjectURL;
  t.mock.method(URL, 'revokeObjectURL', url => { revoked.push(url); revoke.call(URL, url); });
  await controller.cancel();
  await upload;
  assert.equal(controller.state.previewUrl, preview);
  controller.reset();
  assert.equal(controller.state.previewUrl, null);
  assert.deepEqual(revoked, [preview]);
});

test('cloud preparation uploads only the smaller copy while preserving original playback and disclosure', async t => {
  const old = globalThis.XMLHttpRequest;
  t.after(() => { if (old === undefined) delete globalThis.XMLHttpRequest; else globalThis.XMLHttpRequest = old; });
  const originalFetch = globalThis.fetch;
  const original = new File(['original full quality video'], 'flight.mp4');
  const copy = new File(['copy'], 'flight.mp4');
  const phases = [], parts = [], inits = [], submissions = [];
  const id = 'd506ecf8-ee88-44f6-afee-f50138a1cdca';
  globalThis.XMLHttpRequest = class {
    upload = {};
    open() {}
    setRequestHeader() {}
    async send(part) { parts.push(await part.text()); this.status = 200; this.onload(); }
    abort() { this.onabort(); }
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    let data;
    if (url.endsWith('/health')) data = { available: true, runtime: 'zerogpu', chunkUploadBytes: 8, maxUploadBytes: 1024 ** 3 };
    else if (url.endsWith('/init')) { inits.push(JSON.parse(options.body)); data = { id, chunkBytes: 8, chunkCount: 1 }; }
    else if (url.endsWith('/finish')) data = { id, status: 'loading' };
    else if (url.endsWith('/results')) data = { frames: [{ seconds: 0 }] };
    else data = { id, status: 'complete', name: original.name, progress: 1, sampleCount: 1 };
    return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
  });
  const controller = createUploadController({
    onUpdate() { phases.push(controller.state.phase); }, onResults() {},
    async prepare(file, { onProgress, mode }) {
      assert.equal(file, original); assert.equal(mode, 'fast'); onProgress(0.5);
      return { file: copy, preparation: { mode, sourceBytes: original.size, uploadBytes: copy.size } };
    },
    async submitCloud(job) { submissions.push(job); },
  });
  await controller.checkHealth();
  controller.setMode('fast');
  await controller.upload(original);
  // poll() fetches the completed manifest asynchronously.
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(parts, ['copy']);
  assert.equal(inits[0].size, copy.size);
  assert.equal(inits[0].preparation.sourceBytes, original.size);
  assert.equal(await (await originalFetch(controller.state.previewUrl)).text(), await original.text());
  assert.equal(controller.state.phase, 'complete');
  assert.match(controller.state.notice, /brief events/);
  assert.ok(phases.indexOf('preparing') < phases.indexOf('uploading'));
  assert.deepEqual(submissions, [id]);
  controller.reset();
});

test('cancelling cloud preparation creates no upload session and leaves original playback available', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    return new Response(JSON.stringify({ available: true, runtime: 'zerogpu', chunkUploadBytes: 8, maxUploadBytes: 1024 ** 3 }), { headers: { 'content-type': 'application/json' } });
  });
  const controller = createUploadController({ onUpdate() {}, onResults() {},
    prepare(file, { signal }) { return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')))); },
  });
  await controller.checkHealth();
  const pending = controller.upload(new File(['original'], 'flight.mp4'));
  assert.equal(controller.state.phase, 'preparing');
  await controller.cancel();
  await pending;
  assert.equal(controller.state.phase, 'cancelled');
  assert.match(controller.state.previewUrl, /^blob:/);
  assert.deepEqual(calls, ['/api/health']);
  controller.reset();
});
