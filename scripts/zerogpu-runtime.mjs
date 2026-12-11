import { open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as delay } from 'node:timers/promises';

// The browser submits to Gradio so Hugging Face can apply the visitor's GPU
// quota. Its GPU process writes events on the shared Space filesystem.
export function createZeroGpuRuntime() {
  return {
    warm: async () => {},
    ready: true,
    close() {},
    async run(configFile, emit, signal) {
      const directory = path.dirname(configFile);
      const events = await open(path.join(directory, 'events.jsonl'), 'a+');
      const decoder = new StringDecoder('utf8');
      const buffer = Buffer.alloc(64 * 1024);
      let offset = 0, pending = '', failure = null;
      const deadline = Date.now() + 15 * 60 * 1000;
      try {
        while (Date.now() < deadline) {
          signal.throwIfAborted();
          const { bytesRead } = await events.read(buffer, 0, buffer.length, offset);
          offset += bytesRead;
          pending += decoder.write(buffer.subarray(0, bytesRead));
          let newline;
          while ((newline = pending.indexOf('\n')) >= 0) {
            const event = JSON.parse(pending.slice(0, newline));
            pending = pending.slice(newline + 1);
            if (event.type === 'job-end') {
              if (failure) throw new Error(failure);
              return;
            }
            if (event.type === 'error') failure = event.message;
            emit(event);
          }
          if (!bytesRead) await delay(150, undefined, { signal });
        }
        throw new Error('The cloud GPU request timed out. Please retry when GPU capacity is available.');
      } finally {
        await events.close();
        // A running GPU callback checks this before saving each new frame.
        await writeFile(path.join(directory, 'cancelled'), '').catch(() => {});
      }
    },
  };
}
