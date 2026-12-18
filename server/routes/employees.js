import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, bool, dateValue, HttpError, id, money, normalizeRows, optionalText, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const employeesRouter = Router();
export const attendanceRouter = Router();
export const payrollRouter = Router();

async function validateEmployeeUser(db, userId) {
  if (!userId) return;
  if (!(await db.one('SELECT id FROM users WHERE id = $1 AND active = TRUE', [userId]))) {
    throw new HttpError(400, 'کاربر مرتبط با کارمند معتبر نیست.');
  }
}

employeesRouter.use(requireAuth);
attendanceRouter.use(requireAuth);
payrollRouter.use(requireAuth);

employeesRouter.get('/', asyncHandler(async (_req, res) => {
  const rows = await getDb().query(
    `SELECT e.*, u.username FROM employees e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.active DESC, e.id`,
  );
  res.json({ items: normalizeRows(rows) });
}));

employeesRouter.post('/', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  await validateEmployeeUser(db, req.body.userId ? id(req.body.userId) : null);
  const employee = await db.one(
    `INSERT INTO employees (user_id, full_name, phone, role, base_salary, active)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [req.body.userId || null, required(req.body.fullName, 'نام کارمند', 160), optionalText(req.body.phone, 'شماره تماس', 30),
      required(req.body.role || 'staff', 'نقش', 40), money(req.body.baseSalary || 0, 'حقوق پایه'), req.body.active === undefined ? true : bool(req.body.active)],
  );
  await audit(db, req, 'employee.created', 'employee', employee.id);
  res.status(201).json({ item: normalizeRows([employee])[0] });
}));

employeesRouter.put('/:employeeId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const employeeId = id(req.params.employeeId);
  const current = await db.one('SELECT * FROM employees WHERE id = $1', [employeeId]);
  if (!current) throw new HttpError(404, 'کارمند پیدا نشد.');
  const userId = req.body.userId === undefined ? current.user_id : (req.body.userId ? id(req.body.userId) : null);
  await validateEmployeeUser(db, userId);
  const employee = await db.one(
    `UPDATE employees SET user_id = $2, full_name = $3, phone = $4, role = $5, base_salary = $6, active = $7
     WHERE id = $1 RETURNING *`,
    [employeeId, userId,
      required(req.body.fullName ?? current.full_name, 'نام کارمند', 160),
      req.body.phone === undefined ? current.phone : optionalText(req.body.phone, 'شماره تماس', 30),
      required(req.body.role ?? current.role, 'نقش', 40), money(req.body.baseSalary ?? current.base_salary, 'حقوق پایه'),
      req.body.active === undefined ? current.active : bool(req.body.active)],
  );
  await audit(db, req, 'employee.updated', 'employee', employeeId);
  res.json({ item: normalizeRows([employee])[0] });
}));

employeesRouter.get('/:employeeId/attendance', asyncHandler(async (req, res) => {
  const employeeId = id(req.params.employeeId);
  const employee = await getDb().one('SELECT * FROM employees WHERE id = $1', [employeeId]);
  if (!employee) throw new HttpError(404, 'کارمند پیدا نشد.');
  if (!['admin', 'manager'].includes(req.user.role) && Number(employee.user_id) !== Number(req.user.id)) {
    throw new HttpError(403, 'شما فقط می‌توانید سوابق حضور حساب خود را ببینید.');
  }
  const rows = await getDb().query('SELECT * FROM attendance WHERE employee_id = $1 ORDER BY check_in DESC LIMIT 200', [employeeId]);
  res.json({ items: rows });
}));

employeesRouter.post('/:employeeId/attendance', asyncHandler(async (req, res) => {
  const db = getDb();
  const employeeId = id(req.params.employeeId);
  const employee = await db.one('SELECT * FROM employees WHERE id = $1 AND active = TRUE', [employeeId]);
  if (!employee) throw new HttpError(404, 'کارمند فعال پیدا نشد.');
  if (!['admin', 'manager'].includes(req.user.role) && Number(employee.user_id) !== Number(req.user.id)) {
    throw new HttpError(403, 'شما فقط می‌توانید حضور حساب کاربری خود را ثبت کنید.');
  }
  const open = await db.one('SELECT id FROM attendance WHERE employee_id = $1 AND check_out IS NULL', [employeeId]);
  if (open) throw new HttpError(409, 'برای این کارمند ورود باز وجود دارد.');
  const status = ['present', 'late', 'leave', 'absent'].includes(req.body.status) ? req.body.status : 'present';
  const row = await db.one(
    'INSERT INTO attendance (employee_id, check_in, status, note) VALUES ($1, COALESCE($2::timestamptz, now()), $3, $4) RETURNING *',
    [employeeId, dateValue(req.body.checkIn, 'تاریخ ورود'), status, optionalText(req.body.note, 'یادداشت')],
  );
  await audit(db, req, 'attendance.checked_in', 'attendance', row.id, { employeeId });
  res.status(201).json({ item: row });
}));

attendanceRouter.post('/:attendanceId/checkout', asyncHandler(async (req, res) => {
  const db = getDb();
  const attendanceId = id(req.params.attendanceId);
  const current = await db.one('SELECT * FROM attendance WHERE id = $1', [attendanceId]);
  if (!current) throw new HttpError(404, 'رکورد حضور پیدا نشد.');
  const employee = await db.one('SELECT * FROM employees WHERE id = $1', [current.employee_id]);
  if (!['admin', 'manager'].includes(req.user.role) && Number(employee.user_id) !== Number(req.user.id)) {
    throw new HttpError(403, 'شما اجازه خروج برای این رکورد را ندارید.');
  }
  if (current.check_out) throw new HttpError(409, 'خروج قبلاً ثبت شده است.');
  const checkOut = dateValue(req.body.checkOut, 'تاریخ خروج') || new Date();
  if (checkOut <= new Date(current.check_in)) throw new HttpError(400, 'تاریخ خروج باید بعد از ورود باشد.');
  const row = await db.one('UPDATE attendance SET check_out = $2 WHERE id = $1 RETURNING *', [attendanceId, checkOut]);
  await audit(db, req, 'attendance.checked_out', 'attendance', attendanceId);
  res.json({ item: row });
}));

payrollRouter.get('/', requireRoles('admin', 'manager'), asyncHandler(async (_req, res) => {
  const rows = await getDb().query(
    `SELECT p.*, e.full_name AS employee_name FROM payroll p JOIN employees e ON e.id = p.employee_id
     ORDER BY p.created_at DESC LIMIT 200`,
  );
  res.json({ items: normalizeRows(rows) });
}));

employeesRouter.post('/:employeeId/payroll/calculate', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const employeeId = id(req.params.employeeId);
  const employee = await db.one('SELECT * FROM employees WHERE id = $1', [employeeId]);
  if (!employee) throw new HttpError(404, 'کارمند پیدا نشد.');
  const from = dateValue(req.body.periodStart, 'شروع دوره');
  const to = dateValue(req.body.periodEnd, 'پایان دوره');
  if (!from || !to || to <= from) throw new HttpError(400, 'دوره حقوق معتبر نیست.');
  const existing = await db.one(
    'SELECT id, paid_at FROM payroll WHERE employee_id = $1 AND period_start = $2 AND period_end = $3',
    [employeeId, from.toISOString().slice(0, 10), to.toISOString().slice(0, 10)],
  );
  if (existing) throw new HttpError(409, existing.paid_at ? 'این دوره قبلاً پرداخت شده است.' : 'محاسبه این دوره قبلاً انجام شده است.');
  const attendance = await db.query(
    `SELECT * FROM attendance WHERE employee_id = $1 AND status IN ('present', 'late') AND check_in < $3 AND (check_out IS NULL OR check_out >= $2)`,
    [employeeId, from, new Date(to.getTime() + 86400000)],
  );
  const now = new Date();
  const workedHours = attendance.reduce((sum, row) => {
    const start = new Date(row.check_in);
    const end = row.check_out ? new Date(row.check_out) : (now < to ? now : to);
    return sum + Math.max(0, (end.getTime() - start.getTime()) / 3600000);
  }, 0);
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000));
  const standardHours = days * 8;
  const overtimeHours = Math.max(0, workedHours - standardHours);
  const baseSalary = Number(employee.base_salary);
  const overtimePay = overtimeHours * (baseSalary / 240) * 1.5;
  const gross = baseSalary + overtimePay;
  const deductions = money(req.body.deductions || 0, 'کسورات');
  const advances = money(req.body.advances || 0, 'مساعده');
  const net = Math.round((gross - deductions - advances) * 100) / 100;
  if (net < 0) throw new HttpError(400, 'خالص حقوق نمی‌تواند منفی باشد.');
  const payroll = await db.one(
    `INSERT INTO payroll (employee_id, period_start, period_end, base_salary, worked_hours, overtime_hours,
       deductions, advances, gross, net, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [employeeId, from.toISOString().slice(0, 10), to.toISOString().slice(0, 10), baseSalary,
      Math.round(workedHours * 100) / 100, Math.round(overtimeHours * 100) / 100, deductions, advances,
      Math.round(gross * 100) / 100, net, req.user.id],
  );
  await audit(db, req, 'payroll.calculated', 'payroll', payroll.id, { employeeId, net });
  res.status(201).json({ item: normalizeRows([payroll])[0] });
}));

payrollRouter.post('/:payrollId/pay', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const payrollId = id(req.params.payrollId);
  const result = await db.transaction(async (tx) => {
    const payroll = await tx.one('SELECT * FROM payroll WHERE id = $1 FOR UPDATE', [payrollId]);
    if (!payroll) throw new HttpError(404, 'پرونده حقوق پیدا نشد.');
    if (payroll.paid_at) throw new HttpError(409, 'این حقوق قبلاً پرداخت شده است.');
    if (Number(payroll.net) <= 0) throw new HttpError(400, 'مبلغ خالص حقوق باید بیشتر از صفر باشد.');
    const box = req.body.cashboxId
      ? await tx.one('SELECT * FROM cashboxes WHERE id = $1 AND active = TRUE AND closed_at IS NULL', [id(req.body.cashboxId)])
      : await tx.one('SELECT * FROM cashboxes WHERE active = TRUE AND closed_at IS NULL ORDER BY id LIMIT 1');
    if (!box) throw new HttpError(400, 'صندوق باز برای پرداخت حقوق پیدا نشد.');
    const method = ['cash', 'card', 'transfer', 'other'].includes(req.body.method) ? req.body.method : 'cash';
    const transaction = await tx.one(
      `INSERT INTO transactions (cashbox_id, type, category, amount, method, description, employee_id, payroll_id, occurred_at, created_by)
       VALUES ($1, 'expense', 'payroll', $2, $3, $4, $5, $6, now(), $7) RETURNING *`,
      [box.id, payroll.net, method, `پرداخت حقوق ${payroll.period_start} تا ${payroll.period_end}`, payroll.employee_id, payrollId, req.user.id],
    );
    const updated = await tx.one('UPDATE payroll SET paid_at = now(), transaction_id = $2 WHERE id = $1 RETURNING *', [payrollId, transaction.id]);
    return { payroll: updated, transaction };
  });
  await audit(db, req, 'payroll.paid', 'payroll', payrollId, { transactionId: result.transaction.id });
  res.json({ item: normalizeRows([result.payroll])[0], transaction: normalizeRows([result.transaction])[0] });
}));
