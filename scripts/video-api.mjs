import { createWriteStream } from 'node:fs';
import { mkdir, open, readdir, readFile, stat, writeFile, unlink } from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stabilizeTrackClasses } from '../src/track-classes.js';
import { createInferenceRuntime } from './inference-runtime.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const terminal = status => ['complete', 'failed', 'cancelled'].includes(status);
const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(data)); };

function readPreparation(value, uploadBytes, maxBytes) {
  if (value == null) return null;
  if (!['fast', 'detailed'].includes(value.mode)) throw new Error('Invalid analysis mode.');
  const limits = { sourceBytes: maxBytes, sourceWidth: 65536, sourceHeight: 65536, sourceFps: 1000, sourceDuration: 1e9,
    width: 960, height: 960, frameRate: value.mode === 'fast' ? 10 : 1000, bitrate: 10_000_000 };
  const result = { mode: value.mode, uploadBytes };
  for (const [key, limit] of Object.entries(limits)) {
    if (!Number.isFinite(value[key]) || value[key] <= 0 || value[key] > limit) throw new Error('Invalid analysis copy metadata.');
    result[key] = value[key];
  }
  return result;
}

export function createVideoApi({ storageRoot = process.env.NIRIKSHAK_STORAGE || path.join(PROJECT, 'artifacts', 'uploads'), modelDirectory = path.join(PROJECT, 'models'), maxUploadBytes = 1024 ** 3, chunkBytes = 4 * 1024 ** 2, runInference } = {}) {
  const runtime = runInference ? null : createInferenceRuntime(PROJECT);
  const infer = runInference || runtime.run;
  const jobs = new Map();
  let activeJob = null;
  async function savedJob(id) {
    if (jobs.has(id)) return jobs.get(id);
    try {
      const output = path.join(storageRoot, id);
      const manifest = JSON.parse(await readFile(path.join(output, 'patrol.json'), 'utf8'));
      if (!manifest.frames?.length || manifest.video?.url !== `/api/jobs/${id}/media/video.mp4`) return null;
      const bytes = (await stat(path.join(output, 'video.mp4'))).size;
      const job = { id, output, bytes, name: manifest.video.file, manifest, status: 'complete', message: 'Analysis complete', progress: 1, controller: new AbortController() };
      jobs.set(id, job);
      return job;
    } catch { return null; }
  }
  async function modelFile() {
    if (process.env.NIRIKSHAK_MODEL) {
      const file = path.resolve(PROJECT, process.env.NIRIKSHAK_MODEL);
      if (!(await stat(file)).isFile()) throw new Error('The configured model file is missing.');
      return file;
    }
    const files = (await readdir(modelDirectory)).filter(name => name.toLowerCase().endsWith('.pt'));
    if (files.length !== 1) throw new Error('Place one detection .pt file in models/, or set NIRIKSHAK_MODEL to choose the weights.');
    return path.join(modelDirectory, files[0]);
  }
  const statusOf = job => ({ id: job.id, name: job.name, status: job.status, message: job.message, progress: job.progress, sampleCount: job.manifest?.frames.length || 0, bytes: job.bytes, error: job.error || null, processingFps: job.processingFps || null, etaSeconds: job.etaSeconds ?? null, accelerated: job.manifest?.runtime?.accelerated || false });
  const validName = name => typeof name === 'string' && /\.mp4$/i.test(name) && name.length <= 240 && !/[\x00-\x1f/\\]/.test(name);

  async function finishUpload(job, model) {
    const video = path.join(job.output, 'video.mp4');
    const file = await open(video, 'r');
    const prefix = Buffer.alloc(64);
    try { await file.read(prefix, 0, prefix.length, 0); } finally { await file.close(); }
    if (!job.bytes || !prefix.includes(Buffer.from('ftyp'), 4)) throw new Error('This file is not a valid MP4 video. Choose an MP4 exported by your camera or editor.');
    const configFile = path.join(job.output, 'job.json');
    await writeFile(configFile, JSON.stringify({ video, model, output: job.output, assetBase: `/api/jobs/${job.id}/media`, name: job.name, preparation: job.preparation || null }));
    job.controller.signal.throwIfAborted();
    processJob(job, configFile);
  }

  // Abandoned chunk sessions should not reserve the single processor forever.
  const expiry = setInterval(() => {
    for (const job of jobs.values()) if (job.parts && job.status === 'uploading' && Date.now() - job.touched > 10 * 60 * 1000) {
      job.status = 'cancelled'; job.message = 'Upload expired. Choose the video again.'; job.controller.abort();
      if (activeJob === job) activeJob = null;
      unlink(path.join(job.output, 'video.mp4')).catch(() => {});
    }
  }, 60_000);
  expiry.unref();

  function processJob(job, configFile) {
    job.status = 'loading'; job.message = 'Loading the detection modelâ€¦';
    let complete = false;
    Promise.resolve().then(() => infer(configFile, event => {
      if (job.status === 'cancelled') return;
      if (event.type === 'metadata') { job.manifest = { ...event.manifest, frames: [] }; job.status = 'processing'; job.message = 'Analyzing video framesâ€¦'; }
      if (event.type === 'sample' && job.manifest) { job.manifest.frames.push(event.frame); job.progress = event.progress; job.processingFps = event.processingFps; job.etaSeconds = event.etaSeconds; }
      if (event.type === 'complete' && job.manifest) { job.manifest.summary = event.summary; job.manifest.video = event.video; complete = true; }
      if (event.type === 'error') job.error = event.message;
    }, job.controller.signal)).then(() => {
      if (job.status === 'cancelled') return;
      if (!complete) throw new Error('Analysis ended without a completed result. Please try again.');
      job.manifest.frames = stabilizeTrackClasses(job.manifest.frames);
      const classCounts = {};
      for (const frame of job.manifest.frames) for (const detection of frame.detections) classCounts[detection.label] = (classCounts[detection.label] || 0) + 1;
      job.manifest.summary = { ...job.manifest.summary, rawClassCounts: job.manifest.summary?.classCounts, classCounts };
      const last = job.manifest.frames.at(-1);
      if (!last || !Number.isFinite(job.manifest.sampleInterval) || job.manifest.sampleInterval <= 0 || !Number.isFinite(job.manifest.video.duration) || last.seconds + job.manifest.sampleInterval + 1e-5 < job.manifest.video.duration) {
        throw new Error('Analysis did not cover the full video. Run the analysis again before playing the recording.');
      }
      job.status = 'complete'; job.progress = 1; job.message = 'Analysis complete';
    }).catch(error => {
      if (job.status !== 'cancelled') { job.status = 'failed'; job.error = error.message; job.message = 'Analysis failed'; }
    }).finally(() => { if (activeJob === job) activeJob = null; });
  }

  if (runtime) modelFile().then(model => runtime.warm(model)).catch(() => {});
  return {
    async handle(req, res) {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/api/')) return null;
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) { json(res, 403, { error: 'Use the upload page from this app.' }); return; }
      if (url.pathname === '/api/health' && req.method === 'GET') {
        try { const model = await modelFile(); json(res, 200, { available: true, model: path.basename(model), maxUploadBytes, busy: Boolean(activeJob), runtimeReady: runtime?.ready ?? true, runtime: process.env.NIRIKSHAK_RUNTIME === 'zerogpu' ? 'zerogpu' : 'local', chunkUploadBytes: chunkBytes, uploadConcurrency: 3 }); }
        catch (error) { json(res, 503, { available: false, error: error.message, maxUploadBytes }); }
        return;
      }
      if (url.pathname === '/api/videos/init' && req.method === 'POST') {
        if (activeJob) { json(res, 409, { error: 'Another video is being uploaded or analyzed. Please wait.' }); return; }
        try {
          let body = '';
          for await (const chunk of req) { body += chunk.toString(); if (body.length > 2048) throw new Error('Invalid upload request.'); }
          const { name, size, preparation: metadata } = JSON.parse(body);
          if (!validName(name) || !Number.isSafeInteger(size) || size <= 0) { json(res, 400, { error: 'Choose a non-empty MP4 video.' }); return; }
          if (size > maxUploadBytes) { json(res, 413, { error: 'The upload exceeds the 1 GB limit.' }); return; }
          const preparation = readPreparation(metadata, size, maxUploadBytes);
          let model;
          try { model = await modelFile(); } catch (error) { json(res, 503, { error: error.message }); return; }
          if (activeJob) { json(res, 409, { error: 'Another video is being uploaded or analyzed. Please wait.' }); return; }
          const id = randomUUID(), output = path.resolve(storageRoot, id);
          const job = { id, name, output, model, preparation, bytes: 0, status: 'uploading', progress: 0, message: 'Uploading video',
            parts: { size, received: new Set(), inFlight: new Set(), count: Math.ceil(size / chunkBytes) }, touched: Date.now(), controller: new AbortController() };
          jobs.set(id, job); activeJob = job;
          try {
            await mkdir(output, { recursive: true });
            const file = await open(path.join(output, 'video.mp4'), 'wx'); await file.close();
          } catch (error) { job.status = 'failed'; if (activeJob === job) activeJob = null; throw error; }
          json(res, 201, { ...statusOf(job), chunkBytes, chunkCount: job.parts.count });
        } catch (error) { if (!res.destroyed) json(res, 400, { error: error.message || 'Invalid upload request.' }); }
        return;
      }
      const uploadPart = /^\/api\/jobs\/([a-f0-9-]{36})\/(?:chunks\/(\d+)|(finish))$/.exec(url.pathname);
      if (uploadPart) {
        const job = jobs.get(uploadPart[1]);
        if (!job?.parts) { json(res, 404, { error: 'Upload session not found. Choose the video again.' }); return; }
        if (uploadPart[3]) {
          if (req.method !== 'POST') { json(res, 405, { error: 'Use POST to finish an upload.' }); return; }
          if (['loading', 'processing', 'complete'].includes(job.status)) { json(res, 202, statusOf(job)); return; }
          if (job.status !== 'uploading' || job.parts.received.size !== job.parts.count || job.parts.inFlight.size) { json(res, 409, { error: 'The upload is incomplete.' }); return; }
          job.status = 'finalizing';
          try { await finishUpload(job, job.model); json(res, 202, statusOf(job)); }
          catch (error) { job.status = 'failed'; job.error = error.message; if (activeJob === job) activeJob = null; json(res, 400, { error: error.message }); }
          return;
        }
        if (req.method !== 'PUT') { json(res, 405, { error: 'Use PUT to upload a part.' }); return; }
        const index = Number(uploadPart[2]);
        if (job.status !== 'uploading') { json(res, 409, { error: 'This upload is no longer active.' }); return; }
        if (!Number.isSafeInteger(index) || index < 0 || index >= job.parts.count) { json(res, 400, { error: 'Invalid upload part.' }); return; }
        if (job.parts.received.has(index)) { json(res, 200, { received: index }); return; }
        if (job.parts.inFlight.has(index) || job.parts.inFlight.size >= 3) { json(res, 429, { error: 'Upload part is busy. Retry shortly.' }); return; }
        const expected = Math.min(chunkBytes, job.parts.size - index * chunkBytes);
        if (req.headers['content-length'] && Number(req.headers['content-length']) !== expected) { json(res, 400, { error: 'Incorrect upload part length.' }); return; }
        job.parts.inFlight.add(index); job.touched = Date.now();
        let bytes = 0;
        try {
          const meter = new Transform({ transform(chunk, encoding, callback) { bytes += chunk.length; callback(bytes > expected ? new Error('Upload part is too large.') : null, chunk); } });
          await pipeline(req, meter, createWriteStream(path.join(job.output, 'video.mp4'), { flags: 'r+', start: index * chunkBytes }), { signal: job.controller.signal });
          if (bytes !== expected) throw new Error('Upload part was interrupted. Retry this part.');
          job.parts.received.add(index); job.bytes += bytes; job.progress = job.bytes / job.parts.size;
          json(res, 200, { received: index });
        } catch (error) { if (!res.destroyed) json(res, 400, { error: error.message }); }
        finally { job.parts.inFlight.delete(index); job.touched = Date.now(); }
        return;
      }
      if (url.pathname === '/api/videos' && req.method === 'POST') {
        if (activeJob) { json(res, 409, { error: 'Another video is being analyzed. Wait for it to finish or cancel it first.' }); return; }
        let name;
        try { name = decodeURIComponent(req.headers['x-file-name'] || ''); } catch { json(res, 400, { error: 'Invalid filename.' }); return; }
        if (!/\.mp4$/i.test(name) || name.length > 240 || /[\x00-\x1f/\\]/.test(name)) { json(res, 400, { error: 'Choose an MP4 video file.' }); return; }
        if (req.headers['content-type']?.split(';')[0] !== 'video/mp4') { json(res, 415, { error: 'Choose an MP4 video file.' }); return; }
        const length = Number(req.headers['content-length']);
        if (Number.isFinite(length) && (length === 0 || length > maxUploadBytes)) { json(res, length ? 413 : 400, { error: length ? 'The upload exceeds the 1 GB limit.' : 'The video file is empty.' }); return; }
        let model;
        try { model = await modelFile(); } catch (error) { json(res, 503, { error: error.message }); return; }
        // Reserve the processor only after asynchronous model discovery finishes.
        if (activeJob) { json(res, 409, { error: 'Another video is being analyzed. Please try again shortly.' }); return; }
        const id = randomUUID(), output = path.resolve(storageRoot, id), video = path.join(output, 'video.mp4');
        const job = { id, name, output, bytes: 0, status: 'uploading', progress: 0, message: 'Uploading videoâ€¦', controller: new AbortController() };
        jobs.set(id, job); activeJob = job;
        try {
          await mkdir(output, { recursive: true });
          const meter = new Transform({ transform(chunk, encoding, callback) { job.bytes += chunk.length; callback(job.bytes > maxUploadBytes ? new Error('The upload exceeds the 1 GB limit.') : null, chunk); } });
          await pipeline(req, meter, createWriteStream(video, { flags: 'wx' }));
          const file = await open(video, 'r');
          const prefix = Buffer.alloc(64);
          try { await file.read(prefix, 0, prefix.length, 0); } finally { await file.close(); }
          if (!job.bytes || !prefix.includes(Buffer.from('ftyp'), 4)) throw new Error('This file is not a valid MP4 video. Choose an MP4 exported by your camera or editor.');
          const configFile = path.join(output, 'job.json');
          await writeFile(configFile, JSON.stringify({ video, model, output, assetBase: `/api/jobs/${id}/media`, name }));
          if (req.aborted || res.destroyed) throw new Error('Upload cancelled.');
          processJob(job, configFile);
          json(res, 202, statusOf(job));
        } catch (error) {
          job.status = 'failed'; job.error = error.message; if (activeJob === job) activeJob = null;
          await unlink(video).catch(() => {});
          if (!res.destroyed) json(res, 400, { error: error.message || 'The upload was interrupted. Please try again.' });
        }
        return;
      }
      const match = /^\/api\/jobs\/([a-f0-9-]{36})(?:\/(results|cancel|media\/(video\.mp4|frames\/frame-\d+\.jpg)))?$/.exec(url.pathname);
      const job = match && await savedJob(match[1]);
      if (!job) { json(res, 404, { error: 'This video session was not found. Upload the video again.' }); return; }
      if (match[2] === 'cancel' && req.method === 'POST') {
        const uploading = job.status === 'uploading';
        if (!terminal(job.status)) { job.status = 'cancelled'; job.message = 'Analysis cancelled'; job.controller.abort(); }
        if (job.parts && uploading && activeJob === job) activeJob = null;
        json(res, 200, statusOf(job)); return;
      }
      if (match[2] === 'cancel') { json(res, 405, { error: 'Use POST to cancel analysis.' }); return; }
      if (!['GET', 'HEAD'].includes(req.method)) { json(res, 405, { error: 'Method not allowed.' }); return; }
      if (match[3]) return { file: path.join(job.output, match[3]) };
      if (match[2] === 'results') {
        if (!job.manifest?.frames.length) { json(res, 409, { error: 'The first analyzed frame is not ready yet.' }); return; }
        if (url.searchParams.has('download')) res.setHeader('Content-Disposition', 'attachment; filename="detections.json"');
        const after = url.searchParams.get('after');
        const offset = after === null || url.searchParams.has('download') ? 0 : Number(after);
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > job.manifest.frames.length) { json(res, 400, { error: 'Invalid result offset.' }); return; }
        json(res, 200, { ...job.manifest, frames: offset ? job.manifest.frames.slice(offset) : job.manifest.frames,
          ...(after !== null ? { frameOffset: offset, totalFrames: job.manifest.frames.length } : {}),
          analysis: { status: job.status, progress: job.progress } }); return;
      }
      json(res, 200, statusOf(job));
    },
    close() { clearInterval(expiry); runtime?.close(); for (const job of jobs.values()) if (!terminal(job.status)) { job.status = 'cancelled'; job.controller.abort(); } },
  };
}
