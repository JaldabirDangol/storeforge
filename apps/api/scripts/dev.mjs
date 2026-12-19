// Watch mode for the api and the worker: tsc rebuilds dist/ on change and Node restarts both.
// Runs on Node (as production does), not on the Bun runtime. Settings come from the repository
// root .env when it exists. The worker logs in as app_worker: it gets WORKER_DATABASE_URL from
// that file as its DATABASE_URL, the way compose.yml wires it, and is skipped when it is unset.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const workerDatabaseUrl = process.env.WORKER_DATABASE_URL ?? fileEnv.WORKER_DATABASE_URL;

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
if (workerDatabaseUrl) {
  children.push(
    spawn('node', ['--watch', '--env-file-if-exists=../../.env', 'dist/worker.js'], {
      cwd: apiDir,
      stdio: 'inherit',
      // Set before Node reads .env, so it wins over the api's DATABASE_URL there.
      env: { ...process.env, DATABASE_URL: workerDatabaseUrl },
    }),
  );
} else {
  console.warn('WORKER_DATABASE_URL is not set: the worker is not started, mail stays queued.');
}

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
