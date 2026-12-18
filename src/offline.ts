import {
  applyAuthHeaders,
  clearAuthToken,
  getApiBaseUrl,
  getApiUrl,
  getAuthToken,
  getRequestCredentials,
  isGitHubPages,
  isNativeApp,
  requiresApiBaseUrl,
  shouldUseBearer,
} from './connection';

export type OutboxItem = {
  id: string;
  key: string;
  userId: number;
  path: string;
  method: string;
  body: string;
  headers: Record<string, string>;
  createdAt: string;
  status: 'pending' | 'conflict' | 'error';
  error?: string;
};

const OUTBOX_KEY = 'rose-net-outbox-v1';
const USER_KEY = 'rose-net-user-id';
let syncPromise: Promise<{ synced: number; conflicts: number }> | null = null;

function notify() { window.dispatchEvent(new Event('rose:outbox-changed')); }
function sanitizeHeaders(headers: Record<string, string>) {
  return Object.fromEntries(Object.entries(headers || {}).filter(([name]) => !['authorization', 'x-rose-auth'].includes(name.toLowerCase())));
}
function makeId() { return globalThis.crypto?.randomUUID?.() || `offline-${Date.now()}-${Math.random().toString(36).slice(2)}`; }

export function setOfflineUser(userId: number | null) {
  try {
    if (userId === null) localStorage.removeItem(USER_KEY);
    else localStorage.setItem(USER_KEY, String(userId));
  } catch { /* Storage may be unavailable in private mode. */ }
}

export function getOfflineUserId() {
  try {
    const value = Number(localStorage.getItem(USER_KEY));
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch { return null; }
}

export function getOutbox(): OutboxItem[] {
  try {
    const value = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    const items = value as OutboxItem[];
    const sanitized = items.map((item) => ({ ...item, headers: sanitizeHeaders(item.headers) }));
    if (JSON.stringify(items) !== JSON.stringify(sanitized)) {
      try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(sanitized)); } catch { /* Ignore unavailable storage. */ }
    }
    return sanitized;
  } catch { return []; }
}

function saveOutbox(items: OutboxItem[]) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  notify();
}

export function enqueueOffline(item: Omit<OutboxItem, 'id' | 'createdAt' | 'status'>): boolean {
  try {
    const items = getOutbox();
    if (items.some((current) => current.userId === item.userId && current.key === item.key)) return true;
    items.push({ ...item, headers: sanitizeHeaders(item.headers), id: makeId(), createdAt: new Date().toISOString(), status: 'pending' });
    saveOutbox(items);
    return true;
  } catch { return false; }
}

export function discardOutbox(id: string) {
  saveOutbox(getOutbox().filter((item) => item.id !== id));
}

export function clearOutbox() {
  try { localStorage.removeItem(OUTBOX_KEY); } catch { /* Ignore unavailable storage. */ }
  notify();
}

function updateOutbox(id: string, patch: Partial<OutboxItem>) {
  saveOutbox(getOutbox().map((item) => item.id === id ? { ...item, ...patch } : item));
}

async function performSync() {
  const userId = getOfflineUserId();
  let synced = 0;
  let conflicts = 0;
  if (!userId) return { synced, conflicts };
  if (requiresApiBaseUrl() && !getApiBaseUrl()) return { synced, conflicts };
  if (shouldUseBearer() && !getAuthToken()) return { synced, conflicts };
  for (const item of getOutbox()) {
    if (item.userId !== userId) continue;
    try {
      const headers = new Headers(item.headers);
      applyAuthHeaders(headers);
      const response = await fetch(getApiUrl(item.path), {
        method: item.method,
        headers,
        body: item.body,
        credentials: getRequestCredentials(),
      });
      const text = await response.text();
      const isJson = (response.headers.get('content-type') || '').includes('application/json');
      if (response.ok && isJson) {
        saveOutbox(getOutbox().filter((current) => current.id !== item.id));
        synced += 1;
        continue;
      }
      let message = response.ok ? 'پاسخ سرور JSON معتبر نبود؛ عملیات باقی ماند.' : `پاسخ سرور: ${response.status}`;
      try { message = JSON.parse(text).error || message; } catch {}
      if (response.status === 401) {
        clearAuthToken();
        window.dispatchEvent(new Event('rose:unauthorized'));
      }
      const status = response.status === 409 ? 'conflict' : 'error';
      updateOutbox(item.id, { status, error: message.slice(0, 500) });
      conflicts += 1;
    } catch {
      // A network failure keeps the operation queued for the next online event.
      break;
    }
  }
  notify();
  return { synced, conflicts };
}

export function syncOutbox() {
  if (!syncPromise) syncPromise = performSync().finally(() => { syncPromise = null; });
  return syncPromise;
}

export async function clearOfflineCaches() {
  if (!('caches' in window)) return;
  await Promise.all([caches.delete('rose-net-shell-v1'), caches.delete('rose-net-api-v1'), caches.delete('rose-net-api-v2')]).catch(() => {});
}

export function registerOffline() {
  getOutbox();
  if (!isNativeApp() && !isGitHubPages() && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  window.addEventListener('online', () => { void syncOutbox(); });
  window.addEventListener('rose:connection-changed', () => { clearOutbox(); setOfflineUser(null); });
  void syncOutbox();
}
