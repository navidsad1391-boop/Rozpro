import { api } from '../api';
import ResourcePage, { type FieldConfig, type ResourceConfig } from './ResourcePage';
import type { Row, User } from '../types';

const fields: FieldConfig[] = [
  { name: 'customerId', label: 'مشتری', key: 'customer_id', type: 'select', createOnly: true },
  { name: 'subject', label: 'موضوع', required: true },
  { name: 'description', label: 'شرح شکایت یا پیشنهاد', type: 'textarea' },
  { name: 'status', label: 'وضعیت', type: 'select', options: [{ value: 'open', label: 'باز' }, { value: 'in_progress', label: 'در حال پیگیری' }, { value: 'resolved', label: 'حل‌شده' }] },
];
const loadOptions = async () => {
  const data = await api<Row>('/customers?limit=100');
  return { customerId: (data.items || []).map((customer: Row) => ({ value: customer.id, label: customer.full_name })) };
};
const config: ResourceConfig = {
  endpoint: '/complaints', title: 'شکایات و پیشنهادهای مشتریان', subtitle: 'ثبت و پیگیری درخواست‌های مشتریان',
  searchPlaceholder: 'جست‌وجو…', fields, loadOptions, defaults: { status: 'open' },
  deleteRoles: ['admin', 'manager'],
  canEdit: (row, user) => ['admin', 'manager'].includes(user.role) || Number(row.created_by) === user.id,
  columns: [{ label: 'مشتری', key: 'customer_name' }, { label: 'موضوع', key: 'subject' }, { label: 'شرح', key: 'description' }, { label: 'وضعیت', key: 'status' }],
};

export default function Complaints({ user }: { user: User }) { return <ResourcePage config={config} user={user} />; }
