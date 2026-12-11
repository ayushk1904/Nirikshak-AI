import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, [path.join(root, 'scripts', 'prepare-browser.mjs')], { cwd: root, stdio: 'inherit', windowsHide: true });
const output = path.resolve(root, 'artifacts', 'github-pages');
if (path.dirname(output) !== path.join(root, 'artifacts')) throw new Error('Unexpected Pages staging directory');
await rm(output, { recursive: true, force: true });
await mkdir(path.join(output, 'public'), { recursive: true });
for (const name of ['index.html', 'src']) await cp(path.join(root, name), path.join(output, name), { recursive: true });
for (const name of await readdir(path.join(root, 'public'))) {
  if (name !== 'inference') await cp(path.join(root, 'public', name), path.join(output, 'public', name), { recursive: true });
}
await writeFile(path.join(output, '.nojekyll'), '');
await writeFile(path.join(output, 'build.json'), JSON.stringify({ application: 'Nirikshak AI', mode: 'device-webgpu',
  sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim() }));
console.log(`Pages package prepared at ${output}. No uploads, raw weights, examples or training data are included.`);
