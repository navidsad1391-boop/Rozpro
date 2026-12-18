export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function required(value, label, maxLength = 500) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${label} الزامی است.`);
  const clean = value.trim();
  if (clean.length > maxLength) throw new HttpError(400, `${label} بیش از حد مجاز است.`);
  return clean;
}

export function optionalText(value, label, maxLength = 2000) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new HttpError(400, `${label} باید متن باشد.`);
  const clean = value.trim();
  if (clean.length > maxLength) throw new HttpError(400, `${label} بیش از حد مجاز است.`);
  return clean || null;
}

export function money(value, label = 'مبلغ', { min = 0, max = 999999999999 } = {}) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new HttpError(400, `${label} مقدار معتبر نیست.`);
  }
  return Math.round((number + Number.EPSILON) * 100) / 100;
}

export function integer(value, label = 'مقدار', { min = 1, max = 1000000 } = {}) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new HttpError(400, `${label} باید عدد صحیح معتبر باشد.`);
  }
  return number;
}

export function id(value, label = 'شناسه') {
  return integer(value, label, { min: 1, max: Number.MAX_SAFE_INTEGER });
}

export function bool(value, fallback = false) {
  if (value === undefined) return fallback;
  return value === true || value === 'true' || value === 1 || value === '1';
}

export function dateValue(value, label = 'تاریخ') {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, `${label} معتبر نیست.`);
  return date;
}

export function pageParams(query) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
  return { page, limit, offset: (page - 1) * limit };
}

export function normalizeRow(row) {
  if (!row) return row;
  const result = { ...row };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) && [
      'price', 'cost', 'subtotal', 'discount', 'total', 'deposit', 'amount', 'opening_balance',
      'base_salary', 'worked_hours', 'overtime_hours', 'deductions', 'advances', 'gross', 'net',
      'quantity', 'min_quantity', 'unit_cost', 'quantity_delta', 'purchase_cost', 'line_total',
      'unit_price', 'tax_rate', 'balance', 'opening', 'income', 'expense', 'profit', 'sales', 'closing_balance', 'closing_difference',
    ].includes(key)) result[key] = Number(value);
  }
  return result;
}

export function normalizeRows(rows) {
  return rows.map(normalizeRow);
}

export function randomCode(prefix, length = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) suffix += alphabet[byte % alphabet.length];
  return `${prefix}-${suffix}`;
}

export async function audit(db, req, action, entityType, entityId, details = {}) {
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [req.user?.id || null, action, entityType, String(entityId ?? ''), JSON.stringify(details), req.ip || null],
  );
}

export function badRequest(message) {
  return new HttpError(400, message);
}
