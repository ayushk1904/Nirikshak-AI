import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStaticServer } from '../scripts/serve.mjs';

test('video responses support browser metadata, seeking, suffix ranges, and invalid ranges', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'nirikshak-video-test-'));
  const bytes = Buffer.from('0123456789');
  await writeFile(path.join(directory, 'sample.mp4'), bytes);
  const server = createStaticServer(directory);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    // Only remove the exact temporary fixture directory created above.
    if (path.dirname(directory) !== path.resolve(tmpdir()) || !path.basename(directory).startsWith('nirikshak-video-test-')) throw new Error('Unexpected fixture path');
    await rm(directory, { recursive: true });
  });
  const url = `http://127.0.0.1:${server.address().port}/sample.mp4`;
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'video/mp4');
  assert.equal(head.headers.get('content-length'), '10');
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  for (const [range, expectedRange, expectedBody] of [['bytes=2-5', 'bytes 2-5/10', '2345'], ['bytes=7-', 'bytes 7-9/10', '789'], ['bytes=-3', 'bytes 7-9/10', '789']]) {
    const response = await fetch(url, { headers: { Range: range } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), expectedRange);
    assert.equal(await response.text(), expectedBody);
  }
  const invalid = await fetch(url, { headers: { Range: 'bytes=100-' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */10');
});

test('the browser GPU runtime serves compressed WASM with the correct MIME type and immutable caching', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'nirikshak-gpu-test-'));
  const folder = path.join(directory, 'public', 'onnxruntime-1.31.1');
  await mkdir(folder, { recursive: true });
  const bytes = Buffer.from('test WASM bytes '.repeat(100));
  await writeFile(path.join(folder, 'runtime.wasm'), bytes);
  await writeFile(path.join(folder, 'runtime.wasm.gz'), gzipSync(bytes));
  await writeFile(path.join(folder, 'runtime.mjs'), 'export const ready = true;');
  const server = createStaticServer(directory);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    if (path.dirname(directory) !== path.resolve(tmpdir()) || !path.basename(directory).startsWith('nirikshak-gpu-test-')) throw new Error('Unexpected fixture path');
    await rm(directory, { recursive: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/public/onnxruntime-1.31.1`;
  const compressed = await fetch(`${base}/runtime.wasm`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(compressed.headers.get('content-type'), 'application/wasm');
  assert.equal(compressed.headers.get('content-encoding'), 'gzip');
  assert.match(compressed.headers.get('cache-control'), /immutable/);
  assert.deepEqual(Buffer.from(await compressed.arrayBuffer()), bytes);
  const range = await fetch(`${base}/runtime.wasm`, { headers: { 'Accept-Encoding': 'gzip', Range: 'bytes=0-3' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-encoding'), null);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), bytes.subarray(0, 4));
  const module = await fetch(`${base}/runtime.mjs`);
  assert.match(module.headers.get('content-type'), /text\/javascript/);
});
