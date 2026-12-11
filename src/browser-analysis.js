export function supportsBrowserAnalysis(environment = globalThis) {
  return Boolean(environment.isSecureContext && environment.navigator?.gpu && environment.VideoDecoder && environment.OffscreenCanvas && environment.Worker);
}

const createWorker = () => new Worker(new URL('./browser-analysis-worker.js', import.meta.url), { type: 'module' });
let idleWorker;

// The worker owns decode/GPU work. File is cloned by reference; its contents are
// read as needed. No request sends video bytes or detection data to a server.
export function analyzeInBrowser(file, { previewUrl, signal, onEvent, workerFactory = createWorker }) {
  return new Promise((resolve, reject) => {
    let worker, settled = false, watchdog;
    const finish = error => {
      if (settled) return; settled = true;
      clearTimeout(watchdog); signal?.removeEventListener('abort', abort);
      if (worker) {
        if (error || workerFactory !== createWorker) worker.terminate();
        else { idleWorker = worker; worker.onmessage = null; worker.onerror = () => { worker.terminate(); if (idleWorker === worker) idleWorker = null; }; }
      }
      if (error) reject(error); else resolve();
    };
    const abort = () => finish(new DOMException('Analysis cancelled.', 'AbortError'));
    const touch = () => { clearTimeout(watchdog); watchdog = setTimeout(() => finish(new Error('The device GPU stopped responding. Retry or select cloud analysis.')), 180_000); };
    if (signal?.aborted) { abort(); return; }
    try {
      worker = workerFactory === createWorker && idleWorker ? idleWorker : workerFactory();
      if (worker === idleWorker) idleWorker = null;
      signal?.addEventListener('abort', abort, { once: true });
      worker.onerror = () => finish(new Error('Browser GPU analysis could not start. Try cloud analysis.'));
      worker.onmessage = ({ data }) => {
        if (settled) return;
        touch();
        try {
          if (data.type === 'error') finish(new Error(data.message));
          else { onEvent(data); if (data.type === 'complete') finish(); }
        } catch (error) { finish(error); }
      };
      touch(); worker.postMessage({ file, previewUrl });
    } catch (error) { finish(error); }
  });
}
