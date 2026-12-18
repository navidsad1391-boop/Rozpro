import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, dateValue, HttpError, id, integer, money, normalizeRows, optionalText, pageParams, randomCode, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

const statuses = ['registered', 'pending', 'in_progress', 'ready', 'completed', 'cancelled'];
const paymentMethods = ['cash', 'card', 'transfer', 'other'];

async function getCashbox(tx, cashboxId) {
  const box = cashboxId
    ? await tx.one('SELECT * FROM cashboxes WHERE id = $1 AND active = TRUE AND closed_at IS NULL', [id(cashboxId, 'صندوق')])
    : await tx.one('SELECT * FROM cashboxes WHERE active = TRUE AND closed_at IS NULL ORDER BY id LIMIT 1');
  if (!box) throw new HttpError(400, 'صندوق فعال و باز برای ثبت بیعانه پیدا نشد.');
  return box;
}

async function insertItems(tx, orderId, items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    throw new HttpError(400, 'حداقل یک خدمت و حداکثر ۱۰۰ قلم برای سفارش لازم است.');
  }
  const normalized = [];
  for (const item of items) {
    const serviceId = id(item.serviceId, 'خدمت');
    const quantity = integer(item.quantity, 'تعداد', { min: 1, max: 100000 });
    const service = await tx.one('SELECT * FROM services WHERE id = $1 AND active = TRUE', [serviceId]);
    if (!service) throw new HttpError(400, `خدمت ${serviceId} فعال نیست یا وجود ندارد.`);
    const unitPrice = Number(service.price);
    const unitCost = Number(service.cost);
    normalized.push({
      serviceId, quantity, unitPrice, unitCost,
      lineTotal: Math.round(unitPrice * quantity * 100) / 100,
    });
  }
  const subtotal = Math.round(normalized.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
  return { normalized, subtotal };
}

ordersRouter.get('/', asyncHandler(async (req, res) => {
  const db = getDb();
  const { page, limit, offset } = pageParams(req.query);
  const clauses = [];
  const params = [];
  if (req.query.status) {
    if (!statuses.includes(req.query.status)) throw new HttpError(400, 'وضعیت سفارش معتبر نیست.');
    params.push(req.query.status);
    clauses.push(`o.status = $${params.length}`);
  }
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    clauses.push(`(o.order_number ILIKE $${params.length} OR c.full_name ILIKE $${params.length} OR o.notes ILIKE $${params.length})`);
  }
  if (req.query.overdue === 'true') clauses.push(`o.due_date < now() AND o.status NOT IN ('completed', 'cancelled')`);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const count = await db.one(`SELECT COUNT(*)::int AS count FROM orders o LEFT JOIN customers c ON c.id = o.customer_id ${where}`, params);
  const rows = await db.query(
    `SELECT o.*, c.full_name AS customer_name, e.full_name AS employee_name,
       (o.total - o.deposit)::float8 AS remaining
     FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN employees e ON e.id = o.employee_id ${where}
     ORDER BY o.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  res.json({ items: normalizeRows(rows), total: count.count, page, limit });
}));

ordersRouter.get('/:orderId', asyncHandler(async (req, res) => {
  const db = getDb();
  const orderId = id(req.params.orderId, 'سفارش');
  const order = await db.one(
    `SELECT o.*, c.full_name AS customer_name, e.full_name AS employee_name,
       (o.total - o.deposit)::float8 AS remaining
     FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN employees e ON e.id = o.employee_id WHERE o.id = $1`,
    [orderId],
  );
  if (!order) throw new HttpError(404, 'سفارش پیدا نشد.');
  const [items, history, transactions] = await Promise.all([
    db.query(`SELECT oi.*, s.name AS service_name FROM order_items oi JOIN services s ON s.id = oi.service_id WHERE oi.order_id = $1 ORDER BY oi.id`, [orderId]),
    db.query('SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY created_at, id', [orderId]),
    db.query('SELECT * FROM transactions WHERE order_id = $1 ORDER BY created_at, id', [orderId]),
  ]);
  res.json({ item: normalizeRows([order])[0], items: normalizeRows(items), history, transactions: normalizeRows(transactions) });
}));

ordersRouter.post('/', requireRoles('admin', 'manager', 'staff'), asyncHandler(async (req, res) => {
  const db = getDb();
  const customerId = req.body.customerId ? id(req.body.customerId, 'مشتری') : null;
  const employeeId = req.body.employeeId ? id(req.body.employeeId, 'کارمند') : null;
  const discount = money(req.body.discount || 0, 'تخفیف');
  const deposit = money(req.body.deposit || 0, 'بیعانه');
  const dueDate = dateValue(req.body.dueDate, 'تاریخ تحویل');
  const paymentMethod = paymentMethods.includes(req.body.paymentMethod) ? req.body.paymentMethod : 'cash';

  const order = await db.transaction(async (tx) => {
    if (customerId && !(await tx.one('SELECT id FROM customers WHERE id = $1 AND archived = FALSE', [customerId]))) {
      throw new HttpError(400, 'مشتری انتخاب‌شده معتبر نیست.');
    }
    if (employeeId && !(await tx.one('SELECT id FROM employees WHERE id = $1 AND active = TRUE', [employeeId]))) {
      throw new HttpError(400, 'کارمند انتخاب‌شده معتبر نیست.');
    }
    const { normalized, subtotal } = await insertItems(tx, null, req.body.items);
    if (discount > subtotal) throw new HttpError(400, 'تخفیف نمی‌تواند از جمع اقلام بزرگ‌تر باشد.');
    const total = Math.round((subtotal - discount) * 100) / 100;
    if (deposit > total) throw new HttpError(400, 'بیعانه نمی‌تواند از مبلغ قابل پرداخت بزرگ‌تر باشد.');
    const row = await tx.one(
      `INSERT INTO orders (order_number, customer_id, employee_id, subtotal, discount, total, deposit, due_date, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [randomCode('RN', 10), customerId, employeeId, subtotal, discount, total, deposit, dueDate,
        optionalText(req.body.notes, 'توضیحات'), req.user.id],
    );
    for (const item of normalized) {
      await tx.query(
        `INSERT INTO order_items (order_id, service_id, quantity, unit_price, unit_cost, line_total)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [row.id, item.serviceId, item.quantity, item.unitPrice, item.unitCost, item.lineTotal],
      );
    }
    await tx.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, actor_user_id) VALUES ($1, NULL, 'registered', $2)`,
      [row.id, req.user.id],
    );
    if (deposit > 0) {
      const box = await getCashbox(tx, req.body.cashboxId);
      await tx.query(
        `INSERT INTO transactions (cashbox_id, type, category, amount, method, description, order_id, customer_id, occurred_at, created_by)
         VALUES ($1, 'income', 'order_deposit', $2, $3, $4, $5, $6, now(), $7)`,
        [box.id, deposit, paymentMethod, `بیعانه سفارش ${row.order_number}`, row.id, customerId, req.user.id],
      );
    }
    return row;
  });
  await audit(db, req, 'order.created', 'order', order.id, { orderNumber: order.order_number, total: Number(order.total) });
  res.status(201).json({ item: normalizeRows([order])[0] });
}));

ordersRouter.put('/:orderId', requireRoles('admin', 'manager', 'staff'), asyncHandler(async (req, res) => {
  const db = getDb();
  const orderId = id(req.params.orderId);
  const current = await db.one('SELECT * FROM orders WHERE id = $1', [orderId]);
  if (!current) throw new HttpError(404, 'سفارش پیدا نشد.');
  if (['completed', 'cancelled'].includes(current.status)) throw new HttpError(409, 'سفارش تکمیل یا لغو شده قابل ویرایش نیست.');
  const customerId = req.body.customerId === undefined ? current.customer_id : (req.body.customerId ? id(req.body.customerId) : null);
  const employeeId = req.body.employeeId === undefined ? current.employee_id : (req.body.employeeId ? id(req.body.employeeId) : null);
  let subtotal = Number(current.subtotal);
  let discount = req.body.discount === undefined ? Number(current.discount) : money(req.body.discount, 'تخفیف');
  const result = await db.transaction(async (tx) => {
    if (customerId && !(await tx.one('SELECT id FROM customers WHERE id = $1 AND archived = FALSE', [customerId]))) {
      throw new HttpError(400, 'مشتری انتخاب‌شده معتبر نیست.');
    }
    if (employeeId && !(await tx.one('SELECT id FROM employees WHERE id = $1 AND active = TRUE', [employeeId]))) {
      throw new HttpError(400, 'کارمند انتخاب‌شده معتبر نیست.');
    }
    if (req.body.items) {
      if (Number(current.deposit) > 0) throw new HttpError(409, 'پس از ثبت بیعانه، اقلام سفارش قابل تغییر نیستند.');
      const items = await insertItems(tx, orderId, req.body.items);
      subtotal = items.subtotal;
      await tx.query('DELETE FROM order_items WHERE order_id = $1', [orderId]);
      for (const item of items.normalized) {
        await tx.query(
          `INSERT INTO order_items (order_id, service_id, quantity, unit_price, unit_cost, line_total)
           VALUES ($1, $2, $3, $4, $5, $6)`, [orderId, item.serviceId, item.quantity, item.unitPrice, item.unitCost, item.lineTotal],
        );
      }
    }
    if (discount > subtotal) throw new HttpError(400, 'تخفیف از جمع اقلام بزرگ‌تر است.');
    const total = Math.round((subtotal - discount) * 100) / 100;
    if (total < Number(current.deposit)) throw new HttpError(400, 'مبلغ سفارش از بیعانه ثبت‌شده کمتر نمی‌شود.');
    return tx.one(
      `UPDATE orders SET customer_id = $2, employee_id = $3, due_date = $4, notes = $5,
         subtotal = $6, discount = $7, total = $8, updated_at = now() WHERE id = $1 RETURNING *`,
      [orderId, customerId, employeeId, dateValue(req.body.dueDate === undefined ? current.due_date : req.body.dueDate),
        req.body.notes === undefined ? current.notes : optionalText(req.body.notes, 'توضیحات'), subtotal, discount, total],
    );
  });
  await audit(db, req, 'order.updated', 'order', orderId);
  res.json({ item: normalizeRows([result])[0] });
}));

ordersRouter.post('/:orderId/payments', requireRoles('admin', 'manager', 'staff'), asyncHandler(async (req, res) => {
  const db = getDb();
  const orderId = id(req.params.orderId);
  const amount = money(req.body.amount, 'مبلغ دریافت', { min: 0.01 });
  const paymentMethod = paymentMethods.includes(req.body.method) ? req.body.method : 'cash';
  const result = await db.transaction(async (tx) => {
    const order = await tx.one('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    if (!order) throw new HttpError(404, 'سفارش پیدا نشد.');
    if (order.status === 'cancelled') throw new HttpError(409, 'سفارش لغو شده قابل دریافت نیست.');
    const remaining = Math.round((Number(order.total) - Number(order.deposit)) * 100) / 100;
    if (remaining <= 0) throw new HttpError(409, 'ماندهٔ سفارش قبلاً تسویه شده است.');
    if (amount > remaining) throw new HttpError(400, `مبلغ دریافت نمی‌تواند بیش از مانده (${remaining}) باشد.`);
    const box = await getCashbox(tx, req.body.cashboxId);
    const transaction = await tx.one(
      `INSERT INTO transactions (cashbox_id, type, category, amount, method, description, order_id, customer_id, occurred_at, created_by)
       VALUES ($1, 'income', 'order_balance', $2, $3, $4, $5, $6, now(), $7) RETURNING *`,
      [box.id, amount, paymentMethod, `دریافت مانده سفارش ${order.order_number}`, orderId, order.customer_id, req.user.id],
    );
    const updated = await tx.one('UPDATE orders SET deposit = deposit + $2, updated_at = now() WHERE id = $1 RETURNING *', [orderId, amount]);
    return { item: updated, transaction };
  });
  await audit(db, req, 'order.payment_recorded', 'order', orderId, { amount });
  res.status(201).json({ item: normalizeRows([result.item])[0], transaction: normalizeRows([result.transaction])[0] });
}));

ordersRouter.patch('/:orderId/status', requireRoles('admin', 'manager', 'staff'), asyncHandler(async (req, res) => {
  const db = getDb();
  const orderId = id(req.params.orderId);
  const nextStatus = required(req.body.status, 'وضعیت', 30);
  if (!statuses.includes(nextStatus)) throw new HttpError(400, 'وضعیت سفارش معتبر نیست.');
  const result = await db.transaction(async (tx) => {
    const current = await tx.one('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    if (!current) throw new HttpError(404, 'سفارش پیدا نشد.');
    if (current.status === nextStatus) return current;
    if (['completed', 'cancelled'].includes(current.status)) throw new HttpError(409, 'وضعیت سفارش نهایی قابل تغییر نیست.');
    if (nextStatus === 'cancelled' && Number(current.deposit) > 0) {
      const existingRefund = await tx.one(`SELECT id FROM transactions WHERE order_id = $1 AND category = 'order_refund' AND voided_at IS NULL`, [orderId]);
      if (!existingRefund) {
        const receipts = await tx.query(
          `SELECT cashbox_id, method, SUM(amount)::float8 AS amount FROM transactions
           WHERE order_id = $1 AND type = 'income' AND voided_at IS NULL
           GROUP BY cashbox_id, method`,
          [orderId],
        );
        if (receipts.length === 0) throw new HttpError(409, 'تراکنش دریافت سفارش برای بازپرداخت پیدا نشد.');
        for (const receipt of receipts) {
          const box = await tx.one('SELECT id FROM cashboxes WHERE id = $1 AND closed_at IS NULL', [receipt.cashbox_id]);
          if (!box) throw new HttpError(400, 'صندوق مربوط به دریافت سفارش بسته است؛ بازپرداخت انجام نشد.');
          await tx.query(
            `INSERT INTO transactions (cashbox_id, type, category, amount, method, description, order_id, customer_id, occurred_at, created_by)
             VALUES ($1, 'expense', 'order_refund', $2, $3, $4, $5, $6, now(), $7)`,
            [box.id, receipt.amount, receipt.method, `بازپرداخت دریافتی سفارش ${current.order_number}`, orderId, current.customer_id, req.user.id],
          );
        }
      }
    }
    const row = await tx.one(
      `UPDATE orders SET status = $2, updated_at = now(),
         completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END,
         cancelled_at = CASE WHEN $2 = 'cancelled' THEN now() ELSE cancelled_at END
       WHERE id = $1 RETURNING *`, [orderId, nextStatus],
    );
    await tx.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, actor_user_id, note) VALUES ($1, $2, $3, $4, $5)`,
      [orderId, current.status, nextStatus, req.user.id, optionalText(req.body.note, 'یادداشت وضعیت')],
    );
    return row;
  });
  await audit(db, req, 'order.status_changed', 'order', orderId, { from: result.status, to: req.body.status });
  res.json({ item: normalizeRows([result])[0] });
}));
