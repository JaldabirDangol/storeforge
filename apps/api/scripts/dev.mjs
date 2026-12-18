// Watch mode for the api: tsc rebuilds dist/ on change and Node restarts the server.
// Runs on Node (as production does), not on the Bun runtime. Settings come from the repository
// root .env when it exists; Node reads it, nothing here does.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const tsc = ['x', 'tsc', '-p', 'tsconfig.build.json'];
const run = (args, opts = {}) => spawn('bun', args, { cwd: apiDir, stdio: 'inherit', ...opts });

// One full build first, so Node has a dist/main.js to start.
const first = spawnSync('bun', tsc, { cwd: apiDir, stdio: 'inherit' });
if (first.status !== 0) process.exit(first.status ?? 1);

const children = [
  run([...tsc, '--watch', '--preserveWatchOutput']),
  spawn('node', ['--watch', '--env-file-if-exists=../../.env', 'dist/main.js'], {
    cwd: apiDir,
    stdio: 'inherit',
  }),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exit(code);
}
for (const child of children) child.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
