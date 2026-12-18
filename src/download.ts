import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  applyAuthHeaders,
  clearAuthToken,
  getApiBaseUrl,
  getApiUrl,
  getRequestCredentials,
  isNativeApp,
  requiresApiBaseUrl,
} from './connection';

function safeFilename(value: string) {
  const safe = value.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return safe || 'rose-net-download';
}

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خوانش فایل برای ذخیرهٔ native ناموفق بود.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

export async function downloadApiFile(path: string, filename: string): Promise<'download' | 'share'> {
  if (requiresApiBaseUrl() && !getApiBaseUrl()) {
    throw new Error('ابتدا آدرس سرور HTTPS را در صفحهٔ ورود وارد کنید.');
  }
  const headers = new Headers();
  applyAuthHeaders(headers);
  let response: Response;
  try {
    response = await fetch(getApiUrl(path), { headers, credentials: getRequestCredentials() });
  } catch {
    throw new Error('ارتباط با سرور برقرار نشد؛ فایل دریافت نشد.');
  }
  if (!response.ok) {
    const text = await response.text();
    let message = `دریافت فایل ناموفق بود (وضعیت ${response.status}).`;
    try { message = JSON.parse(text).error || message; } catch { /* Keep the status message. */ }
    if (response.status === 401) {
      clearAuthToken();
      window.dispatchEvent(new Event('rose:unauthorized'));
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const safeName = safeFilename(filename);
  if (!isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'download';
  }
  const data = await blobToBase64(blob);
  const written = await Filesystem.writeFile({
    path: `exports/${safeName}`,
    data,
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title: 'ROSE NET',
    dialogTitle: 'اشتراک‌گذاری فایل ROSE NET',
    files: [written.uri],
  });
  return 'share';
}
