import { ReactNode, useCallback, useEffect, useState } from 'react';
import { api, formatDate, jsonBody, statusLabel, toInputDate, toInputDateTime } from '../api';
import { EmptyState, ErrorMessage, Field, Icon, Loading, Modal, PageHeader, useToast } from '../components';
import type { Row, User } from '../types';

export type FieldConfig = {
  name: string;
  label: string;
  key?: string;
  type?: 'text' | 'number' | 'textarea' | 'checkbox' | 'select' | 'date' | 'datetime-local';
  required?: boolean;
  options?: Array<{ value: string | number; label: string }>;
  createOnly?: boolean;
  min?: number;
  step?: number;
  placeholder?: string;
};

export type ResourceConfig = {
  endpoint: string;
  title: string;
  subtitle?: string;
  searchPlaceholder?: string;
  fields: FieldConfig[];
  columns: Array<{ label: string; key: string; render?: (row: Row) => ReactNode }>;
  defaults?: Row;
  deleteLabel?: string;
  readOnly?: boolean;
  writeRoles?: User['role'][];
  deleteRoles?: User['role'][];
  canEdit?: (row: Row, user: User) => boolean;
  canDelete?: (row: Row, user: User) => boolean;
  archivedFilter?: boolean;
  loadOptions?: () => Promise<Record<string, Array<{ value: string | number; label: string }>>>;
  actions?: (row: Row, reload: () => void) => ReactNode;
};

export default function ResourcePage({ config, user }: { config: ResourceConfig; user?: User }) {
  const [items, setItems] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('search') || '');
  const [showArchived, setShowArchived] = useState(false);
  const [options, setOptions] = useState<Record<string, Array<{ value: string | number; label: string }>>>({});
  const [editing, setEditing] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<Row>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const hasRole = (roles?: User['role'][]) => !roles || Boolean(user && roles.includes(user.role));
  const canWrite = !config.readOnly && Boolean(user) && hasRole(config.writeRoles);
  const canEdit = (row: Row) => canWrite && Boolean(user && (!config.canEdit || config.canEdit(row, user)));
  const canDelete = (row: Row) => canWrite && hasRole(config.deleteRoles) && Boolean(user && (!config.canDelete || config.canDelete(row, user)));
  const canRestore = (row: Row) => canWrite && hasRole(config.deleteRoles) && Boolean(user && (!config.canDelete || config.canDelete(row, user)));

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (config.archivedFilter && showArchived) params.set('archived', 'true');
      const data = await api<Row>(`${config.endpoint}${params.size ? `?${params}` : ''}`);
      setItems(data.items || []); setTotal(Number(data.total ?? data.items?.length ?? 0));
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری.'); }
    finally { setLoading(false); }
  }, [config.endpoint, config.archivedFilter, search, showArchived]);

  useEffect(() => { const timer = window.setTimeout(load, search ? 200 : 0); return () => window.clearTimeout(timer); }, [load, search]);
  useEffect(() => {
    if (!config.loadOptions) return;
    config.loadOptions().then(setOptions).catch(() => {});
  }, [config.loadOptions]);

  const openCreate = () => {
    const initial: Row = { ...(config.defaults || {}) };
    config.fields.forEach((field) => {
      if (initial[field.name] === undefined) initial[field.name] = field.type === 'checkbox' ? false : field.type === 'select' ? '' : '';
    });
    setForm(initial); setCreating(true); setEditing(null);
  };

  const openEdit = (row: Row) => {
    const initial: Row = {};
    config.fields.forEach((field) => {
      if (field.createOnly) return;
      const value = row[field.key || field.name];
      if (field.type === 'date') initial[field.name] = toInputDate(value);
      else if (field.type === 'datetime-local') initial[field.name] = toInputDateTime(value);
      else initial[field.name] = value ?? (field.type === 'checkbox' ? false : '');
    });
    setForm(initial); setEditing(row); setCreating(false);
  };

  const close = () => { setCreating(false); setEditing(null); setForm({}); };
  const change = (name: string, value: unknown) => setForm((current) => ({ ...current, [name]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    for (const field of config.fields) {
      if (field.required && editing && field.createOnly) continue;
      if (field.required && (form[field.name] === '' || form[field.name] === null || form[field.name] === undefined)) {
        toast(`${field.label} را تکمیل کنید.`, 'error'); return;
      }
    }
    setSaving(true);
    try {
      const payload = { ...form };
      if (editing) config.fields.filter((field) => field.createOnly).forEach((field) => delete payload[field.name]);
      await api(`${config.endpoint}${editing ? `/${editing.id}` : ''}`, { method: editing ? 'PUT' : 'POST', body: jsonBody(payload) });
      toast(editing ? 'تغییرات ذخیره شد.' : 'رکورد جدید ثبت شد.'); close(); await load();
    } catch (err) { toast(err instanceof Error ? err.message : 'خطا در ذخیره.', 'error'); }
    finally { setSaving(false); }
  };

  const remove = async (row: Row) => {
    if (!window.confirm(config.deleteLabel || 'آیا از حذف این رکورد مطمئن هستید؟')) return;
    try {
      await api(`${config.endpoint}/${row.id}`, { method: 'DELETE' });
      toast('رکورد با موفقیت حذف/آرشیو شد.'); await load();
    } catch (err) { toast(err instanceof Error ? err.message : 'خطا در حذف.', 'error'); }
  };

  const restore = async (row: Row) => {
    try { await api(`${config.endpoint}/${row.id}/restore`, { method: 'POST' }); toast('مشتری از آرشیو خارج شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'خطا در بازیابی.', 'error'); }
  };

  const modalOpen = creating || Boolean(editing);
  return <section className="page">
    <PageHeader title={config.title} subtitle={config.subtitle} actions={canWrite && <button className="button button-primary" onClick={openCreate}><Icon name="plus" size={17} />افزودن جدید</button>} />
    <div className="toolbar glass"><div className="input-with-icon"><Icon name="search" size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={config.searchPlaceholder || 'جست‌وجو…'} /></div>{config.archivedFilter && <label className="check-label"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />نمایش آرشیو</label>}<span className="toolbar-count">{total} رکورد</span></div>
    {error && <ErrorMessage message={error} onRetry={load} />}
    {loading ? <Loading /> : items.length === 0 ? <EmptyState title="موردی پیدا نشد" description="برای شروع، رکورد جدید اضافه کنید یا عبارت جست‌وجو را تغییر دهید." action={canWrite && <button className="button button-primary" onClick={openCreate}>افزودن جدید</button>} /> : <div className="table-card glass"><div className="table-scroll"><table><thead><tr>{config.columns.map((column) => <th key={column.key}>{column.label}</th>)}<th>عملیات</th></tr></thead><tbody>{items.map((row) => <tr key={row.id}>{config.columns.map((column) => <td key={column.key} data-label={column.label}>{column.render ? column.render(row) : row[column.key] ?? '—'}</td>)}<td className="row-actions">{canWrite && config.actions?.(row, load)}{canEdit(row) && <button className="icon-button" title="ویرایش" onClick={() => openEdit(row)}><Icon name="edit" size={17} /></button>}{config.archivedFilter && row.archived ? (canRestore(row) && <button className="text-button" onClick={() => restore(row)}>بازیابی</button>) : (canDelete(row) && <button className="icon-button danger" title={config.deleteLabel || 'حذف'} onClick={() => remove(row)}><Icon name="trash" size={17} /></button>)}</td></tr>)}</tbody></table></div></div>}
    {modalOpen && <Modal title={editing ? `ویرایش ${config.title}` : `افزودن ${config.title}`} onClose={close} wide><form onSubmit={submit} className="form-grid">{config.fields.filter((field) => !editing || !field.createOnly).map((field) => <Field key={field.name} label={field.label}>{field.type === 'textarea' ? <textarea value={form[field.name] || ''} onChange={(event) => change(field.name, event.target.value)} required={field.required} rows={4} placeholder={field.placeholder} /> : field.type === 'select' ? <select value={form[field.name] ?? ''} onChange={(event) => change(field.name, event.target.value)} required={field.required}><option value="">انتخاب کنید</option>{(field.options || options[field.name] || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : field.type === 'checkbox' ? <input className="checkbox-input" type="checkbox" checked={Boolean(form[field.name])} onChange={(event) => change(field.name, event.target.checked)} /> : <input type={field.type || 'text'} value={form[field.name] ?? ''} onChange={(event) => change(field.name, event.target.value)} required={field.required} min={field.min} step={field.step} placeholder={field.placeholder} />}</Field>)}<div className="form-actions"><button type="button" className="button button-secondary" onClick={close}>انصراف</button><button className="button button-primary" disabled={saving}>{saving ? 'در حال ذخیره…' : 'ذخیره'}</button></div></form></Modal>}
  </section>;
}

export const dateColumn = (key: string, withTime = false) => (row: Row) => formatDate(row[key], withTime);
export { statusLabel };
