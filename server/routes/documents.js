import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, bool, HttpError, id, integer, normalizeRows, optionalText, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

const storageDir = path.resolve(process.env.ROSE_STORAGE_DIR || 'storage/documents');
mkdirSync(storageDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, storageDir),
    filename: (_req, file, callback) => {
      const extension = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
      callback(null, `${randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

function canManage(req, row) {
  return ['admin', 'manager'].includes(req.user.role) || Number(row.uploaded_by) === Number(req.user.id);
}

async function removeFile(storedName) {
  if (!storedName || path.basename(storedName) !== storedName) return;
  await unlink(path.join(storageDir, storedName)).catch(() => {});
}

documentsRouter.get('/', asyncHandler(async (req, res) => {
  const params = [req.user.id];
  const sensitivity = ['admin', 'manager'].includes(req.user.role) ? '' : 'AND d.sensitive = FALSE';
  const rows = await getDb().query(
    `SELECT d.*, c.full_name AS customer_name, o.order_number, u.display_name AS uploader_name
     FROM documents d LEFT JOIN customers c ON c.id = d.customer_id
     LEFT JOIN orders o ON o.id = d.order_id LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE (d.uploaded_by = $1 OR d.sensitive = FALSE OR $2::text IN ('admin', 'manager')) ${sensitivity}
     ORDER BY d.created_at DESC LIMIT 300`,
    [req.user.id, req.user.role],
  );
  res.json({ items: normalizeRows(rows) });
}));

documentsRouter.post('/', upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'فایل انتخاب نشده است.');
  const db = getDb();
  try {
    const sensitive = bool(req.body.sensitive);
    if (sensitive && !['admin', 'manager'].includes(req.user.role)) {
      throw new HttpError(403, 'ثبت سند حساس فقط برای مدیر و مدیر ارشد مجاز است.');
    }
    const orderId = req.body.orderId ? id(req.body.orderId, 'سفارش') : null;
    const customerId = req.body.customerId ? id(req.body.customerId, 'مشتری') : null;
    if (orderId && !(await db.one('SELECT id FROM orders WHERE id = $1', [orderId]))) throw new HttpError(400, 'سفارش مرتبط پیدا نشد.');
    if (customerId && !(await db.one('SELECT id FROM customers WHERE id = $1', [customerId]))) throw new HttpError(400, 'مشتری مرتبط پیدا نشد.');
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const document = await db.one(
      `INSERT INTO documents (order_id, customer_id, category, original_name, stored_name, mime_type, size_bytes,
         sensitive, uploaded_by, retention_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [orderId, customerId, required(req.body.category || 'general', 'دسته سند', 120), originalName || req.file.originalname,
        req.file.filename, req.file.mimetype || 'application/octet-stream', req.file.size, sensitive, req.user.id,
        integer(req.body.retentionDays || 30, 'مدت نگهداری', { min: 1, max: 3650 })],
    );
    await audit(db, req, 'document.created', 'document', document.id, { originalName, sensitive });
    res.status(201).json({ item: normalizeRows([document])[0] });
  } catch (error) {
    await removeFile(req.file.filename);
    throw error;
  }
}));

documentsRouter.get('/:documentId/download', asyncHandler(async (req, res) => {
  const db = getDb();
  const documentId = id(req.params.documentId);
  const document = await db.one('SELECT * FROM documents WHERE id = $1', [documentId]);
  if (!document) throw new HttpError(404, 'سند پیدا نشد.');
  if (document.sensitive && !['admin', 'manager'].includes(req.user.role)) {
    throw new HttpError(403, 'شما به این سند حساس دسترسی ندارید.');
  }
  if (path.basename(document.stored_name) !== document.stored_name) throw new HttpError(500, 'مسیر فایل معتبر نیست.');
  res.download(path.join(storageDir, document.stored_name), document.original_name);
}));

documentsRouter.patch('/:documentId/archive', asyncHandler(async (req, res) => {
  const db = getDb();
  const documentId = id(req.params.documentId);
  const current = await db.one('SELECT * FROM documents WHERE id = $1', [documentId]);
  if (!current) throw new HttpError(404, 'سند پیدا نشد.');
  if (!canManage(req, current)) throw new HttpError(403, 'شما اجازه تغییر این سند را ندارید.');
  const archived = req.body.archived === undefined ? true : bool(req.body.archived);
  const row = await db.one(
    'UPDATE documents SET archived_at = CASE WHEN $2 THEN COALESCE(archived_at, now()) ELSE NULL END WHERE id = $1 RETURNING *',
    [documentId, archived],
  );
  await audit(db, req, archived ? 'document.archived' : 'document.restored', 'document', documentId);
  res.json({ item: row });
}));

documentsRouter.delete('/:documentId', requireRoles('admin'), asyncHandler(async (req, res) => {
  const db = getDb();
  const documentId = id(req.params.documentId);
  const document = await db.one('DELETE FROM documents WHERE id = $1 RETURNING *', [documentId]);
  if (!document) throw new HttpError(404, 'سند پیدا نشد.');
  await removeFile(document.stored_name);
  await audit(db, req, 'document.deleted', 'document', documentId, { originalName: document.original_name });
  res.json({ ok: true });
}));
