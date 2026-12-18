import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, audit, dateValue, HttpError, id, normalizeRows, optionalText, required } from '../lib.js';
import { requireAuth, requireRoles } from '../auth.js';

export const workRouter = Router();
workRouter.use(requireAuth);

function canManage(req, row, ownerKey = 'created_by') {
  return ['admin', 'manager'].includes(req.user.role) || Number(row[ownerKey]) === Number(req.user.id);
}

workRouter.get('/tasks', asyncHandler(async (req, res) => {
  const clauses = [];
  const params = [];
  if (req.query.status) {
    params.push(req.query.status);
    clauses.push(`t.status = $${params.length}`);
  }
  if (req.query.mine === 'true') {
    params.push(req.user.id);
    clauses.push(`(t.assignee_user_id = $${params.length} OR t.created_by = $${params.length})`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await getDb().query(
    `SELECT t.*, u.display_name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id
     ${where} ORDER BY t.created_at DESC LIMIT 300`, params,
  );
  res.json({ items: normalizeRows(rows) });
}));

workRouter.post('/tasks', asyncHandler(async (req, res) => {
  const db = getDb();
  const assigneeUserId = req.body.assigneeUserId ? id(req.body.assigneeUserId, 'مسئول') : null;
  if (assigneeUserId && !(await db.one('SELECT id FROM users WHERE id = $1 AND active = TRUE', [assigneeUserId]))) {
    throw new HttpError(400, 'مسئول وظیفه معتبر نیست.');
  }
  if (assigneeUserId && !['admin', 'manager'].includes(req.user.role) && Number(assigneeUserId) !== Number(req.user.id)) {
    throw new HttpError(403, 'کارمند فقط می‌تواند وظیفه را به حساب خودش انتساب دهد.');
  }
  const task = await db.one(
    `INSERT INTO tasks (title, description, priority, due_date, assignee_user_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [required(req.body.title, 'عنوان وظیفه', 200), optionalText(req.body.description, 'توضیحات'),
      ['low', 'normal', 'high'].includes(req.body.priority) ? req.body.priority : 'normal',
      dateValue(req.body.dueDate, 'مهلت'), assigneeUserId, req.user.id],
  );
  await audit(db, req, 'task.created', 'task', task.id);
  res.status(201).json({ item: task });
}));

workRouter.put('/tasks/:taskId', asyncHandler(async (req, res) => {
  const db = getDb();
  const taskId = id(req.params.taskId);
  const current = await db.one('SELECT * FROM tasks WHERE id = $1', [taskId]);
  if (!current) throw new HttpError(404, 'وظیفه پیدا نشد.');
  if (!canManage(req, current) && Number(current.assignee_user_id) !== Number(req.user.id)) {
    throw new HttpError(403, 'شما اجازه ویرایش این وظیفه را ندارید.');
  }
  const status = req.body.status === undefined ? current.status : required(req.body.status, 'وضعیت', 30);
  if (!['todo', 'in_progress', 'done'].includes(status)) throw new HttpError(400, 'وضعیت وظیفه معتبر نیست.');
  const assigneeUserId = req.body.assigneeUserId === undefined ? current.assignee_user_id : (req.body.assigneeUserId ? id(req.body.assigneeUserId) : null);
  if (assigneeUserId && !(await db.one('SELECT id FROM users WHERE id = $1 AND active = TRUE', [assigneeUserId]))) {
    throw new HttpError(400, 'مسئول وظیفه معتبر نیست.');
  }
  if (!['admin', 'manager'].includes(req.user.role) && Number(assigneeUserId ?? -1) !== Number(current.assignee_user_id ?? -1)) {
    throw new HttpError(403, 'تغییر مسئول وظیفه فقط برای مدیر و مدیر ارشد مجاز است.');
  }
  const task = await db.one(
    `UPDATE tasks SET title = $2, description = $3, priority = $4, due_date = $5, assignee_user_id = $6,
       status = $7, completed_at = CASE WHEN $7 = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END
     WHERE id = $1 RETURNING *`,
    [taskId, required(req.body.title ?? current.title, 'عنوان وظیفه', 200),
      req.body.description === undefined ? current.description : optionalText(req.body.description, 'توضیحات'),
      ['low', 'normal', 'high'].includes(req.body.priority) ? req.body.priority : current.priority,
      dateValue(req.body.dueDate === undefined ? current.due_date : req.body.dueDate, 'مهلت'), assigneeUserId, status],
  );
  await audit(db, req, 'task.updated', 'task', taskId, { status });
  res.json({ item: task });
}));

workRouter.delete('/tasks/:taskId', asyncHandler(async (req, res) => {
  const db = getDb();
  const taskId = id(req.params.taskId);
  const current = await db.one('SELECT * FROM tasks WHERE id = $1', [taskId]);
  if (!current) throw new HttpError(404, 'وظیفه پیدا نشد.');
  if (!canManage(req, current)) throw new HttpError(403, 'شما اجازه حذف این وظیفه را ندارید.');
  await db.query('DELETE FROM tasks WHERE id = $1', [taskId]);
  await audit(db, req, 'task.deleted', 'task', taskId);
  res.json({ ok: true });
}));

workRouter.get('/notes', asyncHandler(async (_req, res) => {
  const rows = await getDb().query('SELECT * FROM notes ORDER BY updated_at DESC LIMIT 200');
  res.json({ items: rows });
}));

workRouter.post('/notes', asyncHandler(async (req, res) => {
  const db = getDb();
  const note = await db.one(
    'INSERT INTO notes (title, content, created_by) VALUES ($1, $2, $3) RETURNING *',
    [required(req.body.title, 'عنوان یادداشت', 200), required(req.body.content, 'متن یادداشت', 10000), req.user.id],
  );
  await audit(db, req, 'note.created', 'note', note.id);
  res.status(201).json({ item: note });
}));

workRouter.put('/notes/:noteId', asyncHandler(async (req, res) => {
  const db = getDb();
  const noteId = id(req.params.noteId);
  const current = await db.one('SELECT * FROM notes WHERE id = $1', [noteId]);
  if (!current) throw new HttpError(404, 'یادداشت پیدا نشد.');
  if (!canManage(req, current)) throw new HttpError(403, 'شما اجازه ویرایش این یادداشت را ندارید.');
  const note = await db.one(
    'UPDATE notes SET title = $2, content = $3, updated_at = now() WHERE id = $1 RETURNING *',
    [noteId, required(req.body.title ?? current.title, 'عنوان یادداشت', 200), required(req.body.content ?? current.content, 'متن یادداشت', 10000)],
  );
  await audit(db, req, 'note.updated', 'note', noteId);
  res.json({ item: note });
}));

workRouter.delete('/notes/:noteId', asyncHandler(async (req, res) => {
  const db = getDb();
  const noteId = id(req.params.noteId);
  const current = await db.one('SELECT * FROM notes WHERE id = $1', [noteId]);
  if (!current) throw new HttpError(404, 'یادداشت پیدا نشد.');
  if (!canManage(req, current)) throw new HttpError(403, 'شما اجازه حذف این یادداشت را ندارید.');
  await db.query('DELETE FROM notes WHERE id = $1', [noteId]);
  await audit(db, req, 'note.deleted', 'note', noteId);
  res.json({ ok: true });
}));

workRouter.get('/notifications', asyncHandler(async (req, res) => {
  const rows = await getDb().query(
    'SELECT * FROM notifications WHERE user_id = $1 OR user_id IS NULL ORDER BY created_at DESC LIMIT 100',
    [req.user.id],
  );
  res.json({ items: rows });
}));

workRouter.post('/notifications/:notificationId/read', asyncHandler(async (req, res) => {
  const db = getDb();
  const notificationId = id(req.params.notificationId);
  const row = await db.one(
    'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND (user_id = $2 OR user_id IS NULL) RETURNING *',
    [notificationId, req.user.id],
  );
  if (!row) throw new HttpError(404, 'اعلان پیدا نشد.');
  res.json({ item: row });
}));

workRouter.get('/complaints', asyncHandler(async (req, res) => {
  const params = [];
  const clauses = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    clauses.push(`(x.subject ILIKE $1 OR x.description ILIKE $1 OR c.full_name ILIKE $1)`);
  }
  if (req.query.status) {
    params.push(req.query.status);
    clauses.push(`x.status = $${params.length}`);
  }
  const rows = await getDb().query(
    `SELECT x.*, c.full_name AS customer_name FROM complaints x LEFT JOIN customers c ON c.id = x.customer_id
     ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY x.created_at DESC LIMIT 300`, params,
  );
  res.json({ items: rows, total: rows.length });
}));

workRouter.post('/complaints', asyncHandler(async (req, res) => {
  const db = getDb();
  const customerId = req.body.customerId ? id(req.body.customerId) : null;
  if (customerId && !(await db.one('SELECT id FROM customers WHERE id = $1', [customerId]))) throw new HttpError(400, 'مشتری معتبر نیست.');
  const row = await db.one(
    `INSERT INTO complaints (customer_id, subject, description, created_by) VALUES ($1, $2, $3, $4) RETURNING *`,
    [customerId, required(req.body.subject, 'موضوع', 200), optionalText(req.body.description, 'شرح'), req.user.id],
  );
  await audit(db, req, 'complaint.created', 'complaint', row.id);
  res.status(201).json({ item: row });
}));

const updateComplaint = asyncHandler(async (req, res) => {
  const db = getDb();
  const complaintId = id(req.params.complaintId);
  const current = await db.one('SELECT * FROM complaints WHERE id = $1', [complaintId]);
  if (!current) throw new HttpError(404, 'شکایت پیدا نشد.');
  if (!['admin', 'manager'].includes(req.user.role) && Number(current.created_by) !== Number(req.user.id)) {
    throw new HttpError(403, 'شما اجازه تغییر این شکایت را ندارید.');
  }
  const status = req.body.status === undefined ? current.status : required(req.body.status, 'وضعیت', 30);
  if (!['open', 'in_progress', 'resolved'].includes(status)) throw new HttpError(400, 'وضعیت شکایت معتبر نیست.');
  const row = await db.one(
    'UPDATE complaints SET status = $2, subject = $3, description = $4 WHERE id = $1 RETURNING *',
    [complaintId, status, req.body.subject === undefined ? current.subject : required(req.body.subject, 'موضوع', 200),
      req.body.description === undefined ? current.description : optionalText(req.body.description, 'شرح')],
  );
  await audit(db, req, 'complaint.updated', 'complaint', complaintId, { status });
  res.json({ item: row });
});

workRouter.put('/complaints/:complaintId', updateComplaint);
workRouter.patch('/complaints/:complaintId', updateComplaint);
workRouter.delete('/complaints/:complaintId', requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const db = getDb();
  const complaintId = id(req.params.complaintId);
  const complaint = await db.one('DELETE FROM complaints WHERE id = $1 RETURNING id', [complaintId]);
  if (!complaint) throw new HttpError(404, 'شکایت پیدا نشد.');
  await audit(db, req, 'complaint.deleted', 'complaint', complaintId);
  res.json({ ok: true });
}));

workRouter.get('/contacts', asyncHandler(async (req, res) => {
  const params = [];
  const clauses = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    clauses.push(`(name ILIKE $1 OR phone ILIKE $1 OR company ILIKE $1 OR notes ILIKE $1)`);
  }
  const rows = await getDb().query(`SELECT * FROM contacts ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY name LIMIT 300`, params);
  res.json({ items: rows, total: rows.length });
}));

workRouter.post('/contacts', asyncHandler(async (req, res) => {
  const db = getDb();
  const row = await db.one(
    'INSERT INTO contacts (name, phone, company, notes, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [required(req.body.name, 'نام', 160), optionalText(req.body.phone, 'تلفن', 30), optionalText(req.body.company, 'شرکت', 160),
      optionalText(req.body.notes, 'یادداشت'), req.user.id],
  );
  await audit(db, req, 'contact.created', 'contact', row.id);
  res.status(201).json({ item: row });
}));

workRouter.put('/contacts/:contactId', asyncHandler(async (req, res) => {
  const db = getDb();
  const contactId = id(req.params.contactId);
  const current = await db.one('SELECT * FROM contacts WHERE id = $1', [contactId]);
  if (!current) throw new HttpError(404, 'مخاطب پیدا نشد.');
  if (!canManage(req, current)) throw new HttpError(403, 'شما اجازه ویرایش این مخاطب را ندارید.');
  const row = await db.one(
    `UPDATE contacts SET name = $2, phone = $3, company = $4, notes = $5 WHERE id = $1 RETURNING *`,
    [contactId, required(req.body.name ?? current.name, 'نام', 160),
      req.body.phone === undefined ? current.phone : optionalText(req.body.phone, 'تلفن', 30),
      req.body.company === undefined ? current.company : optionalText(req.body.company, 'شرکت', 160),
      req.body.notes === undefined ? current.notes : optionalText(req.body.notes, 'یادداشت')],
  );
  await audit(db, req, 'contact.updated', 'contact', contactId);
  res.json({ item: row });
}));

workRouter.delete('/contacts/:contactId', asyncHandler(async (req, res) => {
  const db = getDb();
  const contactId = id(req.params.contactId);
  const current = await db.one('SELECT * FROM contacts WHERE id = $1', [contactId]);
  if (!current) throw new HttpError(404, 'مخاطب پیدا نشد.');
  if (!canManage(req, current)) throw new HttpError(403, 'شما اجازه حذف این مخاطب را ندارید.');
  await db.query('DELETE FROM contacts WHERE id = $1', [contactId]);
  await audit(db, req, 'contact.deleted', 'contact', contactId);
  res.json({ ok: true });
}));
