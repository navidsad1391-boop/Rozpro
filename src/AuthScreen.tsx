import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, jsonBody } from './api';
import ConnectionSettings from './ConnectionSettings';
import { getApiBaseUrl, requiresApiBaseUrl } from './connection';
import { ErrorMessage, Icon } from './components';
import type { User } from './types';

export default function AuthScreen({ needsSetup, onAuthenticated, onConnectionChanged }: { needsSetup: boolean; onAuthenticated: (user: User) => Promise<void>; onConnectionChanged?: () => void }) {
  const [form, setForm] = useState({ username: '', displayName: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    if (requiresApiBaseUrl() && !getApiBaseUrl()) { setError('ابتدا آدرس سرور HTTPS را وارد و اتصال را آزمایش کنید.'); return; }
    if (needsSetup && form.password !== form.confirm) { setError('تکرار رمز عبور با رمز یکسان نیست.'); return; }
    setLoading(true);
    try {
      if (needsSetup) await api('/auth/setup', { method: 'POST', body: jsonBody(form) });
      const data = await api<{ user: User }>('/auth/login', { method: 'POST', body: jsonBody({ username: form.username, password: form.password }) });
      await onAuthenticated(data.user); navigate('/');
    } catch (err) { setError(err instanceof Error ? err.message : 'ورود ناموفق بود.'); }
    finally { setLoading(false); }
  };

  return <main className="auth-page"><div className="auth-visual"><div className="auth-brand"><div className="brand-mark">R</div><div><strong>ROSE NET</strong><span>مدیریت یکپارچه کافی‌نت</span></div></div><div className="auth-visual-copy"><span className="eyebrow">یک سامانه، همهٔ فرآیندها</span><h1>کسب‌وکار خود را<br />با دقت و اطمینان مدیریت کنید.</h1><p>سفارش، مشتری، صندوق، انبار، کارکنان و گزارش‌ها در یک پایگاه‌دادهٔ یکپارچه.</p><div className="auth-features"><span><Icon name="check" />داده‌های واقعی و قابل پیگیری</span><span><Icon name="check" />دسترسی بر اساس نقش</span><span><Icon name="check" />طراحی فارسی و واکنش‌گرا</span></div></div><small>نسخهٔ اولیهٔ عملیاتی · اطلاعات نمونه به‌صورت خودکار بارگذاری نمی‌شود</small></div><section className="auth-form-card glass-strong">{requiresApiBaseUrl() && <ConnectionSettings onChanged={onConnectionChanged} />}<div className="auth-form-heading"><span className="auth-lock"><Icon name="settings" size={25} /></span><h2>{needsSetup ? 'ساخت حساب مدیر ارشد' : 'ورود به ROSE NET'}</h2><p>{needsSetup ? 'اولین حساب را بسازید؛ این حساب تمام دسترسی‌ها را دارد.' : 'برای ادامه، نام کاربری و رمز عبور خود را وارد کنید.'}</p></div>{error && <ErrorMessage message={error} />}<form onSubmit={submit} className="form-grid"><label className="field"><span>نام کاربری</span><input required autoComplete="username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder="نام کاربری انگلیسی" /></label>{needsSetup && <label className="field"><span>نام نمایش</span><input required value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} placeholder="نام مدیر" /></label>}<label className="field"><span>رمز عبور</span><input required type="password" minLength={8} maxLength={8} pattern="[0-9]{8}" inputMode="numeric" autoComplete={needsSetup ? 'new-password' : 'current-password'} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="دقیقاً ۸ رقم" /></label>{needsSetup && <label className="field"><span>تکرار رمز عبور</span><input required type="password" minLength={8} maxLength={8} pattern="[0-9]{8}" inputMode="numeric" autoComplete="new-password" placeholder="تکرار دقیقاً ۸ رقم" value={form.confirm} onChange={(event) => setForm({ ...form, confirm: event.target.value })} /></label>}<button className="button button-primary auth-submit" disabled={loading}>{loading ? 'در حال انجام…' : needsSetup ? 'ساخت حساب و ورود' : 'ورود به سامانه'}</button></form><p className="auth-footnote">{requiresApiBaseUrl() ? 'رمزها با scrypt روی سرور ذخیره می‌شوند؛ توکن جلسه فقط در حافظه برنامه نگه داشته می‌شود.' : 'رمزها با الگوریتم scrypt روی سرور ذخیره می‌شوند و جلسه با کوکی HttpOnly مدیریت می‌شود.'}</p></section></main>;
}
