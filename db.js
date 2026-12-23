const fs = require('fs');
const path = require('path');
const { Pool, Client } = require('pg');
require('dotenv').config();

const useDatabaseUrl = Boolean(process.env.DATABASE_URL);
const useSsl =
  process.env.PGSSL === 'true' ||
  (useDatabaseUrl && process.env.PGSSL !== 'false' && !/localhost|127\.0\.0\.1/i.test(process.env.DATABASE_URL));

const dbConfig = useDatabaseUrl
  ? {
      connectionString: process.env.DATABASE_URL,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    }
  : {
      host: process.env.PGHOST || 'localhost',
      port: Number(process.env.PGPORT) || 5432,
      user: process.env.PGUSER || 'postgres',
      password: process.env.PGPASSWORD || 'root',
      database: process.env.PGDATABASE || 'playslot',
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    };

const pool = new Pool(dbConfig);

function quoteIdent(ident) {
  return `"${String(ident).replace(/"/g, '""')}"`;
}

async function ensureDatabaseExists() {
  if (useDatabaseUrl) return;
  const adminClient = new Client({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: 'postgres',
  });

  await adminClient.connect();
  try {
    const res = await adminClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbConfig.database]
    );
    if (res.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE ${quoteIdent(dbConfig.database)}`);
      console.log(`Created database "${dbConfig.database}".`);
    }
  } finally {
    await adminClient.end();
  }
}

async function initializeDatabase() {
  await ensureDatabaseExists();

  const schemaSql = fs.readFileSync(
    path.join(__dirname, 'db', 'schema.sql'),
    'utf8'
  );
  const seedSql = fs.readFileSync(
    path.join(__dirname, 'db', 'seed.sql'),
    'utf8'
  );

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(schemaSql);
    await client.query(seedSql);
    await client.query('COMMIT');
    console.log(`Database "${useDatabaseUrl ? 'DATABASE_URL' : dbConfig.database}" schema and seed are ready.`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, dbConfig, initializeDatabase };
