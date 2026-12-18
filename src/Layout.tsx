import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api, jsonBody, roleLabels, statusLabel } from './api';
import { Icon } from './components';
import type { Preferences, Row, User } from './types';
import { discardOutbox, getOfflineUserId, getOutbox, syncOutbox, type OutboxItem } from './offline';

const navigation = [
  { to: '/', label: 'داشبورد', icon: 'dashboard', end: true },
  { to: '/orders', label: 'سفارش‌ها', icon: 'orders' },
  { to: '/customers', label: 'مشتریان', icon: 'customers' },
  { to: '/services', label: 'خدمات و تعرفه', icon: 'services' },
  { to: '/finance', label: 'صندوق و مالی', icon: 'finance', roles: ['admin', 'manager'] },
  { to: '/employees', label: 'کارکنان و حقوق', icon: 'employees' },
  { to: '/inventory', label: 'انبار', icon: 'inventory' },
  { to: '/equipment', label: 'تجهیزات', icon: 'equipment' },
  { to: '/documents', label: 'اسناد مشتریان', icon: 'documents' },
  { to: '/tasks', label: 'وظایف و یادداشت‌ها', icon: 'tasks' },
  { to: '/reports', label: 'گزارش‌های مدیریتی', icon: 'reports', roles: ['admin', 'manager'] },
  { to: '/settings', label: 'تنظیمات و امنیت', icon: 'settings' },
];

export default function Layout({ user, preferences, onPreferences, onLogout, children }: {
  user: User;
  preferences: Preferences;
  onPreferences: (preferences: Preferences) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Row>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifications, setNotifications] = useState<Row[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [savingTheme, setSavingTheme] = useState(false);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setMobileOpen(false); setSearchOpen(false); }, [location.pathname]);
  const refreshOutbox = useCallback(() => setOutbox(getOutbox()), []);
  useEffect(() => {
    refreshOutbox();
    window.addEventListener('rose:outbox-changed', refreshOutbox);
    return () => window.removeEventListener('rose:outbox-changed', refreshOutbox);
  }, [refreshOutbox]);
  useEffect(() => {
    if (query.trim().length < 2) { setResults({}); return; }
    const timer = window.setTimeout(() => {
      api<Row>(`/search?q=${encodeURIComponent(query.trim())}`).then((data) => { setResults(data); setSearchOpen(true); }).catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const load = () => api<Row>('/notifications').then((data) => setNotifications(data.items || [])).catch(() => {});
    load();
    const timer = window.setInterval(load, 60000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const saveTheme = async () => {
    const next = { ...preferences, theme: preferences.theme === 'light' ? 'dark' as const : 'light' as const };
    setSavingTheme(true);
    try {
      const data = await api<Row>('/auth/preferences', { method: 'PUT', body: jsonBody(next) });
      onPreferences(data.preferences);
    } finally { setSavingTheme(false); }
  };

  const markRead = async (id: number) => {
    await api(`/notifications/${id}/read`, { method: 'POST' });
    setNotifications((current) => current.map((item) => item.id === id ? { ...item, read_at: new Date().toISOString() } : item));
  };

  const goSearch = (path: string) => {
    navigate(`${path}?search=${encodeURIComponent(query.trim())}`);
    setSearchOpen(false);
    setQuery('');
  };

  const synchronize = async () => {
    setSyncing(true);
    try { await syncOutbox(); } finally { refreshOutbox(); setSyncing(false); }
  };
  const pendingOutbox = outbox.filter((item) => item.userId === getOfflineUserId());
  const discard = (item: OutboxItem) => {
    if (!window.confirm('این عملیات آفلاین را از صف حذف کنید؟ دادهٔ سرور تغییر نمی‌کند.')) return;
    discardOutbox(item.id); refreshOutbox();
  };

  const nav = <nav className="side-nav" aria-label="منوی اصلی">
    {navigation.filter((item) => !item.roles || item.roles.includes(user.role)).map((item) => <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name={item.icon} /><span>{item.label}</span></NavLink>)}
  </nav>;

  return <div className={`app-shell background-${preferences.background}`}>
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark">R</div><div><strong>ROSE NET</strong><span>مدیریت یکپارچه کافی‌نت</span></div></div>
      {nav}
      <div className="sidebar-footer"><div className="user-chip"><span className="avatar">{user.display_name.slice(0, 1)}</span><div><strong>{user.display_name}</strong><small>{roleLabels[user.role]}</small></div></div><button className="nav-link logout-link" onClick={onLogout}><Icon name="logout" /><span>خروج از حساب</span></button></div>
    </aside>
    {mobileOpen && <button className="sidebar-overlay" aria-label="بستن منو" onClick={() => setMobileOpen(false)} />}
    <div className="main-shell">
      <header className="topbar glass">
        <button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="باز کردن منو"><Icon name="menu" /></button>
        <div className="global-search" ref={searchRef}>
          <Icon name="search" size={18} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} onFocus={() => query.length >= 2 && setSearchOpen(true)} placeholder="جست‌وجوی مشتری، سفارش، خدمت یا وظیفه…" aria-label="جست‌وجوی سراسری" />
          {searchOpen && query.length >= 2 && <div className="search-results glass-strong">
            {(['customers', 'orders', 'services', 'tasks'] as const).map((group) => (results[group] || []).length > 0 && <div className="search-group" key={group}><small>{group === 'customers' ? 'مشتریان' : group === 'orders' ? 'سفارش‌ها' : group === 'services' ? 'خدمات' : 'وظایف'}</small>{results[group].map((item: Row) => <button key={item.id} onClick={() => goSearch(group === 'customers' ? '/customers' : group === 'orders' ? '/orders' : group === 'services' ? '/services' : '/tasks')}>{group === 'customers' ? item.full_name : group === 'orders' ? item.order_number : group === 'services' ? item.name : item.title}<span>{group === 'orders' ? statusLabel(item.status) : group === 'customers' ? item.phone : group === 'services' ? 'تعرفه' : statusLabel(item.status)}</span></button>)}</div>)}
            {Object.values(results).every((items) => !items || (items as Row[]).length === 0) && <div className="search-empty">نتیجه‌ای پیدا نشد.</div>}
          </div>}
        </div>
        <div className="topbar-actions">
          <div className="notification-wrap"><button className="icon-button" onClick={() => setNotificationsOpen((value) => !value)} aria-label="اعلان‌ها"><Icon name="bell" />{notifications.some((item) => !item.read_at) && <i className="notification-dot" />}</button>{notificationsOpen && <div className="notification-panel glass-strong"><strong>اعلان‌ها</strong>{notifications.length === 0 ? <p>اعلان جدیدی وجود ندارد.</p> : notifications.slice(0, 5).map((item) => <button key={item.id} onClick={() => markRead(item.id)} className={!item.read_at ? 'unread' : ''}><span>{item.title}</span><small>{item.message}</small></button>)}</div>}</div>
          <button className="icon-button" onClick={saveTheme} disabled={savingTheme} aria-label="تغییر تم"><Icon name={preferences.theme === 'light' ? 'moon' : 'sun'} /></button>
          <span className="topbar-avatar">{user.display_name.slice(0, 1)}</span>
        </div>
      </header>
      {pendingOutbox.length > 0 && <div className="offline-banner glass" role="status"><Icon name="upload" size={18} /><div><strong>{pendingOutbox.length} عملیات آفلاین در صف همگام‌سازی</strong><small>{pendingOutbox[0].error || 'پس از اتصال شبکه، عملیات با کلید یکتا ارسال می‌شود.'}</small></div><button className="button button-small button-primary" disabled={syncing} onClick={synchronize}>{syncing ? 'در حال همگام‌سازی…' : 'همگام‌سازی'}</button><button className="text-button" onClick={() => discard(pendingOutbox[0])}>بازبینی و حذف از صف</button></div>}
      <main className="content">{children}</main>
    </div>
  </div>;
}
