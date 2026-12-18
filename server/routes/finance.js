import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, dateValue, HttpError, id, money, normalizeRows, optionalText, pageParams, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const financeRouter = Router();
financeRouter.use(requireAuth);

const methods = ['cash', 'card', 'transfer', 'other'];

async function cashboxById(db, cashboxId, { openOnly = true } = {}) {
  const box = await db.one(
    `SELECT * FROM cashboxes WHERE id = $1 ${openOnly ? 'AND active = TRUE AND closed_at IS NULL' : ''}`,
    [cashboxId],
  );
  if (!box) throw new HttpError(400, openOnly ? 'صندوق فعال و باز نیست.' : 'صندوق پیدا نشد.');
  return box;
}

async function validateReferences(db, body) {
  if (body.orderId) {
    const row = await db.one('SELECT id FROM orders WHERE id = $1', [id(body.orderId, 'سفارش')]);
    if (!row) throw new HttpError(400, 'سفارش مرتبط پیدا نشد.');
  }
  if (body.customerId) {
    const row = await db.one('SELECT id FROM customers WHERE id = $1', [id(body.customerId, 'مشتری')]);
    if (!row) throw new HttpError(400, 'مشتری مرتبط پیدا نشد.');
  }
  if (body.employeeId) {
    const row = await db.one('SELECT id FROM employees WHERE id = $1', [id(body.employeeId, 'کارمند')]);
    if (!row) throw new HttpError(400, 'کارمند مرتبط پیدا نشد.');
  }
  if (body.equipmentId) {
    const row = await db.one('SELECT id FROM equipment WHERE id = $1', [id(body.equipmentId, 'تجهیزات')]);
    if (!row) throw new HttpError(400, 'تجهیزات مرتبط پیدا نشد.');
  }
  if (body.payrollId) {
    const row = await db.one('SELECT id FROM payroll WHERE id = $1', [id(body.payrollId, 'حقوق')]);
    if (!row) throw new HttpError(400, 'پرونده حقوق مرتبط پیدا نشد.');
  }
}

export async function financeReport(db, from, to) {
  const [orders, items, transactions] = await Promise.all([
    db.query(
      `SELECT id, status, subtotal, discount, total, deposit, created_at, completed_at
       FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'cancelled'`, [from, to],
    ),
    db.query(
      `SELECT oi.order_id, oi.quantity, oi.unit_cost, o.status, o.created_at
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status = 'completed'`, [from, to],
    ),
    db.query(
      `SELECT id, type, amount, category, occurred_at FROM transactions
       WHERE occurred_at >= $1 AND occurred_at < $2 AND voided_at IS NULL`, [from, to],
    ),
  ]);
  const sum = (rows, selector) => rows.reduce((total, row) => total + Number(selector(row) || 0), 0);
  const sales = sum(orders, (row) => row.total);
  const completedSales = sum(orders.filter((row) => row.status === 'completed'), (row) => row.total);
  const serviceCosts = sum(items, (row) => Number(row.quantity) * Number(row.unit_cost));
  const income = sum(transactions.filter((row) => row.type === 'income'), (row) => row.amount);
  const expenses = sum(transactions.filter((row) => row.type === 'expense'), (row) => row.amount);
  return {
    from, to,
    sales: Math.round(sales * 100) / 100,
    completedSales: Math.round(completedSales * 100) / 100,
    serviceCosts: Math.round(serviceCosts * 100) / 100,
    income: Math.round(income * 100) / 100,
    expenses: Math.round(expenses * 100) / 100,
    profit: Math.round((completedSales - serviceCosts - expenses) * 100) / 100,
    orderCount: orders.length,
    transactionCount: transactions.length,
  };
}

financeRouter.get('/cashboxes', asyncHandler(async (_req, res) => {
  const rows = await getDb().query(
    `SELECT cb.*,
       (cb.opening_balance + COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END), 0))::float8 AS balance
     FROM cashboxes cb LEFT JOIN transactions t ON t.cashbox_id = cb.id AND t.voided_at IS NULL
     GROUP BY cb.id ORDER BY cb.id`,
  );
  res.json({ items: normalizeRows(rows) });
}));

financeRouter.post('/cashboxes', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const box = await db.one(
    'INSERT INTO cashboxes (name, opening_balance) VALUES ($1, $2) RETURNING *',
    [required(req.body.name, 'نام صندوق', 120), money(req.body.openingBalance || 0, 'موجودی اولیه')],
  );
  await audit(db, req, 'cashbox.created', 'cashbox', box.id);
  res.status(201).json({ item: normalizeRows([box])[0] });
}));

financeRouter.post('/cashboxes/:cashboxId/close', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const cashboxId = id(req.params.cashboxId);
  const box = await db.transaction(async (tx) => {
    const current = await tx.one('SELECT * FROM cashboxes WHERE id = $1 FOR UPDATE', [cashboxId]);
    if (!current || current.closed_at) throw new HttpError(409, 'صندوق پیدا نشد یا قبلاً بسته شده است.');
    const expected = await tx.one(
      `SELECT (cb.opening_balance + COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END), 0))::float8 AS balance
       FROM cashboxes cb LEFT JOIN transactions t ON t.cashbox_id = cb.id AND t.voided_at IS NULL
       WHERE cb.id = $1 GROUP BY cb.id`, [cashboxId],
    );
    const counted = money(req.body.countedBalance, 'موجودی شمارش‌شده');
    const difference = Math.round((counted - Number(expected.balance)) * 100) / 100;
    return tx.one(
      `UPDATE cashboxes SET closed_at = now(), closing_balance = $2, closing_difference = $3, closed_by = $4
       WHERE id = $1 RETURNING *`, [cashboxId, counted, difference, req.user.id],
    );
  });
  await audit(db, req, 'cashbox.closed', 'cashbox', cashboxId, { closingDifference: box.closing_difference });
  res.json({ item: normalizeRows([box])[0] });
}));

financeRouter.post('/cashboxes/:cashboxId/reopen', requireRoles('admin'), asyncHandler(async (req, res) => {
  const db = getDb();
  const cashboxId = id(req.params.cashboxId);
  const box = await db.one('UPDATE cashboxes SET closed_at = NULL, closing_balance = NULL, closing_difference = NULL, closed_by = NULL WHERE id = $1 AND closed_at IS NOT NULL RETURNING *', [cashboxId]);
  if (!box) throw new HttpError(409, 'صندوق پیدا نشد یا باز است.');
  await audit(db, req, 'cashbox.reopened', 'cashbox', cashboxId);
  res.json({ item: normalizeRows([box])[0] });
}));

financeRouter.get('/transactions', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const { page, limit, offset } = pageParams(req.query);
  const clauses = [];
  const params = [];
  if (req.query.type && ['income', 'expense'].includes(req.query.type)) {
    params.push(req.query.type);
    clauses.push(`t.type = $${params.length}`);
  }
  if (req.query.cashboxId) {
    params.push(id(req.query.cashboxId, 'صندوق'));
    clauses.push(`t.cashbox_id = $${params.length}`);
  }
  if (req.query.from) {
    params.push(dateValue(req.query.from, 'تاریخ شروع'));
    clauses.push(`t.occurred_at >= $${params.length}`);
  }
  if (req.query.to) {
    params.push(dateValue(req.query.to, 'تاریخ پایان'));
    clauses.push(`t.occurred_at < $${params.length}`);
  }
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    clauses.push(`(t.description ILIKE $${params.length} OR t.category ILIKE $${params.length})`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const count = await db.one(`SELECT COUNT(*)::int AS count FROM transactions t ${where}`, params);
  const rows = await db.query(
    `SELECT t.*, cb.name AS cashbox_name, o.order_number, c.full_name AS customer_name, e.full_name AS employee_name
     FROM transactions t JOIN cashboxes cb ON cb.id = t.cashbox_id
     LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN customers c ON c.id = t.customer_id
     LEFT JOIN employees e ON e.id = t.employee_id ${where}
     ORDER BY t.occurred_at DESC, t.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  res.json({ items: normalizeRows(rows), total: count.count, page, limit });
}));

financeRouter.post('/transactions', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const type = required(req.body.type, 'نوع تراکنش', 20);
  if (!['income', 'expense'].includes(type)) throw new HttpError(400, 'نوع تراکنش معتبر نیست.');
  const method = methods.includes(req.body.method) ? req.body.method : 'cash';
  const amount = money(req.body.amount, 'مبلغ', { min: 0.01 });
  const cashboxId = id(req.body.cashboxId, 'صندوق');
  await validateReferences(db, req.body);
  const transaction = await db.transaction(async (tx) => {
    await cashboxById(tx, cashboxId);
    if (req.body.orderId && type === 'income') {
      const order = await tx.one('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id(req.body.orderId)]);
      if (!order) throw new HttpError(404, 'سفارش مرتبط پیدا نشد.');
      if (order.status === 'cancelled') throw new HttpError(409, 'سفارش لغو شده قابل دریافت نیست.');
      const remaining = Math.round((Number(order.total) - Number(order.deposit)) * 100) / 100;
      if (remaining <= 0) throw new HttpError(409, 'ماندهٔ این سفارش قبلاً تسویه شده است.');
      if (amount > remaining) throw new HttpError(400, `مبلغ دریافت نمی‌تواند بیش از مانده (${remaining}) باشد.`);
      await tx.query('UPDATE orders SET deposit = deposit + $2, updated_at = now() WHERE id = $1', [order.id, amount]);
    }
    const row = await tx.one(
      `INSERT INTO transactions (cashbox_id, type, category, amount, method, description, order_id, customer_id,
         employee_id, payroll_id, equipment_id, occurred_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12::timestamptz, now()), $13) RETURNING *`,
      [cashboxId, type, required(req.body.category, 'دسته تراکنش', 120), amount, method,
        optionalText(req.body.description, 'توضیحات'), req.body.orderId || null, req.body.customerId || null,
        req.body.employeeId || null, req.body.payrollId || null, req.body.equipmentId || null,
        dateValue(req.body.occurredAt, 'تاریخ تراکنش'), req.user.id],
    );
    return row;
  });
  await audit(db, req, 'transaction.created', 'transaction', transaction.id, { type, amount });
  res.status(201).json({ item: normalizeRows([transaction])[0] });
}));

financeRouter.post('/transactions/:transactionId/void', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const transactionId = id(req.params.transactionId);
  const reason = required(req.body.reason, 'دلیل ابطال', 500);
  const result = await db.transaction(async (tx) => {
    const current = await tx.one('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [transactionId]);
    if (!current) throw new HttpError(404, 'تراکنش پیدا نشد.');
    if (current.voided_at) throw new HttpError(409, 'این تراکنش قبلاً باطل شده است.');
    if (current.order_id) throw new HttpError(409, 'تراکنش‌های متصل به سفارش برای حفظ صحت صندوق قابل ابطال نیستند.');
    if (current.payroll_id) {
      await tx.query('UPDATE payroll SET paid_at = NULL, transaction_id = NULL WHERE id = $1', [current.payroll_id]);
    }
    return tx.one('UPDATE transactions SET voided_at = now(), void_reason = $2 WHERE id = $1 RETURNING *', [transactionId, reason]);
  });
  await audit(db, req, 'transaction.voided', 'transaction', transactionId, { reason });
  res.json({ item: normalizeRows([result])[0] });
}));

financeRouter.get('/reports/finance', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const now = new Date();
  let from;
  let to;
  if (req.query.from || req.query.to) {
    from = dateValue(req.query.from || new Date(now.getFullYear(), now.getMonth(), 1), 'تاریخ شروع');
    to = dateValue(req.query.to || new Date(now.getFullYear(), now.getMonth() + 1, 1), 'تاریخ پایان');
  } else if (req.query.period === 'day') {
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    to = new Date(from.getTime() + 86400000);
  } else if (req.query.period === 'year') {
    from = new Date(now.getFullYear(), 0, 1);
    to = new Date(now.getFullYear() + 1, 0, 1);
  } else {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
    to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  }
  if (to <= from) throw new HttpError(400, 'تاریخ پایان باید پس از تاریخ شروع باشد.');
  res.json({ report: await financeReport(getDb(), from, to) });
}));
