import { useCallback, useEffect, useState } from 'react';
import { api, formatDate, jsonBody, statusLabel, toInputDateTime } from '../api';
import { EmptyState, ErrorMessage, Field, Icon, Loading, Modal, PageHeader, StatusBadge, useToast } from '../components';
import type { Row, User } from '../types';

export default function Tasks({ user }: { user: User }) {
  const [tasks, setTasks] = useState<Row[]>([]);
  const [notes, setNotes] = useState<Row[]>([]);
  const [users, setUsers] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [taskOpen, setTaskOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Row | null>(null);
  const [editingNote, setEditingNote] = useState<Row | null>(null);
  const [taskForm, setTaskForm] = useState<Row>({});
  const [noteForm, setNoteForm] = useState<Row>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const canManage = ['admin', 'manager'].includes(user.role);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [taskData, noteData] = await Promise.all([api<Row>('/tasks'), api<Row>('/notes')]);
      setTasks(taskData.items || []); setNotes(noteData.items || []);
      if (canManage) { const userData = await api<Row>('/auth/users'); setUsers(userData.users || []); }
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری وظایف.'); }
    finally { setLoading(false); }
  }, [canManage]);
  useEffect(() => { load(); }, [load]);

  const openTask = (task?: Row) => {
    setEditingTask(task || null);
    setTaskForm(task ? { title: task.title, description: task.description || '', priority: task.priority, dueDate: toInputDateTime(task.due_date), assigneeUserId: task.assignee_user_id || '', status: task.status } : { title: '', description: '', priority: 'normal', dueDate: '', assigneeUserId: '', status: 'todo' });
    setTaskOpen(true);
  };
  const saveTask = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try { await api(`/tasks${editingTask ? `/${editingTask.id}` : ''}`, { method: editingTask ? 'PUT' : 'POST', body: jsonBody(taskForm) }); toast('وظیفه ذخیره شد.'); setTaskOpen(false); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'ذخیره وظیفه ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const deleteTask = async (task: Row) => {
    if (!window.confirm('وظیفه حذف شود؟')) return;
    try { await api(`/tasks/${task.id}`, { method: 'DELETE' }); toast('وظیفه حذف شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'حذف ناموفق بود.', 'error'); }
  };
  const openNote = (note?: Row) => { setEditingNote(note || null); setNoteForm(note ? { title: note.title, content: note.content } : { title: '', content: '' }); setNoteOpen(true); };
  const saveNote = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try { await api(`/notes${editingNote ? `/${editingNote.id}` : ''}`, { method: editingNote ? 'PUT' : 'POST', body: jsonBody(noteForm) }); toast('یادداشت ذخیره شد.'); setNoteOpen(false); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'ذخیره یادداشت ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const deleteNote = async (note: Row) => {
    if (!window.confirm('یادداشت حذف شود؟')) return;
    try { await api(`/notes/${note.id}`, { method: 'DELETE' }); toast('یادداشت حذف شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'حذف ناموفق بود.', 'error'); }
  };

  return <section className="page">
    <PageHeader title="وظایف، یادداشت‌ها و ارتباطات" subtitle="پیگیری کارها و یادداشت‌های روزانه در کنار مخاطبان و شکایات" actions={<><button className="button button-secondary" onClick={() => openNote()}><Icon name="plus" size={17} />یادداشت</button><button className="button button-primary" onClick={() => openTask()}><Icon name="plus" size={17} />وظیفه جدید</button></>} />
    <div className="tab-bar glass"><button className="active">وظایف</button><a href="/contacts">مخاطبان تجاری</a><a href="/complaints">شکایات و پیشنهادها</a></div>
    {error && <ErrorMessage message={error} onRetry={load} />}
    {loading ? <Loading /> : <div className="two-column-layout"><div><div className="section-heading"><h2>وظایف</h2><span>{tasks.length} مورد</span></div>{tasks.length === 0 ? <EmptyState title="وظیفه‌ای ثبت نشده" description="اولین وظیفه را اضافه کنید." /> : <div className="task-list">{tasks.map((task) => <div className="task-card glass" key={task.id}><div className="task-card-header"><StatusBadge value={task.priority} label={task.priority === 'high' ? 'اولویت بالا' : task.priority === 'low' ? 'اولویت پایین' : 'اولویت عادی'} /><StatusBadge value={task.status} label={statusLabel(task.status)} /></div><h3>{task.title}</h3><p>{task.description}</p><small>{task.assignee_name ? `مسئول: ${task.assignee_name}` : 'بدون مسئول'} | مهلت: {formatDate(task.due_date, true)}</small><div className="row-actions"><button className="text-button" onClick={() => openTask(task)}>ویرایش</button>{(canManage || Number(task.created_by) === user.id) && <button className="icon-button danger" onClick={() => deleteTask(task)}><Icon name="trash" size={16} /></button>}</div></div>)}</div>}</div><div><div className="section-heading"><h2>یادداشت‌های سریع</h2><span>{notes.length} مورد</span></div>{notes.length === 0 ? <EmptyState title="یادداشتی وجود ندارد" description="نکات مهم روزانه را ثبت کنید." /> : <div className="note-list">{notes.map((note) => <div className="note-card glass" key={note.id}><h3>{note.title}</h3><p>{note.content}</p><div className="row-actions">{(canManage || Number(note.created_by) === user.id) && <button className="text-button" onClick={() => openNote(note)}>ویرایش</button>}{(canManage || Number(note.created_by) === user.id) && <button className="icon-button danger" onClick={() => deleteNote(note)}><Icon name="trash" size={16} /></button>}</div></div>)}</div>}</div></div>}
    {taskOpen && <Modal title={editingTask ? 'ویرایش وظیفه' : 'وظیفه جدید'} onClose={() => setTaskOpen(false)} wide><form className="form-grid" onSubmit={saveTask}><Field label="عنوان"><input required value={taskForm.title || ''} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} /></Field><Field label="توضیحات"><textarea rows={3} value={taskForm.description || ''} onChange={(event) => setTaskForm({ ...taskForm, description: event.target.value })} /></Field><div className="form-grid two-columns"><Field label="اولویت"><select value={taskForm.priority} onChange={(event) => setTaskForm({ ...taskForm, priority: event.target.value })}><option value="low">پایین</option><option value="normal">عادی</option><option value="high">بالا</option></select></Field><Field label="وضعیت"><select value={taskForm.status} onChange={(event) => setTaskForm({ ...taskForm, status: event.target.value })}><option value="todo">انجام‌نشده</option><option value="in_progress">در حال انجام</option><option value="done">انجام‌شده</option></select></Field><Field label="مهلت"><input type="datetime-local" value={taskForm.dueDate || ''} onChange={(event) => setTaskForm({ ...taskForm, dueDate: event.target.value })} /></Field><Field label="مسئول">{canManage ? <select value={taskForm.assigneeUserId || ''} onChange={(event) => setTaskForm({ ...taskForm, assigneeUserId: event.target.value })}><option value="">بدون مسئول</option>{users.map((item) => <option key={item.id} value={item.id}>{item.display_name}</option>)}</select> : <input value={taskForm.assigneeUserId || ''} disabled />}</Field></div><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setTaskOpen(false)}>انصراف</button><button className="button button-primary" disabled={saving}>ذخیره</button></div></form></Modal>}
    {noteOpen && <Modal title={editingNote ? 'ویرایش یادداشت' : 'یادداشت جدید'} onClose={() => setNoteOpen(false)}><form className="form-grid" onSubmit={saveNote}><Field label="عنوان"><input required value={noteForm.title || ''} onChange={(event) => setNoteForm({ ...noteForm, title: event.target.value })} /></Field><Field label="متن"><textarea required rows={6} value={noteForm.content || ''} onChange={(event) => setNoteForm({ ...noteForm, content: event.target.value })} /></Field><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setNoteOpen(false)}>انصراف</button><button className="button button-primary" disabled={saving}>ذخیره</button></div></form></Modal>}
  </section>;
}
