import { useCallback, useEffect, useState } from 'react';
import { api, formatMoney, formatDate, jsonBody, statusLabel, toInputDate } from '../api';
import { EmptyState, ErrorMessage, Field, Icon, Loading, Modal, PageHeader, StatusBadge, useToast } from '../components';
import type { Row, User } from '../types';

function monthRange() {
  const now = new Date();
  return { start: toInputDate(new Date(now.getFullYear(), now.getMonth(), 1)), end: toInputDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
}

export default function Employees({ user }: { user: User }) {
  const [employees, setEmployees] = useState<Row[]>([]);
  const [payroll, setPayroll] = useState<Row[]>([]);
  const [cashboxes, setCashboxes] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [employeeOpen, setEmployeeOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [form, setForm] = useState<Row>({});
  const [attendanceEmployee, setAttendanceEmployee] = useState<Row | null>(null);
  const [attendance, setAttendance] = useState<Row[]>([]);
  const [attendanceForm, setAttendanceForm] = useState<Row>({ status: 'present', note: '' });
  const [payrollEmployee, setPayrollEmployee] = useState<Row | null>(null);
  const [payrollForm, setPayrollForm] = useState<Row>({});
  const [payTarget, setPayTarget] = useState<Row | null>(null);
  const [payForm, setPayForm] = useState<Row>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const canManage = ['admin', 'manager'].includes(user.role);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [employeeData, boxData, payrollData] = await Promise.all([
        api<Row>('/employees'), api<Row>('/cashboxes'),
        canManage ? api<Row>('/payroll') : Promise.resolve({ items: [] }),
      ]);
      setEmployees(employeeData.items || []); setPayroll(payrollData.items || []); setCashboxes(boxData.items || []);
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری کارکنان.'); }
    finally { setLoading(false); }
  }, [canManage]);
  useEffect(() => { load(); }, [load]);

  const openEmployee = (employee?: Row) => {
    setEditing(employee || null);
    setForm(employee ? { fullName: employee.full_name, phone: employee.phone || '', role: employee.role, baseSalary: Number(employee.base_salary), active: employee.active } : { fullName: '', phone: '', role: 'staff', baseSalary: 0, active: true });
    setEmployeeOpen(true);
  };
  const saveEmployee = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try { await api(`/employees${editing ? `/${editing.id}` : ''}`, { method: editing ? 'PUT' : 'POST', body: jsonBody(form) }); toast('اطلاعات کارمند ذخیره شد.'); setEmployeeOpen(false); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'خطا در ذخیره.', 'error'); }
    finally { setSaving(false); }
  };
  const openAttendance = async (employee: Row) => {
    setAttendanceEmployee(employee);
    try { const data = await api<Row>(`/employees/${employee.id}/attendance`); setAttendance(data.items || []); }
    catch (err) { toast(err instanceof Error ? err.message : 'خطا در بارگذاری حضور.', 'error'); }
  };
  const openAttendanceForm = (employee: Row) => {
    setAttendanceEmployee(employee); setAttendanceForm({ status: 'present', note: '' });
    api<Row>(`/employees/${employee.id}/attendance`).then((data) => setAttendance(data.items || [])).catch(() => {});
  };
  const checkIn = async (event: React.FormEvent) => {
    event.preventDefault(); if (!attendanceEmployee) return; setSaving(true);
    try { await api(`/employees/${attendanceEmployee.id}/attendance`, { method: 'POST', body: jsonBody(attendanceForm) }); toast('ورود ثبت شد.'); const data = await api<Row>(`/employees/${attendanceEmployee.id}/attendance`); setAttendance(data.items || []); }
    catch (err) { toast(err instanceof Error ? err.message : 'ثبت ورود ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const checkOut = async (row: Row) => {
    try { await api(`/attendance/${row.id}/checkout`, { method: 'POST', body: jsonBody({}) }); toast('خروج ثبت شد.'); if (attendanceEmployee) { const data = await api<Row>(`/employees/${attendanceEmployee.id}/attendance`); setAttendance(data.items || []); } }
    catch (err) { toast(err instanceof Error ? err.message : 'ثبت خروج ناموفق بود.', 'error'); }
  };
  const openPayroll = (employee: Row) => {
    const range = monthRange(); setPayrollEmployee(employee); setPayrollForm({ periodStart: range.start, periodEnd: range.end, deductions: 0, advances: 0 });
  };
  const calculatePayroll = async (event: React.FormEvent) => {
    event.preventDefault(); if (!payrollEmployee) return; setSaving(true);
    try { await api(`/employees/${payrollEmployee.id}/payroll/calculate`, { method: 'POST', body: jsonBody(payrollForm) }); toast('حقوق محاسبه و در فهرست ثبت شد.'); setPayrollEmployee(null); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'محاسبه حقوق ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const openPay = (row: Row) => { setPayTarget(row); setPayForm({ cashboxId: cashboxes.find((box) => !box.closed_at)?.id || '', method: 'cash' }); };
  const pay = async (event: React.FormEvent) => {
    event.preventDefault(); if (!payTarget) return; setSaving(true);
    try { await api(`/payroll/${payTarget.id}/pay`, { method: 'POST', body: jsonBody(payForm) }); toast('حقوق پرداخت و در صندوق ثبت شد.'); setPayTarget(null); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'پرداخت حقوق ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };

  return <section className="page">
    <PageHeader title="کارکنان، حضور و حقوق" subtitle="ارتباط حضور، عملکرد و پرداخت حقوق با پایگاه‌داده و صندوق" actions={canManage && <button className="button button-primary" onClick={() => openEmployee()}><Icon name="plus" size={17} />تعریف کارمند</button>} />
    {error && <ErrorMessage message={error} onRetry={load} />}
    {loading ? <Loading /> : <>
      <div className="table-card glass"><div className="table-scroll"><table><thead><tr><th>کارمند</th><th>نقش</th><th>حقوق پایه</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{employees.map((employee) => <tr key={employee.id}><td><strong>{employee.full_name}</strong>{employee.phone && <small>{employee.phone}</small>}</td><td>{employee.role}</td><td>{formatMoney(employee.base_salary)}</td><td><StatusBadge value={employee.active ? 'active' : 'retired'} label={employee.active ? 'فعال' : 'غیرفعال'} /></td><td className="row-actions">{(canManage || Number(employee.user_id) === user.id) && <button className="text-button" onClick={() => openAttendanceForm(employee)}>حضور و غیاب</button>}{canManage && <><button className="icon-button" onClick={() => openEmployee(employee)} title="ویرایش"><Icon name="edit" size={17} /></button><button className="text-button" onClick={() => openPayroll(employee)}>محاسبه حقوق</button></>}</td></tr>)}</tbody></table></div></div>
      {employees.length === 0 && <EmptyState title="کارمندی تعریف نشده" description="برای انتساب سفارش و محاسبه حقوق، کارمند تعریف کنید." />}
      <div className="section-heading"><h2>پرونده‌های حقوق</h2><span>{payroll.length} رکورد</span></div>
      {payroll.length === 0 ? <EmptyState title="پرونده حقوقی وجود ندارد" description="دوره حقوق را از ردیف کارمند محاسبه کنید." /> : <div className="table-card glass"><div className="table-scroll"><table><thead><tr><th>کارمند</th><th>دوره</th><th>ساعات کار</th><th>اضافه‌کاری</th><th>خالص</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{payroll.map((row) => <tr key={row.id}><td>{row.employee_name}</td><td>{formatDate(row.period_start)} تا {formatDate(row.period_end)}</td><td>{row.worked_hours}</td><td>{row.overtime_hours}</td><td>{formatMoney(row.net)}</td><td><StatusBadge value={row.paid_at ? 'completed' : 'pending'} label={row.paid_at ? 'پرداخت‌شده' : 'در انتظار پرداخت'} /></td><td>{canManage && !row.paid_at && <button className="button button-small button-primary" onClick={() => openPay(row)}>پرداخت</button>}</td></tr>)}</tbody></table></div></div>}
    </>}

    {employeeOpen && <Modal title={editing ? 'ویرایش کارمند' : 'تعریف کارمند'} onClose={() => setEmployeeOpen(false)}><form className="form-grid" onSubmit={saveEmployee}><Field label="نام و نام خانوادگی"><input required value={form.fullName || ''} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></Field><Field label="شماره تماس"><input value={form.phone || ''} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field><Field label="نقش"><input required value={form.role || ''} onChange={(event) => setForm({ ...form, role: event.target.value })} /></Field><Field label="حقوق پایه"><input type="number" min="0" value={form.baseSalary ?? 0} onChange={(event) => setForm({ ...form, baseSalary: event.target.value })} /></Field><label className="check-label"><input type="checkbox" checked={Boolean(form.active)} onChange={(event) => setForm({ ...form, active: event.target.checked })} />کارمند فعال است</label><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setEmployeeOpen(false)}>انصراف</button><button className="button button-primary" disabled={saving}>ذخیره</button></div></form></Modal>}

    {attendanceEmployee && <Modal title={`حضور و غیاب — ${attendanceEmployee.full_name}`} onClose={() => setAttendanceEmployee(null)} wide><div className="attendance-layout"><div><h3>ثبت ورود</h3><form className="form-grid" onSubmit={checkIn}><Field label="وضعیت"><select value={attendanceForm.status} onChange={(event) => setAttendanceForm({ ...attendanceForm, status: event.target.value })}><option value="present">حاضر</option><option value="late">تأخیر</option><option value="leave">مرخصی</option><option value="absent">غایب</option></select></Field><Field label="یادداشت"><input value={attendanceForm.note} onChange={(event) => setAttendanceForm({ ...attendanceForm, note: event.target.value })} /></Field><button className="button button-primary" disabled={saving}>ثبت ورود جدید</button></form><h3>سوابق اخیر</h3><div className="mini-list">{attendance.map((row) => <div key={row.id}><div><strong>{formatDate(row.check_in, true)}</strong><small>خروج: {row.check_out ? formatDate(row.check_out, true) : 'ثبت نشده'}</small></div><StatusBadge value={row.status} label={statusLabel(row.status)} />{!row.check_out && <button className="text-button" onClick={() => checkOut(row)}>ثبت خروج</button>}</div>)}</div></div></div></Modal>}

    {payrollEmployee && <Modal title={`محاسبه حقوق — ${payrollEmployee.full_name}`} onClose={() => setPayrollEmployee(null)}><form className="form-grid" onSubmit={calculatePayroll}><Field label="شروع دوره"><input type="date" required value={payrollForm.periodStart || ''} onChange={(event) => setPayrollForm({ ...payrollForm, periodStart: event.target.value })} /></Field><Field label="پایان دوره"><input type="date" required value={payrollForm.periodEnd || ''} onChange={(event) => setPayrollForm({ ...payrollForm, periodEnd: event.target.value })} /></Field><Field label="کسورات"><input type="number" min="0" value={payrollForm.deductions || 0} onChange={(event) => setPayrollForm({ ...payrollForm, deductions: event.target.value })} /></Field><Field label="مساعده"><input type="number" min="0" value={payrollForm.advances || 0} onChange={(event) => setPayrollForm({ ...payrollForm, advances: event.target.value })} /></Field><p className="form-hint">ساعات از رکوردهای حضور محاسبه می‌شود؛ اضافه‌کاری با ضریب ۱٫۵ و مبنای ۲۴۰ ساعت ماهانه در نظر گرفته می‌شود.</p><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setPayrollEmployee(null)}>انصراف</button><button className="button button-primary" disabled={saving}>محاسبه و ثبت</button></div></form></Modal>}

    {payTarget && <Modal title="پرداخت حقوق" onClose={() => setPayTarget(null)}><form className="form-grid" onSubmit={pay}><p>مبلغ قابل پرداخت: <strong>{formatMoney(payTarget.net)}</strong></p><Field label="صندوق"><select value={payForm.cashboxId} onChange={(event) => setPayForm({ ...payForm, cashboxId: event.target.value })}>{cashboxes.filter((box) => !box.closed_at).map((box) => <option key={box.id} value={box.id}>{box.name}</option>)}</select></Field><Field label="روش"><select value={payForm.method} onChange={(event) => setPayForm({ ...payForm, method: event.target.value })}><option value="cash">نقدی</option><option value="card">کارت‌خوان</option><option value="transfer">کارت‌به‌کارت</option><option value="other">سایر</option></select></Field><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setPayTarget(null)}>انصراف</button><button className="button button-primary" disabled={saving}>تأیید پرداخت</button></div></form></Modal>}
  </section>;
}
