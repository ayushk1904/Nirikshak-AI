import test from 'node:test';
import assert from 'node:assert/strict';
import { followVideoFrames, preserveVideoElement, detectionPlaybackReady, videoPlaybackAvailable, analyzedVideoSeconds } from '../src/video-playback.js';

function fakeVideo(native = true) {
  const video = new EventTarget();
  Object.assign(video, { paused: true, ended: false, isConnected: true, currentTime: 0 });
  let next = 0;
  const pending = new Map();
  const scheduler = {
    requestAnimationFrame(callback) { pending.set(++next, callback); return next; },
    cancelAnimationFrame(id) { pending.delete(id); },
  };
  if (native) {
    video.requestVideoFrameCallback = scheduler.requestAnimationFrame;
    video.cancelVideoFrameCallback = scheduler.cancelAnimationFrame;
  }
  function advance(metadata) {
    const callbacks = [...pending.values()];
    pending.clear();
    callbacks.forEach(callback => callback(0, metadata));
  }
  return { video, scheduler, pending, advance };
}

test('overlay synchronization follows decoded media times and cancels on pause and cleanup', () => {
  const { video, scheduler, pending, advance } = fakeVideo();
  const times = [];
  const stop = followVideoFrames(video, time => times.push(time), scheduler);
  assert.equal(pending.size, 0);
  video.paused = false;
  video.dispatchEvent(new Event('play'));
  video.dispatchEvent(new Event('play'));
  assert.equal(pending.size, 1);
  advance({ mediaTime: 1 / 30 });
  advance({ mediaTime: 2 / 30 });
  assert.deepEqual(times, [1 / 30, 2 / 30]);
  assert.equal(pending.size, 1);
  video.paused = true;
  video.dispatchEvent(new Event('pause'));
  assert.equal(pending.size, 0);
  video.paused = false;
  video.dispatchEvent(new Event('play'));
  stop();
  assert.equal(pending.size, 0);
  video.dispatchEvent(new Event('play'));
  assert.equal(pending.size, 0);
});

test('older browsers use animation frames and stop after the video is removed', () => {
  const { video, scheduler, pending, advance } = fakeVideo(false);
  const times = [];
  const stop = followVideoFrames(video, time => times.push(time), scheduler);
  video.paused = false;
  video.currentTime = 0.2;
  video.dispatchEvent(new Event('play'));
  advance();
  assert.deepEqual(times, [0.2]);
  video.isConnected = false;
  advance();
  assert.equal(pending.size, 0);
  assert.deepEqual(times, [0.2]);
  stop();
});

test('partial analysis allows video playback without claiming full detection coverage', () => {
  const patrol = { frames: [{ seconds: 0 }, { seconds: 6 }], sampleInterval: 1 / 30, video: { url: '/clip.mp4', duration: 20 }, analysis: { status: 'processing' } };
  assert.equal(videoPlaybackAvailable(patrol), true);
  assert.equal(detectionPlaybackReady(patrol), false);
  assert.ok(analyzedVideoSeconds(patrol) < 6.04);
  patrol.analysis.status = 'complete';
  assert.equal(detectionPlaybackReady(patrol), false);
  patrol.frames.push({ seconds: 20 - 1 / 30 });
  assert.equal(detectionPlaybackReady(patrol), true);
  assert.equal(analyzedVideoSeconds(patrol), 20);
});

test('cancelled or failed analysis does not lock the uploaded video', () => {
  const patrol = { frames: [{ seconds: 19.5 }], sampleInterval: 0.5, video: { url: '/clip.mp4', duration: 20 } };
  assert.equal(detectionPlaybackReady(patrol), true);
  for (const status of ['cancelled', 'failed', 'processing']) {
    patrol.analysis = { status };
    assert.equal(detectionPlaybackReady(patrol), false);
    assert.equal(videoPlaybackAvailable(patrol), true);
  }
  assert.equal(detectionPlaybackReady({ frames: [] }), false);
  assert.equal(videoPlaybackAvailable({ frames: [] }), false);
});

test('frame callbacks continue beyond six seconds through the final video frame', () => {
  const { video, scheduler, advance } = fakeVideo();
  const times = [];
  const stop = followVideoFrames(video, time => times.push(time), scheduler);
  video.paused = false;
  video.dispatchEvent(new Event('play'));
  for (let frame = 0; frame < 600; frame++) advance({ mediaTime: frame / 30 });
  assert.equal(times.length, 600);
  assert.equal(times.at(-1), 599 / 30);
  stop();
});

test('the immediate preview keeps its video buffer and position when detections arrive', () => {
  let replaced = null;
  const previous = { currentTime: 12, paused: false, getAttribute: () => '/clip.mp4', removeAttribute() {} };
  const replacement = { getAttribute: () => '/clip.mp4', hasAttribute: () => false, replaceWith(video) { replaced = video; } };
  assert.equal(preserveVideoElement(previous, replacement), true);
  assert.equal(replaced, previous);
  assert.equal(previous.currentTime, 12);
  assert.equal(previous.paused, false);
  assert.equal(preserveVideoElement(previous, { ...replacement, getAttribute: () => '/different.mp4' }), false);
});
