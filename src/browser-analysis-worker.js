import { Input, BlobSource, ALL_FORMATS, VideoSampleSink } from '../public/vendor/mediabunny-1.66.7.js';
import { createWebGpuDetector } from './webgpu-detector.js';
import { BrowserTracks, detectorShapes } from './browser-detections.js';

const send = data => self.postMessage(data);
const loadJson = async url => { const response = await fetch(url); if (!response.ok) throw new Error('Browser model is missing. Deploy the latest application package or select cloud analysis.'); return response.json(); };
let cached;

self.onmessage = async ({ data: { file, previewUrl } }) => {
  let input, detector;
  try {
    send({ type: 'loading', message: 'Loading the detector on this device. First use downloads and caches the model and GPU runtime.' });
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU device is available. Select a cloud mode.');
    input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) throw new Error('This browser cannot decode this video. Select cloud analysis or an H.264 MP4.');
    const [width, height, duration, rates, packets, exported] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), input.computeDuration([track]), track.computeFrameRateMetrics(), track.computePacketStats(), loadJson(new URL('../public/browser-model/manifest.json', import.meta.url)),
    ]);
    const fps = rates.bestGuessFrameRate;
    if (![width, height, duration, fps].every(value => Number.isFinite(value) && value > 0)) throw new Error('This video has invalid timing or dimensions.');
    const scale = Math.min(1, 960 / Math.max(width, height));
    const workingWidth = Math.max(1, Math.round(width * scale)), workingHeight = Math.max(1, Math.round(height * scale));
    const batchSize = navigator.deviceMemory && navigator.deviceMemory < 8 ? 1 : 4;
    const modelInfo = { ...exported.model, ...detectorShapes(workingWidth, workingHeight, exported.model.classes.length, batchSize) };
    const key = `${modelInfo.sha256}:${workingWidth}:${workingHeight}:${batchSize}`;
    if (cached?.key === key) detector = cached.detector;
    else {
      if (cached) { await cached.detector.close(); cached = null; }
      const response = await fetch(new URL(`../public/browser-model/${modelInfo.file}`, import.meta.url), { cache: 'force-cache' });
      if (!response.ok) throw new Error('The browser detector could not be downloaded. Retry or select cloud analysis.');
      const modelBytes = new Uint8Array(await response.arrayBuffer());
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', modelBytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
      if (digest !== modelInfo.sha256) throw new Error('The browser model download is incomplete. Reload and retry.');
      const ort = await import('../public/onnxruntime-1.31.1/ort.webgpu.bundle.min.mjs');
      ort.env.wasm.wasmPaths = { mjs: new URL('../public/onnxruntime-1.31.1/ort-wasm-simd-threaded.jsep.mjs', import.meta.url).href,
        wasm: new URL('../public/onnxruntime-1.31.1/ort-wasm-simd-threaded.jsep.wasm', import.meta.url).href };
      detector = await createWebGpuDetector(ort, modelBytes, modelInfo, { adapter, width: workingWidth, height: workingHeight });
      cached = { key, detector };
    }
    const canvas = new OffscreenCanvas(workingWidth, workingHeight), context = canvas.getContext('2d', { alpha: false });
    const previewScale = Math.min(1, 320 / Math.max(width, height));
    const thumbnail = new OffscreenCanvas(Math.max(1, Math.round(width * previewScale)), Math.max(1, Math.round(height * previewScale)));
    const thumbnailContext = thumbnail.getContext('2d', { alpha: false });
    const manifest = { schemaVersion: 1, id: 'drone', name: file.name, generatedAt: new Date().toISOString(), sampleInterval: 1 / fps,
      model: { file: exported.sourceFile, sha256: exported.sourceSha256, classes: modelInfo.classes, imageSize: 960, confidenceThreshold: 0.25 },
      video: { file: file.name, url: previewUrl, fps, width, height, duration, frameCount: packets.packetCount },
      tracking: { method: 'browser-iou', reidentification: false, scope: 'video', processedFps: fps, classConsistency: 'weighted-track-consensus' },
      runtime: { device: 'webgpu', accelerated: true, decoder: 'webcodecs', everyFrame: true, uploadedBytes: 0, workingWidth, workingHeight, batchSize },
      analysis: { status: 'processing', progress: 0 }, frames: [] };
    send({ type: 'metadata', manifest });
    const started = performance.now(), tracks = new BrowserTracks();
    let count = 0, decoded = 0, batch = [], pending = [], lastPaint = 0, lastEnd = 0, firstInferenceAt;
    const classCounts = {};
    async function flush() {
      if (!pending.length) return;
      const results = await detector.run(pending.length);
      firstInferenceAt ??= performance.now();
      for (const [index, item] of pending.entries()) {
        const detections = tracks.update(results[index], item.seconds);
        const image = await item.image;
        lastEnd = Math.max(lastEnd, item.endSeconds);
        batch.push({ id: ++count, sourceFrame: item.sourceFrame, seconds: item.seconds, endSeconds: item.endSeconds, image, detections });
        for (const detection of detections) classCounts[detection.label] = (classCounts[detection.label] || 0) + 1;
      }
      pending = [];
      const now = performance.now();
      if (count <= batchSize || now - lastPaint >= 500) {
        const processingFps = count >= Math.max(16, batchSize * 4) ? (count - batchSize) / Math.max(0.001, (now - firstInferenceAt) / 1000) : null;
        send({ type: 'samples', frames: batch, progress: Math.min(0.99, lastEnd / duration), processingFps,
          etaSeconds: processingFps ? Math.max(0, packets.packetCount - count) / processingFps : null });
        batch = []; lastPaint = now;
      }
    }
    for await (const sample of new VideoSampleSink(track).samples()) {
      try {
        if (sample.timestamp + sample.duration <= 0) continue; // Non-visible decoder pre-roll.
        if (sample.squarePixelWidth <= 0 || sample.squarePixelHeight <= 0) throw new Error('A video frame has invalid dimensions.');
        sample.draw(context, 0, 0, workingWidth, workingHeight);
        detector.stage(canvas, pending.length);
        thumbnailContext.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
        const image = thumbnail.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
        image.catch(() => {}); // flush() observes errors after the rest of the batch is decoded.
        const seconds = Math.max(0, sample.timestamp);
        pending.push({ sourceFrame: decoded++, seconds, endSeconds: seconds + sample.duration, image });
        if (pending.length === batchSize) await flush();
      } finally { sample.close(); }
    }
    await flush();
    if (!count || lastEnd + 0.001 < duration) throw new Error('Decoding ended before the complete video was analyzed. Try cloud analysis.');
    if (batch.length) send({ type: 'samples', frames: batch, progress: 0.99, processingFps: count / ((performance.now() - started) / 1000), etaSeconds: 0 });
    send({ type: 'complete', video: { ...manifest.video, frameCount: count, duration: Math.max(duration, lastEnd) },
      summary: { sampledFrames: count, detectionCount: Object.values(classCounts).reduce((a, b) => a + b, 0), classCounts,
        performance: { elapsedSeconds: (performance.now() - started) / 1000, processedFps: count / ((performance.now() - started) / 1000) } } });
  } catch (error) { send({ type: 'error', message: error.message || 'Browser GPU analysis failed. Select a cloud mode.' }); }
  finally { input?.dispose(); }
};
