import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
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
