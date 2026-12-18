import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, bool, HttpError, id, normalizeRows, optionalText, pageParams, randomCode, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const customersRouter = Router();
customersRouter.use(requireAuth);

customersRouter.get('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const { page, limit, offset } = pageParams(req.query);
  const clauses = [];
  const params = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    clauses.push(`(c.full_name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR c.customer_code ILIKE $${params.length})`);
  }
  if (req.query.archived !== undefined) {
    params.push(bool(req.query.archived));
    clauses.push(`c.archived = $${params.length}`);
  } else clauses.push('c.archived = FALSE');
  if (req.query.special !== undefined) {
    params.push(bool(req.query.special));
    clauses.push(`c.special = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const count = await db.one(`SELECT COUNT(*)::int AS count FROM customers c ${where}`, params);
  const rows = await db.query(
    `SELECT c.*,
       (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.id) AS order_count,
       COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled'), 0)::float8 AS order_total,
       COALESCE((SELECT SUM(o.deposit) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled'), 0)::float8 AS paid,
       COALESCE((SELECT SUM(o.total - o.deposit) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled'), 0)::float8 AS balance
     FROM customers c ${where} ORDER BY c.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  res.json({ items: normalizeRows(rows), total: count.count, page, limit });
}));

customersRouter.get('/:customerId', asyncHandler(async (req, res) => {
  const db = getDb();
  const customerId = id(req.params.customerId, 'مشتری');
  const customer = await db.one('SELECT * FROM customers WHERE id = $1', [customerId]);
  if (!customer) throw new HttpError(404, 'مشتری پیدا نشد.');
  const [orders, payments] = await Promise.all([
    db.query('SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100', [customerId]),
    db.query('SELECT * FROM transactions WHERE customer_id = $1 ORDER BY occurred_at DESC LIMIT 100', [customerId]),
  ]);
  res.json({ item: normalizeRows([customer])[0], orders: normalizeRows(orders), payments: normalizeRows(payments) });
}));

customersRouter.post('/', requireRoles('admin', 'manager', 'staff'), asyncHandler(async (req, res) => {
  const db = getDb();
  const fullName = required(req.body.fullName, 'نام و نام خانوادگی', 160);
  const customer = await db.transaction(async (tx) => {
    let row;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        row = await tx.one(
          `INSERT INTO customers (customer_code, full_name, phone, notes, special)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [randomCode('RN', 8), fullName, optionalText(req.body.phone, 'شماره موبایل', 30), optionalText(req.body.notes, 'یادداشت'), bool(req.body.special)],
        );
        break;
      } catch (error) {
        if (error.code !== '23505' || attempt === 2) throw error;
      }
    }
    return row;
  });
  await audit(db, req, 'customer.created', 'customer', customer.id, { fullName });
  res.status(201).json({ item: normalizeRows([customer])[0] });
}));

customersRouter.put('/:customerId', requireRoles('admin', 'manager', 'staff'), asyncHandler(async (req, res) => {
  const db = getDb();
  const customerId = id(req.params.customerId);
  const current = await db.one('SELECT * FROM customers WHERE id = $1', [customerId]);
  if (!current) throw new HttpError(404, 'مشتری پیدا نشد.');
  const customer = await db.one(
    `UPDATE customers SET full_name = $2, phone = $3, notes = $4, special = $5, archived = $6, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [customerId, required(req.body.fullName ?? current.full_name, 'نام و نام خانوادگی', 160),
      req.body.phone === undefined ? current.phone : optionalText(req.body.phone, 'شماره موبایل', 30),
      req.body.notes === undefined ? current.notes : optionalText(req.body.notes, 'یادداشت'),
      req.body.special === undefined ? current.special : bool(req.body.special),
      req.body.archived === undefined ? current.archived : bool(req.body.archived)],
  );
  await audit(db, req, 'customer.updated', 'customer', customerId);
  res.json({ item: normalizeRows([customer])[0] });
}));

customersRouter.delete('/:customerId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const customerId = id(req.params.customerId);
  const customer = await db.one('UPDATE customers SET archived = TRUE, updated_at = now() WHERE id = $1 RETURNING id', [customerId]);
  if (!customer) throw new HttpError(404, 'مشتری پیدا نشد.');
  await audit(db, req, 'customer.archived', 'customer', customerId);
  res.json({ ok: true });
}));

customersRouter.post('/:customerId/restore', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const customerId = id(req.params.customerId);
  const customer = await db.one('UPDATE customers SET archived = FALSE, updated_at = now() WHERE id = $1 RETURNING id', [customerId]);
  if (!customer) throw new HttpError(404, 'مشتری پیدا نشد.');
  await audit(db, req, 'customer.restored', 'customer', customerId);
  res.json({ ok: true });
}));
