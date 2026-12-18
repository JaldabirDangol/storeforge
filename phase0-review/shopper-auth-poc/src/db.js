import pg from 'pg';

export function makePool(url = process.env.APP_DATABASE_URL) {
  return new pg.Pool({ connectionString: url, max: 5 });
}

// Every tenant-scoped request runs in one transaction with a transaction-local
// tenant id. COMMIT or ROLLBACK clears it, so a pooled connection never carries
// one store's id into the next request.
export async function withTenant(pool, tenantId, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
