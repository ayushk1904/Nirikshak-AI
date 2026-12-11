import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadInChunks } from '../src/chunk-upload.js';
import { createUploadMeter, uploadTransferText } from '../src/upload-progress.js';

test('cloud uploads limit parallel transfers and retry only the failed slice', async t => {
  const old = globalThis.XMLHttpRequest;
  t.after(() => { if (old === undefined) delete globalThis.XMLHttpRequest; else globalThis.XMLHttpRequest = old; });
  const attempts = [], received = new Map();
  let active = 0, peak = 0;
  globalThis.XMLHttpRequest = class {
    upload = {};
    open(method, url) { this.index = Number(url.split('/').at(-1)); assert.equal(method, 'PUT'); }
    setRequestHeader() {}
    abort() { this.onabort(); }
    async send(part) {
      active++; peak = Math.max(peak, active); attempts.push(this.index);
      await new Promise(resolve => setTimeout(resolve, 2));
      active--;
      if (this.index === 1 && attempts.filter(i => i === 1).length === 1) { this.onerror(); return; }
      received.set(this.index, new Uint8Array(await part.arrayBuffer()));
      this.upload.onprogress({ loaded: part.size, total: part.size, lengthComputable: true });
      this.status = 200; this.onload();
    }
  };
  const bytes = Uint8Array.from({ length: 39 }, (_, i) => i);
  const file = new File([bytes], 'flight.mp4');
  const calls = [], progress = [];
  const result = await uploadInChunks(file, {
    signal: new AbortController().signal, onSession() {}, onProgress(loaded) { progress.push(loaded); },
    async api(url) {
      calls.push(url);
      return url.endsWith('/init') ? { id: 'session', chunkBytes: 8, chunkCount: 5 } : { id: 'session', status: 'loading' };
    },
  });
  assert.equal(result.status, 'loading');
  assert.ok(peak <= 3);
  assert.equal(attempts.filter(i => i === 1).length, 2);
  assert.equal(attempts.filter(i => i === 0).length, 1);
  assert.deepEqual(Uint8Array.from([...received].sort(([a], [b]) => a - b).flatMap(([, part]) => [...part])), bytes);
  assert.equal(progress.at(-1), file.size);
  assert.deepEqual(calls, ['/api/videos/init', '/api/jobs/session/finish']);
});

test('upload progress separates transfer bytes and time estimates from inference progress', () => {
  let time = 0;
  const meter = createUploadMeter(() => time);
  assert.equal(meter(0, 10_000_000).uploadEtaSeconds, null);
  time = 2000;
  const progress = meter(2_000_000, 10_000_000);
  assert.equal(progress.uploadBytesPerSecond, 1_000_000);
  assert.equal(progress.uploadEtaSeconds, 8);
  assert.match(uploadTransferText(progress), /8\.0 Mbps.*8s remaining/);
});
