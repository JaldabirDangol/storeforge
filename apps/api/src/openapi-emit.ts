import 'reflect-metadata';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from './create-app.js';
import { OPENAPI_EMIT_CONFIG, buildOpenApiDocument } from './platform/http/index.js';

const outFile = fileURLToPath(new URL('../openapi.json', import.meta.url));

/** Writes apps/api/openapi.json. Needs no database and opens no port. */
async function emit(): Promise<void> {
  const app = await createApp(OPENAPI_EMIT_CONFIG, { logger: ['error', 'warn'] });
  await app.init();
  try {
    const document = buildOpenApiDocument(app);
    await writeFile(outFile, `${JSON.stringify(document, null, 2)}\n`);
    console.log(`Wrote ${outFile}`);
  } finally {
    await app.close();
  }
}

emit().catch((err: unknown) => {
  console.error('openapi:emit failed:', err);
  process.exit(1);
});
