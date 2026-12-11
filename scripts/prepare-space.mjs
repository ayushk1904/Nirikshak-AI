import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { projectPython } from './python-runtime.mjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(project, 'artifacts', 'huggingface-space');
const candidates = (await readdir(path.join(project, 'models'))).filter(name => name.endsWith('.pt'));
const model = process.env.NIRIKSHAK_MODEL ? path.resolve(project, process.env.NIRIKSHAK_MODEL)
  : candidates.length === 1 ? path.join(project, 'models', candidates[0]) : null;
if (!model) throw new Error('Set NIRIKSHAK_MODEL or place exactly one .pt file in models/.');
execFileSync(process.execPath, [path.join(project, 'scripts', 'prepare-browser.mjs')], { cwd: project, stdio: 'inherit', windowsHide: true });

// Copy an explicit allowlist: no uploads, source videos, training data, .git,
// Python environments, credentials, or saved public/inference samples.
if (path.dirname(output) !== path.join(project, 'artifacts')) throw new Error('Unexpected staging directory');
await rm(output, { recursive: true, force: true });
await mkdir(path.join(output, 'models'), { recursive: true });
for (const entry of ['index.html', 'package.json', 'requirements-inference.txt', 'src', 'scripts']) {
  await cp(path.join(project, entry), path.join(output, entry), { recursive: true,
    filter: source => !source.split(path.sep).includes('__pycache__') });
}
await mkdir(path.join(output, 'public'), { recursive: true });
for (const entry of await readdir(path.join(project, 'public'))) {
  if (entry !== 'inference') await cp(path.join(project, 'public', entry), path.join(output, 'public', entry), { recursive: true });
}
for (const entry of ['app.py', 'README.md', 'requirements.txt', 'packages.txt']) {
  await cp(path.join(project, 'deploy', 'huggingface', entry), path.join(output, entry));
}
await cp(model, path.join(output, 'models', 'model.pt'));
// Spaces mounts requirements.txt alone in /tmp during its dependency step.
// Flatten local requirements instead of referencing a second relative file.
await writeFile(path.join(output, 'requirements.txt'), (await readFile(path.join(project, 'requirements-inference.txt'), 'utf8')).trim() + '\nspaces\n');
await writeFile(path.join(output, '.gitignore'), 'artifacts/\n__pycache__/\n.venv/\n');
console.log(`Space package prepared at ${output}`);
console.log('Includes the detector weights. Upload only this folder to a public Gradio/ZeroGPU Space.');
execFileSync(projectPython(), [path.join(project, 'scripts', 'package-space.py')], { cwd: project, stdio: 'inherit', windowsHide: true });
