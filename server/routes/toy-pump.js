import crypto from 'node:crypto';
import { Router } from 'express';

export const toyPumpRouter = Router();

// Pairing rooms are intentionally temporary; no real payment or fuel data is stored.
const rooms = new Map();
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const phases = new Set(['idle', 'card', 'fueling', 'receipt']);

function key() { return crypto.randomBytes(24).toString('base64url'); }
function cleanRooms() {
  const cutoff = Date.now() - ROOM_TTL_MS;
  for (const [code, room] of rooms) if (room.updatedAt < cutoff) rooms.delete(code);
}
function getRoom(req, res) {
  cleanRooms();
  const code = String(req.params.code || '').replace(/\D/g, '');
  const room = rooms.get(code);
  if (!room) {
    res.status(404).json({ error: 'اتاق پمپ پیدا نشد یا زمان آن تمام شده است.' });
    return null;
  }
  const requestKey = req.get('X-Pump-Key');
  const role = requestKey === room.controllerKey ? 'controller'
    : requestKey && room.displayKeys.has(requestKey) ? 'display' : null;
  if (!role) {
    res.status(403).json({ error: 'کد اتصال معتبر نیست.' });
    return null;
  }
  return { room, role, code, requestKey };
}
function recordNozzleState(room, pressed) {
  if (room.nozzlePressed === pressed) return;
  room.nozzlePressed = pressed;
  room.nozzleEventId += 1;
  room.nozzleEvents.push({ id: room.nozzleEventId, pressed });
  if (room.nozzleEvents.length > 50) room.nozzleEvents.shift();
}
function currentNozzleState(room) {
  if (room.nozzlePressed && Date.now() > room.nozzleLeaseUntil) recordNozzleState(room, false);
  return room.nozzlePressed;
}
function publicState(state) {
  return {
    phase: phases.has(state?.phase) ? state.phase : 'idle',
    sale: Number.isFinite(Number(state?.sale)) ? Math.max(0, Math.min(1_000_000, Number(state.sale))) : 0,
    liters: Number.isFinite(Number(state?.liters)) ? Math.max(0, Math.min(10_000, Number(state.liters))) : 0,
    pricePerLiter: Number.isFinite(Number(state?.pricePerLiter)) ? Math.max(1, Math.min(100_000, Number(state.pricePerLiter))) : 250,
    playerName: typeof state?.playerName === 'string' ? state.playerName.slice(0, 40) : '',
    message: typeof state?.message === 'string' ? state.message.slice(0, 100) : 'آمادهٔ سوخت‌گیری',
    receiptId: typeof state?.receiptId === 'string' ? state.receiptId.slice(0, 40) : '',
    changedAt: Date.now(),
  };
}

toyPumpRouter.post('/rooms', (_req, res) => {
  cleanRooms();
  if (rooms.size >= 250) return res.status(429).json({ error: 'ظرفیت اتاق‌های بازی پر شده است؛ کمی بعد دوباره تلاش کنید.' });
  let code;
  do { code = String(crypto.randomInt(100000, 1_000_000)); } while (rooms.has(code));
  const controllerKey = key();
  const room = {
    controllerKey,
    displayKeys: new Set(),
    state: publicState({ phase: 'idle' }),
    nozzlePressed: false,
    nozzleLeaseUntil: 0,
    nozzleEventId: 0,
    nozzleEvents: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  rooms.set(code, room);
  res.status(201).json({ code, controllerKey, state: room.state, expiresInMinutes: 120 });
});

toyPumpRouter.post('/rooms/:code/join', (req, res) => {
  cleanRooms();
  const code = String(req.params.code || '').replace(/\D/g, '');
  const room = rooms.get(code);
  if (!room) return res.status(404).json({ error: 'این کد پیدا نشد؛ از گوشی کنترل‌گر کد تازه بگیرید.' });
  if (room.displayKeys.size >= 5) return res.status(429).json({ error: 'برای این پمپ بیش از پنج نمایشگر وصل نمی‌شود.' });
  const displayKey = key();
  room.displayKeys.add(displayKey);
  room.updatedAt = Date.now();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ code, displayKey, state: room.state });
});

toyPumpRouter.get('/rooms/:code/state', (req, res) => {
  const result = getRoom(req, res);
  if (!result) return;
  res.setHeader('Cache-Control', 'no-store');
  const after = Math.max(0, Number(req.query.after) || 0);
  res.json({
    state: result.room.state,
    nozzlePressed: currentNozzleState(result.room),
    nozzleEventId: result.room.nozzleEventId,
    nozzleEvents: result.room.nozzleEvents.filter((event) => event.id > after),
  });
});

toyPumpRouter.put('/rooms/:code/state', (req, res) => {
  const result = getRoom(req, res);
  if (!result) return;
  if (result.role !== 'controller') return res.status(403).json({ error: 'فقط گوشی کنترل‌گر می‌تواند نمایشگر را به‌روزرسانی کند.' });
  result.room.state = publicState(req.body || {});
  result.room.updatedAt = Date.now();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ state: result.room.state });
});

toyPumpRouter.put('/rooms/:code/nozzle', (req, res) => {
  const result = getRoom(req, res);
  if (!result) return;
  if (result.role !== 'display') return res.status(403).json({ error: 'فقط گوشی نازل می‌تواند پمپ را فعال کند.' });
  const pressed = req.body?.pressed === true;
  if (pressed) result.room.nozzleLeaseUntil = Date.now() + 1500;
  else result.room.nozzleLeaseUntil = 0;
  recordNozzleState(result.room, pressed);
  result.room.updatedAt = Date.now();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, pressed });
});

toyPumpRouter.delete('/rooms/:code/display', (req, res) => {
  const result = getRoom(req, res);
  if (!result) return;
  if (result.role !== 'display') return res.status(403).json({ error: 'این کد، کد نمایشگر نیست.' });
  result.room.displayKeys.delete(result.requestKey);
  if (result.room.nozzlePressed) {
    result.room.nozzleLeaseUntil = 0;
    recordNozzleState(result.room, false);
  }
  res.json({ ok: true });
});

toyPumpRouter.delete('/rooms/:code', (req, res) => {
  const result = getRoom(req, res);
  if (!result) return;
  if (result.role !== 'controller') return res.status(403).json({ error: 'فقط گوشی کنترل‌گر می‌تواند اتصال را ببندد.' });
  rooms.delete(result.code);
  res.json({ ok: true });
});
