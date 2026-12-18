import { useState } from 'react';
import { Icon, useToast } from './components';
import { downloadApiFile } from './download';

export default function DownloadButton({ path, filename, label, className = 'button button-secondary', iconOnly = false }: {
  path: string;
  filename: string;
  label: string;
  className?: string;
  iconOnly?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const mode = await downloadApiFile(path, filename);
      toast(mode === 'share' ? 'فایل برای اشتراک‌گذاری آماده شد.' : 'فایل دریافت شد.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'دریافت فایل ناموفق بود.', 'error');
    } finally { setBusy(false); }
  };
  return <button type="button" className={className} onClick={download} disabled={busy} title={label} aria-label={label}>
    <Icon name="download" size={iconOnly ? 17 : 16} />{!iconOnly && (busy ? 'در حال دریافت…' : label)}
  </button>;
}
