import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, dateValue, HttpError, id, money, normalizeRows, optionalText, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const equipmentRouter = Router();
export const maintenanceRouter = Router();
equipmentRouter.use(requireAuth);
maintenanceRouter.use(requireAuth);

equipmentRouter.get('/', asyncHandler(async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    where = 'WHERE name ILIKE $1 OR type ILIKE $1 OR serial_number ILIKE $1 OR location ILIKE $1';
  }
  const rows = await getDb().query(`SELECT * FROM equipment ${where} ORDER BY id DESC LIMIT 300`, params);
  res.json({ items: normalizeRows(rows), total: rows.length });
}));

equipmentRouter.post('/', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const equipment = await db.one(
    `INSERT INTO equipment (name, type, serial_number, purchase_date, purchase_cost, status, location, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [required(req.body.name, 'نام دستگاه', 160), required(req.body.type, 'نوع دستگاه', 80), optionalText(req.body.serialNumber, 'شماره شناسایی', 120),
      dateValue(req.body.purchaseDate, 'تاریخ خرید'), money(req.body.purchaseCost || 0, 'هزینه خرید'),
      ['active', 'maintenance', 'retired'].includes(req.body.status) ? req.body.status : 'active',
      optionalText(req.body.location, 'مکان', 160), optionalText(req.body.notes, 'یادداشت')],
  );
  await audit(db, req, 'equipment.created', 'equipment', equipment.id);
  res.status(201).json({ item: normalizeRows([equipment])[0] });
}));

equipmentRouter.put('/:equipmentId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const equipmentId = id(req.params.equipmentId);
  const current = await db.one('SELECT * FROM equipment WHERE id = $1', [equipmentId]);
  if (!current) throw new HttpError(404, 'تجهیزات پیدا نشد.');
  const equipment = await db.one(
    `UPDATE equipment SET name = $2, type = $3, serial_number = $4, purchase_date = $5, purchase_cost = $6,
       status = $7, location = $8, notes = $9 WHERE id = $1 RETURNING *`,
    [equipmentId, required(req.body.name ?? current.name, 'نام دستگاه', 160), required(req.body.type ?? current.type, 'نوع دستگاه', 80),
      req.body.serialNumber === undefined ? current.serial_number : optionalText(req.body.serialNumber, 'شماره شناسایی', 120),
      dateValue(req.body.purchaseDate === undefined ? current.purchase_date : req.body.purchaseDate, 'تاریخ خرید'),
      money(req.body.purchaseCost ?? current.purchase_cost, 'هزینه خرید'),
      ['active', 'maintenance', 'retired'].includes(req.body.status) ? req.body.status : current.status,
      req.body.location === undefined ? current.location : optionalText(req.body.location, 'مکان', 160),
      req.body.notes === undefined ? current.notes : optionalText(req.body.notes, 'یادداشت')],
  );
  await audit(db, req, 'equipment.updated', 'equipment', equipmentId);
  res.json({ item: normalizeRows([equipment])[0] });
}));

equipmentRouter.delete('/:equipmentId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const equipmentId = id(req.params.equipmentId);
  const equipment = await db.one(`UPDATE equipment SET status = 'retired' WHERE id = $1 RETURNING id`, [equipmentId]);
  if (!equipment) throw new HttpError(404, 'تجهیزات پیدا نشد.');
  await audit(db, req, 'equipment.retired', 'equipment', equipmentId);
  res.json({ ok: true });
}));

equipmentRouter.get('/:equipmentId/maintenance', asyncHandler(async (req, res) => {
  const equipmentId = id(req.params.equipmentId);
  const rows = await getDb().query('SELECT * FROM maintenance WHERE equipment_id = $1 ORDER BY started_at DESC', [equipmentId]);
  res.json({ items: rows });
}));

equipmentRouter.post('/:equipmentId/maintenance', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const equipmentId = id(req.params.equipmentId);
  const equipment = await db.one('SELECT id FROM equipment WHERE id = $1', [equipmentId]);
  if (!equipment) throw new HttpError(404, 'تجهیزات پیدا نشد.');
  const maintenance = await db.one(
    `INSERT INTO maintenance (equipment_id, issue, cost, notes) VALUES ($1, $2, $3, $4) RETURNING *`,
    [equipmentId, required(req.body.issue, 'شرح خرابی', 500), money(req.body.cost || 0, 'هزینه تعمیر'), optionalText(req.body.notes, 'یادداشت')],
  );
  await db.query(`UPDATE equipment SET status = 'maintenance' WHERE id = $1`, [equipmentId]);
  await audit(db, req, 'maintenance.created', 'maintenance', maintenance.id, { equipmentId });
  res.status(201).json({ item: maintenance });
}));

maintenanceRouter.post('/:maintenanceId/complete', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const maintenanceId = id(req.params.maintenanceId);
  const current = await db.one('SELECT * FROM maintenance WHERE id = $1', [maintenanceId]);
  if (!current) throw new HttpError(404, 'رکورد تعمیر پیدا نشد.');
  if (current.status === 'done') throw new HttpError(409, 'این تعمیر قبلاً تکمیل شده است.');
  const result = await db.transaction(async (tx) => {
    const row = await tx.one(`UPDATE maintenance SET status = 'done', completed_at = now(), notes = COALESCE($2, notes) WHERE id = $1 RETURNING *`, [maintenanceId, optionalText(req.body.notes, 'یادداشت')]);
    const open = await tx.one(`SELECT id FROM maintenance WHERE equipment_id = $1 AND status <> 'done' AND id <> $2 LIMIT 1`, [current.equipment_id, maintenanceId]);
    if (!open) await tx.query(`UPDATE equipment SET status = 'active' WHERE id = $1`, [current.equipment_id]);
    return row;
  });
  await audit(db, req, 'maintenance.completed', 'maintenance', maintenanceId);
  res.json({ item: result });
}));

maintenanceRouter.post('/:maintenanceId/pay', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const maintenanceId = id(req.params.maintenanceId);
  const result = await db.transaction(async (tx) => {
    const maintenance = await tx.one('SELECT * FROM maintenance WHERE id = $1 FOR UPDATE', [maintenanceId]);
    if (!maintenance) throw new HttpError(404, 'رکورد تعمیر پیدا نشد.');
    const paid = await tx.one(`SELECT id FROM transactions WHERE maintenance_id = $1 AND category = 'maintenance' AND voided_at IS NULL`, [maintenanceId]);
    if (paid) throw new HttpError(409, 'هزینه این تعمیر قبلاً پرداخت شده است.');
    if (Number(maintenance.cost) <= 0) throw new HttpError(400, 'برای این تعمیر هزینه‌ای ثبت نشده است.');
    const box = req.body.cashboxId
      ? await tx.one('SELECT * FROM cashboxes WHERE id = $1 AND active = TRUE AND closed_at IS NULL', [id(req.body.cashboxId)])
      : await tx.one('SELECT * FROM cashboxes WHERE active = TRUE AND closed_at IS NULL ORDER BY id LIMIT 1');
    if (!box) throw new HttpError(400, 'صندوق باز برای پرداخت تعمیر پیدا نشد.');
    const transaction = await tx.one(
      `INSERT INTO transactions (cashbox_id, type, category, amount, method, description, equipment_id, maintenance_id, occurred_at, created_by)
       VALUES ($1, 'expense', 'maintenance', $2, $3, $4, $5, $6, now(), $7) RETURNING *`,
      [box.id, maintenance.cost, ['cash', 'card', 'transfer', 'other'].includes(req.body.method) ? req.body.method : 'cash',
        `هزینه تعمیر ${maintenance.issue}`, maintenance.equipment_id, maintenanceId, req.user.id],
    );
    return transaction;
  });
  await audit(db, req, 'maintenance.paid', 'maintenance', maintenanceId, { transactionId: result.id });
  res.status(201).json({ item: normalizeRows([result])[0] });
}));
