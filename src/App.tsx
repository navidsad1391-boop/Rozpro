import { ReactNode, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { clearAuthToken } from './connection';
import { api } from './api';
import Layout from './Layout';
import AuthScreen from './AuthScreen';
import { Loading, ToastProvider } from './components';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import Finance from './pages/Finance';
import Employees from './pages/Employees';
import Inventory from './pages/Inventory';
import Equipment from './pages/Equipment';
import Documents from './pages/Documents';
import Tasks from './pages/Tasks';
import Contacts from './pages/Contacts';
import Complaints from './pages/Complaints';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import ResourcePage, { type ResourceConfig } from './pages/ResourcePage';
import type { Preferences, Row, User } from './types';
import { clearOfflineCaches, clearOutbox, setOfflineUser } from './offline';

const defaultPreferences: Preferences = { theme: 'light', background: 'nature', widgets: [] };

const serviceConfig: ResourceConfig = {
  endpoint: '/services', title: 'خدمات و تعرفه‌ها', subtitle: 'تعریف خدمت، دسته، قیمت و هزینه تمام‌شده',
  searchPlaceholder: 'جست‌وجوی خدمت…',
  fields: [
    { name: 'name', label: 'نام خدمت', required: true }, { name: 'categoryId', label: 'دسته‌بندی', key: 'category_id', type: 'select' },
    { name: 'description', label: 'توضیحات', type: 'textarea' }, { name: 'price', label: 'قیمت فروش', type: 'number', min: 0, required: true },
    { name: 'cost', label: 'هزینه تمام‌شده', type: 'number', min: 0 }, { name: 'active', label: 'خدمت فعال است', type: 'checkbox' },
  ],
  defaults: { active: true, price: 0, cost: 0 },
  deleteLabel: 'خدمت آرشیو شود؟ سوابق سفارش‌ها حفظ می‌شود.',
  writeRoles: ['admin', 'manager'], deleteRoles: ['admin', 'manager'],
  loadOptions: async () => { const data = await api<Row>('/categories'); return { categoryId: (data.items || []).map((item: Row) => ({ value: item.id, label: item.name })) }; },
  columns: [{ label: 'خدمت', key: 'name' }, { label: 'دسته', key: 'category_name' }, { label: 'قیمت', key: 'price' }, { label: 'هزینه', key: 'cost' }, { label: 'وضعیت', key: 'active', render: (row) => row.active ? 'فعال' : 'آرشیو' }],
};

const customerConfig: ResourceConfig = {
  endpoint: '/customers', title: 'مدیریت مشتریان', subtitle: 'اطلاعات تماس، سوابق سفارش/پرداخت و آرشیو مشتریان',
  searchPlaceholder: 'جست‌وجوی نام، تلفن یا کد مشتری…', archivedFilter: true,
  fields: [
    { name: 'fullName', label: 'نام و نام خانوادگی', key: 'full_name', required: true }, { name: 'phone', label: 'شماره موبایل', key: 'phone' },
    { name: 'notes', label: 'یادداشت اختصاصی', key: 'notes', type: 'textarea' }, { name: 'special', label: 'مشتری ویژه', type: 'checkbox' },
    { name: 'archived', label: 'در آرشیو', type: 'checkbox' },
  ],
  defaults: { special: false, archived: false },
  deleteLabel: 'مشتری به آرشیو منتقل شود؟ سوابق او حفظ می‌شود.',
  deleteRoles: ['admin', 'manager'],
  columns: [{ label: 'مشتری', key: 'full_name' }, { label: 'کد', key: 'customer_code' }, { label: 'تلفن', key: 'phone' }, { label: 'سفارش‌ها', key: 'order_count' }, { label: 'مانده', key: 'balance' }, { label: 'وضعیت', key: 'special', render: (row) => row.special ? 'ویژه' : 'عادی' }],
};

function RoleRoute({ user, roles, children }: { user: User; roles: User['role'][]; children: ReactNode }) {
  return roles.includes(user.role) ? children : <div className="page"><div className="empty-state glass"><h2>دسترسی محدود است</h2><p>این بخش برای نقش {roles.join(' یا ')} در نظر گرفته شده است.</p></div></div>;
}

function AppContent() {
  const [initializing, setInitializing] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);

  const loadPreferences = async () => {
    try { const data = await api<Row>('/auth/preferences'); setPreferences({ theme: data.preferences.theme, background: data.preferences.background, widgets: data.preferences.widgets || [] }); }
    catch { setPreferences(defaultPreferences); }
  };
  const bootstrap = async () => {
    setInitializing(true);
    try {
      const status = await api<Row>('/auth/status'); setNeedsSetup(Boolean(status.needsSetup));
      if (!status.needsSetup) {
        try { const data = await api<Row>('/auth/me'); setUser(data.user); await loadPreferences(); }
        catch { setUser(null); }
      }
    } catch { setNeedsSetup(false); }
    finally { setInitializing(false); }
  };
  useEffect(() => { bootstrap(); }, []);
  useEffect(() => { document.documentElement.dataset.theme = preferences.theme; }, [preferences.theme]);
  useEffect(() => { setOfflineUser(user?.id ?? null); if (user) void clearOfflineCaches(); }, [user?.id]);
  useEffect(() => { const unauthorized = () => setUser(null); window.addEventListener('rose:unauthorized', unauthorized); return () => window.removeEventListener('rose:unauthorized', unauthorized); }, []);

  const authenticated = async (nextUser: User) => { setUser(nextUser); setNeedsSetup(false); await loadPreferences(); };
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch {} clearAuthToken(); clearOutbox(); setOfflineUser(null); setUser(null); setPreferences(defaultPreferences); void clearOfflineCaches(); };

  if (initializing) return <div className="auth-page"><Loading label="در حال اتصال به ROSE NET…" /></div>;
  if (!user) return <AuthScreen needsSetup={needsSetup} onAuthenticated={authenticated} onConnectionChanged={bootstrap} />;

  return <Layout user={user} preferences={preferences} onPreferences={setPreferences} onLogout={logout}><Routes>
    <Route path="/" element={<Dashboard user={user} preferences={preferences} onPreferences={setPreferences} />} />
    <Route path="/orders" element={<Orders />} />
    <Route path="/services" element={<ResourcePage config={serviceConfig} user={user} />} />
    <Route path="/customers" element={<ResourcePage config={customerConfig} user={user} />} />
    <Route path="/finance" element={<RoleRoute user={user} roles={['admin', 'manager']}><Finance user={user} /></RoleRoute>} />
    <Route path="/employees" element={<Employees user={user} />} />
    <Route path="/inventory" element={<Inventory user={user} />} />
    <Route path="/equipment" element={<Equipment user={user} />} />
    <Route path="/documents" element={<Documents user={user} />} />
    <Route path="/tasks" element={<Tasks user={user} />} />
    <Route path="/contacts" element={<Contacts user={user} />} />
    <Route path="/complaints" element={<Complaints user={user} />} />
    <Route path="/reports" element={<RoleRoute user={user} roles={['admin', 'manager']}><Reports /></RoleRoute>} />
    <Route path="/settings" element={<Settings user={user} preferences={preferences} onPreferences={setPreferences} />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></Layout>;
}

export default function App() { return <ToastProvider><AppContent /></ToastProvider>; }
