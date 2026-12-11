import test from 'node:test';
import assert from 'node:assert/strict';
import { analysisSettings, preparationText } from '../src/analysis-profile.js';
import { prepareAnalysisVideo } from '../src/prepare-video.js';

test('cloud copy settings bound resolution and sampling without upscaling or raising source frame rate', () => {
  assert.deepEqual(analysisSettings({ width: 2160, height: 3840, fps: 31.579 }), { width: 540, height: 960, frameRate: 10, bitrate: 1_500_000 });
  assert.deepEqual(analysisSettings({ width: 640, height: 360, fps: 5 }), { width: 640, height: 360, frameRate: 5, bitrate: 1_500_000 });
  assert.equal(analysisSettings({ width: 3840, height: 2160, fps: 60 }, 'detailed').frameRate, undefined);
  assert.throws(() => analysisSettings({ width: 0, height: 1, fps: 30 }), /dimensions/);
  assert.match(preparationText({ mode: 'fast', sourceBytes: 210 * 1024 ** 2, uploadBytes: 7 * 1024 ** 2 }), /210.0 MB.*7.0 MB.*brief events/);
});

test('the preparation worker returns the encoded copy with progress and releases its resources', async () => {
  let worker, terminated = 0;
  const progress = [];
  const original = new File(['original'], 'drone.mp4');
  const result = await prepareAnalysisVideo(original, {
    onProgress: value => progress.push(value),
    workerFactory: () => (worker = {
      terminate() { terminated++; },
      postMessage({ file, mode }) {
        assert.equal(file, original); assert.equal(mode, 'fast');
        queueMicrotask(() => {
          worker.onmessage({ data: { type: 'progress', progress: 0.5 } });
          worker.onmessage({ data: { type: 'complete', buffer: new Uint8Array([1, 2, 3]).buffer, preparation: { mode } } });
        });
      },
    }),
  });
  assert.deepEqual(progress, [0.5]);
  assert.equal(terminated, 1);
  assert.equal(await original.text(), 'original');
  assert.equal(result.file.name, original.name);
  assert.deepEqual([...new Uint8Array(await result.file.arrayBuffer())], [1, 2, 3]);
  assert.equal(result.preparation.uploadBytes, 3);
});

test('cancelling preparation terminates encoding immediately and ignores late worker output', async () => {
  const controller = new AbortController();
  let worker, terminated = 0, progress = 0;
  const pending = prepareAnalysisVideo(new File(['original'], 'drone.mp4'), {
    signal: controller.signal, onProgress() { progress++; },
    workerFactory: () => (worker = { postMessage() {}, terminate() { terminated++; } }),
  });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  worker.onmessage({ data: { type: 'progress', progress: 1 } });
  assert.equal(terminated, 1);
  assert.equal(progress, 0);
});

test('unsupported encoding fails explicitly instead of silently transferring a huge original', async () => {
  let worker, terminated = false;
  await assert.rejects(prepareAnalysisVideo(new File(['original'], 'drone.mp4'), {
    workerFactory: () => (worker = {
      terminate() { terminated = true; },
      postMessage() { queueMicrotask(() => worker.onmessage({ data: { type: 'error', message: 'Select Original mode.' } })); },
    }),
  }), /Original mode/);
  assert.equal(terminated, true);
});
