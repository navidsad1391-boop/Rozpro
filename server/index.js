import 'dotenv/config';
import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { initDatabase, closeDatabase, getDb } from './db/index.js';
import { HttpError } from './lib.js';
import { authRouter, optionalAuth } from './auth.js';
import { servicesRouter, categoriesRouter } from './routes/services.js';
import { customersRouter } from './routes/customers.js';
import { ordersRouter } from './routes/orders.js';
import { financeRouter } from './routes/finance.js';
import { employeesRouter, attendanceRouter, payrollRouter } from './routes/employees.js';
import { inventoryRouter } from './routes/inventory.js';
import { equipmentRouter, maintenanceRouter } from './routes/equipment.js';
import { documentsRouter } from './routes/documents.js';
import { workRouter } from './routes/work.js';
import { dashboardRouter } from './routes/dashboard.js';
import { settingsRouter } from './routes/settings.js';
import { reportsRouter } from './routes/reports.js';
import { backupRouter } from './routes/backup.js';
import { idempotencyMiddleware } from './idempotency.js';
import { toyPumpRouter } from './routes/toy-pump.js';

process.env.TZ = process.env.TZ || 'Asia/Tehran';

const app = express();
const port = Number(process.env.PORT || 4000);
app.set('trust proxy', 1);
app.disable('x-powered-by');

const configuredCorsOrigins = new Set(
  (process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean),
);
const nativeOrigins = new Set(['capacitor://localhost', 'http://localhost', 'https://localhost']);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const configuredOrigin = origin && configuredCorsOrigins.has(origin);
  const nativeOrigin = origin && nativeOrigins.has(origin);
  if (origin && (configuredOrigin || nativeOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (configuredOrigin) res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.vary('Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key, X-Rose-Auth, X-Pump-Key');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.setHeader('Access-Control-Max-Age', '600');
    return res.sendStatus(204);
  }
  next();
});
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
const jsonParser = express.json({ limit: '2mb' });
const restoreParser = express.json({ limit: '250mb' });
app.use((req, res, next) => (req.path === '/api/backup/restore' ? restoreParser : jsonParser)(req, res, next));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use(optionalAuth);
app.use(idempotencyMiddleware);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: getDb().kind === 'postgres' ? 'postgresql' : 'postgresql-embedded', mode: process.env.DATABASE_URL ? 'server' : 'embedded' });
});

app.use('/api/toy-pump', toyPumpRouter);
app.use('/api/auth', authRouter);
app.use('/api/services', servicesRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/customers', customersRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/employees', employeesRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/payroll', payrollRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/equipment', equipmentRouter);
app.use('/api/maintenance', maintenanceRouter);
app.use('/api/documents', documentsRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/backup', backupRouter);
app.use('/api', dashboardRouter);
app.use('/api', settingsRouter);
app.use('/api', workRouter);
app.use('/api', financeRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'مسیر API پیدا نشد.' }));

const distPath = path.resolve('dist');
if (existsSync(distPath)) app.use(express.static(distPath));
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api') && existsSync(path.join(distPath, 'index.html'))) {
    return res.sendFile(path.join(distPath, 'index.html'));
  }
  next();
});

app.use((error, _req, res, _next) => {
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message, details: error.details });
  if (error?.code === '23505') return res.status(409).json({ error: 'این رکورد قبلاً ثبت شده است.' });
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'حجم فایل از ۲۰ مگابایت بیشتر است.' });
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'بدنه درخواست JSON معتبر نیست.' });
  console.error(error);
  res.status(500).json({ error: 'خطای داخلی سرور رخ داد.' });
});

let server;
try {
  await initDatabase();
  server = app.listen(port, '0.0.0.0', () => {
    console.log(`ROSE NET is listening on 0.0.0.0:${port}`);
  });
} catch (error) {
  console.error('ROSE NET startup failed:', error);
  process.exitCode = 1;
}

async function shutdown() {
  if (server) server.close();
  await closeDatabase();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { app };
