import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';

const root = path.resolve(import.meta.dirname, '..');
const port = 4199;
const base = `http://127.0.0.1:${port}`;
let child;
let storage;
let cookie = '';
let serverLog = '';

async function request(pathname, { method = 'GET', body, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (cookie) requestHeaders.cookie = cookie;
  let payload = body;
  if (body && !(body instanceof FormData) && typeof body !== 'string') {
    requestHeaders['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${base}/api${pathname}`, { method, headers: requestHeaders, body: payload });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data, headers: response.headers };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { const response = await fetch(`${base}/api/health`); if (response.ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Server did not start:\n${serverLog}`);
}

test('ROSE NET integrated API workflow', async (t) => {
  storage = await mkdtemp(path.join(tmpdir(), 'rose-net-storage-'));
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: { ...process.env, ROSE_DB_MODE: 'memory', PORT: String(port), ROSE_STORAGE_DIR: storage, TZ: 'Asia/Tehran' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => { serverLog += chunk; });
  child.stderr.on('data', (chunk) => { serverLog += chunk; });
  t.after(async () => {
    if (child && child.exitCode === null) child.kill('SIGTERM');
    await rm(storage, { recursive: true, force: true });
  });
  await waitForServer();

  let response = await request('/toy-pump/rooms', { method: 'POST', body: {} });
  assert.equal(response.status, 201);
  const pumpRoom = response.data;
  assert.match(pumpRoom.code, /^\d{6}$/);
  response = await request(`/toy-pump/rooms/${pumpRoom.code}/join`, { method: 'POST', body: {} });
  assert.equal(response.status, 200);
  const displayKey = response.data.displayKey;
  response = await request(`/toy-pump/rooms/${pumpRoom.code}/nozzle`, { method: 'PUT', headers: { 'X-Pump-Key': displayKey }, body: { pressed: true } });
  assert.equal(response.status, 200);
  response = await request(`/toy-pump/rooms/${pumpRoom.code}/state?after=0`, { headers: { 'X-Pump-Key': pumpRoom.controllerKey } });
  assert.equal(response.data.nozzlePressed, true);
  assert.equal(response.data.nozzleEvents[0].pressed, true);
  response = await request(`/toy-pump/rooms/${pumpRoom.code}/nozzle`, { method: 'PUT', headers: { 'X-Pump-Key': displayKey }, body: { pressed: false } });
  assert.equal(response.status, 200);
  const controllerCannotPressNozzle = await request(`/toy-pump/rooms/${pumpRoom.code}/nozzle`, { method: 'PUT', headers: { 'X-Pump-Key': pumpRoom.controllerKey }, body: { pressed: true } });
  assert.equal(controllerCannotPressNozzle.status, 403);
  response = await request(`/toy-pump/rooms/${pumpRoom.code}/state`, {
    method: 'PUT', headers: { 'X-Pump-Key': pumpRoom.controllerKey },
    body: { phase: 'fueling', sale: 500, liters: 2, pricePerLiter: 250, playerName: 'بازیکن', message: 'در حال سوخت‌گیری' },
  });
  assert.equal(response.status, 200);
  response = await request(`/toy-pump/rooms/${pumpRoom.code}/state`, { headers: { 'X-Pump-Key': displayKey } });
  assert.equal(response.status, 200);
  assert.equal(response.data.state.liters, 2);
  const displayCannotWrite = await request(`/toy-pump/rooms/${pumpRoom.code}/state`, {
    method: 'PUT', headers: { 'X-Pump-Key': displayKey }, body: { phase: 'idle' },
  });
  assert.equal(displayCannotWrite.status, 403);
  response = await request(`/toy-pump/rooms/${pumpRoom.code}/display`, { method: 'DELETE', headers: { 'X-Pump-Key': displayKey } });
  assert.equal(response.status, 200);
  response = await request(`/toy-pump/rooms/${pumpRoom.code}`, { method: 'DELETE', headers: { 'X-Pump-Key': pumpRoom.controllerKey } });
  assert.equal(response.status, 200);

  response = await request('/auth/setup', { method: 'POST', body: { username: 'admin', displayName: 'مدیر آزمون', password: '123' } });
  assert.equal(response.status, 400);
  response = await request('/auth/setup', { method: 'POST', body: { username: 'admin', displayName: 'مدیر آزمون', password: 'abcdefgh' } });
  assert.equal(response.status, 400);
  response = await request('/auth/setup', { method: 'POST', body: { username: 'admin', displayName: 'مدیر آزمون', password: '123456789' } });
  assert.equal(response.status, 400);
  response = await request('/auth/setup', { method: 'POST', body: { username: 'admin', displayName: 'مدیر آزمون', password: '۱۲۳۴۵۶۷۸' } });
  assert.equal(response.status, 400);
  response = await request('/auth/setup', { method: 'POST', body: { username: 'admin', displayName: 'مدیر آزمون', password: '12345678' } });
  assert.equal(response.status, 201);
  response = await request('/auth/login', { method: 'POST', body: { username: 'admin', password: '12345678' } });
  assert.equal(response.status, 200);
  assert.equal(response.data.user.role, 'admin');
  assert.equal(response.data.token, undefined);

  const preflight = await fetch(`${base}/api/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'capacitor://localhost',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization,x-rose-auth,idempotency-key',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'capacitor://localhost');
  assert.match(preflight.headers.get('access-control-allow-headers') || '', /authorization/i);
  const blockedPreflight = await fetch(`${base}/api/auth/login`, {
    method: 'OPTIONS', headers: { Origin: 'https://untrusted.example', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(blockedPreflight.headers.get('access-control-allow-origin'), null);

  const cookieBeforeBearer = cookie;
  response = await request('/auth/login', {
    method: 'POST', headers: { 'X-Rose-Auth': 'bearer' },
    body: { username: 'admin', password: '12345678' },
  });
  assert.equal(response.status, 200);
  assert.equal(typeof response.data.token, 'string');
  const bearerToken = response.data.token;
  cookie = cookieBeforeBearer;
  const bearerMe = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${bearerToken}`, Origin: 'capacitor://localhost' },
  });
  assert.equal(bearerMe.status, 200);
  assert.equal((await bearerMe.json()).user.username, 'admin');
  const bearerLogout = await fetch(`${base}/api/auth/logout`, {
    method: 'POST', headers: { Authorization: `Bearer ${bearerToken}`, Origin: 'capacitor://localhost' },
  });
  assert.equal(bearerLogout.status, 200);
  const revokedBearer = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${bearerToken}` } });
  assert.equal(revokedBearer.status, 401);

  const serviceKey = 'service-creation-test-001';
  const serviceBody = { name: 'چاپ آزمایشی', categoryId: 1, price: 25000, cost: 5000 };
  response = await request('/services', { method: 'POST', headers: { 'Idempotency-Key': serviceKey }, body: serviceBody });
  assert.equal(response.status, 201);
  const serviceId = response.data.item.id;
  const duplicateService = await request('/services', { method: 'POST', headers: { 'Idempotency-Key': serviceKey }, body: serviceBody });
  assert.equal(duplicateService.status, 201);
  assert.equal(duplicateService.data.item.id, serviceId);
  const conflictingService = await request('/services', { method: 'POST', headers: { 'Idempotency-Key': serviceKey }, body: { ...serviceBody, price: 99999 } });
  assert.equal(conflictingService.status, 409);
  response = await request('/customers', { method: 'POST', body: { fullName: 'مشتری آزمون', phone: '09120000000' } });
  assert.equal(response.status, 201);
  const customerId = response.data.item.id;
  response = await request('/employees', { method: 'POST', body: { fullName: 'کارمند آزمون', role: 'اپراتور', baseSalary: 20000000 } });
  assert.equal(response.status, 201);
  const employeeId = response.data.item.id;

  response = await request('/orders', { method: 'POST', body: { customerId, employeeId, items: [{ serviceId, quantity: 2 }], deposit: 10000, paymentMethod: 'cash' } });
  assert.equal(response.status, 201);
  const orderId = response.data.item.id;
  assert.equal(Number(response.data.item.total), 50000);
  response = await request(`/orders/${orderId}`);
  assert.equal(response.data.transactions.length, 1);
  assert.equal(Number(response.data.transactions[0].amount), 10000);

  response = await request(`/orders/${orderId}/payments`, { method: 'POST', body: { amount: 40000, cashboxId: 1, method: 'cash' } });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  assert.equal(Number(response.data.item.deposit), 50000);
  response = await request(`/orders/${orderId}/payments`, { method: 'POST', body: { amount: 1, cashboxId: 1, method: 'cash' } });
  assert.equal(response.status, 409);
  response = await request(`/orders/${orderId}/status`, { method: 'PATCH', body: { status: 'completed' } });
  assert.equal(response.status, 200);
  response = await request('/reports/finance?period=day');
  assert.equal(response.status, 200);
  assert.equal(response.data.report.completedSales, 50000);
  assert.equal(response.data.report.serviceCosts, 10000);
  assert.equal(response.data.report.profit, 40000);
  response = await request('/dashboard');
  assert.equal(response.data.metrics.todaySales, 50000);
  assert.equal(response.data.metrics.todayProfit, 40000);

  response = await request('/inventory/items', { method: 'POST', body: { sku: 'PAPER-A4', name: 'کاغذ A4', quantity: 10, minQuantity: 2, unitCost: 1000 } });
  assert.equal(response.status, 201);
  const itemId = response.data.item.id;
  response = await request(`/inventory/items/${itemId}/movements`, { method: 'POST', body: { type: 'consumption', quantity: 3 } });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  assert.equal(Number(response.data.item.quantity), 7);
  response = await request(`/inventory/items/${itemId}/movements`, { method: 'POST', body: { type: 'consumption', quantity: 100 } });
  assert.equal(response.status, 409);

  const now = new Date();
  const checkIn = new Date(now.getTime() - 2 * 3600000).toISOString();
  const checkOut = new Date(now.getTime() - 3600000).toISOString();
  response = await request(`/employees/${employeeId}/attendance`, { method: 'POST', body: { checkIn, status: 'present' } });
  assert.equal(response.status, 201);
  const attendanceId = response.data.item.id;
  response = await request(`/attendance/${attendanceId}/checkout`, { method: 'POST', body: { checkOut } });
  assert.equal(response.status, 200);
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  response = await request(`/employees/${employeeId}/payroll/calculate`, { method: 'POST', body: { periodStart, periodEnd, deductions: 0, advances: 0 } });
  assert.equal(response.status, 201);
  const payrollId = response.data.item.id;
  response = await request(`/payroll/${payrollId}/pay`, { method: 'POST', body: { cashboxId: 1, method: 'cash' } });
  assert.equal(response.status, 200);
  assert.equal(response.data.transaction.category, 'payroll');

  response = await request('/equipment', { method: 'POST', body: { name: 'پرینتر آزمون', type: 'printer', serialNumber: 'PRINTER-1', purchaseCost: 5000000 } });
  assert.equal(response.status, 201);
  const equipmentId = response.data.item.id;
  response = await request(`/equipment/${equipmentId}/maintenance`, { method: 'POST', body: { issue: 'خرابی آزمون', cost: 5000 } });
  assert.equal(response.status, 201);
  const maintenanceId = response.data.item.id;
  response = await request(`/maintenance/${maintenanceId}/pay`, { method: 'POST', body: { cashboxId: 1, method: 'cash' } });
  assert.equal(response.status, 201);
  assert.equal(response.data.item.category, 'maintenance');
  response = await request(`/maintenance/${maintenanceId}/complete`, { method: 'POST', body: {} });
  assert.equal(response.status, 200);

  const form = new FormData();
  form.append('file', new Blob(['ROSE NET document'], { type: 'text/plain' }), 'test.txt');
  form.append('category', 'general'); form.append('retentionDays', '30'); form.append('sensitive', 'false');
  response = await request('/documents', { method: 'POST', body: form });
  assert.equal(response.status, 201);
  const documentId = response.data.item.id;
  response = await request(`/documents/${documentId}/download`);
  assert.equal(response.status, 200);
  assert.match(response.data, /ROSE NET document/);

  response = await request('/tasks', { method: 'POST', body: { title: 'وظیفه آزمون', priority: 'high' } });
  assert.equal(response.status, 201);
  response = await request('/notes', { method: 'POST', body: { title: 'یادداشت آزمون', content: 'متن واقعی' } });
  assert.equal(response.status, 201);
  response = await request('/contacts', { method: 'POST', body: { name: 'تأمین‌کننده آزمون', phone: '02100000000' } });
  assert.equal(response.status, 201);
  response = await request('/complaints', { method: 'POST', body: { subject: 'شکایت آزمون', description: 'شرح' } });
  assert.equal(response.status, 201);
  const complaintId = response.data.item.id;
  response = await request(`/complaints/${complaintId}`, { method: 'PUT', body: { status: 'resolved' } });
  assert.equal(response.status, 200);

  response = await request('/orders', { method: 'POST', body: { customerId, items: [{ serviceId, quantity: 1 }], deposit: 5000 } });
  assert.equal(response.status, 201);
  const cancelledOrderId = response.data.item.id;
  response = await request(`/orders/${cancelledOrderId}/status`, { method: 'PATCH', body: { status: 'cancelled' } });
  assert.equal(response.status, 200);
  response = await request(`/orders/${cancelledOrderId}`);
  assert.equal(response.data.transactions.some((item) => item.category === 'order_refund' && Number(item.amount) === 5000), true);

  response = await request('/reports/export?type=orders');
  assert.equal(response.status, 200);
  assert.match(response.data, /order_number|شماره سفارش/);
  assert.match(response.data, /RN-/);

  const excelResponse = await fetch(`${base}/api/reports/export?type=orders&format=excel`, { headers: { cookie } });
  assert.equal(excelResponse.status, 200);
  assert.match(excelResponse.headers.get('content-type') || '', /spreadsheetml/);
  const excelBuffer = Buffer.from(await excelResponse.arrayBuffer());
  assert.equal(excelBuffer.subarray(0, 2).toString(), 'PK');
  const excelParts = unzipSync(excelBuffer);
  assert.equal(strFromU8(excelParts['xl/workbook.xml']).includes('orders'), true);
  assert.equal(strFromU8(excelParts['xl/worksheets/sheet1.xml']).includes('RN-'), true);
  const pdfResponse = await fetch(`${base}/api/reports/export?type=orders&format=pdf`, { headers: { cookie } });
  assert.equal(pdfResponse.status, 200);
  assert.match(pdfResponse.headers.get('content-type') || '', /application\/pdf/);
  const pdfBuffer = Buffer.from(await pdfResponse.arrayBuffer());
  assert.equal(pdfBuffer.subarray(0, 4).toString(), '%PDF');

  response = await request('/orders', { method: 'POST', body: { customerId, items: [{ serviceId, quantity: 1 }], deposit: 0 } });
  assert.equal(response.status, 201);
  const manualPaymentOrderId = response.data.item.id;
  response = await request('/transactions', { method: 'POST', body: { orderId: manualPaymentOrderId, customerId, cashboxId: 1, type: 'income', category: 'manual_payment', amount: 5000, method: 'card' } });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  response = await request(`/orders/${manualPaymentOrderId}`);
  assert.equal(Number(response.data.item.deposit), 5000);
  response = await request(`/orders/${manualPaymentOrderId}/status`, { method: 'PATCH', body: { status: 'cancelled' } });
  assert.equal(response.status, 200);
  response = await request(`/orders/${manualPaymentOrderId}`);
  assert.equal(response.data.transactions.some((item) => item.category === 'order_refund' && Number(item.amount) === 5000 && item.method === 'card'), true);

  const adminCookie = cookie;
  response = await request('/auth/users', { method: 'POST', body: { username: 'staff_test', displayName: 'کارمند آزمون', password: '87654321', role: 'staff' } });
  assert.equal(response.status, 201);
  response = await request('/auth/login', { method: 'POST', body: { username: 'staff_test', password: '87654321' } });
  assert.equal(response.status, 200);
  response = await request('/services', { method: 'POST', body: { name: 'خدمت غیرمجاز', price: 1000 } });
  assert.equal(response.status, 403);
  response = await request('/payroll');
  assert.equal(response.status, 403);
  response = await request('/tasks', { method: 'POST', body: { title: 'انتساب غیرمجاز', assigneeUserId: 1 } });
  assert.equal(response.status, 403);
  cookie = adminCookie;

  response = await request('/cashboxes', { method: 'POST', body: { name: 'صندوق مغایرت آزمون', openingBalance: 1000 } });
  assert.equal(response.status, 201);
  const reconciliationBoxId = response.data.item.id;
  response = await request('/transactions', { method: 'POST', body: { cashboxId: reconciliationBoxId, type: 'income', category: 'test', amount: 500, method: 'cash' } });
  assert.equal(response.status, 201);
  response = await request(`/cashboxes/${reconciliationBoxId}/close`, { method: 'POST', body: { countedBalance: 1600 } });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(Number(response.data.item.closing_difference), 100);
  response = await request(`/cashboxes/${reconciliationBoxId}/reopen`, { method: 'POST', body: {} });
  assert.equal(response.status, 200);
  assert.equal(response.data.item.closing_difference, null);

  const backupResponse = await request('/backup');
  assert.equal(backupResponse.status, 200);
  assert.equal(backupResponse.data.format, 'rose-net-backup');
  const snapshot = backupResponse.data;
  response = await request('/customers', { method: 'POST', body: { fullName: 'مشتری موقت پیش از بازیابی' } });
  assert.equal(response.status, 201);
  const temporaryCustomerId = response.data.item.id;
  response = await request('/backup/restore?confirmation=RESTORE', { method: 'POST', body: snapshot });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  response = await request(`/customers/${temporaryCustomerId}`);
  assert.equal(response.status, 404);
  response = await request('/customers');
  assert.equal(response.data.items.some((item) => item.full_name === 'مشتری آزمون'), true);

  console.log('Integrated API assertions passed.');
});
