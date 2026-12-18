import { mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, HttpError } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const backupRouter = Router();
backupRouter.use(requireAuth);

// Insertion order respects foreign keys. The reverse order is used for truncation.
const tables = [
  'users', 'api_idempotency', 'categories', 'business_settings', 'user_preferences', 'sessions', 'login_history', 'audit_logs',
  'customers', 'employees', 'services', 'orders', 'order_items', 'order_status_history', 'cashboxes',
  'transactions', 'attendance', 'payroll', 'inventory_items', 'inventory_movements', 'equipment', 'maintenance',
  'documents', 'tasks', 'notes', 'notifications', 'complaints', 'contacts',
];
const idTables = tables.filter((table) => !['business_settings', 'user_preferences', 'sessions', 'api_idempotency'].includes(table));
const storageDir = path.resolve(process.env.ROSE_STORAGE_DIR || 'storage/documents');
const quote = (identifier) => `"${identifier}"`;

function assertSnapshot(snapshot) {
  if (!snapshot || snapshot.format !== 'rose-net-backup' || snapshot.version !== 1 || !snapshot.tables) {
    throw new HttpError(400, 'فرمت فایل پشتیبان ROSE NET معتبر نیست.');
  }
  for (const table of tables) {
    if (!Array.isArray(snapshot.tables[table])) throw new HttpError(400, `جدول ${table} در فایل پشتیبان وجود ندارد.`);
  }
  if (!Array.isArray(snapshot.files || [])) throw new HttpError(400, 'فهرست فایل‌های پشتیبان معتبر نیست.');
  for (const file of snapshot.files || []) {
    if (!file || typeof file.stored_name !== 'string' || path.basename(file.stored_name) !== file.stored_name || typeof file.content !== 'string') {
      throw new HttpError(400, 'نام یا محتوای یکی از فایل‌های پشتیبان معتبر نیست.');
    }
  }
}

async function restoreRows(tx, snapshot) {
  await tx.query(`TRUNCATE TABLE ${tables.map(quote).join(', ')} CASCADE`);
  for (const table of tables) {
    const columnRows = await tx.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = $1`, [table],
    );
    const allowed = new Set(columnRows.map((row) => row.column_name));
    for (const row of snapshot.tables[table]) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new HttpError(400, `ردیف نامعتبر در جدول ${table}.`);
      const columns = Object.keys(row);
      if (columns.some((column) => !allowed.has(column))) throw new HttpError(400, `ستون ناشناخته در ردیف جدول ${table} وجود دارد.`);
      if (columns.length === 0) throw new HttpError(400, `ستونی معتبر در ردیف جدول ${table} وجود ندارد.`);
      const values = columns.map((column) => {
        const value = row[column];
        return value !== null && typeof value === 'object' ? JSON.stringify(value) : value;
      });
      await tx.query(
        `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
        values,
      );
    }
  }
  // Explicit ids are restored, so advance each sequence beyond the restored maximum.
  for (const table of idTables) {
    await tx.query(
      `SELECT setval(pg_get_serial_sequence($1, 'id')::regclass,
        COALESCE((SELECT MAX(id) FROM ${quote(table)}), 1), EXISTS (SELECT 1 FROM ${quote(table)}))`,
      [`public.${table}`],
    );
  }
}

async function restoreFiles(snapshot) {
  mkdirSync(storageDir, { recursive: true });
  let count = 0;
  for (const file of snapshot.files || []) {
    if (!file || typeof file.stored_name !== 'string' || path.basename(file.stored_name) !== file.stored_name || typeof file.content !== 'string') {
      throw new HttpError(400, 'نام یا محتوای یکی از فایل‌های پشتیبان معتبر نیست.');
    }
    await writeFile(path.join(storageDir, file.stored_name), Buffer.from(file.content, 'base64'));
    count += 1;
  }
  return count;
}

backupRouter.get('/', requireRoles('admin'), asyncHandler(async (_req, res) => {
  const db = getDb();
  const snapshot = { format: 'rose-net-backup', version: 1, created_at: new Date().toISOString(), tables: {}, files: [] };
  for (const table of tables) snapshot.tables[table] = await db.query(`SELECT * FROM ${quote(table)}`);
  for (const document of snapshot.tables.documents) {
    if (path.basename(document.stored_name) !== document.stored_name) throw new HttpError(500, 'نام فایل ذخیره‌شده معتبر نیست.');
    try {
      const content = await readFile(path.join(storageDir, document.stored_name));
      snapshot.files.push({ stored_name: document.stored_name, content: content.toString('base64') });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="rose-net-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(JSON.stringify(snapshot));
}));

backupRouter.post('/restore', requireRoles('admin'), asyncHandler(async (req, res) => {
  if (req.query.confirmation !== 'RESTORE') throw new HttpError(400, 'برای بازیابی، تأیید صریح RESTORE لازم است.');
  assertSnapshot(req.body);
  const db = getDb();
  await db.transaction((tx) => restoreRows(tx, req.body));
  const fileCount = await restoreFiles(req.body);
  res.json({ ok: true, tables: tables.length, files: fileCount, message: 'پشتیبان با موفقیت بازیابی شد.' });
}));
