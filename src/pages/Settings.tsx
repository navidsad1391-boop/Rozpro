import { useCallback, useEffect, useState } from 'react';
import { api, formatDate, jsonBody, roleLabels } from '../api';
import { ErrorMessage, Field, Icon, Loading, Modal, PageHeader, useToast } from '../components';
import DownloadButton from '../DownloadButton';
import type { Preferences, Row, User } from '../types';

export default function Settings({ user, preferences, onPreferences }: { user: User; preferences: Preferences; onPreferences: (value: Preferences) => void }) {
  const [settings, setSettings] = useState<Row>({});
  const [users, setUsers] = useState<Row[]>([]);
  const [audit, setAudit] = useState<Row[]>([]);
  const [loginHistory, setLoginHistory] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'business' | 'users' | 'security'>('business');
  const [userOpen, setUserOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Row | null>(null);
  const [userForm, setUserForm] = useState<Row>({});
  const [saving, setSaving] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const toast = useToast();
  const canManage = ['admin', 'manager'].includes(user.role);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const settingData = await api<Row>('/settings'); setSettings(settingData.item || {});
      if (canManage) {
        const [userData, auditData, loginData] = await Promise.all([api<Row>('/auth/users'), api<Row>('/audit'), api<Row>('/login-history')]);
        setUsers(userData.users || []); setAudit(auditData.items || []); setLoginHistory(loginData.items || []);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در بارگذاری تنظیمات.'); }
    finally { setLoading(false); }
  }, [canManage]);
  useEffect(() => { load(); }, [load]);

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try { const data = await api<Row>('/settings', { method: 'PUT', body: jsonBody(settings) }); setSettings(data.item); toast('اطلاعات کسب‌وکار ذخیره شد.'); }
    catch (err) { toast(err instanceof Error ? err.message : 'ذخیره ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };
  const savePreferences = async (next: Preferences) => {
    try { const data = await api<Row>('/auth/preferences', { method: 'PUT', body: jsonBody(next) }); onPreferences(data.preferences); toast('تنظیمات ظاهری ذخیره شد.'); }
    catch (err) { toast(err instanceof Error ? err.message : 'ذخیره تنظیمات ناموفق بود.', 'error'); }
  };
  const openUser = (item?: Row) => {
    setEditingUser(item || null);
    setUserForm(item ? { username: item.username, displayName: item.display_name, role: item.role, active: item.active, password: '' } : { username: '', displayName: '', role: 'staff', active: true, password: '' });
    setUserOpen(true);
  };
  const saveUser = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try { await api(`/auth/users${editingUser ? `/${editingUser.id}` : ''}`, { method: editingUser ? 'PATCH' : 'POST', body: jsonBody(userForm) }); toast('کاربر و سطح دسترسی ذخیره شد.'); setUserOpen(false); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'ذخیره کاربر ناموفق بود.', 'error'); }
    finally { setSaving(false); }
  };

  const restoreBackup = async () => {
    if (!restoreFile) { toast('فایل پشتیبان را انتخاب کنید.', 'error'); return; }
    setRestoring(true);
    try {
      const snapshot = JSON.parse(await restoreFile.text());
      const result = await api<Row>('/backup/restore?confirmation=RESTORE', { method: 'POST', body: jsonBody(snapshot) });
      toast(result.message || 'پشتیبان بازیابی شد.');
      setRestoreFile(null);
    } catch (err) { toast(err instanceof Error ? err.message : 'بازیابی پشتیبان ناموفق بود.', 'error'); }
    finally { setRestoring(false); }
  };

  return <section className="page">
    <PageHeader title="تنظیمات و امنیت" subtitle="اطلاعات کسب‌وکار، دسترسی کاربران و سوابق امنیتی" />
    <div className="tab-bar glass"><button className={tab === 'business' ? 'active' : ''} onClick={() => setTab('business')}>کسب‌وکار و ظاهر</button>{canManage && <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>کاربران و دسترسی</button>}{canManage && <button className={tab === 'security' ? 'active' : ''} onClick={() => setTab('security')}>امنیت و سوابق</button>}</div>
    {error && <ErrorMessage message={error} onRetry={load} />}
    {loading ? <Loading /> : tab === 'business' ? <div className="settings-grid"><form className="glass form-card" onSubmit={saveSettings}><div className="card-title"><h2>اطلاعات کسب‌وکار</h2><Icon name="settings" /></div><Field label="نام کسب‌وکار"><input required value={settings.business_name || ''} onChange={(event) => setSettings({ ...settings, business_name: event.target.value })} /></Field><Field label="تلفن"><input value={settings.phone || ''} onChange={(event) => setSettings({ ...settings, phone: event.target.value })} /></Field><Field label="نشانی"><textarea rows={3} value={settings.address || ''} onChange={(event) => setSettings({ ...settings, address: event.target.value })} /></Field><Field label="آدرس لوگو"><input value={settings.logo_url || ''} onChange={(event) => setSettings({ ...settings, logo_url: event.target.value })} placeholder="آدرس فایل لوگو روی سرور" /></Field><div className="form-grid two-columns"><Field label="واحد پول"><select value={settings.currency || 'IRR'} onChange={(event) => setSettings({ ...settings, currency: event.target.value })}><option value="IRR">ریال</option><option value="IRT">تومان</option><option value="USD">دلار</option><option value="EUR">یورو</option></select></Field><Field label="نرخ مالیات (%)"><input type="number" min="0" max="100" step="0.01" value={settings.tax_rate ?? 0} onChange={(event) => setSettings({ ...settings, tax_rate: event.target.value })} /></Field></div><button className="button button-primary" disabled={saving}>ذخیره اطلاعات</button></form><div className="glass form-card"><div className="card-title"><h2>ظاهر و تجربه کاربری</h2><Icon name="sun" /></div><Field label="تم"><select value={preferences.theme} onChange={(event) => savePreferences({ ...preferences, theme: event.target.value as Preferences['theme'] })}><option value="light">روشن</option><option value="dark">تاریک</option></select></Field><Field label="تصویر پس‌زمینه"><select value={preferences.background} onChange={(event) => savePreferences({ ...preferences, background: event.target.value })}><option value="nature">طبیعت</option><option value="rose">رز</option><option value="violet">بنفش</option></select></Field><p className="form-hint">چیدمان و مخفی‌سازی ویجت‌ها از دکمه «شخصی‌سازی» داشبورد انجام می‌شود و در حساب شما ذخیره می‌گردد.</p></div><div className="glass form-card backup-card"><div className="card-title"><h2>پشتیبان‌گیری و بازیابی</h2><Icon name="documents" /></div>{user.role === 'admin' ? <><p>فایل JSON شامل جداول پایگاه‌داده و فایل‌های اسناد است. قبل از بازیابی از داده‌های فعلی نسخهٔ پشتیبان تهیه کنید.</p><div className="form-actions"><DownloadButton path="/backup" filename="rose-net-backup.json" label="دریافت پشتیبان" /><input type="file" accept="application/json,.json" onChange={(event) => setRestoreFile(event.target.files?.[0] || null)} aria-label="فایل پشتیبان" /><button type="button" className="button button-primary" disabled={restoring || !restoreFile} onClick={restoreBackup}>{restoring ? 'در حال بازیابی…' : 'بازیابی فایل انتخاب‌شده'}</button></div><p className="form-hint">بازیابی داده‌های فعلی را جایگزین می‌کند و فقط با تأیید صریح سرور انجام می‌شود.</p></> : <p>پشتیبان‌گیری و بازیابی فقط برای مدیر ارشد در دسترس است.</p>}</div></div> : tab === 'users' ? <div><div className="section-heading"><h2>کاربران سامانه</h2>{user.role === 'admin' && <button className="button button-primary" onClick={() => openUser()}><Icon name="plus" size={16} />کاربر جدید</button>}</div><div className="table-card glass"><div className="table-scroll"><table><thead><tr><th>کاربر</th><th>نام کاربری</th><th>نقش</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{users.map((item) => <tr key={item.id}><td>{item.display_name}</td><td>{item.username}</td><td>{roleLabels[item.role]}</td><td>{item.active ? 'فعال' : 'غیرفعال'}</td><td>{user.role === 'admin' && <button className="icon-button" onClick={() => openUser(item)}><Icon name="edit" size={17} /></button>}</td></tr>)}</tbody></table></div></div></div> : <div className="security-grid"><div className="list-card glass"><div className="card-title"><h2>سوابق فعالیت</h2><span>{audit.length} رکورد</span></div><div className="mini-list">{audit.map((row) => <div key={row.id}><div><strong>{row.action}</strong><small>{row.entity_type} #{row.entity_id} | {row.actor_name || 'سیستم'}</small></div><span>{formatDate(row.created_at, true)}</span></div>)}</div></div><div className="list-card glass"><div className="card-title"><h2>تاریخچه ورود</h2><span>{loginHistory.length} رکورد</span></div><div className="mini-list">{loginHistory.map((row) => <div key={row.id}><div><strong>{row.username || 'کاربر نامشخص'}</strong><small>{row.ip_address || '—'}</small></div><StatusLabel success={row.success} /></div>)}</div></div></div>}
    {userOpen && <Modal title={editingUser ? 'ویرایش کاربر' : 'کاربر جدید'} onClose={() => setUserOpen(false)}><form className="form-grid" onSubmit={saveUser}><Field label="نام کاربری"><input required value={userForm.username || ''} onChange={(event) => setUserForm({ ...userForm, username: event.target.value })} /></Field><Field label="نام نمایش"><input required value={userForm.displayName || ''} onChange={(event) => setUserForm({ ...userForm, displayName: event.target.value })} /></Field><Field label="نقش"><select value={userForm.role} onChange={(event) => setUserForm({ ...userForm, role: event.target.value })}><option value="staff">کارمند</option><option value="manager">مدیر</option><option value="admin">مدیر ارشد</option></select></Field><Field label={editingUser ? 'رمز جدید (اختیاری)' : 'رمز عبور'}><input type="password" minLength={8} maxLength={8} pattern="[0-9]{8}" inputMode="numeric" required={!editingUser} placeholder="دقیقاً ۸ رقم" value={userForm.password || ''} onChange={(event) => setUserForm({ ...userForm, password: event.target.value })} /></Field><label className="check-label"><input type="checkbox" checked={Boolean(userForm.active)} onChange={(event) => setUserForm({ ...userForm, active: event.target.checked })} />حساب فعال است</label><div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setUserOpen(false)}>انصراف</button><button className="button button-primary" disabled={saving}>ذخیره</button></div></form></Modal>}
  </section>;
}

function StatusLabel({ success }: { success: boolean }) {
  return <span className={`status-badge ${success ? 'status-completed' : 'status-cancelled'}`}>{success ? 'موفق' : 'ناموفق'}</span>;
}
