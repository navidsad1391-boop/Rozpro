import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, formatMoney, formatNumber, jsonBody, statusLabel } from '../api';
import { EmptyState, ErrorMessage, Icon, Loading, PageHeader, StatusBadge, useToast } from '../components';
import { jalaliCalendar, jalaliMonthLabel, jalaliParts, shiftJalaliMonth } from '../jalali';
import type { Preferences, Row, User } from '../types';

const defaultWidgets = ['calendar', 'income', 'expense', 'profit', 'customers', 'orders', 'overdue', 'shortcuts', 'tasks', 'notes', 'recentOrders', 'recentTransactions', 'dailyChart', 'monthlyChart', 'topServices', 'employeePerformance'];
const widgetLabels: Record<string, string> = {
  calendar: 'تقویم شمسی', income: 'درآمد امروز', expense: 'هزینه امروز', profit: 'سود و زیان', customers: 'مشتریان امروز',
  orders: 'سفارش‌های باز', overdue: 'سفارش‌های تأخیری', shortcuts: 'میانبر خدمات', tasks: 'وظایف روزانه', notes: 'یادداشت‌های سریع',
  recentOrders: 'آخرین سفارش‌ها', recentTransactions: 'آخرین تراکنش‌ها', dailyChart: 'نمودار فروش هفتگی', monthlyChart: 'نمودار فروش ماهانه',
  topServices: 'خدمات پرفروش', employeePerformance: 'عملکرد کارکنان',
};

function MetricCard({ icon, label, value, tone = 'violet' }: { icon: string; label: string; value: string; tone?: string }) {
  return <div className={`metric-card glass metric-${tone}`}><span className="metric-icon"><Icon name={icon} /></span><div><small>{label}</small><strong>{value}</strong></div></div>;
}

function SalesChart({ data, title }: { data: Row[]; title: string }) {
  const values = data.map((row) => Number(row.value || 0));
  const max = Math.max(...values, 1);
  return <div className="chart-card glass"><div className="card-title"><h3>{title}</h3><span>{data.length} بازه</span></div>{data.length === 0 ? <EmptyState title="داده‌ای برای نمایش نیست" description="پس از ثبت سفارش، نمودار از اطلاعات واقعی پر می‌شود." /> : <div className="chart-scroll"><svg viewBox="0 0 640 190" role="img" aria-label={title}><line x1="25" y1="155" x2="615" y2="155" className="chart-axis" />{data.map((row, index) => {
    const width = Math.min(48, 540 / data.length - 8);
    const x = 35 + index * (550 / data.length);
    const height = Math.max(3, (Number(row.value) / max) * 120);
    return <g key={`${row.bucket}-${index}`} className="chart-bar"><rect x={x} y={155 - height} width={width} height={height} rx="7"><title>{`${new Intl.DateTimeFormat('fa-IR').format(new Date(row.bucket))}: ${formatMoney(row.value)}`}</title></rect><text x={x + width / 2} y="178" textAnchor="middle">{new Intl.DateTimeFormat('fa-IR', { month: 'numeric', day: 'numeric' }).format(new Date(row.bucket))}</text></g>;
  })}</svg></div>}</div>;
}

function CalendarWidget({ selected, onSelect }: { selected: Date; onSelect: (date: Date) => void }) {
  const [viewDate, setViewDate] = useState(() => new Date(selected));
  const cells = useMemo(() => jalaliCalendar(viewDate), [viewDate]);
  const parts = jalaliParts(selected);
  return <div className="calendar-card glass"><div className="card-title"><h3>تقویم شمسی</h3><div className="calendar-nav"><button className="icon-button" onClick={() => setViewDate((date) => shiftJalaliMonth(date, -1))} aria-label="ماه قبل">›</button><strong>{jalaliMonthLabel(viewDate)}</strong><button className="icon-button" onClick={() => setViewDate((date) => shiftJalaliMonth(date, 1))} aria-label="ماه بعد">‹</button></div></div><div className="calendar-weekdays">{['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-grid">{cells.map((cell, index) => <button key={index} className={`${cell.inMonth ? '' : 'outside'} ${cell.parts.day === parts.day && cell.parts.month === parts.month && cell.parts.year === parts.year ? 'selected' : ''}`} onClick={() => onSelect(cell.date)}>{cell.parts.day}</button>)}</div><div className="calendar-selected"><Icon name="calendar" size={17} /><span>{new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(selected)}</span></div></div>;
}

export default function Dashboard({ user, preferences, onPreferences }: { user: User; preferences: Preferences; onPreferences: (value: Preferences) => void }) {
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [chartMode, setChartMode] = useState<'daily' | 'monthly'>('daily');
  const [customize, setCustomize] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await api<Row>('/dashboard')); }
    catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری داشبورد.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); const timer = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(timer); }, [load]);

  const widgets = preferences.widgets.length ? preferences.widgets : defaultWidgets;
  const visible = (name: string) => widgets.includes(name);
  const saveWidgets = async (next: string[]) => {
    try { const result = await api<Row>('/auth/preferences', { method: 'PUT', body: jsonBody({ ...preferences, widgets: next }) }); onPreferences(result.preferences); }
    catch (err) { toast(err instanceof Error ? err.message : 'ذخیره تنظیمات ناموفق بود.', 'error'); }
  };
  const move = (name: string, direction: number) => {
    const index = widgets.indexOf(name);
    const next = [...widgets]; const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]]; saveWidgets(next);
  };
  const toggle = (name: string) => saveWidgets(widgets.includes(name) ? widgets.filter((item) => item !== name) : [...widgets, name]);
  const changeBackground = (background: string) => saveWidgets(widgets).then(() => api<Row>('/auth/preferences', { method: 'PUT', body: jsonBody({ ...preferences, background }) })).then((result) => onPreferences(result.preferences)).catch((err) => toast(err.message, 'error'));

  if (loading && !data) return <Loading label="در حال آماده‌سازی داشبورد…" />;
  if (error && !data) return <ErrorMessage message={error} onRetry={load} />;
  const metrics = data?.metrics || {};
  const daily = chartMode === 'daily' ? data?.dailySales || [] : data?.monthlySales || [];
  return <section className="page dashboard-page">
    <PageHeader title={`سلام ${user.display_name}؛ روز خوبی داشته باشید`} subtitle="نمای یکپارچه کسب‌وکار شما از اطلاعات زنده پایگاه‌داده" actions={<><button className="button button-secondary" onClick={() => setCustomize((value) => !value)}><Icon name="settings" size={17} />شخصی‌سازی</button><button className="button button-primary" onClick={load}><Icon name="chart" size={17} />به‌روزرسانی</button></>} />
    <div className="live-strip glass"><span className="live-dot" /><strong>{new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now)}</strong><span>{new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now)}</span></div>
    {customize && <div className="customize-panel glass"><div className="card-title"><h3>شخصی‌سازی داشبورد</h3><button className="icon-button" onClick={() => setCustomize(false)}><Icon name="close" /></button></div><p>ویجت‌ها را جابه‌جا یا مخفی کنید؛ تغییرات در حساب شما ذخیره می‌شود.</p><div className="widget-settings">{widgets.map((name, index) => <div key={name}><span>{widgetLabels[name] || name}</span><button className="icon-button" disabled={index === 0} onClick={() => move(name, -1)} title="جابه‌جایی به بالا">↑</button><button className="icon-button" disabled={index === widgets.length - 1} onClick={() => move(name, 1)} title="جابه‌جایی به پایین">↓</button><button className="text-button" onClick={() => toggle(name)}>مخفی‌کردن</button></div>)}</div>{widgets.length !== defaultWidgets.length && <button className="text-button" onClick={() => saveWidgets(defaultWidgets)}>بازگردانی چیدمان پیش‌فرض</button>}<div className="background-options"><strong>تصویر پس‌زمینه</strong><button className={preferences.background === 'nature' ? 'selected' : ''} onClick={() => changeBackground('nature')}>طبیعت</button><button className={preferences.background === 'rose' ? 'selected' : ''} onClick={() => changeBackground('rose')}>رز</button><button className={preferences.background === 'violet' ? 'selected' : ''} onClick={() => changeBackground('violet')}>بنفش</button></div></div>}
    <div className="dashboard-grid">
      {visible('calendar') && <CalendarWidget selected={selectedDate} onSelect={setSelectedDate} />}
      <div className="metrics-grid">
        {visible('income') && <MetricCard icon="finance" label="درآمد امروز" value={formatMoney(metrics.todayIncome)} tone="green" />}
        {visible('expense') && <MetricCard icon="finance" label="هزینه امروز" value={formatMoney(metrics.todayExpenses)} tone="rose" />}
        {visible('profit') && <MetricCard icon="chart" label="سود و زیان امروز" value={formatMoney(metrics.todayProfit)} />}
        {visible('customers') && <MetricCard icon="customers" label="مشتریان امروز" value={formatNumber(metrics.customersToday)} tone="blue" />}
        {visible('orders') && <MetricCard icon="orders" label="سفارش‌های باز" value={formatNumber(metrics.openOrders)} tone="amber" />}
        {visible('overdue') && <MetricCard icon="bell" label="سفارش‌های تأخیری" value={formatNumber(metrics.overdueOrders)} tone="rose" />}
      </div>
      {visible('shortcuts') && <div className="shortcuts-card glass"><div className="card-title"><h3>میانبر خدمات</h3><span>دسترسی سریع</span></div><div className="shortcuts-grid">{[
        ['orders', 'ثبت سفارش', '/orders'], ['customers', 'ثبت مشتری', '/customers'], ['services', 'تعرفه خدمات', '/services'], ['finance', 'عملیات صندوق', '/finance'],
        ['inventory', 'گردش انبار', '/inventory'], ['tasks', 'وظایف روزانه', '/tasks'], ['documents', 'اسناد مشتری', '/documents'], ['reports', 'گزارش‌ها', '/reports'],
      ].filter(([, , path]) => path !== '/finance' && path !== '/reports' || user.role !== 'staff').map(([icon, label, path]) => <button key={path} onClick={() => navigate(path)}><span><Icon name={icon} /></span>{label}</button>)}</div></div>}
      {visible('tasks') && <div className="list-card glass"><div className="card-title"><h3>وظایف روزانه</h3><button className="text-button" onClick={() => navigate('/tasks')}>مشاهده همه</button></div>{data?.tasks?.length ? <div className="mini-list">{data.tasks.slice(0, 5).map((task: Row) => <div key={task.id}><span className={`priority-dot priority-${task.priority}`} /><div><strong>{task.title}</strong><small>{task.due_date ? `مهلت: ${new Intl.DateTimeFormat('fa-IR').format(new Date(task.due_date))}` : 'بدون مهلت'}</small></div><StatusBadge value={task.status} label={statusLabel(task.status)} /></div>)}</div> : <EmptyState title="وظیفه باز ندارید" description="وظیفه جدید از بخش وظایف اضافه کنید." />}</div>}
      {visible('notes') && <div className="list-card glass"><div className="card-title"><h3>یادداشت‌های سریع</h3><button className="text-button" onClick={() => navigate('/tasks')}>ویرایش</button></div>{data?.notes?.length ? <div className="mini-list">{data.notes.map((note: Row) => <div key={note.id}><div><strong>{note.title}</strong><small>{note.content}</small></div></div>)}</div> : <EmptyState title="یادداشتی ثبت نشده" description="یادداشت‌های روزانه را در بخش وظایف ثبت کنید." />}</div>}
      {visible('dailyChart') && <div className="chart-wrapper"><div className="chart-tabs"><button className={chartMode === 'daily' ? 'active' : ''} onClick={() => setChartMode('daily')}>هفتگی</button><button className={chartMode === 'monthly' ? 'active' : ''} onClick={() => setChartMode('monthly')}>ماهانه</button></div><SalesChart data={daily} title={chartMode === 'daily' ? 'فروش هفت روز اخیر' : 'فروش شش ماه اخیر'} /></div>}
      {visible('recentOrders') && <div className="list-card glass"><div className="card-title"><h3>آخرین سفارش‌ها</h3><button className="text-button" onClick={() => navigate('/orders')}>همه سفارش‌ها</button></div><div className="mini-list">{data?.recentOrders?.length ? data.recentOrders.map((order: Row) => <button className="mini-row-button" key={order.id} onClick={() => navigate('/orders')}><div><strong>{order.order_number}</strong><small>{order.customer_name || 'بدون مشتری'}</small></div><div><strong>{formatMoney(order.total)}</strong><StatusBadge value={order.status} label={statusLabel(order.status)} /></div></button>) : <EmptyState title="سفارشی ثبت نشده" description="اولین سفارش را از بخش سفارش‌ها ایجاد کنید." />}</div></div>}
      {visible('recentTransactions') && <div className="list-card glass"><div className="card-title"><h3>آخرین تراکنش‌ها</h3><button className="text-button" onClick={() => navigate('/finance')}>صندوق</button></div><div className="mini-list">{data?.recentTransactions?.length ? data.recentTransactions.map((transaction: Row) => <div key={transaction.id}><div><strong>{transaction.description || transaction.category}</strong><small>{transaction.cashbox_name}</small></div><strong className={transaction.type === 'income' ? 'text-green' : 'text-rose'}>{transaction.type === 'income' ? '+' : '−'}{formatMoney(transaction.amount)}</strong></div>) : <EmptyState title="تراکنشی ثبت نشده" description="عملیات مالی از صندوق ثبت می‌شود." />}</div></div>}
      {visible('topServices') && <div className="list-card glass"><div className="card-title"><h3>خدمات پرفروش</h3><span>بر اساس سفارش‌های واقعی</span></div><div className="mini-list">{data?.topServices?.length ? data.topServices.map((service: Row) => <div key={service.name}><div><strong>{service.name}</strong><small>{formatNumber(service.quantity)} عدد</small></div><strong>{formatMoney(service.revenue)}</strong></div>) : <EmptyState title="هنوز فروشی ثبت نشده" description="گزارش پس از ثبت سفارش کامل می‌شود." />}</div></div>}
      {visible('employeePerformance') && <div className="list-card glass"><div className="card-title"><h3>عملکرد کارکنان</h3><span>سفارش‌های تکمیل‌شده</span></div><div className="mini-list">{data?.employeePerformance?.length ? data.employeePerformance.map((employee: Row) => <div key={employee.id}><div><strong>{employee.full_name}</strong><small>{formatNumber(employee.order_count)} سفارش</small></div><strong>{formatMoney(employee.sales)}</strong></div>) : <EmptyState title="دادهٔ عملکرد موجود نیست" description="با انتساب سفارش به کارمند، این گزارش شکل می‌گیرد." />}</div></div>}
    </div>
  </section>;
}
