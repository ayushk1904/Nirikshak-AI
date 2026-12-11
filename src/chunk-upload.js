// Keep the original File on disk. Only small slices are sent at a time, and a
// dropped connection retries its part rather than restarting a large MP4.
export async function uploadInChunks(file, { api, signal, onSession, onProgress, preparation }) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  let session;
  try {
    signal.throwIfAborted();
    session = await api('/api/videos/init', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, size: file.size, ...(preparation ? { preparation } : {}) }) });
    onSession(session);
    signal.throwIfAborted();
    const loaded = new Array(session.chunkCount).fill(0);
    const progress = () => onProgress(loaded.reduce((total, bytes) => total + bytes, 0), file.size);
    let next = 0, transferError = null;
    async function send(index) {
      const part = file.slice(index * session.chunkBytes, Math.min(file.size, (index + 1) * session.chunkBytes));
      for (let attempt = 0; attempt < 3; attempt++) {
        controller.signal.throwIfAborted();
        loaded[index] = 0; progress();
        try {
          await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            const stop = () => xhr.abort();
            const done = error => {
              controller.signal.removeEventListener('abort', stop);
              if (error) reject(error); else resolve();
            };
            controller.signal.addEventListener('abort', stop, { once: true });
            xhr.open('PUT', `/api/jobs/${session.id}/chunks/${index}`);
            xhr.timeout = 180_000;
            xhr.setRequestHeader('Content-Type', 'application/octet-stream');
            xhr.upload.onprogress = event => { loaded[index] = Math.min(event.loaded, part.size); progress(); };
            xhr.onabort = () => done(new DOMException('Upload cancelled.', 'AbortError'));
            xhr.onerror = xhr.ontimeout = () => done(new Error('The connection was interrupted while sending a video part.'));
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) { done(); return; }
              let message = 'Could not send this video part.';
              try { message = JSON.parse(xhr.responseText).error || message; } catch { /* Retry proxy/network errors too. */ }
              done(Object.assign(new Error(message), { status: xhr.status }));
            };
            xhr.send(part);
          });
          loaded[index] = part.size; progress(); return;
        } catch (error) {
          if (controller.signal.aborted || error.name === 'AbortError' || (error.status && error.status < 500 && error.status !== 429) || attempt === 2) throw error;
          await new Promise((resolve, reject) => {
            const cancel = () => { clearTimeout(timer); reject(new DOMException('Upload cancelled.', 'AbortError')); };
            const timer = setTimeout(() => { controller.signal.removeEventListener('abort', cancel); resolve(); }, (attempt + 1) * 700);
            controller.signal.addEventListener('abort', cancel, { once: true });
          });
        }
      }
    }
    async function worker() {
      while (next < session.chunkCount) {
        const index = next++;
        try { await send(index); }
        catch (error) { transferError ||= error; controller.abort(); throw error; }
      }
    }
    const transfers = await Promise.allSettled(Array.from({ length: Math.min(3, session.chunkCount) }, worker));
    const failure = transfers.find(result => result.status === 'rejected');
    if (failure) throw transferError || failure.reason;
    signal.throwIfAborted();
    return await api(`/api/jobs/${session.id}/finish`, { method: 'POST', signal });
  } catch (error) {
    controller.abort();
    if (session?.id) await api(`/api/jobs/${session.id}/cancel`, { method: 'POST' }).catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
