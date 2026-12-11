// Raw-file uploads avoid buffering MP4s into JavaScript memory or multipart parsing.
import { uploadInChunks } from './chunk-upload.js';
import { createUploadMeter } from './upload-progress.js';
import { prepareAnalysisVideo } from './prepare-video.js';
import { preparationText } from './analysis-profile.js';
export function validateVideo(file, limit = 1024 ** 3) {
  if (!file || !/\.mp4$/i.test(file.name)) return 'Choose an MP4 video file.';
  if (!file.size) return 'The video file is empty. Choose another MP4.';
  if (file.size > limit) return 'Choose a video smaller than 1 GB.';
  return '';
}

const unavailable = 'The analysis service is unavailable. Open the hosted Nirikshak AI workspace, or retry when it has finished waking up.';
export const isAnalyzing = phase => ['preparing', 'uploading', 'loading', 'processing'].includes(phase);

export function createUploadController({ onUpdate, onResults, prepare = prepareAnalysisVideo,
  submitCloud = (id, onSubmission) => import('./cloud-gpu.js').then(({ submitCloudAnalysis }) => submitCloudAnalysis(id, onSubmission)) }) {
  const state = { phase: 'idle', available: null, runtime: 'local', mode: 'fast', preparation: null, notice: '', error: '', name: '', progress: 0, sampleCount: 0, jobId: null, previewUrl: null, chunkUploadBytes: 0, uploadedBytes: 0, totalBytes: 0, uploadBytesPerSecond: null, uploadEtaSeconds: null, maxUploadBytes: 1024 ** 3, processingFps: null, etaSeconds: null, accelerated: false };
  let request, cloudSubmission, timer, generation = 0, resultCount = 0, completedResults = false, accumulated = null;
  async function api(url, options) {
    const response = await fetch(url, { cache: 'no-store', ...options });
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error(unavailable);
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'The analysis service could not complete the request.');
    return body;
  }
  async function checkHealth() {
    try { const health = await api('/api/health', { signal: AbortSignal.timeout(15000) }); state.available = health.available; state.runtime = health.runtime || 'local'; state.chunkUploadBytes = health.chunkUploadBytes || 0; state.maxUploadBytes = health.maxUploadBytes; state.error = ''; }
    catch (error) { state.available = false; state.error = error.message === 'Failed to fetch' ? unavailable : error.message; }
    onUpdate();
  }
  async function poll(version) {
    try {
      const job = await api(`/api/jobs/${state.jobId}`);
      if (version !== generation) return;
      Object.assign(state, { name: job.name, phase: job.status, progress: job.progress, sampleCount: job.sampleCount, error: job.error || '', processingFps: job.processingFps, etaSeconds: job.etaSeconds, accelerated: job.accelerated });
      if (job.sampleCount && (job.sampleCount !== resultCount || (job.status === 'complete' && !completedResults))) {
        const delta = resultCount > 0 && job.status !== 'complete';
        const incoming = await api(`/api/jobs/${state.jobId}/results${delta ? `?after=${resultCount}` : ''}`);
        if (version !== generation) return;
        // Servers without delta support return a complete manifest; keep compatibility.
        const manifest = incoming.frameOffset > 0 ? { ...incoming, frames: [...accumulated.frames, ...incoming.frames] } : incoming;
        if (incoming.frameOffset > 0 && incoming.frameOffset !== resultCount) throw new Error('Detection result offset changed. Reconnect to reload results.');
        accumulated = manifest;
        if (manifest.preparation) { state.preparation = manifest.preparation; state.notice = preparationText(manifest.preparation); }
        onResults(manifest, resultCount === 0);
        resultCount = manifest.frames.length;
        completedResults = job.status === 'complete';
      }
      onUpdate();
      if (isAnalyzing(state.phase)) timer = setTimeout(() => poll(version), 700);
    } catch (error) {
      if (version !== generation) return;
      state.phase = 'disconnected'; state.error = `Connection to video analysis was lost. ${error.message}`; onUpdate();
    }
  }
  async function upload(file) {
    if (state.phase === 'disconnected') { state.error = 'Reconnect or cancel the current analysis before uploading another video.'; onUpdate(); return; }
    const error = validateVideo(file, state.maxUploadBytes);
    if (error) { state.error = error; onUpdate(); return; }
    if (isAnalyzing(state.phase)) return;
    if (state.available !== true) { await checkHealth(); if (!state.available) return; }
    if (isAnalyzing(state.phase)) return;
    const version = ++generation;
    clearTimeout(timer); resultCount = 0; completedResults = false; accumulated = null;
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    const optimize = state.runtime === 'zerogpu' && state.chunkUploadBytes && state.mode !== 'original';
    Object.assign(state, { phase: optimize ? 'preparing' : 'uploading', name: file.name, error: '', notice: '', preparation: null, progress: 0, sampleCount: 0, jobId: null,
      previewUrl: URL.createObjectURL(file), uploadedBytes: 0, totalBytes: file.size, uploadBytesPerSecond: null, uploadEtaSeconds: null });
    onUpdate();
    let meter;
    let lastProgressPaint = 0;
    const onProgress = (loaded, total) => {
      if (version !== generation) return;
      Object.assign(state, meter(loaded, total), { progress: loaded / total });
      const now = performance.now();
      if (now - lastProgressPaint >= 200 || loaded === total) { lastProgressPaint = now; onUpdate(); }
    };
    try {
      const controller = new AbortController();
      request = { abort: () => controller.abort() };
      let transferFile = file;
      if (optimize) {
        const prepared = await prepare(file, { mode: state.mode, signal: controller.signal,
          onProgress(progress) { if (version === generation) { state.progress = progress; onUpdate(); } } });
        if (version !== generation) return;
        transferFile = prepared.file;
        Object.assign(state, { preparation: prepared.preparation, notice: preparationText(prepared.preparation),
          phase: 'uploading', progress: 0, totalBytes: transferFile.size });
        onUpdate();
      }
      controller.signal.throwIfAborted();
      meter = createUploadMeter();
      const job = state.runtime === 'zerogpu' && state.chunkUploadBytes ? await (() => {
        return uploadInChunks(transferFile, { api, signal: controller.signal, onProgress, preparation: state.preparation,
          onSession(session) { if (version === generation) { state.jobId = session.id; onUpdate(); } } });
      })() : await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest(); request = xhr;
        xhr.open('POST', '/api/videos');
        xhr.setRequestHeader('Content-Type', 'video/mp4');
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
        xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded, event.total); };
        xhr.onerror = () => reject(new Error('The upload connection was interrupted. Please try again.'));
        xhr.onabort = () => reject(new Error('Upload cancelled.'));
        xhr.onload = () => {
          try {
            const body = JSON.parse(xhr.responseText);
            if (xhr.status < 200 || xhr.status >= 300) reject(new Error(body.error || 'Upload failed.'));
            else resolve(body);
          } catch { reject(new Error(unavailable)); }
        };
        xhr.send(file);
      });
      if (version !== generation) { if (job.id) fetch(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).catch(() => {}); return; }
      Object.assign(state, { jobId: job.id, phase: job.status, progress: 0 });
      onUpdate();
      if (state.runtime === 'zerogpu') {
        Promise.resolve().then(() => submitCloud(job.id, submission => {
          if (version !== generation) submission.cancel();
          else cloudSubmission = submission;
        })).catch(async error => {
          if (version !== generation || ['cancelled', 'complete'].includes(state.phase)) return;
          ++generation; clearTimeout(timer);
          await api(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).catch(() => {});
          state.phase = 'failed'; state.error = error.message; onUpdate();
        });
      }
      poll(version);
    } catch (error) { if (version === generation) { state.phase = 'failed'; state.error = error.message; onUpdate(); } }
  }
  async function cancel() {
    ++generation; clearTimeout(timer);
    const submission = cloudSubmission; cloudSubmission = null;
    // Ignore queue cancellation errors; the session API also signals a running
    // callback. Invalidate earlier callbacks before cancelling the queue.
    Promise.resolve(submission?.cancel()).catch(() => {});
    if (['preparing', 'uploading'].includes(state.phase)) {
      request?.abort(); state.phase = 'cancelled'; state.error = ''; onUpdate(); return;
    }
    if (!state.jobId) return;
    try {
      await api(`/api/jobs/${state.jobId}/cancel`, { method: 'POST' });
      state.phase = 'cancelled'; state.error = ''; onUpdate();
    } catch (error) { state.error = `Could not cancel analysis: ${error.message}`; onUpdate(); }
  }
  async function resume(jobId) {
    if (!/^[a-f0-9-]{36}$/.test(jobId) || isAnalyzing(state.phase)) return;
    const version = ++generation;
    clearTimeout(timer); resultCount = 0; completedResults = false; accumulated = null;
    try {
      await api(`/api/jobs/${jobId}`);
      Object.assign(state, { jobId, phase: 'loading', error: '' });
      await poll(version);
    } catch (error) {
      if (version !== generation) return;
      Object.assign(state, { phase: 'failed', jobId: null, error: error.message });
      onUpdate();
    }
  }
  return { state, upload, resume, cancel, checkHealth,
    reset() {
      if (isAnalyzing(state.phase) || state.phase === 'disconnected') return;
      ++generation; clearTimeout(timer);
      if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
      Object.assign(state, { phase: 'idle', previewUrl: null, jobId: null, error: '', notice: '', preparation: null, name: '', progress: 0, sampleCount: 0 });
    },
    setMode(mode) { if (['fast', 'detailed', 'original'].includes(mode) && !isAnalyzing(state.phase)) { state.mode = mode; onUpdate(); } },
    reconnect() { if (state.jobId) { state.error = ''; poll(generation); } else checkHealth(); } };
}
