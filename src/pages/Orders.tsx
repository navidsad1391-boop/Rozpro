import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, formatMoney, formatDate, jsonBody, statusLabel, statusLabels, toInputDateTime } from '../api';
import { EmptyState, ErrorMessage, Field, Icon, Loading, Modal, PageHeader, StatusBadge, useToast } from '../components';
import type { Row } from '../types';

const emptyItem = () => ({ serviceId: '', quantity: 1 });
const statusOptions = ['registered', 'pending', 'in_progress', 'ready', 'completed', 'cancelled'];

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}

export default function Orders() {
  const [orders, setOrders] = useState<Row[]>([]);
  const [services, setServices] = useState<Row[]>([]);
  const [customers, setCustomers] = useState<Row[]>([]);
  const [employees, setEmployees] = useState<Row[]>([]);
  const [cashboxes, setCashboxes] = useState<Row[]>([]);
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('search') || '');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [form, setForm] = useState<Row>({});
  const [items, setItems] = useState<Row[]>([emptyItem()]);
  const [detail, setDetail] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentCashboxId, setPaymentCashboxId] = useState('');
  const toast = useToast();

  const loadOrders = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams(); if (search) params.set('search', search); if (status) params.set('status', status);
      const data = await api<Row>(`/orders?${params}`); setOrders(data.items || []);
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری سفارش‌ها.'); }
    finally { setLoading(false); }
  }, [search, status]);

  const loadOptions = useCallback(async () => {
    try {
      const [serviceData, customerData, employeeData, cashboxData] = await Promise.all([
        api<Row>('/services?limit=100'), api<Row>('/customers?limit=100'), api<Row>('/employees'), api<Row>('/cashboxes'),
      ]);
      setServices((serviceData.items || []).filter((item: Row) => item.active));
      setCustomers((customerData.items || []).filter((item: Row) => !item.archived));
      setEmployees((employeeData.items || []).filter((item: Row) => item.active));
      setCashboxes((cashboxData.items || []).filter((item: Row) => !item.closed_at));
    } catch (err) { toast(err instanceof Error ? err.message : 'خطا در بارگذاری گزینه‌ها.', 'error'); }
  }, [toast]);

  useEffect(() => { const timer = window.setTimeout(loadOrders, search ? 200 : 0); return () => window.clearTimeout(timer); }, [loadOrders, search]);
  useEffect(() => { loadOptions(); }, [loadOptions]);

  const openCreate = () => {
    setEditing(null); setForm({ customerId: '', employeeId: '', discount: 0, deposit: 0, paymentMethod: 'cash', cashboxId: cashboxes[0]?.id || '', dueDate: '', notes: '' });
    setItems([emptyItem()]); setFormOpen(true);
  };

  const openEdit = async (order: Row) => {
    try {
      const data = await api<Row>(`/orders/${order.id}`); setEditing(order);
      setForm({ customerId: order.customer_id || '', employeeId: order.employee_id || '', discount: Number(order.discount), deposit: Number(order.deposit), paymentMethod: 'cash', cashboxId: cashboxes[0]?.id || '', dueDate: toInputDateTime(order.due_date), notes: order.notes || '' });
      setItems(data.items?.length ? data.items.map((item: Row) => ({ serviceId: item.service_id, quantity: item.quantity })) : [emptyItem()]);
      setFormOpen(true);
    } catch (err) { toast(err instanceof Error ? err.message : 'خطا در بارگذاری سفارش.', 'error'); }
  };

  const closeForm = () => { setFormOpen(false); setEditing(null); setItems([emptyItem()]); };
  const changeForm = (name: string, value: unknown) => setForm((current) => ({ ...current, [name]: value }));
  const changeItem = (index: number, name: string, value: unknown) => setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [name]: value } : item));
  const addItem = () => setItems((current) => [...current, emptyItem()]);
  const removeItem = (index: number) => setItems((current) => current.length === 1 ? [emptyItem()] : current.filter((_item, itemIndex) => itemIndex !== index));

  const estimate = useMemo(() => {
    const subtotal = items.reduce((sum, item) => {
      const service = services.find((row) => String(row.id) === String(item.serviceId));
      return sum + (service ? Number(service.price) * Number(item.quantity || 0) : 0);
    }, 0);
    const discount = Number(form.discount || 0);
    return { subtotal, total: Math.max(0, subtotal - discount) };
  }, [items, services, form.discount]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (items.some((item) => !item.serviceId || Number(item.quantity) < 1)) { toast('برای همه اقلام خدمت و تعداد معتبر انتخاب کنید.', 'error'); return; }
    setSaving(true);
    try {
      const payload: Row = { ...form, items: items.map((item) => ({ serviceId: Number(item.serviceId), quantity: Number(item.quantity) })) };
      if (editing && Number(editing.deposit) > 0) delete payload.items;
      await api(`/orders${editing ? `/${editing.id}` : ''}`, { method: editing ? 'PUT' : 'POST', body: jsonBody(payload) });
      toast(editing ? 'سفارش به‌روزرسانی شد.' : 'سفارش ثبت شد و بیعانه در صندوق لحاظ شد.'); closeForm(); await loadOrders();
    } catch (err) { toast(err instanceof Error ? err.message : 'خطا در ثبت سفارش.', 'error'); }
    finally { setSaving(false); }
  };

  const openDetail = async (order: Row) => {
    try {
      const data = await api<Row>(`/orders/${order.id}`);
      setDetail(data);
      setPaymentAmount(String(Math.max(0, Number(data.item.total) - Number(data.item.deposit))));
      setPaymentCashboxId(String(cashboxes[0]?.id || ''));
    } catch (err) { toast(err instanceof Error ? err.message : 'خطا در بارگذاری جزئیات.', 'error'); }
  };
  const changeStatus = async (orderId: number, nextStatus: string) => {
    try {
      await api<Row>(`/orders/${orderId}/status`, { method: 'PATCH', body: jsonBody({ status: nextStatus }) });
      const refreshed = await api<Row>(`/orders/${orderId}`);
      toast('وضعیت سفارش ذخیره شد.'); setDetail(refreshed); await loadOrders();
    } catch (err) { toast(err instanceof Error ? err.message : 'تغییر وضعیت ناموفق بود.', 'error'); }
  };
  const cancelOrder = async (orderId: number) => {
    if (!window.confirm('سفارش لغو شود؟ اگر بیعانه دارد، بازپرداخت آن در صندوق ثبت می‌شود.')) return;
    await changeStatus(orderId, 'cancelled');
  };
  const payOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail?.item) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) { toast('مبلغ معتبر وارد کنید.', 'error'); return; }
    setSaving(true);
    try {
      const data = await api<Row>(`/orders/${detail.item.id}/payments`, { method: 'POST', body: jsonBody({ amount, method: paymentMethod, cashboxId: Number(paymentCashboxId) }) });
      setDetail((current) => current ? { ...current, item: data.item, transactions: [...(current.transactions || []), data.transaction] } : current);
      setPaymentAmount('0');
      toast('دریافت سفارش و موجودی صندوق ثبت شد.');
      await loadOrders();
    } catch (err) { toast(err instanceof Error ? err.message : 'ثبت دریافت ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const printReceipt = () => {
    if (!detail?.item) return;
    const order = detail.item;
    const rows = (detail.items || []).map((item: Row) => `<tr><td>${escapeHtml(item.service_name)}</td><td>${item.quantity}</td><td>${formatMoney(item.unit_price)}</td><td>${formatMoney(item.line_total)}</td></tr>`).join('');
    const frame = document.createElement('iframe'); frame.style.position = 'fixed'; frame.style.right = '0'; frame.style.bottom = '0'; frame.style.width = '0'; frame.style.height = '0'; frame.style.border = '0';
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>رسید ${escapeHtml(order.order_number)}</title><style>body{font-family:Tahoma,Arial;padding:30px;color:#222}table{width:100%;border-collapse:collapse;margin:20px 0}td,th{border:1px solid #ccc;padding:10px;text-align:right}th{background:#f3efff}.total{font-size:20px;font-weight:bold}</style></head><body><h1>ROSE NET</h1><h2>رسید سفارش ${escapeHtml(order.order_number)}</h2><p>مشتری: ${escapeHtml(order.customer_name || 'بدون مشتری')}</p><p>تاریخ: ${formatDate(order.created_at, true)}</p><table><thead><tr><th>خدمت</th><th>تعداد</th><th>قیمت واحد</th><th>جمع</th></tr></thead><tbody>${rows}</tbody></table><p class="total">مبلغ قابل پرداخت: ${formatMoney(order.total)}</p><p>بیعانه: ${formatMoney(order.deposit)} | مانده: ${formatMoney(Number(order.total) - Number(order.deposit))}</p><p>وضعیت: ${statusLabel(order.status)}</p></body></html>`);
    doc.close(); frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); window.setTimeout(() => frame.remove(), 1000); };
  };

  return <section className="page">
    <PageHeader title="مدیریت سفارش‌ها" subtitle="از ثبت خدمت تا تحویل و بازپرداخت، همه در یک جریان متصل" actions={<button className="button button-primary" onClick={openCreate}><Icon name="plus" size={17} />ایجاد سفارش</button>} />
    <div className="toolbar glass"><div className="input-with-icon"><Icon name="search" size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="شماره سفارش، مشتری یا توضیح…" /></div><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">همه وضعیت‌ها</option>{statusOptions.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select></div>
    {error && <ErrorMessage message={error} onRetry={loadOrders} />}
    {loading ? <Loading /> : orders.length === 0 ? <EmptyState title="سفارشی وجود ندارد" description="با دکمه ایجاد سفارش، اولین سفارش واقعی را ثبت کنید." action={<button className="button button-primary" onClick={openCreate}>ایجاد سفارش</button>} /> : <div className="table-card glass"><div className="table-scroll"><table><thead><tr><th>شماره سفارش</th><th>مشتری</th><th>مبلغ</th><th>مانده</th><th>وضعیت</th><th>تحویل</th><th>عملیات</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td><strong>{order.order_number}</strong></td><td>{order.customer_name || '—'}</td><td>{formatMoney(order.total)}</td><td>{formatMoney(Number(order.total) - Number(order.deposit))}</td><td><StatusBadge value={order.status} label={statusLabel(order.status)} /></td><td>{formatDate(order.due_date)}</td><td className="row-actions"><button className="text-button" onClick={() => openDetail(order)}>جزئیات</button>{!['completed', 'cancelled'].includes(order.status) && <button className="icon-button" title="ویرایش" onClick={() => openEdit(order)}><Icon name="edit" size={17} /></button>}</td></tr>)}</tbody></table></div></div>}

    {formOpen && <Modal title={editing ? `ویرایش ${editing.order_number}` : 'ایجاد سفارش'} onClose={closeForm} wide><form onSubmit={submit} className="form-grid order-form">
      <div className="form-grid two-columns"><Field label="مشتری"><select value={form.customerId || ''} onChange={(event) => changeForm('customerId', event.target.value)}><option value="">بدون مشتری</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.full_name} ({customer.customer_code})</option>)}</select></Field><Field label="مسئول انجام"><select value={form.employeeId || ''} onChange={(event) => changeForm('employeeId', event.target.value)}><option value="">بدون انتساب</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}</select></Field></div>
      <div className="items-editor"><div className="card-title"><h3>اقلام سفارش</h3><button type="button" className="text-button" onClick={addItem}><Icon name="plus" size={15} />افزودن خدمت</button></div>{items.map((item, index) => <div className="item-row" key={index}><select value={item.serviceId} disabled={Boolean(editing && Number(editing.deposit) > 0)} onChange={(event) => changeItem(index, 'serviceId', event.target.value)}><option value="">انتخاب خدمت</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name} — {formatMoney(service.price)}</option>)}</select><input type="number" min="1" value={item.quantity} disabled={Boolean(editing && Number(editing.deposit) > 0)} onChange={(event) => changeItem(index, 'quantity', event.target.value)} aria-label="تعداد" /><button type="button" className="icon-button danger" onClick={() => removeItem(index)} aria-label="حذف قلم"><Icon name="trash" size={16} /></button></div>)}{editing && Number(editing.deposit) > 0 && <small className="form-hint">اقلام پس از ثبت بیعانه قفل شده‌اند.</small>}</div>
      <div className="form-grid two-columns"><Field label="تخفیف"><input type="number" min="0" value={form.discount ?? 0} onChange={(event) => changeForm('discount', event.target.value)} /></Field><Field label="بیعانه اولیه"><input type="number" min="0" value={form.deposit ?? 0} disabled={Boolean(editing)} onChange={(event) => changeForm('deposit', event.target.value)} /></Field><Field label="تاریخ تحویل"><input type="datetime-local" value={form.dueDate || ''} onChange={(event) => changeForm('dueDate', event.target.value)} /></Field><Field label="روش دریافت بیعانه"><select value={form.paymentMethod || 'cash'} onChange={(event) => changeForm('paymentMethod', event.target.value)}>{Object.entries(statusLabels).filter(([key]) => ['cash', 'card', 'transfer', 'other'].includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field><Field label="صندوق بیعانه"><select value={form.cashboxId || ''} onChange={(event) => changeForm('cashboxId', event.target.value)}><option value="">صندوق پیش‌فرض</option>{cashboxes.map((box) => <option key={box.id} value={box.id}>{box.name} — موجودی {formatMoney(box.balance)}</option>)}</select></Field><Field label="توضیحات"><input value={form.notes || ''} onChange={(event) => changeForm('notes', event.target.value)} /></Field></div>
      <div className="order-summary"><span>جمع اقلام: <strong>{formatMoney(estimate.subtotal)}</strong></span><span>مبلغ پس از تخفیف: <strong>{formatMoney(estimate.total)}</strong></span></div><div className="form-actions"><button type="button" className="button button-secondary" onClick={closeForm}>انصراف</button><button className="button button-primary" disabled={saving}>{saving ? 'در حال ذخیره…' : 'ذخیره سفارش'}</button></div>
    </form></Modal>}

    {detail && <Modal title={`سفارش ${detail.item.order_number}`} onClose={() => setDetail(null)} wide><div className="detail-grid"><div><h3>اطلاعات سفارش</h3><p>مشتری: <strong>{detail.item.customer_name || '—'}</strong></p><p>مسئول: <strong>{detail.item.employee_name || '—'}</strong></p><p>وضعیت: <StatusBadge value={detail.item.status} label={statusLabel(detail.item.status)} /></p><p>مبلغ: <strong>{formatMoney(detail.item.total)}</strong> | دریافتی: <strong>{formatMoney(detail.item.deposit)}</strong> | مانده: <strong>{formatMoney(Math.max(0, Number(detail.item.total) - Number(detail.item.deposit)))}</strong></p></div><div><h3>تغییر وضعیت</h3><select value={detail.item.status} disabled={['completed', 'cancelled'].includes(detail.item.status)} onChange={(event) => changeStatus(detail.item.id, event.target.value)}>{statusOptions.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select>{!['completed', 'cancelled'].includes(detail.item.status) && <button className="button button-danger" onClick={() => cancelOrder(detail.item.id)}>لغو سفارش</button>}<button className="button button-secondary" onClick={printReceipt}><Icon name="download" size={16} />چاپ رسید</button></div></div><h3>اقلام</h3><div className="table-scroll"><table><thead><tr><th>خدمت</th><th>تعداد</th><th>قیمت واحد</th><th>جمع</th></tr></thead><tbody>{detail.items?.map((item: Row) => <tr key={item.id}><td>{item.service_name}</td><td>{item.quantity}</td><td>{formatMoney(item.unit_price)}</td><td>{formatMoney(item.line_total)}</td></tr>)}</tbody></table></div><h3>سابقه وضعیت</h3><div className="timeline">{detail.history?.map((entry: Row) => <div key={entry.id}><span>{statusLabel(entry.to_status)}</span><small>{formatDate(entry.created_at, true)}</small></div>)}</div>{detail.item.status !== 'cancelled' && Number(detail.item.total) > Number(detail.item.deposit) && <div className="payment-panel"><h3>دریافت مانده</h3><form onSubmit={payOrder} className="form-grid two-columns"><Field label="مبلغ دریافت"><input type="number" min="0.01" max={Number(detail.item.total) - Number(detail.item.deposit)} step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} required /></Field><Field label="روش دریافت"><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="cash">نقدی</option><option value="card">کارت‌خوان</option><option value="transfer">انتقال بانکی</option><option value="other">سایر</option></select></Field><Field label="صندوق"><select value={paymentCashboxId} onChange={(event) => setPaymentCashboxId(event.target.value)} required>{cashboxes.map((box) => <option key={box.id} value={box.id}>{box.name} — موجودی {formatMoney(box.balance)}</option>)}</select></Field><button className="button button-primary" disabled={saving || !paymentCashboxId}>{saving ? 'در حال ثبت…' : 'ثبت دریافت'}</button></form></div>}<h3>تراکنش‌های متصل</h3><div className="mini-list">{detail.transactions?.map((transaction: Row) => <div key={transaction.id}><span>{transaction.description}</span><strong>{formatMoney(transaction.amount)}</strong></div>)}</div></Modal>}
  </section>;
}
