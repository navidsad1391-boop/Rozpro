import { useCallback, useEffect, useState } from 'react';
import { api, formatMoney, formatDate, jsonBody, statusLabel, toInputDateTime } from '../api';
import { EmptyState, ErrorMessage, Field, Icon, Loading, Modal, PageHeader, StatusBadge, useToast } from '../components';
import type { Row, User } from '../types';

export default function Finance({ user }: { user: User }) {
  const [cashboxes, setCashboxes] = useState<Row[]>([]);
  const [transactions, setTransactions] = useState<Row[]>([]);
  const [customers, setCustomers] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [report, setReport] = useState<Row | null>(null);
  const [period, setPeriod] = useState('month');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [transactionOpen, setTransactionOpen] = useState(false);
  const [boxOpen, setBoxOpen] = useState(false);
  const [form, setForm] = useState<Row>({});
  const [boxForm, setBoxForm] = useState<Row>({ name: '', openingBalance: 0 });
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const canManage = ['admin', 'manager'].includes(user.role);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [boxData, transactionData, customerData, orderData, reportData] = await Promise.all([
        api<Row>('/cashboxes'), api<Row>('/transactions?limit=100'), api<Row>('/customers?limit=100'),
        api<Row>('/orders?limit=100'), api<Row>(`/reports/finance?period=${period}`),
      ]);
      setCashboxes(boxData.items || []); setTransactions(transactionData.items || []);
      setCustomers(customerData.items || []); setOrders(orderData.items || []); setReport(reportData.report);
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری اطلاعات مالی.'); }
    finally { setLoading(false); }
  }, [period]);
  useEffect(() => { load(); }, [load]);

  const openTransaction = () => {
    setForm({ type: 'income', amount: '', category: '', method: 'cash', cashboxId: cashboxes.find((box) => !box.closed_at)?.id || '', description: '', occurredAt: toInputDateTime(new Date()), customerId: '', orderId: '' });
    setTransactionOpen(true);
  };
  const change = (name: string, value: unknown) => setForm((current) => ({ ...current, [name]: value }));
  const submitTransaction = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try {
      await api('/transactions', { method: 'POST', body: jsonBody(form) }); toast('تراکنش ثبت شد و موجودی صندوق به‌روز شد.'); setTransactionOpen(false); await load();
    } catch (err) { toast(err instanceof Error ? err.message : 'خطا در ثبت تراکنش.', 'error'); }
    finally { setSaving(false); }
  };
  const voidTransaction = async (transaction: Row) => {
    const reason = window.prompt('دلیل ابطال تراکنش را وارد کنید:');
    if (!reason?.trim()) return;
    try { await api(`/transactions/${transaction.id}/void`, { method: 'POST', body: jsonBody({ reason }) }); toast('تراکنش با سابقه ابطال شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'ابطال ناموفق بود.', 'error'); }
  };
  const submitBox = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try { await api('/cashboxes', { method: 'POST', body: jsonBody(boxForm) }); toast('صندوق جدید ایجاد شد.'); setBoxOpen(false); setBoxForm({ name: '', openingBalance: 0 }); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'خطا در ایجاد صندوق.', 'error'); }
    finally { setSaving(false); }
  };
  const closeBox = async (box: Row) => {
    const counted = window.prompt(`موجودی واقعی شمارش‌شده برای ${box.name} را وارد کنید:`, String(box.balance || 0));
    if (counted === null) return;
    if (!Number.isFinite(Number(counted)) || Number(counted) < 0) { toast('موجودی شمارش‌شده معتبر نیست.', 'error'); return; }
    try { await api(`/cashboxes/${box.id}/close`, { method: 'POST', body: jsonBody({ countedBalance: Number(counted) }) }); toast('صندوق و مغایرت احتمالی ثبت شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'بستن صندوق ناموفق بود.', 'error'); }
  };
  const reopenBox = async (box: Row) => {
    try { await api(`/cashboxes/${box.id}/reopen`, { method: 'POST' }); toast('صندوق باز شد.'); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'بازکردن صندوق ناموفق بود.', 'error'); }
  };

  return <section className="page">
    <PageHeader title="صندوق و حسابداری" subtitle="دریافت، پرداخت، موجودی و سود و زیان بر اساس رکوردهای واقعی" actions={canManage && <><button className="button button-secondary" onClick={() => setBoxOpen(true)}><Icon name="plus" size={17} />صندوق جدید</button><button className="button button-primary" onClick={openTransaction}><Icon name="plus" size={17} />ثبت تراکنش</button></>} />
    <div className="report-period glass"><label>دوره گزارش</label><select value={period} onChange={(event) => setPeriod(event.target.value)}><option value="day">امروز</option><option value="month">این ماه</option><option value="year">امسال</option></select><a className="button button-secondary" href="/api/reports/export?type=transactions&format=excel" download><Icon name="download" size={16} />Excel تراکنش‌ها</a><a className="button button-secondary" href="/api/reports/export?type=transactions&format=pdf" download><Icon name="download" size={16} />PDF تراکنش‌ها</a></div>
    {error && <ErrorMessage message={error} onRetry={load} />}
    {loading ? <Loading /> : <>
      <div className="metrics-grid finance-metrics">{report && <><Metric label="فروش دوره" value={formatMoney(report.sales)} /><Metric label="دریافت صندوق" value={formatMoney(report.income)} /><Metric label="هزینه‌ها" value={formatMoney(report.expenses)} /><Metric label="سود و زیان" value={formatMoney(report.profit)} tone={Number(report.profit) < 0 ? 'negative' : 'positive'} /></>}</div>
      <div className="section-heading"><h2>صندوق‌ها</h2><span>موجودی = موجودی اولیه + دریافت − پرداخت</span></div>
      <div className="cashbox-grid">{cashboxes.map((box) => <div className="cashbox-card glass" key={box.id}><div className="card-title"><h3>{box.name}</h3><StatusBadge value={box.closed_at ? 'cancelled' : 'active'} label={box.closed_at ? 'بسته' : 'باز'} /></div><strong className="cash-balance">{formatMoney(box.balance)}</strong><small>موجودی اولیه: {formatMoney(box.opening_balance)}</small>{box.closed_at && <small>شمارش نهایی: {formatMoney(box.closing_balance)} | مغایرت: {formatMoney(box.closing_difference)}</small>}{canManage && <div className="row-actions">{!box.closed_at ? <button className="text-button" onClick={() => closeBox(box)}>بستن صندوق</button> : user.role === 'admin' && <button className="text-button" onClick={() => reopenBox(box)}>بازکردن صندوق</button>}</div>}</div>)}</div>
      <div className="section-heading"><h2>دفتر تراکنش‌ها</h2><span>{transactions.length} رکورد اخیر</span></div>
      {transactions.length === 0 ? <EmptyState title="تراکنشی ثبت نشده" description="دریافت یا پرداخت جدید را ثبت کنید." /> : <div className="table-card glass"><div className="table-scroll"><table><thead><tr><th>شرح</th><th>نوع</th><th>مبلغ</th><th>روش</th><th>صندوق</th><th>تاریخ</th><th>عملیات</th></tr></thead><tbody>{transactions.map((transaction) => <tr key={transaction.id}><td><strong>{transaction.description || transaction.category}</strong>{transaction.order_number && <small>سفارش {transaction.order_number}</small>}</td><td><StatusBadge value={transaction.type} label={statusLabel(transaction.type)} /></td><td className={transaction.type === 'income' ? 'text-green' : 'text-rose'}>{transaction.type === 'income' ? '+' : '−'}{formatMoney(transaction.amount)}</td><td>{statusLabel(transaction.method)}</td><td>{transaction.cashbox_name}</td><td>{formatDate(transaction.occurred_at, true)}</td><td className="row-actions">{canManage && !transaction.voided_at && !transaction.order_id && <button className="text-button danger-text" onClick={() => voidTransaction(transaction)}>ابطال</button>}{transaction.voided_at && <span className="muted">باطل‌شده</span>}</td></tr>)}</tbody></table></div></div>}
    </>}
    {transactionOpen && <Modal title="ثبت تراکنش مالی" onClose={() => setTransactionOpen(false)} wide><form className="form-grid" onSubmit={submitTransaction}><div className="form-grid two-columns"><Field label="نوع"><select value={form.type} onChange={(event) => change('type', event.target.value)}><option value="income">دریافت / درآمد</option><option value="expense">پرداخت / هزینه</option></select></Field><Field label="مبلغ"><input type="number" min="0.01" required value={form.amount || ''} onChange={(event) => change('amount', event.target.value)} /></Field><Field label="دسته تراکنش"><input required value={form.category || ''} onChange={(event) => change('category', event.target.value)} placeholder="مثلاً چاپ، خرید مواد، حقوق" /></Field><Field label="روش پرداخت"><select value={form.method} onChange={(event) => change('method', event.target.value)}><option value="cash">نقدی</option><option value="card">کارت‌خوان</option><option value="transfer">کارت‌به‌کارت</option><option value="other">سایر</option></select></Field><Field label="صندوق"><select required value={form.cashboxId || ''} onChange={(event) => change('cashboxId', event.target.value)}>{cashboxes.filter((box) => !box.closed_at).map((box) => <option key={box.id} value={box.id}>{box.name}</option>)}</select></Field><Field label="تاریخ"><input type="datetime-local" value={form.occurredAt || ''} onChange={(event) => change('occurredAt', event.target.value)} /></Field><Field label="مشتری مرتبط (اختیاری)"><select value={form.customerId || ''} onChange={(event) => change('customerId', event.target.value)}><option value="">بدون اتصال</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.full_name}</option>)}</select></Field><Field label="سفارش مرتبط (اختیاری)"><select value={form.orderId || ''} onChange={(event) => change('orderId', event.target.value)}><option value="">بدون اتصال</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.order_number}</option>)}</select></Field></div><Field label="شرح"><textarea rows={3} value={form.description || ''} onChange={(event) => change('description', event.target.value)} /></Field><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setTransactionOpen(false)}>انصراف</button><button className="button button-primary" disabled={saving}>{saving ? 'در حال ثبت…' : 'ثبت تراکنش'}</button></div></form></Modal>}
    {boxOpen && <Modal title="ایجاد صندوق جدید" onClose={() => setBoxOpen(false)}><form className="form-grid" onSubmit={submitBox}><Field label="نام صندوق"><input required value={boxForm.name} onChange={(event) => setBoxForm({ ...boxForm, name: event.target.value })} /></Field><Field label="موجودی اولیه"><input type="number" min="0" value={boxForm.openingBalance} onChange={(event) => setBoxForm({ ...boxForm, openingBalance: event.target.value })} /></Field><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setBoxOpen(false)}>انصراف</button><button className="button button-primary" disabled={saving}>ایجاد صندوق</button></div></form></Modal>}
  </section>;
}

function Metric({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return <div className={`metric-card glass ${tone ? `metric-${tone}` : ''}`}><div><small>{label}</small><strong>{value}</strong></div></div>;
}
