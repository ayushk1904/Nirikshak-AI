// Cloud copies keep the detector's existing 960-pixel working resolution.
// Frame-rate reduction is explicit: short events between samples can be missed.
export const analysisModes = {
  fast: { label: 'Fast', maxEdge: 960, frameRate: 10, bitrate: 1_500_000 },
  detailed: { label: 'Detailed', maxEdge: 960, frameRate: null, bitrate: 3_000_000 },
  original: { label: 'Original', maxEdge: null, frameRate: null, bitrate: null },
};

export function analysisSettings({ width, height, fps }, mode = 'fast') {
  if (![width, height, fps].every(value => Number.isFinite(value) && value > 0)) throw new Error('The video has no usable dimensions or frame rate.');
  const profile = analysisModes[mode];
  if (!profile || mode === 'original') throw new Error('Choose Fast or Detailed to prepare an analysis copy.');
  const scale = Math.min(1, profile.maxEdge / Math.max(width, height));
  return { width: Math.max(2, Math.round(width * scale / 2) * 2), height: Math.max(2, Math.round(height * scale / 2) * 2),
    frameRate: profile.frameRate ? Math.min(fps, profile.frameRate) : undefined, bitrate: profile.bitrate };
}
