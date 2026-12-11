export function detectionPlaybackReady(patrol) {
  if (!patrol?.frames?.length) return false;
  if (patrol.analysis?.status && patrol.analysis.status !== 'complete') return false;
  const last = patrol.frames.at(-1);
  // Check coverage even when an older manifest has no explicit analysis status.
  return (last.endSeconds ?? last.seconds + patrol.sampleInterval) + 1e-5 >= patrol.video.duration;
}

// Video playback is independent of the inference queue. Never hold Play hostage
// to completion; callers hide unavailable boxes and show the analysis coverage.
export function videoPlaybackAvailable(patrol) {
  return Boolean(patrol?.frames?.length && patrol.video?.url);
}

export function preserveVideoElement(previous, replacement) {
  if (!previous || !replacement || previous.getAttribute('src') !== replacement.getAttribute('src')) return false;
  if (!replacement.hasAttribute('data-upload-preview')) previous.removeAttribute('data-upload-preview');
  replacement.replaceWith(previous);
  return true;
}

export function analyzedVideoSeconds(patrol) {
  return patrol?.frames?.length ? Math.min(patrol.video.duration, patrol.frames.at(-1).endSeconds ?? patrol.frames.at(-1).seconds + patrol.sampleInterval) : 0;
}

// Video frame callbacks follow decoded frames, unlike the throttled timeupdate event.
export function followVideoFrames(video, onFrame, animation = globalThis) {
  let pending = null, stopped = false;
  const native = typeof video.requestVideoFrameCallback === 'function';
  function cancel() {
    if (pending === null) return;
    if (native) video.cancelVideoFrameCallback(pending);
    else animation.cancelAnimationFrame(pending);
    pending = null;
  }
  function schedule() {
    if (stopped || pending !== null || video.paused || video.ended) return;
    pending = native ? video.requestVideoFrameCallback(tick) : animation.requestAnimationFrame(tick);
  }
  function tick(now, metadata) {
    pending = null;
    if (stopped || !video.isConnected) return;
    onFrame(metadata?.mediaTime ?? video.currentTime);
    schedule();
  }
  video.addEventListener('play', schedule);
  video.addEventListener('pause', cancel);
  video.addEventListener('ended', cancel);
  schedule();
  return () => {
    stopped = true;
    cancel();
    video.removeEventListener('play', schedule);
    video.removeEventListener('pause', cancel);
    video.removeEventListener('ended', cancel);
  };
}
