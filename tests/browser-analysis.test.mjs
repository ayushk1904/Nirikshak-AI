import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeInBrowser, supportsBrowserAnalysis } from '../src/browser-analysis.js';
import { createUploadController } from '../src/upload.js';
import { createDetectionPatrol, answerDetectionQuestion } from '../src/detections.js';
import { detectionPlaybackReady } from '../src/video-playback.js';
import { decodeDetections, letterboxGeometry, detectorShapes, BrowserTracks } from '../src/browser-detections.js';

test('dynamic browser model shapes preserve the 960-pixel detection scale for all aspect ratios', () => {
  assert.deepEqual(detectorShapes(540, 960, 10), { shape: [4, 3, 960, 544], outputShape: [4, 14, 10710] });
  assert.deepEqual(detectorShapes(960, 540, 10).shape, [4, 3, 544, 960]);
  assert.deepEqual(detectorShapes(960, 720, 10).shape, [4, 3, 736, 960]);
  assert.deepEqual(detectorShapes(200, 200, 10, 1).shape, [1, 3, 960, 960]);
});

test('browser detection reverses letterboxing and suppresses only overlapping detections of the same class', () => {
  const anchors = 3;
  const raw = new Float32Array([272, 272, 272, 480, 480, 480, 200, 200, 200, 400, 400, 400, 0.9, 0.8, 0.1, 0.1, 0.2, 0.85]);
  const selected = decodeDetections(raw, anchors, ['car', 'truck'], letterboxGeometry(540, 960, 544, 960), 540, 960);
  assert.deepEqual(selected.map(item => item.label), ['car', 'truck']);
  assert.ok(Math.abs(selected[0].box[0] - 170 / 540) < 1e-6);
  assert.ok(Math.abs(selected[0].box[2] - 370 / 540) < 1e-6);
  assert.throws(() => decodeDetections(new Float32Array(1), anchors, ['car'], {}, 1, 1), /shape/);
});

test('browser tracking associates one detection per track and does not invent reidentification after disappearance', () => {
  const tracks = new BrowserTracks();
  const detection = { box: [0.1, 0.1, 0.3, 0.3], label: 'car', confidence: 0.8 };
  const first = tracks.update([detection], 0)[0];
  const next = tracks.update([detection, detection], 0.03);
  assert.equal(next[0].trackId, first.trackId);
  assert.notEqual(next[0].trackId, next[1].trackId);
  assert.notEqual(tracks.update([detection], 2)[0].trackId, first.trackId);
});

test('browser capability detection requires secure GPU, decoding and worker support', () => {
  assert.equal(supportsBrowserAnalysis({}), false);
  const environment = { isSecureContext: true, navigator: { gpu: {} }, VideoDecoder() {}, Worker() {}, OffscreenCanvas() {} };
  assert.equal(supportsBrowserAnalysis(environment), true);
  assert.equal(supportsBrowserAnalysis({ ...environment, isSecureContext: false }), false);
});

test('cancelling the browser worker terminates decode and inference and ignores late output', async () => {
  const controller = new AbortController();
  let worker, terminated = 0, events = 0;
  const pending = analyzeInBrowser(new File(['source'], 'large.mp4'), { signal: controller.signal, onEvent() { events++; },
    workerFactory: () => (worker = { postMessage() {}, terminate() { terminated++; } }),
  });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  worker.onmessage({ data: { type: 'metadata' } });
  assert.equal(terminated, 1); assert.equal(events, 0);
});

test('device analysis retains every frame, creates no upload, integrates playback, and exports portable detection data', async t => {
  const calls = [], patrols = [];
  t.mock.method(globalThis, 'fetch', async url => { calls.push(url); return new Response(JSON.stringify({ available: true, runtime: 'zerogpu', maxUploadBytes: 1024 ** 3, chunkUploadBytes: 8 }), { headers: { 'content-type': 'application/json' } }); });
  const controller = createUploadController({ browserSupported: () => true, onUpdate() {},
    onResults(data) { patrols.push(createDetectionPatrol(data, { localAssetUrls: controller.localAssetUrls })); },
    async browserAnalyze(file, { previewUrl, onEvent }) {
      assert.equal(file.name, 'large.mp4');
      const video = { url: previewUrl, file: file.name, width: 2160, height: 3840, fps: 32, frameCount: 3, duration: 0.1 };
      onEvent({ type: 'metadata', manifest: { schemaVersion: 1, model: { file: 'model.pt', confidenceThreshold: 0.25 }, video,
        runtime: { device: 'webgpu', everyFrame: true }, sampleInterval: 1 / 32, tracking: { method: 'browser-iou', reidentification: false }, analysis: { status: 'processing' } } });
      for (let i = 0; i < 3; i++) onEvent({ type: 'samples', progress: (i + 1) / 3, frames: [{ seconds: i / 32, endSeconds: i === 2 ? 0.1 : (i + 1) / 32, image: new Blob(['jpeg'], { type: 'image/jpeg' }), detections: [] }] });
      onEvent({ type: 'complete', video, summary: { sampledFrames: 3 } });
    },
  });
  await controller.checkHealth();
  assert.equal(controller.state.mode, 'detailed');
  controller.setMode('browser');
  await controller.upload(new File(['large source bytes'], 'large.mp4'));
  assert.equal(controller.state.phase, 'complete');
  assert.equal(controller.state.uploadedBytes, 0);
  assert.deepEqual(calls, ['/api/health']);
  assert.deepEqual(patrols.at(-1).frames.map(frame => frame.seconds), [0, 1 / 32, 2 / 32]);
  assert.equal(detectionPlaybackReady(patrols.at(-1)), true);
  assert.match(answerDetectionQuestion(patrols.at(-1), 'Which objects appeared repeatedly?').text, /Choose a cloud mode/);
  const url = controller.exportResults();
  const { resolveObjectURL } = await import('node:buffer');
  const payload = JSON.parse(await resolveObjectURL(url).text());
  assert.equal(payload.frames.length, 3);
  assert.equal(payload.video.url, null);
  assert.equal(payload.frames[0].image, undefined);
  assert.equal(controller.localAssetUrls.size, 5); // Original, three previews, export.
  controller.reset();
  assert.equal(controller.localAssetUrls.size, 0);
});

test('untrusted manifests cannot reference blob URLs owned by another session', () => {
  const data = { schemaVersion: 1, video: { url: 'blob:unowned', duration: 1 }, frames: [{}], sampleInterval: 1 };
  assert.throws(() => createDetectionPatrol(data), /Invalid detection manifest/);
});

test('a failed GPU never falls back to uploading the original without selecting a cloud mode', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('Unexpected upload'); });
  const controller = createUploadController({ browserSupported: () => true, onUpdate() {}, onResults() {}, async browserAnalyze() { throw new Error('GPU unavailable'); } });
  controller.setMode('browser');
  await controller.upload(new File(['source'], 'large.mp4'));
  assert.equal(controller.state.phase, 'failed');
  assert.match(controller.state.error, /GPU unavailable/);
  assert.equal(calls, 0);
  controller.reset();
});

test('GitHub Pages runs browser analysis without depending on a backend health request', async t => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; throw new Error('No backend exists'); });
  const controller = createUploadController({ staticHost: true, browserSupported: () => true, onUpdate() {}, onResults() {} });
  await controller.checkHealth();
  assert.equal(controller.state.runtime, 'static');
  assert.equal(controller.state.mode, 'browser');
  assert.equal(controller.state.available, true);
  assert.equal(requests, 0);
});
