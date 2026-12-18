import crypto from 'node:crypto';
import { getDb } from './db/index.js';
import { HttpError } from './lib.js';

const methods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function hashRequest(req) {
  return crypto.createHash('sha256').update(JSON.stringify({
    method: req.method,
    path: req.originalUrl,
    body: req.body ?? null,
  })).digest('hex');
}

function conflict(res, message) {
  return res.status(409).json({ error: message, conflict: true });
}

export async function idempotencyMiddleware(req, res, next) {
  if (!methods.has(req.method) || !req.user) return next();
  if (req.originalUrl.startsWith('/api/auth/') || req.originalUrl.startsWith('/api/backup/') || req.originalUrl.startsWith('/api/documents')) return next();
  const key = String(req.headers['idempotency-key'] || '');
  if (!key) return next();
  if (key.length < 8 || key.length > 100 || !/^[a-zA-Z0-9._:-]+$/.test(key)) {
    return next(new HttpError(400, 'کلید یکتای درخواست معتبر نیست.'));
  }
  const db = getDb();
  const requestHash = hashRequest(req);
  try {
    const reserved = await db.one(
      `INSERT INTO api_idempotency (user_id, key, method, path, request_hash)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, key) DO NOTHING RETURNING key`,
      [req.user.id, key, req.method, req.originalUrl, requestHash],
    );
    if (!reserved) {
      const existing = await db.one('SELECT * FROM api_idempotency WHERE user_id = $1 AND key = $2', [req.user.id, key]);
      if (!existing) return next(new HttpError(409, 'ثبت کلید یکتا ناموفق بود.'));
      if (existing.request_hash !== requestHash) return conflict(res, 'این کلید برای درخواست دیگری استفاده شده است.');
      if (existing.status === 'done') return res.status(existing.response_status || 200).json(existing.response_body);
      return conflict(res, 'درخواست مشابه در حال پردازش است؛ لطفاً دوباره تلاش کنید.');
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      const responseStatus = res.statusCode;
      const responseBody = body === undefined ? null : JSON.stringify(body);
      void db.query(
        `UPDATE api_idempotency SET status = 'done', response_status = $3, response_body = $4::jsonb, updated_at = now()
         WHERE user_id = $1 AND key = $2`,
        [req.user.id, key, responseStatus, responseBody],
      ).catch((error) => console.error('Could not persist idempotency response:', error)).finally(() => originalJson(body));
      return res;
    };
    next();
  } catch (error) {
    next(error);
  }
}
