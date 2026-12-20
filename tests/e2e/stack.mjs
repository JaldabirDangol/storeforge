#!/usr/bin/env node
/**
 * A throwaway production stack for the browser tests: the release compose.yml (Caddy, web, api,
 * worker, PostgreSQL) under its own project name, with Caddy's local certificate authority, a
 * mail catcher instead of an SMTP server, and ports that leave a running dev stack alone.
 *
 *   node stack.mjs test [playwright args]   up, run the tests, down
 *   node stack.mjs up | down                keep it running between runs
 *
 * E2E_SKIP_BUILD=1 reuses the images of the last run.
 * E2E_PROJECT and the E2E_*_PORT values run a second stack beside one that is already up.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_HOST,
  HTTP_PORT,
  HTTPS_PORT,
  MAIL_PORT,
  OWNER_EMAIL,
  PROJECT,
  STACK_DIR,
  STORE_HOST,
} from './env.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const infra = fileURLToPath(new URL('../../infrastructure', import.meta.url));
const state = `${here}${STACK_DIR}`;

const compose = [
  'compose',
  '-p',
  PROJECT,
  '--project-directory',
  `${infra}/compose`,
  '--env-file',
  `${state}/compose.env`,
  '-f',
  `${infra}/compose/compose.yml`,
  '-f',
  `${state}/override.yml`,
];

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (${result.status ?? result.signal})`);
  }
  return result;
}
const dc = (args, options) => run('docker', [...compose, ...args], options);

function writeConfig() {
  mkdirSync(state, { recursive: true });
  cpSync(`${infra}/caddy`, `${state}/caddy`, { recursive: true });
  const caddyfile = readFileSync(`${infra}/caddy/Caddyfile`, 'utf8');
  const local = caddyfile.replace(/^\{$/m, '{\n\tlocal_certs\n\tskip_install_trust');
  if (local === caddyfile) throw new Error('no global block in the production Caddyfile');
  writeFileSync(`${state}/caddy/Caddyfile`, local);

  const secret = () => randomBytes(24).toString('hex');
  const passwords = Object.fromEntries(
    ['POSTGRES', 'APP_MIGRATE', 'APP_USER', 'APP_WORKER', 'APP_BACKUP'].map((n) => [n, secret()]),
  );
  const db = (user, password) => `postgres://${user}:${password}@postgres:5432/storeforge`;
  const env = {
    IMAGE_OWNER: 'local',
    IMAGE_TAG: 'e2e',
    ADMIN_HOST,
    STORE_HOST,
    ACME_EMAIL: 'ops@storeforge.test',
    DEPLOYMENT_MODE: 'single',
    ...Object.fromEntries(Object.entries(passwords).map(([n, v]) => [`${n}_PASSWORD`, v])),
    DATABASE_URL: db('app_user', passwords.APP_USER),
    MIGRATION_DATABASE_URL: db('app_migrate', passwords.APP_MIGRATE),
    WORKER_DATABASE_URL: db('app_worker', passwords.APP_WORKER),
    BETTER_AUTH_SECRET: secret(),
    SMTP_HOST: 'mailpit',
    SMTP_PORT: '1025',
    SMTP_FROM: `"E2E Shop <no-reply@${STORE_HOST}>"`,
    SMTP_REQUIRE_TLS: 'false',
  };
  writeFileSync(
    `${state}/compose.env`,
    Object.entries(env)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
    { mode: 0o600 },
  );
  writeFileSync(
    `${state}/override.yml`,
    `services:
  caddy:
    ports: !override
      - '127.0.0.1:${HTTP_PORT}:80'
      - '127.0.0.1:${HTTPS_PORT}:443'
    volumes:
      - ${state}/caddy:/etc/caddy:ro
  mailpit:
    image: axllent/mailpit:v1.29
    ports:
      - '127.0.0.1:${MAIL_PORT}:8025'
    networks: [internal]
`,
  );
}

function down() {
  dc(['--profile', '*', 'down', '-v', '--remove-orphans']);
  rmSync(state, { recursive: true, force: true });
}

function up() {
  if (!process.env.E2E_SKIP_BUILD) {
    for (const app of ['api', 'web']) {
      run('docker', [
        'build',
        '-q',
        '-f',
        `${infra}/docker/Dockerfile.${app}`,
        '-t',
        `ghcr.io/local/storeforge-${app}:e2e`,
        `${here}../..`,
      ]);
    }
  }
  writeConfig();
  dc(['up', '-d', '--wait', '--wait-timeout', '120', 'postgres']);
  dc(['run', '--rm', 'migrate']);
  try {
    dc(['up', '-d', '--wait', '--wait-timeout', '240']);
  } catch (error) {
    // The stack is removed right after this, so show what failed while it still exists.
    dc(['ps', '-a']);
    dc(['logs', '--tail', '60']);
    throw error;
  }
  const created = dc(
    [
      'run',
      '--rm',
      '--no-deps',
      'api',
      'node',
      'dist/cli.js',
      'create-admin',
      '--email',
      OWNER_EMAIL,
      '--name',
      'Test Owner',
      '--business',
      'E2E Shop',
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' },
  );
  const link = /^https:\/\/\S+/m.exec(created.stdout)?.[0];
  if (!link) throw new Error(`create-admin printed no link:\n${created.stdout}`);
  writeFileSync(`${state}/owner-link`, link);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'up') up();
else if (command === 'down') {
  writeConfig();
  down();
} else if (command === 'test') {
  let status = 1;
  try {
    up();
    status = spawnSync('bunx', ['playwright', 'test', ...rest], {
      cwd: here,
      stdio: 'inherit',
    }).status;
    if (status !== 0) dc(['logs', '--tail', '60', 'api', 'web', 'worker']);
  } finally {
    down();
  }
  process.exit(status ?? 1);
} else {
  console.error('usage: node stack.mjs test|up|down');
  process.exit(2);
}
