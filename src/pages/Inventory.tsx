import { useRef, useState } from 'react';
import { api, formatMoney, jsonBody, statusLabel } from '../api';
import { Field, Icon, Modal, useToast } from '../components';
import ResourcePage, { type FieldConfig, type ResourceConfig } from './ResourcePage';
import type { Row, User } from '../types';

const fields: FieldConfig[] = [
  { name: 'sku', label: 'کد کالا', required: true },
  { name: 'name', label: 'نام کالا', required: true },
  { name: 'category', label: 'دسته کالا' },
  { name: 'quantity', label: 'موجودی اولیه', type: 'number', createOnly: true, min: 0 },
  { name: 'minQuantity', label: 'حداقل موجودی', type: 'number', min: 0, key: 'min_quantity' },
  { name: 'unitCost', label: 'هزینه واحد', type: 'number', min: 0, key: 'unit_cost' },
  { name: 'active', label: 'کالا فعال است', type: 'checkbox' },
];

export default function Inventory({ user }: { user: User }) {
  const [movementItem, setMovementItem] = useState<Row | null>(null);
  const [movementForm, setMovementForm] = useState<Row>({});
  const [movementsOpen, setMovementsOpen] = useState(false);
  const [movements, setMovements] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const reloadItems = useRef<() => void>(() => {});
  const toast = useToast();

  const config: ResourceConfig = {
    endpoint: '/inventory/items', title: 'مدیریت انبار', subtitle: 'موجودی، حداقل هشدار و گردش ورود/خروج کالا',
    searchPlaceholder: 'جست‌وجوی کالا، کد یا دسته…', fields,
    defaults: { active: true, quantity: 0, minQuantity: 0, unitCost: 0 },
    deleteLabel: 'کالا آرشیو شود؟ موجودی و گردش آن حفظ می‌شود.',
    writeRoles: ['admin', 'manager'], deleteRoles: ['admin', 'manager'],
    columns: [
      { label: 'کد', key: 'sku' }, { label: 'کالا', key: 'name' }, { label: 'دسته', key: 'category' },
      { label: 'موجودی', key: 'quantity', render: (row) => <strong className={Number(row.quantity) <= Number(row.min_quantity) ? 'text-rose' : ''}>{row.quantity} {Number(row.quantity) <= Number(row.min_quantity) && <span className="low-label">کمبود</span>}</strong> },
      { label: 'حداقل', key: 'min_quantity' }, { label: 'هزینه واحد', key: 'unit_cost', render: (row) => formatMoney(row.unit_cost) },
      { label: 'وضعیت', key: 'active', render: (row) => row.active ? 'فعال' : 'آرشیو' },
    ],
    actions: (row, reload) => { reloadItems.current = reload; return <><button className="text-button" onClick={() => { setMovementItem(row); setMovementForm({ type: 'purchase', quantity: '', unitCost: Number(row.unit_cost), reference: '', note: '', direction: 'increase' }); }}>گردش انبار</button><button className="text-button" onClick={async () => { try { const data = await api<Row>('/inventory/movements'); setMovements(data.items || []); setMovementsOpen(true); } catch (err) { toast(err instanceof Error ? err.message : 'خطا در بارگذاری سوابق.', 'error'); } }}>سوابق</button></>; },
  };

  const submitMovement = async (event: React.FormEvent) => {
    event.preventDefault(); if (!movementItem) return; setSaving(true);
    try { await api(`/inventory/items/${movementItem.id}/movements`, { method: 'POST', body: jsonBody(movementForm) }); toast('گردش انبار ثبت و موجودی به‌روز شد.'); setMovementItem(null); reloadItems.current(); }
    catch (err) { toast(err instanceof Error ? err.message : 'ثبت گردش ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };

  return <><ResourcePage config={config} user={user} />{movementItem && <Modal title={`گردش انبار — ${movementItem.name}`} onClose={() => setMovementItem(null)}><form className="form-grid" onSubmit={submitMovement}><p>موجودی فعلی: <strong>{movementItem.quantity}</strong></p><Field label="نوع گردش"><select value={movementForm.type} onChange={(event) => setMovementForm({ ...movementForm, type: event.target.value })}><option value="purchase">خرید / ورود</option><option value="consumption">مصرف</option><option value="sale">فروش</option><option value="adjustment">اصلاح موجودی</option></select></Field>{movementForm.type === 'adjustment' && <Field label="جهت اصلاح"><select value={movementForm.direction} onChange={(event) => setMovementForm({ ...movementForm, direction: event.target.value })}><option value="increase">افزایش</option><option value="decrease">کاهش</option></select></Field>}<Field label="تعداد"><input type="number" min="0.01" step="any" required value={movementForm.quantity || ''} onChange={(event) => setMovementForm({ ...movementForm, quantity: event.target.value })} /></Field><Field label="هزینه واحد"><input type="number" min="0" value={movementForm.unitCost || 0} onChange={(event) => setMovementForm({ ...movementForm, unitCost: event.target.value })} /></Field><Field label="مرجع"><input value={movementForm.reference || ''} onChange={(event) => setMovementForm({ ...movementForm, reference: event.target.value })} placeholder="شماره فاکتور یا سفارش" /></Field><Field label="یادداشت"><textarea rows={3} value={movementForm.note || ''} onChange={(event) => setMovementForm({ ...movementForm, note: event.target.value })} /></Field><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setMovementItem(null)}>انصراف</button><button className="button button-primary" disabled={saving}>ثبت گردش</button></div></form></Modal>}{movementsOpen && <Modal title="گردش انبار" onClose={() => setMovementsOpen(false)} wide><div className="table-scroll"><table><thead><tr><th>کالا</th><th>نوع</th><th>تغییر</th><th>مرجع</th><th>تاریخ</th></tr></thead><tbody>{movements.map((row) => <tr key={row.id}><td>{row.item_name}</td><td>{statusLabel(row.type)}</td><td className={Number(row.quantity_delta) >= 0 ? 'text-green' : 'text-rose'}>{row.quantity_delta}</td><td>{row.reference || '—'}</td><td>{row.created_at}</td></tr>)}</tbody></table></div></Modal>}</>;
}
