import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from './db/index.js';
import { asyncHandler, bool, HttpError, id, required } from './lib.js';

const COOKIE_NAME = 'rose_session';
const SESSION_DAYS = 7;
const scryptOptions = { N: 16384, r: 8, p: 1 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, scryptOptions);
  return `scrypt$${scryptOptions.N}$${scryptOptions.r}$${scryptOptions.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algorithm, n, r, p, salt, expected] = stored.split('$');
    if (algorithm !== 'scrypt') return false;
    const actual = crypto.scryptSync(password, Buffer.from(salt, 'base64'), 64, {
      N: Number(n), r: Number(r), p: Number(p),
    });
    const expectedBuffer = Buffer.from(expected, 'base64');
    return actual.length === expectedBuffer.length && crypto.timingSafeEqual(actual, expectedBuffer);
  } catch {
    return false;
  }
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const index = part.indexOf('=');
    return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
  }));
}

function bearerToken(req) {
  const authorization = req.headers.authorization || '';
  return authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
}

function setSessionCookie(res, token, maxAge) {
  const secure = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

function publicUser(user) {
  return { id: Number(user.id), username: user.username, display_name: user.display_name, role: user.role, active: user.active };
}

async function findUserByToken(token) {
  if (!token) return null;
  const db = getDb();
  const user = await db.one(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active = TRUE`,
    [tokenHash(token)],
  );
  return user ? publicUser(user) : null;
}

export async function optionalAuth(req, _res, next) {
  try {
    req.user = await findUserByToken(bearerToken(req) || parseCookies(req.headers.cookie)[COOKIE_NAME]);
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'برای ادامه وارد حساب شوید.'));
  next();
}

export function requireRoles(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'برای ادامه وارد حساب شوید.'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'سطح دسترسی شما برای این عملیات کافی نیست.'));
    next();
  };
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 200) {
    throw new HttpError(400, 'رمز عبور باید بین ۱۰ تا ۲۰۰ کاراکتر باشد.');
  }
  return password;
}

export const authRouter = Router();

authRouter.get('/status', asyncHandler(async (_req, res) => {
  const db = getDb();
  const row = await db.one('SELECT COUNT(*)::int AS count FROM users');
  res.json({ needsSetup: Number(row.count) === 0 });
}));

authRouter.post('/setup', asyncHandler(async (req, res) => {
  const db = getDb();
  const username = required(req.body.username, 'نام کاربری', 80).toLowerCase();
  const displayName = required(req.body.displayName, 'نام نمایش', 120);
  const password = validatePassword(req.body.password);
  if (!/^[a-z0-9._-]+$/.test(username)) throw new HttpError(400, 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد و . _ - باشد.');

  const user = await db.transaction(async (tx) => {
    const existing = await tx.one('SELECT COUNT(*)::int AS count FROM users');
    if (Number(existing.count) !== 0) throw new HttpError(409, 'حساب اولیه قبلاً ساخته شده است.');
    const row = await tx.one(
      `INSERT INTO users (username, display_name, password_hash, role)
       VALUES ($1, $2, $3, 'admin') RETURNING *`,
      [username, displayName, hashPassword(password)],
    );
    await tx.query('INSERT INTO user_preferences (user_id) VALUES ($1)', [row.id]);
    return row;
  });
  res.status(201).json({ user: publicUser(user) });
}));

authRouter.post('/login', asyncHandler(async (req, res) => {
  const db = getDb();
  const username = required(req.body.username, 'نام کاربری', 80).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = await db.one('SELECT * FROM users WHERE username = $1', [username]);
  const valid = user && user.active && verifyPassword(password, user.password_hash);
  await db.query(
    'INSERT INTO login_history (user_id, success, ip_address, user_agent) VALUES ($1, $2, $3, $4)',
    [user?.id || null, Boolean(valid), req.ip || null, req.headers['user-agent'] || null],
  );
  if (!valid) throw new HttpError(401, 'نام کاربری یا رمز عبور نادرست است.');

  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at, ip_address, user_agent)
     VALUES ($1, $2, now() + ($3 || ' days')::interval, $4, $5)`,
    [tokenHash(token), user.id, String(SESSION_DAYS), req.ip || null, req.headers['user-agent'] || null],
  );
  const bearerLogin = req.headers['x-rose-auth'] === 'bearer';
  if (!bearerLogin) setSessionCookie(res, token, SESSION_DAYS * 24 * 60 * 60);
  res.json({ user: publicUser(user), ...(bearerLogin ? { token } : {}) });
}));

authRouter.post('/logout', requireAuth, asyncHandler(async (req, res) => {
  const db = getDb();
  const token = bearerToken(req) || parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
  setSessionCookie(res, '', 0);
  res.json({ ok: true });
}));

authRouter.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

authRouter.get('/preferences', requireAuth, asyncHandler(async (req, res) => {
  const db = getDb();
  const row = await db.one('SELECT * FROM user_preferences WHERE user_id = $1', [req.user.id]);
  res.json({ preferences: row || { theme: 'light', background: 'nature', widgets: [] } });
}));

authRouter.put('/preferences', requireAuth, asyncHandler(async (req, res) => {
  const db = getDb();
  const theme = req.body.theme === 'dark' ? 'dark' : 'light';
  const background = typeof req.body.background === 'string' && req.body.background.length <= 100
    ? req.body.background : 'nature';
  const widgets = Array.isArray(req.body.widgets) ? req.body.widgets.slice(0, 30).map((widget) => String(widget).slice(0, 80)) : [];
  const row = await db.one(
    `INSERT INTO user_preferences (user_id, theme, background, widgets, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE SET theme = EXCLUDED.theme, background = EXCLUDED.background,
       widgets = EXCLUDED.widgets, updated_at = now()
     RETURNING *`,
    [req.user.id, theme, background, JSON.stringify(widgets)],
  );
  res.json({ preferences: row });
}));

authRouter.get('/users', requireRoles('admin', 'manager'), asyncHandler(async (_req, res) => {
  const rows = await getDb().query('SELECT id, username, display_name, role, active, created_at FROM users ORDER BY id');
  res.json({ users: rows.map(publicUser) });
}));

authRouter.post('/users', requireRoles('admin'), asyncHandler(async (req, res) => {
  const db = getDb();
  const username = required(req.body.username, 'نام کاربری', 80).toLowerCase();
  const displayName = required(req.body.displayName, 'نام نمایش', 120);
  const password = validatePassword(req.body.password);
  const role = ['admin', 'manager', 'staff'].includes(req.body.role) ? req.body.role : 'staff';
  if (!/^[a-z0-9._-]+$/.test(username)) throw new HttpError(400, 'نام کاربری معتبر نیست.');
  const user = await db.one(
    `INSERT INTO users (username, display_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
    [username, displayName, hashPassword(password), role],
  );
  await db.query('INSERT INTO user_preferences (user_id) VALUES ($1)', [user.id]);
  res.status(201).json({ user: publicUser(user) });
}));

authRouter.patch('/users/:userId', requireRoles('admin'), asyncHandler(async (req, res) => {
  const db = getDb();
  const userId = id(req.params.userId, 'شناسه کاربر');
  const current = await db.one('SELECT * FROM users WHERE id = $1', [userId]);
  if (!current) throw new HttpError(404, 'کاربر پیدا نشد.');
  const role = req.body.role === undefined ? current.role : req.body.role;
  if (!['admin', 'manager', 'staff'].includes(role)) throw new HttpError(400, 'نقش کاربر معتبر نیست.');
  const active = req.body.active === undefined ? current.active : bool(req.body.active);
  if (Number(current.id) === Number(req.user.id) && (!active || role !== 'admin')) {
    throw new HttpError(409, 'نمی‌توانید دسترسی administrator خود را غیرفعال کنید.');
  }
  const passwordHash = req.body.password ? hashPassword(validatePassword(req.body.password)) : current.password_hash;
  const user = await db.one(
    `UPDATE users SET role = $2, active = $3, password_hash = $4, updated_at = now() WHERE id = $1 RETURNING *`,
    [userId, role, active, passwordHash],
  );
  if (!active) await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  res.json({ user: publicUser(user) });
}));
