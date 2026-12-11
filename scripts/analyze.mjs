import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { projectPython } from './python-runtime.mjs';

const child = spawn(projectPython(), [fileURLToPath(new URL('./analyze-video.py', import.meta.url)), ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true, shell: false });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
