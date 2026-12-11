import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, appendFile, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createZeroGpuRuntime } from '../scripts/zerogpu-runtime.mjs';

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'nirikshak-zerogpu-'));
  t.after(async () => {
    if (path.dirname(directory) !== path.resolve(tmpdir()) || !path.basename(directory).startsWith('nirikshak-zerogpu-')) throw new Error('Unexpected fixture path');
    await rm(directory, { recursive: true });
  });
  return directory;
}

test('ZeroGPU events retain split JSON lines and UTF-8 characters and await the terminator', async t => {
  const directory = await fixture(t);
  const event = Buffer.from(JSON.stringify({ type: 'metadata', message: 'Loading…' }) + '\n');
  const split = event.indexOf(Buffer.from('…')) + 1;
  const file = path.join(directory, 'events.jsonl');
  await writeFile(file, event.subarray(0, split));
  const emitted = [];
  const pending = createZeroGpuRuntime().run(path.join(directory, 'job.json'), e => emitted.push(e), new AbortController().signal);
  await appendFile(file, Buffer.concat([event.subarray(split), Buffer.from('{"type":"complete"}\n{"type":"job-end"}\n')]));
  await pending;
  assert.equal(emitted[0].message, 'Loading…');
  assert.deepEqual(emitted.map(e => e.type), ['metadata', 'complete']);
});

test('ZeroGPU worker errors fail the job and cancellation signals a running callback', async t => {
  const directory = await fixture(t);
  await writeFile(path.join(directory, 'events.jsonl'), '{"type":"error","message":"GPU quota exhausted"}\n{"type":"job-end"}\n');
  await assert.rejects(createZeroGpuRuntime().run(path.join(directory, 'job.json'), () => {}, new AbortController().signal), /quota exhausted/);
  const controller = new AbortController();
  await writeFile(path.join(directory, 'events.jsonl'), '');
  const pending = createZeroGpuRuntime().run(path.join(directory, 'job.json'), () => {}, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(await readFile(path.join(directory, 'cancelled'), 'utf8'), '');
});
