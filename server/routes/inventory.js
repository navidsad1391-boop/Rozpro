import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, bool, HttpError, id, money, normalizeRows, optionalText, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const inventoryRouter = Router();
inventoryRouter.use(requireAuth);

inventoryRouter.get('/items', asyncHandler(async (req, res) => {
  const clauses = [];
  const params = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    clauses.push(`(name ILIKE $1 OR sku ILIKE $1 OR category ILIKE $1)`);
  }
  if (req.query.low === 'true') clauses.push('quantity <= min_quantity');
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await getDb().query(`SELECT * FROM inventory_items ${where} ORDER BY quantity <= min_quantity DESC, id DESC`, params);
  res.json({ items: normalizeRows(rows) });
}));

inventoryRouter.post('/items', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const item = await db.one(
    `INSERT INTO inventory_items (sku, name, category, quantity, min_quantity, unit_cost, active)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [required(req.body.sku, 'کد کالا', 80), required(req.body.name, 'نام کالا', 160), optionalText(req.body.category, 'دسته کالا', 120),
      money(req.body.quantity || 0, 'موجودی'), money(req.body.minQuantity || 0, 'حداقل موجودی'), money(req.body.unitCost || 0, 'هزینه خرید'), true],
  );
  if (Number(item.quantity) !== 0) {
    await db.query(
      `INSERT INTO inventory_movements (item_id, type, quantity_delta, unit_cost, reference, note, created_by)
       VALUES ($1, 'adjustment', $2, $3, 'initial', 'موجودی اولیه', $4)`,
      [item.id, item.quantity, item.unit_cost, req.user.id],
    );
  }
  await audit(db, req, 'inventory.created', 'inventory_item', item.id);
  res.status(201).json({ item: normalizeRows([item])[0] });
}));

inventoryRouter.put('/items/:itemId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const itemId = id(req.params.itemId);
  const current = await db.one('SELECT * FROM inventory_items WHERE id = $1', [itemId]);
  if (!current) throw new HttpError(404, 'کالا پیدا نشد.');
  const item = await db.one(
    `UPDATE inventory_items SET sku = $2, name = $3, category = $4, min_quantity = $5, unit_cost = $6, active = $7
     WHERE id = $1 RETURNING *`,
    [itemId, required(req.body.sku ?? current.sku, 'کد کالا', 80), required(req.body.name ?? current.name, 'نام کالا', 160),
      req.body.category === undefined ? current.category : optionalText(req.body.category, 'دسته کالا', 120),
      money(req.body.minQuantity ?? current.min_quantity, 'حداقل موجودی'), money(req.body.unitCost ?? current.unit_cost, 'هزینه خرید'),
      req.body.active === undefined ? current.active : bool(req.body.active)],
  );
  await audit(db, req, 'inventory.updated', 'inventory_item', itemId);
  res.json({ item: normalizeRows([item])[0] });
}));

inventoryRouter.delete('/items/:itemId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const itemId = id(req.params.itemId);
  const item = await db.one('UPDATE inventory_items SET active = FALSE WHERE id = $1 RETURNING id', [itemId]);
  if (!item) throw new HttpError(404, 'کالا پیدا نشد.');
  await audit(db, req, 'inventory.archived', 'inventory_item', itemId);
  res.json({ ok: true });
}));

inventoryRouter.get('/movements', asyncHandler(async (_req, res) => {
  const rows = await getDb().query(
    `SELECT m.*, i.name AS item_name, i.sku FROM inventory_movements m JOIN inventory_items i ON i.id = m.item_id
     ORDER BY m.created_at DESC LIMIT 300`,
  );
  res.json({ items: normalizeRows(rows) });
}));

inventoryRouter.post('/items/:itemId/movements', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const itemId = id(req.params.itemId);
  const type = required(req.body.type, 'نوع گردش', 30);
  if (!['purchase', 'consumption', 'sale', 'adjustment'].includes(type)) throw new HttpError(400, 'نوع گردش انبار معتبر نیست.');
  const result = await db.transaction(async (tx) => {
    const item = await tx.one('SELECT * FROM inventory_items WHERE id = $1 FOR UPDATE', [itemId]);
    if (!item) throw new HttpError(404, 'کالا پیدا نشد.');
    const absolute = money(req.body.quantity, 'تعداد', { min: 0.01 });
    let delta = absolute;
    if (type === 'consumption' || type === 'sale') delta = -absolute;
    if (type === 'adjustment' && req.body.direction === 'decrease') delta = -absolute;
    const newQuantity = Number(item.quantity) + delta;
    if (newQuantity < 0) throw new HttpError(409, 'موجودی پس از این گردش منفی می‌شود.');
    const unitCost = money(req.body.unitCost ?? item.unit_cost, 'هزینه واحد');
    const movement = await tx.one(
      `INSERT INTO inventory_movements (item_id, type, quantity_delta, unit_cost, reference, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [itemId, type, delta, unitCost, optionalText(req.body.reference, 'مرجع', 120), optionalText(req.body.note, 'یادداشت'), req.user.id],
    );
    const updated = await tx.one('UPDATE inventory_items SET quantity = $2, unit_cost = $3 WHERE id = $1 RETURNING *', [itemId, newQuantity, unitCost]);
    return { movement, item: updated };
  });
  await audit(db, req, 'inventory.movement', 'inventory_item', itemId, { type, delta: result.movement.quantity_delta });
  res.status(201).json({ item: normalizeRows([result.item])[0], movement: normalizeRows([result.movement])[0] });
}));
