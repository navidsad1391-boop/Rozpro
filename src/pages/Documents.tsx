import { useCallback, useEffect, useState } from 'react';
import { api, formatDate, jsonBody } from '../api';
import { EmptyState, ErrorMessage, Field, Icon, Loading, Modal, PageHeader, useToast } from '../components';
import DownloadButton from '../DownloadButton';
import type { Row, User } from '../types';

function formatBytes(value: unknown) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} بایت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} کیلو بایت`;
  return `${(bytes / 1024 / 1024).toFixed(1)} مگابایت`;
}

export default function Documents({ user }: { user: User }) {
  const [documents, setDocuments] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [customers, setCustomers] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [form, setForm] = useState<Row>({ category: 'general', retentionDays: 30, sensitive: false, orderId: '', customerId: '' });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const canManage = ['admin', 'manager'].includes(user.role);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [documentData, orderData, customerData] = await Promise.all([api<Row>('/documents'), api<Row>('/orders?limit=100'), api<Row>('/customers?limit=100')]);
      setDocuments(documentData.items || []); setOrders(orderData.items || []); setCustomers(customerData.items || []);
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری اسناد.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openUpload = () => { setForm({ category: 'general', retentionDays: 30, sensitive: false, orderId: '', customerId: '' }); setFile(null); setUploadOpen(true); };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (!file) { toast('فایل را انتخاب کنید.', 'error'); return; }
    const body = new FormData();
    body.append('file', file); Object.entries(form).forEach(([key, value]) => body.append(key, String(value ?? '')));
    setSaving(true);
    try { await api('/documents', { method: 'POST', body }); toast('سند روی سرور ذخیره و metadata آن ثبت شد.'); setUploadOpen(false); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'آپلود ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const toggleArchive = async (document: Row) => {
    try { await api(`/documents/${document.id}/archive`, { method: 'PATCH', body: jsonBody({ archived: !document.archived_at }) }); toast(document.archived_at ? 'سند از آرشیو خارج شد.' : 'سند آرشیو شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'تغییر وضعیت سند ناموفق بود.', 'error'); }
  };
  const remove = async (document: Row) => {
    if (!window.confirm(`سند ${document.original_name} برای همیشه حذف شود؟`)) return;
    try { await api(`/documents/${document.id}`, { method: 'DELETE' }); toast('سند و فایل آن حذف شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'حذف سند ناموفق بود.', 'error'); }
  };

  return <section className="page">
    <PageHeader title="اسناد و فایل‌های مشتریان" subtitle="ذخیره امن فایل روی سرور، دسترسی کنترل‌شده و سیاست نگهداری" actions={<button className="button button-primary" onClick={openUpload}><Icon name="upload" size={17} />آپلود سند</button>} />
    {error && <ErrorMessage message={error} onRetry={load} />}
    {loading ? <Loading /> : documents.length === 0 ? <EmptyState title="سندی ثبت نشده" description="فایل مشتری را با اتصال به سفارش یا مشتری آپلود کنید." action={<button className="button button-primary" onClick={openUpload}>آپلود سند</button>} /> : <div className="table-card glass"><div className="table-scroll"><table><thead><tr><th>فایل</th><th>دسته</th><th>اتصال</th><th>حساسیت</th><th>حجم</th><th>تاریخ</th><th>عملیات</th></tr></thead><tbody>{documents.map((document) => <tr key={document.id}><td><strong>{document.original_name}</strong><small>{document.uploader_name || '—'}</small></td><td>{document.category}</td><td>{document.order_number || document.customer_name || '—'}</td><td>{document.sensitive ? 'حساس' : 'عادی'}</td><td>{formatBytes(document.size_bytes)}</td><td>{formatDate(document.created_at, true)}</td><td className="row-actions"><DownloadButton path={`/documents/${document.id}/download`} filename={document.original_name || 'document'} label={`دانلود ${document.original_name}`} className="icon-button" iconOnly /><button className="text-button" onClick={() => toggleArchive(document)}>{document.archived_at ? 'بازیابی' : 'آرشیو'}</button>{user.role === 'admin' && <button className="icon-button danger" onClick={() => remove(document)} title="حذف"><Icon name="trash" size={17} /></button>}</td></tr>)}</tbody></table></div></div>}
    {uploadOpen && <Modal title="آپلود سند" onClose={() => setUploadOpen(false)} wide><form className="form-grid" onSubmit={submit}><Field label="فایل"><input type="file" required onChange={(event) => setFile(event.target.files?.[0] || null)} /></Field><div className="form-grid two-columns"><Field label="دسته سند"><input required value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></Field><Field label="مدت نگهداری (روز)"><input type="number" min="1" max="3650" value={form.retentionDays} onChange={(event) => setForm({ ...form, retentionDays: event.target.value })} /></Field><Field label="سفارش مرتبط"><select value={form.orderId} onChange={(event) => setForm({ ...form, orderId: event.target.value })}><option value="">بدون اتصال</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.order_number}</option>)}</select></Field><Field label="مشتری مرتبط"><select value={form.customerId} onChange={(event) => setForm({ ...form, customerId: event.target.value })}><option value="">بدون اتصال</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.full_name}</option>)}</select></Field></div>{canManage && <label className="check-label"><input type="checkbox" checked={Boolean(form.sensitive)} onChange={(event) => setForm({ ...form, sensitive: event.target.checked })} />سند حساس است (فقط مدیر/مدیر ارشد)</label>}<p className="form-hint">حداکثر حجم فایل ۲۰ مگابایت است. فایل‌ها در storage سرور ذخیره می‌شوند؛ backup آن‌ها جداگانه باید انجام شود.</p><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setUploadOpen(false)}>انصراف</button><button className="button button-primary" disabled={saving}>{saving ? 'در حال آپلود…' : 'آپلود و ثبت'}</button></div></form></Modal>}
  </section>;
}
