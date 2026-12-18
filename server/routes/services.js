import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, bool, HttpError, id, integer, money, normalizeRows, pageParams, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const servicesRouter = Router();
export const categoriesRouter = Router();

servicesRouter.use(requireAuth);
categoriesRouter.use(requireAuth);

servicesRouter.get('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const { page, limit, offset } = pageParams(req.query);
  const clauses = [];
  const params = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    clauses.push(`(s.name ILIKE $${params.length} OR s.description ILIKE $${params.length})`);
  }
  if (req.query.active !== undefined) {
    params.push(bool(req.query.active));
    clauses.push(`s.active = $${params.length}`);
  }
  if (req.query.categoryId) {
    params.push(id(req.query.categoryId, 'دسته‌بندی'));
    clauses.push(`s.category_id = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const count = await db.one(`SELECT COUNT(*)::int AS count FROM services s ${where}`, params);
  const rows = await db.query(
    `SELECT s.*, c.name AS category_name FROM services s
     LEFT JOIN categories c ON c.id = s.category_id ${where}
     ORDER BY s.active DESC, s.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  res.json({ items: normalizeRows(rows), total: count.count, page, limit });
}));

servicesRouter.post('/', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const name = required(req.body.name, 'نام خدمت', 160);
  const price = money(req.body.price, 'قیمت');
  const cost = money(req.body.cost || 0, 'هزینه تمام‌شده');
  const categoryId = req.body.categoryId ? id(req.body.categoryId, 'دسته‌بندی') : null;
  if (categoryId) {
    const category = await db.one('SELECT id FROM categories WHERE id = $1', [categoryId]);
    if (!category) throw new HttpError(400, 'دسته‌بندی انتخاب‌شده وجود ندارد.');
  }
  const service = await db.one(
    `INSERT INTO services (category_id, name, description, price, cost, active)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [categoryId, name, req.body.description || null, price, cost, req.body.active === undefined ? true : bool(req.body.active)],
  );
  await audit(db, req, 'service.created', 'service', service.id, { name });
  res.status(201).json({ item: normalizeRows([service])[0] });
}));

servicesRouter.put('/:serviceId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const serviceId = id(req.params.serviceId, 'خدمت');
  const current = await db.one('SELECT * FROM services WHERE id = $1', [serviceId]);
  if (!current) throw new HttpError(404, 'خدمت پیدا نشد.');
  const categoryId = req.body.categoryId === undefined ? current.category_id : (req.body.categoryId ? id(req.body.categoryId) : null);
  if (categoryId && !(await db.one('SELECT id FROM categories WHERE id = $1', [categoryId]))) throw new HttpError(400, 'دسته‌بندی انتخاب‌شده وجود ندارد.');
  const service = await db.one(
    `UPDATE services SET category_id = $2, name = $3, description = $4, price = $5, cost = $6,
       active = $7, updated_at = now() WHERE id = $1 RETURNING *`,
    [serviceId, categoryId, required(req.body.name ?? current.name, 'نام خدمت', 160),
      req.body.description ?? current.description, money(req.body.price ?? current.price, 'قیمت'),
      money(req.body.cost ?? current.cost, 'هزینه تمام‌شده'), req.body.active === undefined ? current.active : bool(req.body.active)],
  );
  await audit(db, req, 'service.updated', 'service', serviceId, { name: service.name });
  res.json({ item: normalizeRows([service])[0] });
}));

servicesRouter.delete('/:serviceId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const serviceId = id(req.params.serviceId);
  const service = await db.one('UPDATE services SET active = FALSE, updated_at = now() WHERE id = $1 RETURNING *', [serviceId]);
  if (!service) throw new HttpError(404, 'خدمت پیدا نشد.');
  await audit(db, req, 'service.archived', 'service', serviceId);
  res.json({ ok: true });
}));

categoriesRouter.get('/', asyncHandler(async (_req, res) => {
  const rows = await getDb().query('SELECT * FROM categories ORDER BY name');
  res.json({ items: rows });
}));

categoriesRouter.post('/', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const name = required(req.body.name, 'نام دسته‌بندی', 120);
  const existing = await db.one('SELECT id FROM categories WHERE name = $1', [name]);
  if (existing) throw new HttpError(409, 'این دسته‌بندی قبلاً ثبت شده است.');
  const category = await db.one('INSERT INTO categories (name) VALUES ($1) RETURNING *', [name]);
  await audit(db, req, 'category.created', 'category', category.id, { name });
  res.status(201).json({ item: category });
}));
