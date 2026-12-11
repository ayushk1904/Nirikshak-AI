import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function projectPython() {
  if (process.env.NIRIKSHAK_PYTHON) return process.env.NIRIKSHAK_PYTHON;
  const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const local = path.join(project, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  return existsSync(local) ? local : 'python';
}
