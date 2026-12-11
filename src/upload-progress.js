export function createUploadMeter(now = () => performance.now()) {
  const started = now();
  return (loaded, total) => {
    const seconds = (now() - started) / 1000;
    const bytesPerSecond = seconds >= 1 ? loaded / seconds : null;
    return { uploadedBytes: loaded, totalBytes: total, uploadBytesPerSecond: bytesPerSecond,
      uploadEtaSeconds: bytesPerSecond > 0 ? Math.max(0, (total - loaded) / bytesPerSecond) : null };
  };
}

export function uploadTransferText(job) {
  const mb = bytes => (bytes / 1024 ** 2).toFixed(1);
  const pieces = [`${mb(job.uploadedBytes || 0)} / ${mb(job.totalBytes || 0)} MB`];
  if (job.uploadBytesPerSecond > 0) pieces.push(`${(job.uploadBytesPerSecond * 8 / 1e6).toFixed(1)} Mbps`);
  if (job.uploadEtaSeconds > 0) {
    const seconds = Math.ceil(job.uploadEtaSeconds);
    pieces.push(seconds >= 60 ? `about ${Math.ceil(seconds / 60)} min remaining` : `about ${seconds}s remaining`);
  }
  return pieces.join(' · ');
}
