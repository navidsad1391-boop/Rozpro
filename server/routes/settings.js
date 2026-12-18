import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, HttpError, money, normalizeRows, optionalText, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

settingsRouter.get('/settings', asyncHandler(async (_req, res) => {
  const row = await getDb().one('SELECT * FROM business_settings WHERE id = TRUE');
  res.json({ item: row });
}));

settingsRouter.put('/settings', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const current = await db.one('SELECT * FROM business_settings WHERE id = TRUE');
  const row = await db.one(
    `UPDATE business_settings SET business_name = $2, logo_url = $3, phone = $4, address = $5,
       currency = $6, tax_rate = $7, updated_at = now() WHERE id = TRUE RETURNING *`,
    [required(req.body.businessName ?? current.business_name, 'نام کسب‌وکار', 160),
      req.body.logoUrl === undefined ? current.logo_url : optionalText(req.body.logoUrl, 'آدرس لوگو', 500),
      req.body.phone === undefined ? current.phone : optionalText(req.body.phone, 'تلفن', 30),
      req.body.address === undefined ? current.address : optionalText(req.body.address, 'نشانی', 500),
      ['IRR', 'IRT', 'USD', 'EUR'].includes(req.body.currency) ? req.body.currency : current.currency,
      money(req.body.taxRate ?? current.tax_rate, 'نرخ مالیات', { min: 0, max: 100 })],
  );
  await audit(db, req, 'settings.updated', 'settings', 'business');
  res.json({ item: row });
}));

settingsRouter.get('/audit', requireRoles('admin', 'manager'), asyncHandler(async (_req, res) => {
  const rows = await getDb().query(
    `SELECT a.*, u.display_name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
     ORDER BY a.created_at DESC LIMIT 300`,
  );
  res.json({ items: normalizeRows(rows) });
}));

settingsRouter.get('/login-history', requireRoles('admin', 'manager'), asyncHandler(async (_req, res) => {
  const rows = await getDb().query(
    `SELECT h.*, u.display_name AS username FROM login_history h LEFT JOIN users u ON u.id = h.user_id
     ORDER BY h.created_at DESC LIMIT 200`,
  );
  res.json({ items: rows });
}));
