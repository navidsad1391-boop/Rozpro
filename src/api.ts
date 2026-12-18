import { enqueueOffline, getOfflineUserId } from './offline';
import {
  applyAuthHeaders,
  clearAuthToken,
  getApiBaseUrl,
  getApiUrl,
  getRequestCredentials,
  requiresApiBaseUrl,
  setAuthToken,
  shouldUseBearer,
} from './connection';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function requestKey() {
  return globalThis.crypto?.randomUUID?.() || `offline-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (isMutation && !headers.has('Idempotency-Key')) headers.set('Idempotency-Key', requestKey());
  if (requiresApiBaseUrl() && !getApiBaseUrl()) {
    throw new ApiError(0, 'برای اتصال ابتدا آدرس سرور HTTPS را در صفحهٔ ورود وارد و آزمایش کنید.');
  }
  applyAuthHeaders(headers);
  let response: Response;
  try {
    response = await fetch(getApiUrl(path), {
      ...options,
      credentials: getRequestCredentials(),
      method,
      headers,
    });
  } catch (error) {
    const canQueue = isMutation && error instanceof TypeError && typeof options.body === 'string'
      && !path.startsWith('/auth/') && !path.startsWith('/backup/');
    const userId = getOfflineUserId();
    const key = headers.get('Idempotency-Key');
    const queuedHeaders = Object.fromEntries(
      [...headers.entries()].filter(([name]) => !['authorization', 'x-rose-auth'].includes(name.toLowerCase())),
    );
    if (canQueue && userId && key && enqueueOffline({
      key, userId, path, method, body: options.body as string, headers: queuedHeaders,
    })) {
      throw new ApiError(0, 'ارتباط قطع است؛ عملیات در صف آفلاین ذخیره شد و پس از اتصال همگام می‌شود.');
    }
    throw new ApiError(0, 'ارتباط با سرور برقرار نشد. اتصال شبکه و آدرس سرور را بررسی کنید.');
  }
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') {
      clearAuthToken();
      window.dispatchEvent(new Event('rose:unauthorized'));
    }
    throw new ApiError(response.status, typeof payload === 'object' && payload?.error ? payload.error : 'خطا در ارتباط با سرور.');
  }
  if (path === '/auth/login' && shouldUseBearer() && typeof payload === 'object' && payload && typeof payload.token === 'string') {
    setAuthToken(payload.token);
  }
  if (path === '/auth/logout') clearAuthToken();
  return payload as T;
}

export function jsonBody(value: unknown): BodyInit {
  return JSON.stringify(value);
}

export function formatMoney(value: unknown): string {
  const number = Number(value || 0);
  return `${new Intl.NumberFormat('fa-IR').format(number)} تومان`;
}

export function formatNumber(value: unknown): string {
  return new Intl.NumberFormat('fa-IR').format(Number(value || 0));
}

export function formatDate(value: unknown, withTime = false): string {
  if (!value) return '—';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fa-IR', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

export const statusLabels: Record<string, string> = {
  registered: 'ثبت‌شده', pending: 'در انتظار', in_progress: 'در حال انجام', ready: 'آماده تحویل',
  completed: 'تکمیل‌شده', cancelled: 'لغوشده', todo: 'انجام‌نشده', done: 'انجام‌شده',
  open: 'باز', resolved: 'حل‌شده', active: 'فعال', maintenance: 'در تعمیر', retired: 'خارج از سرویس',
  present: 'حاضر', late: 'تأخیر', leave: 'مرخصی', absent: 'غایب', income: 'دریافت', expense: 'پرداخت',
  cash: 'نقدی', card: 'کارت‌خوان', transfer: 'کارت‌به‌کارت', other: 'سایر',
  purchase: 'خرید', consumption: 'مصرف', sale: 'فروش', adjustment: 'اصلاح موجودی',
};

export const roleLabels: Record<string, string> = { admin: 'مدیر ارشد', manager: 'مدیر', staff: 'کارمند' };

export function statusLabel(value: unknown): string {
  return statusLabels[String(value)] || String(value || '—');
}

export function toInputDate(value: unknown): string {
  if (!value) return '';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function toInputDateTime(value: unknown) {
  if (!value) return '';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
