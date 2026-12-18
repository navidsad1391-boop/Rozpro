import { Capacitor } from '@capacitor/core';

const API_BASE_KEY = 'rose-net-api-base-url';
let memoryToken = '';

export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

export function isGitHubPages() {
  return typeof window !== 'undefined' && /(^|\.)github\.io$/.test(window.location.hostname);
}

export function requiresApiBaseUrl() {
  return isNativeApp() || isGitHubPages();
}

function readStorage(key: string) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function writeStorage(key: string, value: string) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

function removeStorage(key: string) {
  try { localStorage.removeItem(key); } catch { /* Ignore unavailable storage. */ }
}

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, '');
}

export function getApiBaseUrl() {
  const stored = normalizeBaseUrl(readStorage(API_BASE_KEY));
  const configured = normalizeBaseUrl(String(import.meta.env.VITE_API_BASE_URL || ''));
  return stored || configured;
}

export function setApiBaseUrl(value: string) {
  const normalized = normalizeBaseUrl(value);
  if (!normalized) { clearApiBaseUrl(); return; }
  let url: URL;
  try { url = new URL(normalized); } catch { throw new Error('آدرس سرور معتبر نیست.'); }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const requiresSecureConnection = requiresApiBaseUrl();
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal && !requiresSecureConnection)) {
    throw new Error(requiresSecureConnection
      ? 'برای Android و GitHub Pages فقط آدرس سرور HTTPS قابل قبول است.'
      : 'برای اتصال از راه دور از آدرس HTTPS استفاده کنید.');
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
    throw new Error('فقط آدرس پایهٔ سرور را وارد کنید؛ مثال: https://example.com');
  }
  if (!writeStorage(API_BASE_KEY, url.origin)) {
    throw new Error('مرورگر اجازهٔ ذخیرهٔ آدرس سرور را نداد؛ تنظیمات مرورگر را بررسی کنید.');
  }
  clearAuthToken();
  window.dispatchEvent(new Event('rose:connection-changed'));
}

export function clearApiBaseUrl() {
  removeStorage(API_BASE_KEY);
  clearAuthToken();
  window.dispatchEvent(new Event('rose:connection-changed'));
}

export function getApiUrl(path: string) {
  const base = getApiBaseUrl();
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}/api${suffix}`;
}

export function shouldUseBearer() {
  return requiresApiBaseUrl() || Boolean(getApiBaseUrl());
}

export function getRequestCredentials(): RequestCredentials {
  return shouldUseBearer() ? 'omit' : 'same-origin';
}

export function getAuthToken() {
  return memoryToken;
}

export function setAuthToken(token: string) {
  memoryToken = token;
}

export function clearAuthToken() {
  memoryToken = '';
}

export function applyAuthHeaders(headers: Headers) {
  if (!shouldUseBearer()) return;
  headers.set('X-Rose-Auth', 'bearer');
  const token = getAuthToken();
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
}
