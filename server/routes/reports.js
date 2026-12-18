import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createXlsx } from '../xlsx.js';
import PDFDocument from 'pdfkit';
import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, dateValue, HttpError, normalizeRows } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';
import { financeReport } from './finance.js';

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

const here = path.dirname(fileURLToPath(import.meta.url));
const regularFont = path.join(here, '../assets/Vazirmatn-Regular.ttf');
const boldFont = path.join(here, '../assets/Vazirmatn-Bold.ttf');

const exportDefinitions = {
  orders: {
    filename: 'rose-net-orders',
    sheet: 'orders',
    title: 'گزارش سفارش‌ها',
    columns: [
      { label: 'شناسه', value: 'id' }, { label: 'شماره سفارش', value: 'order_number' },
      { label: 'مشتری', value: 'customer_name' }, { label: 'وضعیت', value: 'status' },
      { label: 'مبلغ', value: 'total' }, { label: 'دریافتی', value: 'deposit' },
      { label: 'مانده', value: 'remaining' }, { label: 'تاریخ', value: 'created_at' },
    ],
  },
  transactions: {
    filename: 'rose-net-transactions',
    sheet: 'transactions',
    title: 'دفتر تراکنش‌ها',
    columns: [
      { label: 'شناسه', value: 'id' }, { label: 'نوع', value: 'type' }, { label: 'دسته', value: 'category' },
      { label: 'مبلغ', value: 'amount' }, { label: 'روش', value: 'method' }, { label: 'شرح', value: 'description' },
      { label: 'صندوق', value: 'cashbox_name' }, { label: 'سفارش', value: 'order_number' }, { label: 'تاریخ', value: 'occurred_at' },
    ],
  },
  inventory: {
    filename: 'rose-net-inventory',
    sheet: 'inventory',
    title: 'گزارش انبار',
    columns: [
      { label: 'کد', value: 'sku' }, { label: 'کالا', value: 'name' }, { label: 'دسته', value: 'category' },
      { label: 'موجودی', value: 'quantity' }, { label: 'حداقل', value: 'min_quantity' }, { label: 'هزینه', value: 'unit_cost' },
    ],
  },
  services: {
    filename: 'rose-net-services',
    sheet: 'services',
    title: 'گزارش خدمات',
    columns: [
      { label: 'خدمت', value: 'name' }, { label: 'تعداد', value: 'quantity' },
      { label: 'فروش', value: 'revenue' }, { label: 'هزینه', value: 'cost' }, { label: 'سود', value: 'profit' },
    ],
  },
  employees: {
    filename: 'rose-net-employees',
    sheet: 'employees',
    title: 'گزارش کارکنان',
    columns: [
      { label: 'کارمند', value: 'full_name' }, { label: 'سفارش تکمیل‌شده', value: 'completed_orders' },
      { label: 'فروش', value: 'sales' }, { label: 'ساعات حضور', value: 'worked_hours' }, { label: 'حقوق پایه', value: 'base_salary' },
    ],
  },
};

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function sendCsv(res, definition, rows) {
  const content = `\uFEFF${definition.columns.map((column) => csvCell(column.label)).join(',')}\n${rows.map((row) => definition.columns.map((column) => csvCell(typeof column.value === 'function' ? column.value(row) : row[column.value])).join(',')).join('\n')}`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${definition.filename}.csv"`);
  res.send(content);
}

function sendExcel(res, definition, rows) {
  const buffer = createXlsx({ sheetName: definition.sheet, columns: definition.columns, rows });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${definition.filename}.xlsx"`);
  res.send(buffer);
}

function pdfValue(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return new Intl.NumberFormat('fa-IR').format(value);
  return String(value).slice(0, 80);
}

async function sendPdf(res, definition, rows) {
  const document = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
  document.registerFont('Vazirmatn', regularFont);
  document.registerFont('Vazirmatn-Bold', boldFont);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${definition.filename}.pdf"`);
  document.pipe(res);
  document.font('Vazirmatn-Bold').fontSize(20).text('ROSE NET', { align: 'right' });
  document.font('Vazirmatn-Bold').fontSize(15).text(definition.title, { align: 'right' });
  document.font('Vazirmatn').fontSize(9).fillColor('#555555').text(`تاریخ تولید: ${new Intl.DateTimeFormat('fa-IR', { dateStyle: 'full', timeStyle: 'short' }).format(new Date())}`, { align: 'right' });
  document.moveDown(0.8);
  document.font('Vazirmatn-Bold').fontSize(9).fillColor('#222222');
  document.text(definition.columns.map((column) => column.label).join('  |  '), { align: 'right', lineGap: 4 });
  document.moveDown(0.35);
  document.font('Vazirmatn').fontSize(8).fillColor('#333333');
  if (rows.length === 0) document.text('داده‌ای برای نمایش وجود ندارد.', { align: 'right' });
  rows.slice(0, 1000).forEach((row) => {
    document.text(definition.columns.map((column) => pdfValue(row[column.value])).join('  |  '), { align: 'right', lineGap: 3 });
    document.moveDown(0.15);
  });
  if (rows.length > 1000) document.text(`... و ${rows.length - 1000} ردیف دیگر در فایل Excel موجود است.`, { align: 'right' });
  document.end();
}

async function exportRows(db, type, from, to) {
  if (type === 'orders') {
    const params = [];
    let where = '';
    if (from && to) { params.push(from, to); where = 'WHERE o.created_at >= $1 AND o.created_at < $2'; }
    return db.query(`SELECT o.id, o.order_number, o.status, o.total, o.deposit, (o.total - o.deposit)::float8 AS remaining, o.created_at, c.full_name AS customer_name
      FROM orders o LEFT JOIN customers c ON c.id = o.customer_id ${where} ORDER BY o.created_at DESC LIMIT 5000`, params);
  }
  if (type === 'transactions') {
    const params = [];
    let where = '';
    if (from && to) { params.push(from, to); where = 'WHERE t.occurred_at >= $1 AND t.occurred_at < $2'; }
    return db.query(`SELECT t.id, t.type, t.category, t.amount, t.method, t.description, t.occurred_at,
      cb.name AS cashbox_name, o.order_number FROM transactions t JOIN cashboxes cb ON cb.id = t.cashbox_id
      LEFT JOIN orders o ON o.id = t.order_id ${where} ORDER BY t.occurred_at DESC LIMIT 5000`, params);
  }
  if (type === 'inventory') return db.query('SELECT sku, name, category, quantity, min_quantity, unit_cost FROM inventory_items ORDER BY name');
  if (type === 'services') {
    const params = [];
    let where = '';
    if (from && to) { params.push(from, to); where = 'AND o.created_at >= $1 AND o.created_at < $2'; }
    return db.query(`SELECT s.id, s.name, SUM(oi.quantity)::float8 AS quantity, SUM(oi.line_total)::float8 AS revenue,
      SUM(oi.quantity * oi.unit_cost)::float8 AS cost, (SUM(oi.line_total) - SUM(oi.quantity * oi.unit_cost))::float8 AS profit
      FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN services s ON s.id = oi.service_id
      WHERE o.status <> 'cancelled' ${where} GROUP BY s.id, s.name ORDER BY revenue DESC`, params);
  }
  if (type === 'employees') {
    const params = [];
    let where = '';
    if (from && to) { params.push(from, to); where = 'AND o.created_at >= $1 AND o.created_at < $2'; }
    return db.query(`SELECT e.id, e.full_name, e.base_salary, COUNT(DISTINCT o.id)::int AS completed_orders,
      COALESCE(SUM(o.total), 0)::float8 AS sales,
      COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (a.check_out - a.check_in)) / 3600) FROM attendance a
        WHERE a.employee_id = e.id AND a.check_out IS NOT NULL), 0)::float8 AS worked_hours
      FROM employees e LEFT JOIN orders o ON o.employee_id = e.id AND o.status = 'completed' ${where}
      GROUP BY e.id, e.full_name, e.base_salary ORDER BY sales DESC`, params);
  }
  throw new HttpError(400, 'نوع خروجی معتبر نیست.');
}

reportsRouter.get('/sales', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const now = new Date();
  const from = dateValue(req.query.from, 'تاریخ شروع') || new Date(now.getFullYear(), now.getMonth(), 1);
  const to = dateValue(req.query.to, 'تاریخ پایان') || new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (to <= from) throw new HttpError(400, 'تاریخ پایان باید پس از تاریخ شروع باشد.');
  const [report, orders, series] = await Promise.all([
    financeReport(db, from, to),
    db.query(`SELECT o.*, c.full_name AS customer_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
      WHERE o.created_at >= $1 AND o.created_at < $2 ORDER BY o.created_at DESC`, [from, to]),
    db.query(`SELECT date_trunc('day', created_at) AS bucket, SUM(total)::float8 AS value
      FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'cancelled'
      GROUP BY bucket ORDER BY bucket`, [from, to]),
  ]);
  res.json({ report, series, items: normalizeRows(orders) });
}));

reportsRouter.get('/services', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const now = new Date();
  const from = dateValue(req.query.from, 'تاریخ شروع') || new Date(now.getFullYear(), now.getMonth(), 1);
  const to = dateValue(req.query.to, 'تاریخ پایان') || new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (to <= from) throw new HttpError(400, 'تاریخ پایان باید پس از تاریخ شروع باشد.');
  const rows = await getDb().query(
    `SELECT s.id, s.name, SUM(oi.quantity)::float8 AS quantity,
       SUM(oi.line_total)::float8 AS revenue, SUM(oi.quantity * oi.unit_cost)::float8 AS cost,
       (SUM(oi.line_total) - SUM(oi.quantity * oi.unit_cost))::float8 AS profit
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN services s ON s.id = oi.service_id
     WHERE o.status <> 'cancelled' AND o.created_at >= $1 AND o.created_at < $2
     GROUP BY s.id, s.name ORDER BY revenue DESC`, [from, to],
  );
  res.json({ items: normalizeRows(rows) });
}));

reportsRouter.get('/employees', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const now = new Date();
  const from = dateValue(req.query.from, 'تاریخ شروع') || new Date(now.getFullYear(), now.getMonth(), 1);
  const to = dateValue(req.query.to, 'تاریخ پایان') || new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (to <= from) throw new HttpError(400, 'تاریخ پایان باید پس از تاریخ شروع باشد.');
  const rows = await getDb().query(
    `SELECT e.id, e.full_name, e.base_salary,
       COUNT(DISTINCT o.id)::int AS completed_orders,
       COALESCE(SUM(o.total), 0)::float8 AS sales,
       COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (a.check_out - a.check_in)) / 3600) FROM attendance a
         WHERE a.employee_id = e.id AND a.check_out IS NOT NULL AND a.check_in >= $1 AND a.check_in < $2), 0)::float8 AS worked_hours
     FROM employees e LEFT JOIN orders o ON o.employee_id = e.id AND o.status = 'completed' AND o.created_at >= $1 AND o.created_at < $2
     GROUP BY e.id, e.full_name, e.base_salary ORDER BY sales DESC`, [from, to],
  );
  res.json({ items: normalizeRows(rows) });
}));

reportsRouter.get('/export', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const type = req.query.type || 'orders';
  const definition = exportDefinitions[type];
  if (!definition) throw new HttpError(400, 'نوع خروجی معتبر نیست.');
  const format = req.query.format || 'csv';
  if (!['csv', 'excel', 'pdf'].includes(format)) throw new HttpError(400, 'قالب خروجی معتبر نیست.');
  const now = new Date();
  const from = dateValue(req.query.from, 'تاریخ شروع') || null;
  const to = dateValue(req.query.to, 'تاریخ پایان') || null;
  if (Boolean(from) !== Boolean(to)) throw new HttpError(400, 'برای فیلتر دوره، هر دو تاریخ شروع و پایان لازم است.');
  if (from && to && to <= from) throw new HttpError(400, 'تاریخ پایان باید پس از تاریخ شروع باشد.');
  const rows = normalizeRows(await exportRows(getDb(), type, from, to));
  if (format === 'excel') return sendExcel(res, definition, rows);
  if (format === 'pdf') return sendPdf(res, definition, rows);
  return sendCsv(res, definition, rows);
}));
