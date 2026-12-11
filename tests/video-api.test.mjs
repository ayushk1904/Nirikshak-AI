import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createStaticServer } from '../scripts/serve.mjs';
import { createVideoApi } from '../scripts/video-api.mjs';
import { createDetectionPatrol } from '../src/detections.js';

const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(20)]);
async function eventually(fn) {
  for (let attempt = 0; attempt < 100; attempt++) { const value = await fn(); if (value) return value; await delay(10); }
  throw new Error('Expected analysis state was not reached.');
}

async function setup(t, runInference, options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'nirikshak-api-test-'));
  await mkdir(path.join(directory, 'models'));
  await writeFile(path.join(directory, 'models', 'test.pt'), 'test-only weights');
  const api = createVideoApi({ storageRoot: path.join(directory, 'uploads'), modelDirectory: path.join(directory, 'models'), maxUploadBytes: 128, runInference, ...options });
  const server = createStaticServer(directory, { videoApi: api });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    api.close();
    await new Promise(resolve => server.close(resolve));
    if (path.dirname(directory) !== path.resolve(tmpdir()) || !path.basename(directory).startsWith('nirikshak-api-test-')) throw new Error('Unexpected fixture path');
    await rm(directory, { recursive: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const upload = (name = 'flight.mp4', body = mp4, headers = {}) => fetch(`${base}/api/videos`, { method: 'POST', headers: { 'Content-Type': 'video/mp4', 'X-File-Name': encodeURIComponent(name), ...headers }, body });
  return { base, upload };
}

test('the upload API rejects invalid files and origins before running the model', async t => {
  let runs = 0;
  const { base, upload } = await setup(t, async () => { runs++; });
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  assert.equal((await upload('notes.txt')).status, 400);
  assert.equal((await upload('fake.mp4', Buffer.from('not an mp4'))).status, 400);
  assert.equal((await upload('large.mp4', Buffer.alloc(129))).status, 413);
  assert.equal((await upload('empty.mp4', Buffer.alloc(0))).status, 400);
  assert.equal((await upload('flight.mp4', mp4, { Origin: 'https://another-site.example' })).status, 403);
  assert.equal((await fetch(`${base}/models/test.pt`)).status, 403);
  assert.equal(runs, 0);
});

test('analysis-copy metadata is bounded, stripped of unknown fields, and retained in the inference config', async t => {
  let config;
  const { base } = await setup(t, async file => { config = JSON.parse(await readFile(file, 'utf8')); }, { chunkBytes: 64 });
  const init = preparation => fetch(`${base}/api/videos/init`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'fast.mp4', size: mp4.length, preparation }) });
  const preparation = { mode: 'fast', sourceBytes: 120, sourceWidth: 2160, sourceHeight: 3840, sourceFps: 32, sourceDuration: 1,
    width: 540, height: 960, frameRate: 10, bitrate: 1_500_000, model: '/injected/path', uploadBytes: 1 };
  assert.equal((await init({ ...preparation, mode: 'anything' })).status, 400);
  assert.equal((await init({ ...preparation, frameRate: 100 })).status, 400);
  assert.equal((await init({ ...preparation, sourceBytes: 129 })).status, 400);
  const response = await init(preparation);
  assert.equal(response.status, 201);
  const job = await response.json();
  assert.equal((await fetch(`${base}/api/jobs/${job.id}/chunks/0`, { method: 'PUT', body: mp4 })).status, 200);
  assert.equal((await fetch(`${base}/api/jobs/${job.id}/finish`, { method: 'POST' })).status, 202);
  await eventually(() => config);
  assert.equal(config.preparation.mode, 'fast');
  assert.equal(config.preparation.uploadBytes, mp4.length);
  assert.equal(config.preparation.model, undefined);
  assert.notEqual(config.model, preparation.model);
});

test('uploads expose incremental results, isolate sessions, support cancellation, and export completion data', async t => {
  const gates = [];
  const { base, upload } = await setup(t, async (configFile, emit, signal) => {
    const config = JSON.parse(await readFile(configFile, 'utf8'));
    const video = { url: `${config.assetBase}/video.mp4`, file: config.name, duration: 1, fps: 30, frameCount: 30, width: 1920, height: 1080 };
    emit({ type: 'metadata', manifest: { schemaVersion: 1, sampleInterval: 0.5, model: { file: 'test.pt', confidenceThreshold: 0.25 }, video } });
    await mkdir(path.join(config.output, 'frames'));
    await writeFile(path.join(config.output, 'frames', 'frame-000001.jpg'), 'image fixture');
    emit({ type: 'sample', progress: 0.5, frame: { seconds: 0, image: `${config.assetBase}/frames/frame-000001.jpg`, detections: [{ label: 'car', confidence: 0.9, box: [0.1, 0.2, 0.3, 0.4] }] } });
    await new Promise((resolve, reject) => {
      gates.push(resolve);
      if (signal.aborted) reject(new Error('cancelled'));
      else signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    });
    emit({ type: 'sample', progress: 0.99, frame: { seconds: 0.5, image: `${config.assetBase}/frames/frame-000001.jpg`, detections: [] } });
    emit({ type: 'complete', video, summary: { sampledFrames: 2, detectionCount: 1, classCounts: { car: 1 } } });
  });
  const accepted = await upload('first flight.mp4');
  assert.equal(accepted.status, 202);
  const first = await accepted.json();
  await eventually(async () => (await (await fetch(`${base}/api/jobs/${first.id}`)).json()).sampleCount === 1);
  const partial = await (await fetch(`${base}/api/jobs/${first.id}/results`)).json();
  assert.equal(createDetectionPatrol(partial).frames[0].detections.length, 1);
  assert.equal(partial.video.file, 'first flight.mp4');
  assert.equal((await upload('second flight.mp4')).status, 409);
  const media = await fetch(`${base}${partial.video.url}`, { headers: { Range: 'bytes=4-7' } });
  assert.equal(media.status, 206);
  assert.equal(await media.text(), 'ftyp');
  assert.equal((await fetch(`${base}/api/jobs/${first.id}/cancel`)).status, 405);
  const cancelled = await fetch(`${base}/api/jobs/${first.id}/cancel`, { method: 'POST' });
  assert.equal((await cancelled.json()).status, 'cancelled');
  await eventually(async () => !(await (await fetch(`${base}/api/health`)).json()).busy);
  const second = await (await upload('second flight.mp4')).json();
  assert.notEqual(first.id, second.id);
  await eventually(() => gates.length === 2);
  gates[1]();
  await eventually(async () => (await (await fetch(`${base}/api/jobs/${second.id}`)).json()).status === 'complete');
  const download = await fetch(`${base}/api/jobs/${second.id}/results?download=1`);
  assert.match(download.headers.get('content-disposition'), /detections.json/);
  const final = await download.json();
  assert.equal(final.video.file, 'second flight.mp4');
  assert.equal(final.summary.detectionCount, 1);
  assert.equal(final.analysis.status, 'complete');
  const delta = await (await fetch(`${base}/api/jobs/${second.id}/results?after=1`)).json();
  assert.equal(delta.frameOffset, 1);
  assert.equal(delta.frames.length, 1);
  assert.equal(delta.totalFrames, 2);
  assert.equal((await fetch(`${base}/api/jobs/${second.id}/results?after=-1`)).status, 400);
  assert.notEqual(final.video.url, partial.video.url);
  assert.equal((await (await fetch(`${base}/api/jobs/${first.id}`)).json()).status, 'cancelled');
});

test('completed sessions survive a backend restart without another inference run', async t => {
  let saved;
  const { base, upload } = await setup(t, async (configFile, emit) => {
    const config = JSON.parse(await readFile(configFile, 'utf8'));
    saved = config;
    const video = { file: config.name, url: `${config.assetBase}/video.mp4`, duration: 1, fps: 30, frameCount: 30, width: 1920, height: 1080 };
    const frames = [0, 0.5].map(seconds => ({ seconds, image: `${config.assetBase}/frames/frame-000001.jpg`, detections: [] }));
    const manifest = { schemaVersion: 1, model: { file: 'test.pt', confidenceThreshold: 0.25 }, sampleInterval: 0.5, video, frames, summary: {} };
    emit({ type: 'metadata', manifest });
    for (const frame of frames) emit({ type: 'sample', frame, progress: 0.5 });
    await writeFile(path.join(config.output, 'patrol.json'), JSON.stringify(manifest));
    emit({ type: 'complete', video, summary: {} });
  });
  const job = await (await upload()).json();
  await eventually(async () => (await (await fetch(`${base}/api/jobs/${job.id}`)).json()).status === 'complete');
  const api = createVideoApi({ storageRoot: path.dirname(saved.output), runInference: async () => { throw new Error('Must not rerun inference'); } });
  const restoredServer = createStaticServer(path.dirname(saved.output), { videoApi: api });
  await new Promise(resolve => restoredServer.listen(0, '127.0.0.1', resolve));
  t.after(async () => { api.close(); await new Promise(resolve => restoredServer.close(resolve)); });
  const response = await fetch(`http://127.0.0.1:${restoredServer.address().port}/api/jobs/${job.id}/results`);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.analysis.status, 'complete');
  assert.equal(result.frames.length, 2);
});

test('worker failures release the processor and report a useful error without fabricated results', async t => {
  const { base, upload } = await setup(t, async () => { throw new Error('The video has no usable frames.'); });
  const job = await (await upload()).json();
  await eventually(async () => (await (await fetch(`${base}/api/jobs/${job.id}`)).json()).status === 'failed');
  const status = await (await fetch(`${base}/api/jobs/${job.id}`)).json();
  assert.match(status.error, /no usable frames/);
  assert.equal(status.sampleCount, 0);
  assert.equal((await fetch(`${base}/api/jobs/${job.id}/results`)).status, 409);
  await eventually(async () => !(await (await fetch(`${base}/api/health`)).json()).busy);
  assert.equal((await upload('next.mp4')).status, 202);
});

test('a worker cannot mark the first six seconds of a longer recording as complete', async t => {
  const { base, upload } = await setup(t, async (configFile, emit) => {
    const config = JSON.parse(await readFile(configFile, 'utf8'));
    const video = { url: `${config.assetBase}/video.mp4`, duration: 20, fps: 30, frameCount: 600, width: 1920, height: 1080 };
    emit({ type: 'metadata', manifest: { schemaVersion: 1, sampleInterval: 1 / 30, model: { file: 'test.pt', confidenceThreshold: 0.25 }, video } });
    emit({ type: 'sample', progress: 0.3, frame: { seconds: 6, image: `${config.assetBase}/frames/frame-000001.jpg`, detections: [] } });
    emit({ type: 'complete', video, summary: {} });
  });
  const job = await (await upload()).json();
  const failed = await eventually(async () => {
    const status = await (await fetch(`${base}/api/jobs/${job.id}`)).json();
    return status.status === 'failed' && status;
  });
  assert.match(failed.error, /did not cover the full video/);
  assert.notEqual(failed.progress, 1);
});

test('parallel upload parts preserve every original byte, allow a retry, and start inference once', async t => {
  let original, runs = 0;
  const { base } = await setup(t, async (configFile, emit) => {
    runs++;
    const config = JSON.parse(await readFile(configFile, 'utf8'));
    original = await readFile(config.video);
    const video = { url: `${config.assetBase}/video.mp4`, duration: 1, fps: 30, frameCount: 30, width: 640, height: 360 };
    emit({ type: 'metadata', manifest: { video, sampleInterval: 0.5, frames: [] } });
    emit({ type: 'sample', progress: 0.5, frame: { seconds: 0, detections: [] } });
    emit({ type: 'sample', progress: 1, frame: { seconds: 0.5, detections: [] } });
    emit({ type: 'complete', video, summary: {} });
  }, { chunkBytes: 8 });
  const create = () => fetch(`${base}/api/videos/init`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'parallel.mp4', size: mp4.length }) });
  const session = await (await create()).json();
  assert.equal(session.chunkCount, 4);
  assert.equal((await create()).status, 409);
  const put = (index, bytes = mp4.subarray(index * 8, (index + 1) * 8)) => fetch(`${base}/api/jobs/${session.id}/chunks/${index}`, { method: 'PUT', body: bytes });
  const finish = () => fetch(`${base}/api/jobs/${session.id}/finish`, { method: 'POST' });
  assert.equal((await finish()).status, 409);
  assert.equal((await put(4)).status, 400);
  assert.equal((await put(0, Buffer.alloc(9))).status, 400);
  for (const response of await Promise.all([put(2), put(0), put(1)])) assert.equal(response.status, 200);
  assert.equal((await put(0)).status, 200); // A lost response may cause a duplicate request.
  assert.equal((await put(3)).status, 200);
  assert.equal((await finish()).status, 202);
  await eventually(() => original);
  assert.deepEqual(original, mp4);
  assert.equal((await finish()).status, 202);
  assert.equal(runs, 1);
});

test('cancelled chunk uploads release their slot and cannot be finished or receive more parts', async t => {
  let runs = 0;
  const { base } = await setup(t, async () => { runs++; }, { chunkBytes: 8 });
  const init = data => fetch(`${base}/api/videos/init`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  assert.equal((await init({ name: 'bad.txt', size: 32 })).status, 400);
  assert.equal((await init({ name: 'large.mp4', size: 129 })).status, 413);
  const job = await (await init({ name: 'cancel.mp4', size: 32 })).json();
  const cancel = await fetch(`${base}/api/jobs/${job.id}/cancel`, { method: 'POST' });
  assert.equal(cancel.status, 200);
  assert.equal((await fetch(`${base}/api/jobs/${job.id}/chunks/0`, { method: 'PUT', body: mp4.subarray(0, 8) })).status, 409);
  assert.equal((await fetch(`${base}/api/jobs/${job.id}/finish`, { method: 'POST' })).status, 409);
  assert.equal((await init({ name: 'next.mp4', size: 32 })).status, 201);
  assert.equal(runs, 0);
});
