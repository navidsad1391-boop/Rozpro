import ResourcePage, { type FieldConfig, type ResourceConfig } from './ResourcePage';
import type { Row, User } from '../types';

const fields: FieldConfig[] = [
  { name: 'name', label: 'نام مخاطب', required: true }, { name: 'phone', label: 'تلفن' },
  { name: 'company', label: 'شرکت / کسب‌وکار' }, { name: 'notes', label: 'یادداشت', type: 'textarea' },
];
const canManage = (row: Row, user: User) => ['admin', 'manager'].includes(user.role) || Number(row.created_by) === user.id;
const config: ResourceConfig = {
  endpoint: '/contacts', title: 'دفترچه مخاطبان تجاری', subtitle: 'اطلاعات تماس تأمین‌کنندگان و شرکای کاری',
  searchPlaceholder: 'جست‌وجوی نام، شرکت یا تلفن…', fields,
  canEdit: canManage, canDelete: canManage,
  columns: [{ label: 'نام', key: 'name' }, { label: 'تلفن', key: 'phone' }, { label: 'شرکت', key: 'company' }, { label: 'یادداشت', key: 'notes' }],
};

export default function Contacts({ user }: { user: User }) { return <ResourcePage config={config} user={user} />; }
