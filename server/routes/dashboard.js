import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, normalizeRows } from '../lib.js';
import { requireAuth } from '../auth.js';
import { financeReport } from './finance.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
const round = (value) => Math.round(value * 100) / 100;

async function salesSeries(db, from, to, group) {
  const rows = await db.query(
    `SELECT date_trunc($3, created_at) AS bucket, SUM(total)::float8 AS value, COUNT(*)::int AS count
     FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'cancelled'
     GROUP BY bucket ORDER BY bucket`, [from, to, group],
  );
  return rows.map((row) => ({ bucket: row.bucket, value: Number(row.value), count: row.count }));
}

dashboardRouter.get('/dashboard', asyncHandler(async (_req, res) => {
  const db = getDb();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today.getTime() + 86400000);
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const weekFrom = new Date(today.getTime() - 6 * 86400000);
  const monthFrom = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const [todayOrders, monthOrders, todayTransactions, openOrders, overdueOrders, customersToday,
    lowStock, cashRows, tasks, recentOrders, recentTransactions, recentNotes, notifications,
    dailySales, monthlySales, topServices, employeePerformance, todayReport] = await Promise.all([
    db.query(`SELECT * FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'cancelled'`, [today, tomorrow]),
    db.query(`SELECT * FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'cancelled'`, [month, nextMonth]),
    db.query(`SELECT * FROM transactions WHERE occurred_at >= $1 AND occurred_at < $2 AND voided_at IS NULL`, [today, tomorrow]),
    db.one(`SELECT COUNT(*)::int AS count FROM orders WHERE status NOT IN ('completed', 'cancelled')`),
    db.one(`SELECT COUNT(*)::int AS count FROM orders WHERE due_date < now() AND status NOT IN ('completed', 'cancelled')`),
    db.one(`SELECT COUNT(*)::int AS count FROM customers WHERE created_at >= $1 AND created_at < $2`, [today, tomorrow]),
    db.one(`SELECT COUNT(*)::int AS count FROM inventory_items WHERE active = TRUE AND quantity <= min_quantity`),
    db.query(`SELECT cb.id,
       (cb.opening_balance + COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END), 0))::float8 AS balance
     FROM cashboxes cb LEFT JOIN transactions t ON t.cashbox_id = cb.id AND t.voided_at IS NULL
     GROUP BY cb.id`),
    db.query(`SELECT * FROM tasks WHERE status <> 'done' ORDER BY due_date NULLS LAST, created_at DESC LIMIT 6`),
    db.query(`SELECT o.*, c.full_name AS customer_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id ORDER BY o.created_at DESC LIMIT 6`),
    db.query(`SELECT t.*, cb.name AS cashbox_name FROM transactions t JOIN cashboxes cb ON cb.id = t.cashbox_id ORDER BY t.created_at DESC LIMIT 6`),
    db.query('SELECT * FROM notes ORDER BY updated_at DESC LIMIT 3'),
    db.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 5'),
    salesSeries(db, weekFrom, tomorrow, 'day'),
    salesSeries(db, monthFrom, nextMonth, 'month'),
    db.query(
      `SELECT s.name, SUM(oi.quantity)::float8 AS quantity, SUM(oi.line_total)::float8 AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN services s ON s.id = oi.service_id
       WHERE o.status <> 'cancelled' AND o.created_at >= $1
       GROUP BY s.id, s.name ORDER BY revenue DESC LIMIT 5`, [monthFrom],
    ),
    db.query(
      `SELECT e.id, e.full_name, COUNT(DISTINCT o.id)::int AS order_count,
         COALESCE(SUM(o.total), 0)::float8 AS sales
       FROM employees e LEFT JOIN orders o ON o.employee_id = e.id AND o.status = 'completed' AND o.created_at >= $1
       GROUP BY e.id, e.full_name ORDER BY sales DESC LIMIT 5`, [monthFrom],
    ),
    financeReport(db, today, tomorrow),
  ]);

  const todayIncome = sum(todayTransactions.filter((row) => row.type === 'income'), 'amount');
  const todayExpenses = sum(todayTransactions.filter((row) => row.type === 'expense'), 'amount');
  const cashBalance = cashRows.reduce((total, row) => total + Number(row.balance || 0), 0);

  res.json({
    metrics: {
      todaySales: round(sum(todayOrders, 'total')),
      monthSales: round(sum(monthOrders, 'total')),
      todayIncome: round(todayIncome),
      todayExpenses: round(todayExpenses),
      todayProfit: todayReport.profit,
      openOrders: openOrders.count,
      overdueOrders: overdueOrders.count,
      customersToday: customersToday.count,
      lowStock: lowStock.count,
      cashBalance: round(cashBalance),
      tasksOpen: tasks.length,
    },
    dailySales,
    monthlySales,
    topServices: normalizeRows(topServices),
    employeePerformance: normalizeRows(employeePerformance),
    recentOrders: normalizeRows(recentOrders),
    recentTransactions: normalizeRows(recentTransactions),
    tasks: normalizeRows(tasks),
    notes: recentNotes,
    notifications,
  });
}));

dashboardRouter.get('/search', asyncHandler(async (req, res) => {
  const query = String(req.query.q || '').trim();
  if (query.length < 2) return res.json({ customers: [], orders: [], services: [], tasks: [] });
  const db = getDb();
  const pattern = `%${query}%`;
  const [customers, orders, services, tasks] = await Promise.all([
    db.query('SELECT id, customer_code, full_name, phone FROM customers WHERE archived = FALSE AND (full_name ILIKE $1 OR phone ILIKE $1 OR customer_code ILIKE $1) LIMIT 5', [pattern]),
    db.query('SELECT id, order_number, status, total FROM orders WHERE order_number ILIKE $1 LIMIT 5', [pattern]),
    db.query('SELECT id, name, price, active FROM services WHERE name ILIKE $1 LIMIT 5', [pattern]),
    db.query('SELECT id, title, status, due_date FROM tasks WHERE title ILIKE $1 LIMIT 5', [pattern]),
  ]);
  res.json({ customers: normalizeRows(customers), orders: normalizeRows(orders), services: normalizeRows(services), tasks: normalizeRows(tasks) });
}));
