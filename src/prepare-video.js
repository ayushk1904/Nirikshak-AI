// Decode/encode in a worker so progress, cancellation and playback stay responsive.
export function prepareAnalysisVideo(file, { mode = 'fast', signal, onProgress = () => {}, workerFactory = () => new Worker(new URL('./prepare-video-worker.js', import.meta.url), { type: 'module' }) } = {}) {
  return new Promise((resolve, reject) => {
    let worker, timer, settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker?.terminate();
      if (error) reject(error); else resolve(result);
    };
    const abort = () => finish(new DOMException('Video preparation cancelled.', 'AbortError'));
    const watchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(new Error('Video preparation stopped responding. Try Original mode or a shorter clip.')), 60_000);
    };
    if (signal?.aborted) { abort(); return; }
    try {
      worker = workerFactory();
      signal?.addEventListener('abort', abort, { once: true });
      worker.onerror = () => finish(new Error('This browser could not prepare a smaller video. Try Original mode or use Chrome with hardware acceleration enabled.'));
      worker.onmessage = ({ data }) => {
        if (settled) return;
        if (data.type === 'progress') { watchdog(); onProgress(data.progress); }
        else if (data.type === 'error') finish(new Error(data.message));
        else if (data.type === 'complete') {
          const copy = new File([data.buffer], file.name, { type: 'video/mp4' });
          finish(null, { file: copy, preparation: { ...data.preparation, uploadBytes: copy.size } });
        }
      };
      watchdog();
      worker.postMessage({ file, mode });
    } catch (error) { finish(error); }
  });
}
