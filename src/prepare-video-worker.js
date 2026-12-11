import { Input, BlobSource, ALL_FORMATS, Output, Mp4OutputFormat, BufferTarget, Conversion } from '../public/vendor/mediabunny-1.66.7.js';
import { analysisSettings } from './analysis-profile.js';

self.onmessage = async ({ data: { file, mode } }) => {
  let input;
  try {
    if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      throw new Error('Fast preparation is unavailable in this browser. Select Original mode, or open this app in Chrome.');
    }
    input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('This MP4 has no video track.');
    const [width, height, metrics, duration] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.computeFrameRateMetrics(), input.computeDuration([track]),
    ]);
    const fps = metrics.bestGuessFrameRate;
    const settings = analysisSettings({ width, height, fps }, mode);
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({ input, output, tracks: 'primary',
      video: { ...settings, codec: 'avc', fit: 'fill', forceTranscode: true, allowTransformationMetadata: false, hardwareAcceleration: 'prefer-hardware' },
      audio: { discard: true }, tags: {}, showWarnings: false,
    });
    if (!conversion.isValid || conversion.discardedTracks.some(item => item.track === track)) {
      throw new Error('This browser cannot encode this video as H.264. Select Original mode, or enable hardware acceleration in Chrome.');
    }
    let lastPaint = 0;
    conversion.onProgress = progress => {
      const now = performance.now();
      if (now - lastPaint > 150 || progress === 1) { lastPaint = now; self.postMessage({ type: 'progress', progress }); }
    };
    await conversion.execute();
    if (!target.buffer?.byteLength) throw new Error('The browser produced an empty video. Try Original mode.');
    self.postMessage({ type: 'complete', buffer: target.buffer, preparation: {
      mode, sourceBytes: file.size, sourceWidth: width, sourceHeight: height, sourceFps: fps, sourceDuration: duration,
      width: settings.width, height: settings.height, frameRate: settings.frameRate || fps, bitrate: settings.bitrate,
    } }, [target.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || 'Could not prepare this video. Try Original mode.' });
  } finally { input?.dispose(); }
};
