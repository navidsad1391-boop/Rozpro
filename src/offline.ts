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
function makeId() { return globalThis.crypto?.randomUUID?.() || `offline-${Date.now()}-${Math.random().toString(36).slice(2)}`; }

export function setOfflineUser(userId: number | null) {
  if (userId === null) localStorage.removeItem(USER_KEY);
  else localStorage.setItem(USER_KEY, String(userId));
}

export function getOfflineUserId() {
  const value = Number(localStorage.getItem(USER_KEY));
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function getOutbox(): OutboxItem[] {
  try {
    const value = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
    return Array.isArray(value) ? value as OutboxItem[] : [];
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
    items.push({ ...item, id: makeId(), createdAt: new Date().toISOString(), status: 'pending' });
    saveOutbox(items);
    return true;
  } catch { return false; }
}

export function discardOutbox(id: string) {
  saveOutbox(getOutbox().filter((item) => item.id !== id));
}

function updateOutbox(id: string, patch: Partial<OutboxItem>) {
  saveOutbox(getOutbox().map((item) => item.id === id ? { ...item, ...patch } : item));
}

async function performSync() {
  const userId = getOfflineUserId();
  let synced = 0;
  let conflicts = 0;
  if (!userId) return { synced, conflicts };
  for (const item of getOutbox()) {
    if (item.userId !== userId) continue;
    try {
      const response = await fetch(`/api${item.path}`, {
        method: item.method,
        headers: item.headers,
        body: item.body,
        credentials: 'same-origin',
      });
      if (response.ok) {
        saveOutbox(getOutbox().filter((current) => current.id !== item.id));
        synced += 1;
        continue;
      }
      const text = await response.text();
      let message = `پاسخ سرور: ${response.status}`;
      try { message = JSON.parse(text).error || message; } catch {}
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
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  window.addEventListener('online', () => { void syncOutbox(); });
  void syncOutbox();
}
