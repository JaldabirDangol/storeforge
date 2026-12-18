import { defineConfig } from 'drizzle-kit';

// Used only by `drizzle-kit generate`. Migrations are applied by src/migrate.ts, which
// connects as app_migrate and runs them as app_owner.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  schemaFilter: ['app'],
  strict: true,
  verbose: true,
});
