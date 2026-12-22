#!/usr/bin/env node
// One command for local development: `bun run local` (and `bun run local:reset`).
//
//   1. checks Node 26 and Docker
//   2. creates the root .env if it is missing, or adds only the keys it lacks (never changes one);
//      a new .env also gets the optional extras (text messages, Khalti, eSewa, Sentry) you give
//      at the prompt or in the environment, and they are off where left blank
//   3. starts PostgreSQL, Mailpit and S3 storage and Caddy (HTTPS on 443, or on a free port,
//      8443 by default, when 80 or 443 is taken by other software), moving to free host ports
//      when the defaults are taken
//   4. applies pending migrations, then the sample seed (both do nothing when up to date)
//   5. starts the api, the worker and the web app (`bun run dev`)
//
// `--reset` first deletes the dev database, mail and file volumes (asks unless `--yes`).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, appendFileSync, chmodSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const envPath = `${root}.env`;
const composeFile = 'infrastructure/compose/compose.dev.yml';
const args = new Set(process.argv.slice(2));

const say = (msg) => console.log(`\x1b[36m[local]\x1b[0m ${msg}`);
const warn = (msg) => console.warn(`\x1b[33m[local]\x1b[0m ${msg}`);
function fail(msg) {
  console.error(`\x1b[31m[local]\x1b[0m ${msg}`);
  process.exit(1);
}

function run(cmd, cmdArgs, env = {}) {
  const r = spawnSync(cmd, cmdArgs, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) fail(`${cmd} ${cmdArgs.join(' ')} failed (exit ${r.status ?? r.signal}).`);
}

function portFree(port, host) {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}
async function isFree(port) {
  return (await portFree(port, '127.0.0.1')) && (await portFree(port, '::1').catch(() => true));
}
/** The host port a running dev container already publishes, so a re-run keeps it. */
function publishedPort(service, inner) {
  try {
    const out = execFileSync(
      'docker',
      ['compose', '-f', composeFile, 'port', service, String(inner)],
      {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return Number(out.trim().split(':').pop()) || undefined;
  } catch {
    return undefined;
  }
}
/** True when this stack's Caddy container is already running (it then holds its own ports). */
function caddyRunning() {
  try {
    const out = execFileSync(
      'docker',
      ['compose', '-f', composeFile, 'ps', '--status', 'running', '-q', 'caddy'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return out.trim().length > 0;
  } catch {
    return false;
  }
}
async function freePort(preferred, fallbackStart, service, inner) {
  const current = service ? publishedPort(service, inner) : undefined;
  if (current) return current;
  if (await isFree(preferred)) return preferred;
  for (let p = fallbackStart; p < fallbackStart + 100; p += 1) if (await isFree(p)) return p;
  fail(`no free port near ${fallbackStart}.`);
}

function parseEnv(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}
/**
 * The optional integrations of a new .env: text messages, Khalti, eSewa and Sentry. A value
 * already in the environment is used as it is; with a terminal, the rest is asked (Enter skips).
 * Every one is off when blank. Only called when the .env does not exist yet.
 */
async function optionalSettings() {
  const out = [];
  const fromEnv = (name) => (process.env[name] ?? '').trim();
  const rl =
    process.stdin.isTTY && !args.has('--yes')
      ? createInterface({ input: process.stdin, output: process.stdout })
      : null;
  const ask = async (name, question, fallback = '') => {
    const given = fromEnv(name);
    if (given || !rl) return given || fallback;
    const answer = (await rl.question(`${question} (Enter to skip): `)).trim();
    return answer || fallback;
  };
  if (rl) say('Optional extras for local development. Press Enter to skip any of them.');
  let sms = fromEnv('SMS_DRIVER');
  if (!sms && rl) {
    const a = (
      await rl.question(
        'Text messages: "log" (codes in the worker log), "sparrow" (real) (Enter to skip): ',
      )
    ).trim();
    sms = a === 'log' || a === 'sparrow' ? a : '';
  }
  if (sms === 'log') out.push(['SMS_DRIVER', 'log']);
  else if (sms === 'sparrow') {
    const token = await ask('SPARROW_SMS_TOKEN', 'Sparrow SMS token');
    const from = await ask('SPARROW_SMS_FROM', 'Sparrow SMS sender identity');
    if (token && from)
      out.push(['SMS_DRIVER', 'sparrow'], ['SPARROW_SMS_TOKEN', token], ['SPARROW_SMS_FROM', from]);
    else warn('Sparrow SMS needs a token and a sender identity: text messages stay off.');
  }
  const khalti = await ask('KHALTI_SECRET_KEY', 'Khalti test secret key');
  if (khalti)
    out.push(['KHALTI_SECRET_KEY', khalti], ['KHALTI_MODE', fromEnv('KHALTI_MODE') || 'test']);
  const esewaCode = await ask('ESEWA_PRODUCT_CODE', 'eSewa product code (test: EPAYTEST)');
  if (esewaCode) {
    const key = await ask('ESEWA_SECRET_KEY', 'eSewa secret key');
    if (key) {
      out.push(
        ['ESEWA_PRODUCT_CODE', esewaCode],
        ['ESEWA_SECRET_KEY', key],
        ['ESEWA_MODE', fromEnv('ESEWA_MODE') || 'test'],
      );
    } else warn('eSewa needs a product code and a secret key: eSewa stays off.');
  }
  const dsn = await ask('SENTRY_DSN', 'Sentry (or GlitchTip) DSN');
  if (dsn) out.push(['SENTRY_DSN', dsn]);
  rl?.close();
  return out.filter(([, v]) => !/[\r\n]/.test(v));
}

const portOf = (url) => {
  try {
    return Number(new URL(url).port) || undefined;
  } catch {
    return undefined;
  }
};

// 1. Tools ------------------------------------------------------------------------------------
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < 26) fail(`Node 26 is required (this is ${process.version}). Run: nvm use`);
try {
  execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' });
} catch {
  fail('Docker with Compose v2 is required, and the Docker daemon must be running.');
}

// 2. Reset (optional) -------------------------------------------------------------------------
if (args.has('--reset')) {
  if (!args.has('--yes')) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(
      'This deletes the local database, Mailpit mail and stored files. Type "yes" to continue: ',
    );
    rl.close();
    if (answer.trim() !== 'yes') fail('Nothing was deleted.');
  }
  run('docker', ['compose', '-f', composeFile, 'down', '-v']);
  say('Dev volumes deleted. Setting up from scratch.');
}

// 3. Ports and .env ---------------------------------------------------------------------------
const existing = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : null;

const pgPort = portOf(existing?.DATABASE_URL) ?? (await freePort(5432, 55433, 'postgres', 5432));
const smtpPort = Number(existing?.SMTP_PORT) || (await freePort(1025, 51025, 'mailpit', 1025));
const ports = {
  POSTGRES_PORT: String(pgPort),
  MAILPIT_SMTP_PORT: String(smtpPort),
  MAILPIT_UI_PORT: String(await freePort(8025, 58025, 'mailpit', 8025)),
  STORAGE_PORT: String(await freePort(9000, 59000, 'storage', 9000)),
  STORAGE_CONSOLE_PORT: String(await freePort(9001, 59001, 'storage', 9001)),
};

// HTTPS for the dashboard (sign-in needs it). Ports 80 and 443 when free. When other software holds
// them, Caddy listens on one free HTTPS port instead (8443 if free) and the api is told the same
// number as PUBLIC_HTTPS_PORT, so links and the Origin check use https://app.localhost:<port>.
// A PUBLIC_HTTPS_PORT already in .env is kept as it is (never changed), so a re-run stays consistent.
const savedHttpsPort = Number(existing?.PUBLIC_HTTPS_PORT) || undefined;
const caddyUp = caddyRunning();
let httpsPort; // undefined: default ports 80 and 443
let caddy = false;
if (savedHttpsPort) {
  httpsPort = savedHttpsPort;
  caddy = caddyUp || (await isFree(httpsPort));
  if (!caddy) {
    warn(
      `PUBLIC_HTTPS_PORT=${httpsPort} (from .env) is in use, so Caddy is not started. Free that port ` +
        'or change PUBLIC_HTTPS_PORT in .env.',
    );
  }
} else if (caddyUp) {
  caddy = true; // already running on 80 and 443 from an earlier run: leave it alone
} else if ((await isFree(80)) && (await isFree(443))) {
  caddy = true;
} else {
  httpsPort = await freePort(8443, 18443);
  caddy = true;
  warn(
    `Ports 80 and 443 are in use on this machine. Using HTTPS on port ${httpsPort} instead ` +
      `(PUBLIC_HTTPS_PORT=${httpsPort}).`,
  );
}

const db = (user, pass) => `postgres://${user}:${pass}@127.0.0.1:${pgPort}/storeforge`;
const wanted = [
  ['NODE_ENV', 'development'],
  ['DEPLOYMENT_MODE', 'single'],
  ['DATABASE_URL', db('app_user', 'app_user_dev')],
  ['WORKER_DATABASE_URL', db('app_worker', 'app_worker_dev')],
  ['MIGRATION_DATABASE_URL', db('app_migrate', 'app_migrate_dev')],
  ['TEST_DATABASE_ADMIN_URL', `postgres://postgres:postgres@127.0.0.1:${pgPort}/postgres`],
  ['ADMIN_HOST', 'app.localhost'],
  ['STORE_HOST', 'shop.localhost'],
  ['SMTP_HOST', '127.0.0.1'],
  ['SMTP_PORT', String(smtpPort)],
  ['SMTP_FROM', 'StoreForge <no-reply@shop.localhost>'],
  ['BETTER_AUTH_SECRET', randomBytes(32).toString('base64')],
  ...(httpsPort ? [['PUBLIC_HTTPS_PORT', String(httpsPort)]] : []),
];

if (!existing) {
  const lines = [
    '# Local development only, written by `bun run local`. Never commit this file (gitignored).',
    '# Database URLs point at the PostgreSQL container in infrastructure/compose/compose.dev.yml',
    '# and use its fixed dev passwords.',
    ...wanted.map(([k, v]) => `${k}=${v}`),
    '',
    '# Optional extras: blank or absent means off. See .env.example for what each one needs.',
    ...(await optionalSettings()).map(([k, v]) => `${k}=${v}`),
    '',
  ];
  writeFileSync(envPath, lines.join('\n'), { mode: 0o600 });
  say(`Created .env (database on port ${pgPort}, random BETTER_AUTH_SECRET).`);
} else {
  const missing = wanted.filter(([k]) => !(k in existing));
  if (missing.length > 0) {
    appendFileSync(
      envPath,
      `\n# Added by \`bun run local\` (existing values are never changed)\n${missing
        .map(([k, v]) => `${k}=${v}`)
        .join('\n')}\n`,
    );
    say(`Added to .env: ${missing.map(([k]) => k).join(', ')}.`);
  }
  chmodSync(envPath, 0o600);
}
const env = { ...wanted.reduce((o, [k, v]) => ({ ...o, [k]: v }), {}), ...(existing ?? {}) };
if (!existing) Object.assign(env, parseEnv(readFileSync(envPath, 'utf8')));

// The api (3000) and web (3001) must be free before anything else changes.
for (const [port, what] of [
  [3000, 'api'],
  [3001, 'web'],
]) {
  if (!(await isFree(port))) {
    fail(`Port ${port} (${what}) is in use. Is \`bun run dev\` already running? Stop it first.`);
  }
}

// 4. Services ---------------------------------------------------------------------------------
if (httpsPort && caddy) {
  ports.CADDY_HTTPS_PORT = String(httpsPort);
  ports.CADDY_AUTO_HTTPS = 'disable_redirects'; // no port 80: nothing to redirect from
}
const services = ['postgres', 'mailpit', 'storage', ...(caddy ? ['caddy'] : [])];
say(`Starting ${services.join(', ')} (PostgreSQL on ${pgPort}).`);
run('docker', ['compose', '-f', composeFile, 'up', '-d', '--wait', ...services], ports);
run('docker', ['compose', '-f', composeFile, 'up', 'storage-init'], ports);

// 5. Migrations and seed ----------------------------------------------------------------------
say('Applying pending migrations.');
run('bun', ['run', 'db:migrate'], { MIGRATION_DATABASE_URL: env.MIGRATION_DATABASE_URL });
say('Seeding sample data (only what is missing).');
run('bun', ['run', 'db:seed']);

// 6. Start ------------------------------------------------------------------------------------
const suffix = httpsPort ? `:${httpsPort}` : '';
const lines = caddy
  ? [
      `Storefront   https://shop.localhost${suffix}`,
      `Dashboard    https://app.localhost${suffix}/admin   (owner@example.com; set the password with the link above)`,
    ]
  : [
      'Storefront   http://shop.localhost:3001',
      'Dashboard    http://app.localhost:3001/admin/sign-in   (pages only: signing in needs Caddy,',
      '             which could not start: see the warning above)',
    ];
say(
  [
    'Ready:',
    ...lines,
    `Mailpit      http://127.0.0.1:${ports.MAILPIT_UI_PORT}`,
    'API          http://localhost:3000/api/v1/health/ready',
  ].join('\n        '),
);
const dev = spawn('bun', ['run', 'dev'], { cwd: root, stdio: 'inherit' });
dev.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => dev.kill(sig));
