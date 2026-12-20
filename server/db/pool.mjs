export async function createDatabasePool(env = process.env) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const { Pool } = await import('pg');
  return new Pool({ connectionString: env.DATABASE_URL, max: Number(env.DB_POOL_MAX || 10), idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000, ssl: env.DATABASE_SSL === 'disable' ? false : env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : undefined, application_name: 't-cash-api' });
}

export async function withUserTransaction(pool, userId, callback) {
  if (!userId) throw new Error('Authenticated user is required.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id',$1,true)", [userId]);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}
