import { useEffect, useState } from 'react';
import { api } from './api';
import { ErrorMessage, Field, Icon } from './components';
import { getApiBaseUrl, isGitHubPages, setApiBaseUrl } from './connection';
import type { Row } from './types';

export default function ConnectionSettings({ onChanged }: { onChanged?: () => void }) {
  const [value, setValue] = useState(getApiBaseUrl());
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const refresh = () => setValue(getApiBaseUrl());
    window.addEventListener('rose:connection-changed', refresh);
    return () => window.removeEventListener('rose:connection-changed', refresh);
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(''); setSaved(false); setTesting(true);
    if (!value.trim()) { setError('آدرس سرور را وارد کنید.'); setTesting(false); return; }
    let addressSaved = false;
    try {
      setApiBaseUrl(value);
      addressSaved = true;
      setValue(getApiBaseUrl());
      const health = await api<Row>('/health');
      if (health.ok !== true) throw new Error('پاسخ سلامت سرور معتبر نیست.');
      setSaved(true);
      onChanged?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'خطای ناشناخته';
      setError(addressSaved ? `آدرس ذخیره شد، اما اتصال تأیید نشد: ${message}` : message);
    } finally { setTesting(false); }
  };

  return <section className="glass form-card connection-card" aria-label="تنظیم اتصال سرور">
    <div className="card-title"><h2>اتصال به سرور</h2><Icon name="settings" /></div>
    <p className="form-hint">آدرس پایهٔ سرور را بدون مسیر API وارد کنید، مثلاً https://example.com</p>
    {isGitHubPages() && <p className="form-hint">GitHub Pages static است؛ برای ورود، آدرس API HTTPS جداگانه لازم است.</p>}
    <form className="form-grid" onSubmit={submit}>
      <Field label="آدرس سرور"><input type="url" required value={value} onChange={(event) => { setValue(event.target.value); setSaved(false); }} placeholder="https://example.com" dir="ltr" /></Field>
      <button className="button button-secondary" type="submit" disabled={testing}>{testing ? 'در حال آزمایش…' : 'ذخیره و آزمایش اتصال'}</button>
    </form>
    {error && <ErrorMessage message={error} />}
    {saved && <p className="form-hint" role="status">آدرس ذخیره شد. برای اطمینان، ورود را دوباره انجام دهید.</p>}
    <p className="form-hint">توکن جلسه در Android و GitHub Pages فقط در حافظه نگه داشته می‌شود و با بستن برنامه یا refresh از بین می‌رود؛ در localStorage ذخیره نمی‌شود.</p>
  </section>;
}
