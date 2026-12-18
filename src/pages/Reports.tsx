import { useCallback, useEffect, useState } from 'react';
import { api, formatMoney, formatDate, toInputDate } from '../api';
import { EmptyState, ErrorMessage, Field, Icon, Loading, PageHeader } from '../components';
import type { Row } from '../types';

function periodRange(period: string) {
  const now = new Date();
  if (period === 'day') return { from: toInputDate(now), to: toInputDate(new Date(now.getTime() + 86400000)) };
  if (period === 'year') return { from: toInputDate(new Date(now.getFullYear(), 0, 1)), to: toInputDate(new Date(now.getFullYear() + 1, 0, 1)) };
  return { from: toInputDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: toInputDate(new Date(now.getFullYear(), now.getMonth() + 1, 1)) };
}

export default function Reports() {
  const [period, setPeriod] = useState('month');
  const [from, setFrom] = useState(() => periodRange('month').from);
  const [to, setTo] = useState(() => periodRange('month').to);
  const [sales, setSales] = useState<Row | null>(null);
  const [services, setServices] = useState<Row[]>([]);
  const [employees, setEmployees] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ from, to });
      const [salesData, serviceData, employeeData] = await Promise.all([
        api<Row>(`/reports/sales?${params}`), api<Row>(`/reports/services?${params}`), api<Row>(`/reports/employees?${params}`),
      ]);
      setSales(salesData); setServices(serviceData.items || []); setEmployees(employeeData.items || []);
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری گزارش‌ها.'); }
    finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  const changePeriod = (value: string) => { setPeriod(value); const range = periodRange(value); setFrom(range.from); setTo(range.to); };
  const maxSale = Math.max(...(sales?.series || []).map((row: Row) => Number(row.value)), 1);

  return <section className="page">
    <PageHeader title="گزارش‌های مدیریتی" subtitle="فروش، سود هر خدمت، عملکرد کارکنان و خروجی داده‌محور" actions={<><a className="button button-secondary" href={`/api/reports/export?type=orders&format=excel&from=${from}&to=${to}`} download><Icon name="download" size={16} />Excel سفارش‌ها</a><a className="button button-secondary" href={`/api/reports/export?type=orders&format=pdf&from=${from}&to=${to}`} download><Icon name="download" size={16} />PDF سفارش‌ها</a><a className="button button-secondary" href={`/api/reports/export?type=inventory&format=excel`} download><Icon name="download" size={16} />Excel انبار</a></>} />
    <div className="report-period glass"><Field label="دوره سریع"><select value={period} onChange={(event) => changePeriod(event.target.value)}><option value="day">امروز</option><option value="month">این ماه</option><option value="year">امسال</option></select></Field><Field label="از تاریخ"><input type="date" value={from} onChange={(event) => { setPeriod('custom'); setFrom(event.target.value); }} /></Field><Field label="تا تاریخ"><input type="date" value={to} onChange={(event) => { setPeriod('custom'); setTo(event.target.value); }} /></Field><button className="button button-primary" onClick={load}>محاسبه گزارش</button></div>
    {error && <ErrorMessage message={error} onRetry={load} />}
    {loading ? <Loading /> : <>
      <div className="metrics-grid">{sales?.report && <><Metric label="فروش" value={formatMoney(sales.report.sales)} /><Metric label="فروش تکمیل‌شده" value={formatMoney(sales.report.completedSales)} /><Metric label="هزینه خدمات" value={formatMoney(sales.report.serviceCosts)} /><Metric label="هزینه‌های صندوق" value={formatMoney(sales.report.expenses)} /><Metric label="سود خالص" value={formatMoney(sales.report.profit)} tone={Number(sales.report.profit) < 0 ? 'negative' : 'positive'} /></>}</div>
      <div className="report-grid"><div className="chart-card glass"><div className="card-title"><h3>روند فروش در دوره</h3><span>اطلاعات واقعی سفارش‌ها</span></div>{sales?.series?.length ? <div className="bar-list">{sales.series.map((row: Row, index: number) => <div key={`${row.bucket}-${index}`}><span>{formatDate(row.bucket)}</span><div className="bar-track"><i style={{ width: `${Math.max(2, Number(row.value) / maxSale * 100)}%` }} /></div><strong>{formatMoney(row.value)}</strong></div>)}</div> : <EmptyState title="داده‌ای در این دوره نیست" description="بازه زمانی را تغییر دهید یا سفارش ثبت کنید." />}</div><div className="list-card glass"><div className="card-title"><h3>سود هر خدمت</h3><span>بر اساس اقلام سفارش</span></div>{services.length === 0 ? <EmptyState title="فروشی ثبت نشده" description="گزارش خدمات پس از ثبت سفارش شکل می‌گیرد." /> : <div className="table-scroll"><table><thead><tr><th>خدمت</th><th>تعداد</th><th>فروش</th><th>سود</th></tr></thead><tbody>{services.map((row) => <tr key={row.id}><td>{row.name}</td><td>{row.quantity}</td><td>{formatMoney(row.revenue)}</td><td className={Number(row.profit) < 0 ? 'text-rose' : 'text-green'}>{formatMoney(row.profit)}</td></tr>)}</tbody></table></div>}</div></div>
      <div className="section-heading"><h2>عملکرد کارکنان</h2><span>سفارش تکمیل‌شده و ساعات حضور</span></div><div className="table-card glass"><div className="table-scroll"><table><thead><tr><th>کارمند</th><th>سفارش تکمیل‌شده</th><th>فروش</th><th>ساعات حضور</th><th>حقوق پایه</th></tr></thead><tbody>{employees.map((row) => <tr key={row.id}><td>{row.full_name}</td><td>{row.completed_orders}</td><td>{formatMoney(row.sales)}</td><td>{row.worked_hours}</td><td>{formatMoney(row.base_salary)}</td></tr>)}</tbody></table></div></div>
    </>}
  </section>;
}

function Metric({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return <div className={`metric-card glass ${tone ? `metric-${tone}` : ''}`}><div><small>{label}</small><strong>{value}</strong></div></div>;
}
