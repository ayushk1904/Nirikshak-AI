import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createVideoApi } from './video-api.mjs';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4' };

export function createStaticServer(directory, { videoApi } = {}) {
  const root = path.resolve(directory);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let file;
      if (url.pathname.startsWith('/api/') && videoApi) {
        const result = await videoApi.handle(req, res);
        if (!result?.file) return;
        file = result.file;
      } else {
        if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
        const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
        if (pathname.split(/[\\/]/).some(part => part.startsWith('.') && part !== '..') || /^\/(?:artifacts|models|videos|scripts|tests)(?:\/|$)/i.test(pathname)) { res.writeHead(403).end(); return; }
        file = path.resolve(root, '.' + pathname);
        if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
      }
      let info = await stat(file);
      if (!info.isFile()) { res.writeHead(404).end(); return; }
      const headers = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
      if (/^\/public\/(?:onnxruntime-\d+\.\d+\.\d+\/|browser-model\/detector-[a-f0-9]{12}\.onnx$)/.test(url.pathname)) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
      if (/^\/public\/onnxruntime-\d+\.\d+\.\d+\//.test(url.pathname) && ['.wasm', '.mjs'].includes(path.extname(file))) {
        headers.Vary = 'Accept-Encoding';
        if (!req.headers.range && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
          const compressed = await stat(file + '.gz').catch(() => null);
          if (compressed?.isFile()) { file += '.gz'; info = compressed; headers['Content-Encoding'] = 'gzip'; }
        }
      }
      let start = 0, end = info.size - 1;
      // Browsers request byte ranges to play and seek in MP4s without buffering the whole clip.
      if (req.headers.range && req.method === 'GET') {
        const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        if (match && (match[1] || match[2])) {
          start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
          end = match[1] && match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
        } else start = NaN;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= info.size) {
          res.writeHead(416, { ...headers, 'Content-Range': `bytes */${info.size}` }).end(); return;
        }
        headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
      }
      headers['Content-Length'] = Math.max(0, end - start + 1);
      res.writeHead(headers['Content-Range'] ? 206 : 200, headers);
      if (req.method === 'HEAD' || info.size === 0) { res.end(); return; }
      const stream = createReadStream(file, { start, end });
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch { if (!res.headersSent) res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); else res.destroy(); }
  });
  server.on('close', () => videoApi?.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const portFlag = process.argv.indexOf('--port');
  const port = Number(portFlag >= 0 ? process.argv[portFlag + 1] : process.env.PORT || 5173);
  const videoApi = createVideoApi();
  const server = createStaticServer(process.argv.includes('--dist') ? 'dist' : '.', { videoApi });
  const host = process.env.HOST || '127.0.0.1';
  // Cloud hosts route traffic into the container through its external interface.
  server.listen(port, host, () => console.log(`Nirikshak AI is ready on ${host}:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { videoApi.close(); server.close(() => process.exit(0)); });
}
