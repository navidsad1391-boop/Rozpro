import { useRef, useState } from 'react';
import { api, formatMoney, formatDate, jsonBody, statusLabel } from '../api';
import { EmptyState, Field, Icon, Modal, useToast } from '../components';
import ResourcePage, { type FieldConfig, type ResourceConfig } from './ResourcePage';
import type { Row, User } from '../types';

const fields: FieldConfig[] = [
  { name: 'name', label: 'نام دستگاه', required: true }, { name: 'type', label: 'نوع دستگاه', required: true },
  { name: 'serialNumber', label: 'شماره شناسایی', key: 'serial_number' }, { name: 'purchaseDate', label: 'تاریخ خرید', type: 'date', key: 'purchase_date' },
  { name: 'purchaseCost', label: 'هزینه خرید', type: 'number', min: 0, key: 'purchase_cost' },
  { name: 'status', label: 'وضعیت', type: 'select', options: [{ value: 'active', label: 'فعال' }, { value: 'maintenance', label: 'در تعمیر' }, { value: 'retired', label: 'خارج از سرویس' }] },
  { name: 'location', label: 'مکان' }, { name: 'notes', label: 'یادداشت', type: 'textarea' },
];

export default function Equipment({ user }: { user: User }) {
  const [maintenanceEquipment, setMaintenanceEquipment] = useState<Row | null>(null);
  const [maintenanceRows, setMaintenanceRows] = useState<Row[]>([]);
  const [maintenanceForm, setMaintenanceForm] = useState<Row>({ issue: '', cost: 0, notes: '' });
  const [payTarget, setPayTarget] = useState<Row | null>(null);
  const [payForm, setPayForm] = useState<Row>({ method: 'cash', cashboxId: '' });
  const [cashboxes, setCashboxes] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const reloadItems = useRef<() => void>(() => {});
  const toast = useToast();

  const loadMaintenance = async (equipment: Row) => {
    setMaintenanceEquipment(equipment);
    try { const data = await api<Row>(`/equipment/${equipment.id}/maintenance`); setMaintenanceRows(data.items || []); }
    catch (err) { toast(err instanceof Error ? err.message : 'خطا در بارگذاری تعمیرات.', 'error'); }
  };
  const openMaintenance = (equipment: Row) => {
    setMaintenanceForm({ issue: '', cost: 0, notes: '' });
    loadMaintenance(equipment);
    api<Row>('/cashboxes').then((data) => setCashboxes(data.items || [])).catch((err) => toast(err instanceof Error ? err.message : 'خطا در بارگذاری صندوق.', 'error'));
  };
  const config: ResourceConfig = {
    endpoint: '/equipment', title: 'مدیریت تجهیزات', subtitle: 'پرینتر، کامپیوتر، اسکنر و سوابق نگهداری',
    searchPlaceholder: 'جست‌وجو در تجهیزات…', fields, defaults: { status: 'active', purchaseCost: 0 },
    deleteLabel: 'دستگاه از سرویس خارج شود؟ سوابق آن حفظ می‌شود.',
    writeRoles: ['admin', 'manager'], deleteRoles: ['admin', 'manager'],
    columns: [
      { label: 'دستگاه', key: 'name' }, { label: 'نوع', key: 'type' }, { label: 'شماره شناسایی', key: 'serial_number' },
      { label: 'مکان', key: 'location' }, { label: 'هزینه خرید', key: 'purchase_cost', render: (row) => formatMoney(row.purchase_cost) },
      { label: 'وضعیت', key: 'status', render: (row) => statusLabel(row.status) },
    ],
    actions: (row, reload) => { reloadItems.current = reload; return <><button className="text-button" onClick={() => openMaintenance(row)}>ثبت تعمیر</button><button className="text-button" onClick={() => loadMaintenance(row)}>سوابق</button></>; },
  };

  const submitMaintenance = async (event: React.FormEvent) => {
    event.preventDefault(); if (!maintenanceEquipment) return; setSaving(true);
    try { await api(`/equipment/${maintenanceEquipment.id}/maintenance`, { method: 'POST', body: jsonBody(maintenanceForm) }); toast('خرابی و هزینه تعمیر ثبت شد.'); setMaintenanceEquipment(null); reloadItems.current(); }
    catch (err) { toast(err instanceof Error ? err.message : 'ثبت تعمیر ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const completeMaintenance = async (row: Row) => {
    try { await api(`/maintenance/${row.id}/complete`, { method: 'POST', body: jsonBody({}) }); toast('تعمیر تکمیل شد.'); await loadMaintenance(maintenanceEquipment!); reloadItems.current(); }
    catch (err) { toast(err instanceof Error ? err.message : 'تکمیل تعمیر ناموفق بود.', 'error'); }
  };
  const openPay = async (row: Row) => {
    setPayTarget(row); setPayForm({ method: 'cash', cashboxId: '' });
    try { const data = await api<Row>('/cashboxes'); setCashboxes(data.items || []); } catch (err) { toast(err instanceof Error ? err.message : 'خطا در بارگذاری صندوق.', 'error'); }
  };
  const payMaintenance = async (event: React.FormEvent) => {
    event.preventDefault(); if (!payTarget) return; setSaving(true);
    try { await api(`/maintenance/${payTarget.id}/pay`, { method: 'POST', body: jsonBody(payForm) }); toast('هزینه تعمیر در صندوق ثبت شد.'); setPayTarget(null); await loadMaintenance(maintenanceEquipment!); }
    catch (err) { toast(err instanceof Error ? err.message : 'پرداخت هزینه ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };

  return <><ResourcePage config={config} user={user} />{maintenanceEquipment && <Modal title={`تعمیرات — ${maintenanceEquipment.name}`} onClose={() => setMaintenanceEquipment(null)} wide><div className="maintenance-layout"><div><h3>ثبت خرابی جدید</h3><form className="form-grid" onSubmit={submitMaintenance}><Field label="شرح خرابی"><textarea required rows={3} value={maintenanceForm.issue} onChange={(event) => setMaintenanceForm({ ...maintenanceForm, issue: event.target.value })} /></Field><Field label="هزینه تعمیر"><input type="number" min="0" value={maintenanceForm.cost} onChange={(event) => setMaintenanceForm({ ...maintenanceForm, cost: event.target.value })} /></Field><Field label="یادداشت"><input value={maintenanceForm.notes || ''} onChange={(event) => setMaintenanceForm({ ...maintenanceForm, notes: event.target.value })} /></Field><button className="button button-primary" disabled={saving}>ثبت تعمیر</button></form></div><div><h3>سوابق تعمیر</h3>{maintenanceRows.length === 0 ? <EmptyState title="تعمیری ثبت نشده" description="خرابی جدید را از فرم ثبت کنید." /> : <div className="mini-list">{maintenanceRows.map((row) => <div key={row.id}><div><strong>{row.issue}</strong><small>{formatMoney(row.cost)} | {statusLabel(row.status)}</small></div><div className="row-actions">{row.status !== 'done' && <button className="text-button" onClick={() => completeMaintenance(row)}>تکمیل</button>}{row.status !== 'done' && Number(row.cost) > 0 && <button className="text-button" onClick={() => openPay(row)}>پرداخت هزینه</button>}</div></div>)}</div>}</div></div></Modal>}{payTarget && <Modal title="پرداخت هزینه تعمیر" onClose={() => setPayTarget(null)}><form className="form-grid" onSubmit={payMaintenance}><p>مبلغ: <strong>{formatMoney(payTarget.cost)}</strong></p><Field label="صندوق"><select value={payForm.cashboxId} onChange={(event) => setPayForm({ ...payForm, cashboxId: event.target.value })}><option value="">صندوق پیش‌فرض</option>{cashboxes.filter((box) => !box.closed_at).map((box) => <option key={box.id} value={box.id}>{box.name}</option>)}</select></Field><Field label="روش"><select value={payForm.method} onChange={(event) => setPayForm({ ...payForm, method: event.target.value })}><option value="cash">نقدی</option><option value="card">کارت‌خوان</option><option value="transfer">کارت‌به‌کارت</option><option value="other">سایر</option></select></Field><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setPayTarget(null)}>انصراف</button><button className="button button-primary" disabled={saving}>ثبت پرداخت</button></div></form></Modal>}</>;
}
