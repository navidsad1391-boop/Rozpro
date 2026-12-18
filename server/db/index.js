import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(here, 'schema.sql');
let database;

export class Database {
  constructor(client, kind) {
    this.client = client;
    this.kind = kind;
  }

  async query(text, params = []) {
    const result = await this.client.query(text, params);
    return result.rows || [];
  }

  async one(text, params = []) {
    const rows = await this.query(text, params);
    return rows[0] || null;
  }

  async transaction(callback) {
    if (this.kind === 'pglite') {
      return this.client.transaction(async (tx) => callback(new Database(tx, 'pglite-transaction')));
    }

    const client = await this.client.connect();
    try {
      await client.query('BEGIN');
      const tx = new Database(client, 'postgres-transaction');
      const result = await callback(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close() {
    if (this.kind === 'pglite') await this.client.close();
    else await this.client.end();
  }
}

async function executeSchema(db) {
  const schema = await readFile(schemaPath, 'utf8');
  const statements = schema.split(';').map((statement) => statement.trim()).filter(Boolean);
  for (const statement of statements) await db.query(statement);
}

async function seedConfiguration(db) {
  await db.query(`
    INSERT INTO business_settings (id, business_name, currency)
    VALUES (TRUE, 'ROSE NET', 'IRR')
    ON CONFLICT (id) DO NOTHING
  `);
  await db.query(`
    INSERT INTO cashboxes (name, opening_balance)
    SELECT 'صندوق اصلی', 0
    WHERE NOT EXISTS (SELECT 1 FROM cashboxes)
  `);
  const categories = [
    'چاپ و پرینت',
    'اسکن',
    'تایپ',
    'ثبت‌نام اینترنتی',
    'خدمات دانشجویی',
    'خدمات اداری',
    'طراحی و ویرایش',
    'اینترنت و دانلود',
    'خدمات متفرقه',
  ];
  for (const name of categories) {
    await db.query(
      'INSERT INTO categories (name) SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = $1)',
      [name],
    );
  }
}

export async function initDatabase() {
  if (database) return database;

  if (process.env.DATABASE_URL) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    database = new Database(pool, 'postgres');
  } else {
    const mode = process.env.ROSE_DB_MODE || 'file';
    const location = mode === 'memory' ? undefined : path.resolve(process.env.ROSE_DATA_DIR || 'data/rose-net');
    if (location) mkdirSync(location, { recursive: true });
    const client = new PGlite(location);
    await client.waitReady;
    database = new Database(client, 'pglite');
  }

  try {
    await executeSchema(database);
    await seedConfiguration(database);
    return database;
  } catch (error) {
    await database.close().catch(() => {});
    database = undefined;
    throw error;
  }
}

export function getDb() {
  if (!database) throw new Error('Database has not been initialized');
  return database;
}

export async function closeDatabase() {
  if (!database) return;
  const current = database;
  database = undefined;
  await current.close();
}
