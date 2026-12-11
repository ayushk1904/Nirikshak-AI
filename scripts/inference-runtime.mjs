import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { projectPython } from './python-runtime.mjs';
import { createZeroGpuRuntime } from './zerogpu-runtime.mjs';

export function createInferenceRuntime(project) {
  if (process.env.NIRIKSHAK_RUNTIME === 'zerogpu') return createZeroGpuRuntime();
  let worker = null, closed = false;
  async function warm(model) {
    const key = `${model}:${(await stat(model)).mtimeMs}`;
    if (worker?.key === key) return worker.ready;
    if (worker) worker.child.kill();
    if (closed) throw new Error('Analysis service is closed.');
    let readyResolve, readyReject;
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    const child = spawn(projectPython(), ['-u', path.join(project, 'scripts/inference-worker.py'), '--serve', model], { cwd: project, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const current = { key, child, ready, pending: null, diagnostics: '', readyState: false };
    worker = current;
    child.stderr.on('data', chunk => { current.diagnostics = (current.diagnostics + chunk).slice(-6000); });
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event.type === 'ready') { current.readyState = true; readyResolve(); return; }
      const pending = current.pending;
      if (!pending) return;
      if (event.type === 'job-end') {
        current.pending = null;
        pending.cleanup();
        if (pending.failure) pending.reject(new Error(pending.failure));
        else pending.resolve();
      } else {
        if (event.type === 'error') pending.failure = event.message;
        pending.emit(event);
      }
    });
    function stopped(message) {
      if (worker === current) worker = null;
      lines.close();
      readyReject(new Error(message));
      if (current.pending) { current.pending.cleanup(); current.pending.reject(new Error(message)); current.pending = null; }
    }
    child.once('error', error => stopped(`Could not start inference runtime: ${error.message}`));
    child.stdin.on('error', error => stopped(`Inference input closed: ${error.message}`));
    child.once('close', () => stopped(`Analysis worker stopped. ${current.diagnostics.slice(-500)}`));
    return ready;
  }
  async function run(configFile, emit, signal) {
    const config = JSON.parse(await readFile(configFile, 'utf8'));
    if (signal.aborted) throw new Error('Analysis cancelled.');
    const cancelWarmup = () => worker?.child.kill();
    signal.addEventListener('abort', cancelWarmup, { once: true });
    try { await warm(config.model); }
    finally { signal.removeEventListener('abort', cancelWarmup); }
    if (signal.aborted) throw new Error('Analysis cancelled.');
    const current = worker;
    if (!current?.readyState) throw new Error('Inference runtime is unavailable. Try again.');
    return new Promise((resolve, reject) => {
      const abort = () => current.child.kill();
      current.pending = { emit, resolve, reject, cleanup: () => signal.removeEventListener('abort', abort) };
      signal.addEventListener('abort', abort, { once: true });
      current.child.stdin.write(`${JSON.stringify({ configFile })}\n`);
    });
  }
  return {
    warm, run,
    get ready() { return Boolean(worker?.readyState); },
    close() { closed = true; worker?.child.kill(); },
  };
}
