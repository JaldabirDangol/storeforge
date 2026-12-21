import 'reflect-metadata';
import { createDb } from '@storeforge/db';
import { parseArgs } from 'node:util';
import {
  FirstOwnerError,
  InMemoryAuthMailer,
  StaffStore,
  createFirstOwner,
  createStaffAuth,
  resetTwoFactor,
} from './platform/auth/index.js';
import { ConfigError, loadConfig } from './platform/config/index.js';
import { createPool } from './platform/db/index.js';

const USAGE = `Usage: node dist/cli.js create-admin --email <address> --name <owner name> --business <store name>
       [--slug <store-slug>] [--currency NPR] [--timezone Asia/Kathmandu]

Creates the business and its owner, then prints a one-time link (valid 1 hour) where the owner
sets a password. In a single-store install it runs once.

       node dist/cli.js reset-two-factor --email <address>

Turns two-factor sign-in off for a staff member who lost their authenticator app and recovery
codes, and signs them out everywhere. Their password does not change.`;

async function resetTwoFactorCommand(args: string[]): Promise<number> {
  let email: string | undefined;
  try {
    ({ email } = parseArgs({ args, options: { email: { type: 'string' } }, strict: true }).values);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
  }
  if (!email) {
    console.error(USAGE);
    return 2;
  }
  const config = loadConfig();
  const pool = createPool(config);
  try {
    const db = createDb(pool);
    if (!(await resetTwoFactor(db, new StaffStore(db, pool), email))) {
      console.error('No staff account has this email address.');
      return 1;
    }
    console.log(`Two-factor sign-in is off for ${email.toLowerCase()} and they are signed out.`);
    console.log('Ask them to sign in and set it up again.');
    return 0;
  } finally {
    await pool.end();
  }
}

/**
 * Operator commands, run in the api image against the running database:
 *   docker compose run --rm api node dist/cli.js create-admin --email ... --name ... --business ...
 * Exit codes: 0 done, 1 failed, 2 usage error.
 */
async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === 'reset-two-factor') return resetTwoFactorCommand(rest);
  if (command !== 'create-admin') {
    console.error(USAGE);
    return 2;
  }
  let values;
  try {
    ({ values } = parseArgs({
      args: rest,
      options: {
        email: { type: 'string' },
        name: { type: 'string' },
        business: { type: 'string' },
        slug: { type: 'string' },
        currency: { type: 'string' },
        timezone: { type: 'string' },
      },
      strict: true,
    }));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    console.error(USAGE);
    return 2;
  }
  if (!values.email || !values.name || !values.business) {
    console.error(USAGE);
    return 2;
  }

  const config = loadConfig();
  const pool = createPool(config);
  try {
    const db = createDb(pool);
    const mailer = new InMemoryAuthMailer();
    const auth = createStaffAuth({ config, db, store: new StaffStore(db, pool), mailer });
    const result = await createFirstOwner(
      { db, auth, mailer, config },
      {
        email: values.email,
        name: values.name,
        businessName: values.business,
        ...(values.slug ? { slug: values.slug } : {}),
        ...(values.currency ? { currency: values.currency } : {}),
        ...(values.timezone ? { timezone: values.timezone } : {}),
      },
    );
    console.log(`Created the business and its owner (${values.email.toLowerCase()}).`);
    console.log('Give the owner this one-time link to set a password. It expires in 1 hour:');
    console.log(result.setPasswordUrl);
    return 0;
  } finally {
    await pool.end();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    if (err instanceof ConfigError || err instanceof FirstOwnerError) {
      console.error(err.message);
    } else if (err instanceof Error && err.name === 'ZodError') {
      console.error(`Invalid input: ${err.message}`);
    } else {
      console.error('Command failed:', err instanceof Error ? err.message : err);
    }
    process.exitCode = 1;
  },
);
