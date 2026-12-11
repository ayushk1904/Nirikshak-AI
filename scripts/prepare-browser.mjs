import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectPython } from './python-runtime.mjs';
import { gzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = '1.31.1';
const runtime = path.join(root, 'node_modules', 'onnxruntime-web');
const installed = JSON.parse(await readFile(path.join(runtime, 'package.json'), 'utf8'));
if (installed.version !== version) throw new Error('Run npm ci to install the pinned browser inference runtime.');
const output = path.join(root, 'public', `onnxruntime-${version}`);
await mkdir(output, { recursive: true });
await cp(path.join(root, 'public', 'vendor', 'onnxruntime-ThirdPartyNotices.txt'), path.join(output, 'ThirdPartyNotices.txt'));
for (const name of ['ort.webgpu.bundle.min.mjs', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) {
  await cp(path.join(runtime, 'dist', name), path.join(output, name));
  await writeFile(path.join(output, name + '.gz'), gzipSync(await readFile(path.join(output, name)), { level: 9 }));
}
await writeFile(path.join(output, 'LICENSE.txt'), `MIT License\n\nCopyright (c) Microsoft Corporation. All rights reserved.\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n`);
const candidates = (await readdir(path.join(root, 'models'))).filter(name => name.endsWith('.pt'));
const model = process.env.NIRIKSHAK_MODEL ? path.resolve(root, process.env.NIRIKSHAK_MODEL) : candidates.length === 1 ? path.join(root, 'models', candidates[0]) : null;
if (!model) throw new Error('Select the detector with NIRIKSHAK_MODEL or place one .pt file in models/.');
execFileSync(projectPython(), [path.join(root, 'scripts', 'export-browser-model.py'), '--model', model], { cwd: root, stdio: 'inherit', windowsHide: true });
