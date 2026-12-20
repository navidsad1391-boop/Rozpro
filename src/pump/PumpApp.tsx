import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import Peer, { type DataConnection, type PeerOptions } from 'peerjs';

type Profile = { id: string; name: string; pinHash: string; balance: number; card: string };
type PumpRoom = { code: string };
type PumpScreen = {
  phase: 'idle' | 'card' | 'fueling' | 'receipt';
  sale: number;
  liters: number;
  pricePerLiter: number;
  playerName: string;
  message: string;
  receiptId: string;
  changedAt?: number;
};
type FuelSession = { id: string; profileId: string; playerName: string; target: number; liters: number; sale: number };
type Receipt = { id: string; name: string; liters: number; sale: number; at: string };

const PRICE = 250;
const PROFILES_KEY = 'pump-game-profiles-v1';
const RECEIPTS_KEY = 'pump-game-receipts-v1';
const initialScreen: PumpScreen = { phase: 'idle', sale: 0, liters: 0, pricePerLiter: PRICE, playerName: '', message: 'آمادهٔ سوخت‌گیری', receiptId: '' };
const peerOptions: PeerOptions = {
  host: '0.peerjs.com', port: 443, secure: true, debug: 0,
  // Keep PeerJS's default ICE servers: they include public TURN relays as a fallback
  // when a direct STUN/WebRTC path is blocked by NAT or firewall rules.
};
const stationPeerId = (code: string) => `pump-${code}`;
function pairingCode() {
  const random = new Uint32Array(2);
  crypto.getRandomValues(random);
  const value = (BigInt(random[0]) << 32n) | BigInt(random[1]);
  return String(1_000_000_000n + value % 9_000_000_000n);
}

function readJson<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function money(value: number) { return Math.round(value).toLocaleString('fa-IR'); }
function makeId() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
async function hashPin(pin: string) {
  if (globalThis.crypto?.subtle) {
    const data = new TextEncoder().encode(pin);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `local-${pin}`;
}
function PumpFace({ screen, pin, pinEnabled, authorized, playerName, onPinKey, onVerify }: {
  screen: PumpScreen;
  pin: string;
  pinEnabled: boolean;
  authorized: boolean;
  playerName: string;
  onPinKey: (key: string) => void;
  onVerify: () => void;
}) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const digits = ['1','2','3','4','5','6','7','8','9','*','0','#'];
  return <section className={`tp-pump-face tp-phase-${screen.phase}`} aria-label="نمایشگر واقعی پمپ بنزین بازی">
    <div className="tp-brand-strip"><span className="tp-brand-mark">پ</span><div><strong>پمپ‌بازی</strong><small>جایگاه کودکانهٔ شمارهٔ ۰۱</small></div><span className="tp-live"><i /> {screen.phase === 'fueling' ? 'در حال سوخت‌گیری' : 'سامانهٔ بازی'}</span></div>
    <div className="tp-real-pump-wrap">
      <img className="tp-real-pump-photo" src="./pump/fuel-dispenser.jpg" alt="پنل واقعی پمپ بنزین با نمایشگرها، کارت‌خوان و صفحه‌کلید" />
      <div className="tp-photo-lcd tp-photo-lcd-sale" aria-live="polite"><small>مبلغ فروش</small><strong>{money(screen.sale)}</strong></div>
      <div className="tp-photo-lcd tp-photo-lcd-liters" aria-live="polite"><small>مقدار سوخت</small><strong>{screen.liters.toLocaleString('fa-IR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div>
      {playerName && <span className="tp-photo-player">{playerName}</span>}
    </div>
    <div className="tp-real-console-row">
      <div className="tp-console-instructions">
        <span className="tp-kicker">کارت‌خوان و رمز بازی</span>
        <strong>{authorized ? 'کارت تأیید شد' : 'رمز کارت را روی دکمه‌های پمپ بزنید'}</strong>
        <small>{authorized ? `${playerName} · آمادهٔ سوخت‌گیری` : 'ابتدا کارت بازیکن را انتخاب کنید، سپس کلیدهای عکس را لمس کنید.'}</small>
        <div className={`tp-pin-readout ${authorized ? 'is-authorized' : ''}`} aria-live="polite">
          <span>رمز واردشده</span><b dir="ltr">{authorized ? '✓ تأیید' : pin ? '•'.repeat(pin.length) : '— — — —'}</b>
        </div>
      </div>
      <div className="tp-photo-keypad" aria-label="صفحه‌کلید روی عکس پمپ؛ برای واردکردن رمز کلیدها را لمس کنید">
        <img src="./pump/keypad-closeup.jpg" alt="نمای نزدیک صفحه‌کلید فیزیکی پمپ بنزین" />
        <div className="tp-photo-numeric-grid">
          {digits.map((digit) => <button key={digit} type="button" disabled={!pinEnabled || digit === '*' || digit === '#'} aria-label={digit === '*' || digit === '#' ? 'کلید غیرفعال' : `عدد ${digit}`} onClick={() => onPinKey(digit)}>{digit}</button>)}
        </div>
        <div className="tp-photo-action-keys">
          <button type="button" className="tp-photo-clear-key" disabled={!pinEnabled} aria-label="پاک‌کردن رمز" onClick={() => onPinKey('clear')} />
          <button type="button" className="tp-photo-back-key" disabled={!pinEnabled} aria-label="حذف رقم آخر" onClick={() => onPinKey('back')} />
          <button type="button" className="tp-photo-enter-key" disabled={!pinEnabled} aria-label="تأیید رمز کارت" onClick={onVerify}><span>تأیید</span></button>
        </div>
      </div>
    </div>
    <div className="tp-screen-status"><span className="tp-status-dot" />{screen.message}{screen.playerName && <strong> · {screen.playerName}</strong>}</div>
    <div className="tp-bottom-strip"><span>اعتبار بازی است؛ پرداخت و سوخت واقعی ندارد.</span><span>{clock.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}</span></div>
  </section>;
}

function NozzleRemote({ screen, pressed, connected, onPress, onRelease }: { screen: PumpScreen; pressed: boolean; connected: boolean; onPress: () => void; onRelease: () => void }) {
  return <section className={`tp-nozzle-device ${pressed ? 'is-pressed' : ''}`}>
    <div className="tp-nozzle-device-head"><span className="tp-nozzle-dot" /><div><strong>دستهٔ بنزین بازی</strong><small>گوشی اول · کنترل نازل</small></div><span className="tp-nozzle-status">{!connected ? 'در انتظار اتصال' : pressed ? 'در حال فشار دادن' : screen.phase === 'fueling' ? 'در حال سوخت‌گیری' : 'آماده'}</span></div>
    <div className="tp-nozzle-stage">
      <div className="tp-nozzle-photo-wrap">
        <img className="tp-real-nozzle-photo" src="./pump/nozzle-photo.jpg" alt="دستهٔ واقعی نازل قرمز پمپ بنزین" />
        <button className="tp-real-trigger-button" type="button" disabled={!connected} aria-label="برای بنزین‌زدن ماشهٔ نازل را نگه دارید" onPointerDown={(event) => { event.preventDefault(); try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Optional on older browsers. */ } onPress(); }} onPointerUp={(event) => { onRelease(); try { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* Optional on older browsers. */ } }} onPointerCancel={onRelease} onLostPointerCapture={onRelease} onKeyDown={(event) => { if ((event.key === ' ' || event.key === 'Enter') && !pressed) { event.preventDefault(); onPress(); } }} onKeyUp={(event) => { if ((event.key === ' ' || event.key === 'Enter') && pressed) { event.preventDefault(); onRelease(); } }}><span>{pressed ? 'در حال پمپ…' : 'ماشه'}</span></button>
      </div>
      <div className="tp-nozzle-stage-caption"><span>دستهٔ نازل واقعی</span><span>{screen.playerName ? `بازیکن: ${screen.playerName}` : 'ماشه را نگه دارید'}</span></div>
    </div>
    <div className="tp-nozzle-live"><span className={screen.phase === 'fueling' ? 'live' : ''} />{screen.phase === 'fueling' ? 'پمپ فعال است؛ مقدار روی گوشی دوم بالا می‌رود.' : screen.message}</div>
    <p className="tp-nozzle-safety">برای شروع سوخت‌گیری، ماشهٔ روی عکس نازل را نگه دارید؛ برای توقف رها کنید.</p>
  </section>;
}

function PumpApp() {
  const [screenMode, setScreenMode] = useState<'controller' | 'display'>(() => new URLSearchParams(location.search).get('screen') === 'display' ? 'display' : 'controller');
  const [profiles, setProfiles] = useState<Profile[]>(() => readJson(PROFILES_KEY, []));
  const [receipts, setReceipts] = useState<Receipt[]>(() => readJson(RECEIPTS_KEY, []));
  const [selectedId, setSelectedId] = useState('');
  const [pin, setPin] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [selectedLiters, setSelectedLiters] = useState(2);
  const [fueling, setFueling] = useState<FuelSession | null>(null);
  const [latestReceipt, setLatestReceipt] = useState<Receipt | null>(null);
  const [notice, setNotice] = useState('');
  const [newName, setNewName] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newBalance, setNewBalance] = useState('10000');
  const [room, setRoom] = useState<PumpRoom | null>(null);
  const [displayRoom, setDisplayRoom] = useState<PumpRoom | null>(null);
  const [displayCode, setDisplayCode] = useState('');
  const [remoteScreen, setRemoteScreen] = useState<PumpScreen>(initialScreen);
  const [nozzleHeld, setNozzleHeld] = useState(false);
  const [stationReady, setStationReady] = useState(false);
  const [stationConnected, setStationConnected] = useState(false);
  const [nozzleConnected, setNozzleConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [roomError, setRoomError] = useState('');
  const timerRef = useRef<number | null>(null);
  const nozzleHeartbeatRef = useRef<number | null>(null);
  const nozzleLeaseRef = useRef<number | null>(null);
  const nozzleHeldRef = useRef(false);
  const stationPeerRef = useRef<Peer | null>(null);
  const stationConnRef = useRef<DataConnection | null>(null);
  const nozzlePeerRef = useRef<Peer | null>(null);
  const nozzleConnRef = useRef<DataConnection | null>(null);
  const pumpScreenRef = useRef<PumpScreen>(initialScreen);
  const fuelingRef = useRef<FuelSession | null>(null);
  const authorizedRef = useRef(false);
  const startFuelingRef = useRef<() => void>(() => {});
  const finishFuelRef = useRef<(session: FuelSession) => void>(() => {});

  useEffect(() => { try { localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles)); } catch { setNotice('حافظهٔ گوشی پر است؛ اطلاعات بازی ذخیره نشد.'); } }, [profiles]);
  useEffect(() => { try { localStorage.setItem(RECEIPTS_KEY, JSON.stringify(receipts.slice(0, 30))); } catch { /* Keep the current session playable. */ } }, [receipts]);
  useEffect(() => () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    if (nozzleHeartbeatRef.current !== null) window.clearInterval(nozzleHeartbeatRef.current);
    if (nozzleLeaseRef.current !== null) window.clearTimeout(nozzleLeaseRef.current);
    stationPeerRef.current?.destroy(); nozzlePeerRef.current?.destroy();
  }, []);
  authorizedRef.current = authorized;

  const activeProfile = profiles.find((profile) => profile.id === selectedId) || null;
  const pumpScreen = useMemo<PumpScreen>(() => ({
    phase: fueling ? 'fueling' : latestReceipt ? 'receipt' : authorized ? 'card' : 'idle',
    sale: fueling?.sale ?? latestReceipt?.sale ?? 0,
    liters: fueling?.liters ?? latestReceipt?.liters ?? 0,
    pricePerLiter: PRICE,
    playerName: fueling?.playerName ?? latestReceipt?.name ?? (authorized ? activeProfile?.name || '' : ''),
    message: fueling ? 'دستهٔ گوشی اول را رها کنید تا سوخت‌گیری متوقف شود' : latestReceipt ? 'پرداخت بازی انجام شد؛ رسید آماده است' : authorized ? 'کارت تأیید شد؛ دستهٔ گوشی اول را فشار دهید' : 'کارت سوخت بازی را وارد کنید',
    receiptId: latestReceipt?.id || '',
  }), [fueling, latestReceipt, authorized, activeProfile]);

  pumpScreenRef.current = pumpScreen;

  useEffect(() => {
    if (!room || screenMode !== 'controller') return;
    setStationReady(false); setStationConnected(false);
    const peer = new Peer(stationPeerId(room.code), peerOptions);
    stationPeerRef.current = peer;
    peer.on('open', () => { setStationReady(true); setRoomError(''); });
    peer.on('connection', (connection) => {
      if (stationConnRef.current?.open) { connection.close(); return; }
      stationConnRef.current = connection;
      connection.on('open', () => {
        setStationConnected(true); setRoomError('');
        connection.send({ type: 'state', state: pumpScreenRef.current });
      });
      connection.on('data', (message: unknown) => {
        if (!message || typeof message !== 'object') return;
        const data = message as { type?: string; pressed?: boolean };
        if (data.type !== 'nozzle' || typeof data.pressed !== 'boolean') return;
        setNozzleHeld(data.pressed);
        if (nozzleLeaseRef.current !== null) window.clearTimeout(nozzleLeaseRef.current);
        if (data.pressed) {
          nozzleLeaseRef.current = window.setTimeout(() => {
            setNozzleHeld(false);
            if (fuelingRef.current) finishFuelRef.current(fuelingRef.current);
          }, 1500);
          if (!fuelingRef.current) {
            if (authorizedRef.current) startFuelingRef.current();
            else setNotice('اول کارت و رمز را روی گوشی دوم تأیید کنید.');
          }
        } else if (fuelingRef.current) finishFuelRef.current(fuelingRef.current);
      });
      connection.on('close', () => {
        if (stationConnRef.current === connection) stationConnRef.current = null;
        setStationConnected(false); setNozzleHeld(false);
        if (nozzleLeaseRef.current !== null) { window.clearTimeout(nozzleLeaseRef.current); nozzleLeaseRef.current = null; }
        if (fuelingRef.current) finishFuelRef.current(fuelingRef.current);
      });
      connection.on('error', () => setRoomError('ارتباط گوشی نازل قطع شد.'));
    });
    peer.on('error', (error) => {
      const message = error.type === 'unavailable-id' ? 'این کد اتصال قبلاً استفاده شده؛ یک کد تازه بسازید.' : 'اتصال مستقیم آماده نشد؛ اینترنت هر دو گوشی را بررسی کنید.';
      setRoomError(message); setStationReady(false);
    });
    return () => {
      if (nozzleLeaseRef.current !== null) { window.clearTimeout(nozzleLeaseRef.current); nozzleLeaseRef.current = null; }
      stationConnRef.current?.close(); stationConnRef.current = null;
      peer.destroy();
      if (stationPeerRef.current === peer) stationPeerRef.current = null;
      setStationReady(false); setStationConnected(false); setNozzleHeld(false);
    };
  }, [room, screenMode]);

  useEffect(() => {
    if (screenMode === 'controller' && stationConnRef.current?.open) {
      try { stationConnRef.current.send({ type: 'state', state: pumpScreen }); } catch { setRoomError('ارسال نمایشگر قطع شد.'); }
    }
  }, [pumpScreen, screenMode, stationConnected]);

  useEffect(() => {
    if (!displayRoom || screenMode !== 'display') return;
    const peer = new Peer(peerOptions);
    nozzlePeerRef.current = peer;
    peer.on('open', () => {
      const connection = peer.connect(stationPeerId(displayRoom.code), { reliable: true });
      nozzleConnRef.current = connection;
      connection.on('open', () => { setNozzleConnected(true); setRoomError(''); });
      connection.on('data', (message: unknown) => {
        if (!message || typeof message !== 'object') return;
        const data = message as { type?: string; state?: PumpScreen };
        if (data.type === 'state' && data.state) setRemoteScreen(data.state);
      });
      connection.on('close', () => {
        setNozzleConnected(false); setNozzleHeld(false); nozzleHeldRef.current = false;
        if (nozzleHeartbeatRef.current !== null) { window.clearInterval(nozzleHeartbeatRef.current); nozzleHeartbeatRef.current = null; }
        setRoomError('ارتباط با پنل پمپ قطع شد.');
      });
      connection.on('error', () => {
        setNozzleConnected(false); setNozzleHeld(false); nozzleHeldRef.current = false;
        if (nozzleHeartbeatRef.current !== null) { window.clearInterval(nozzleHeartbeatRef.current); nozzleHeartbeatRef.current = null; }
        setRoomError('پمپ پیدا نشد؛ کد را بررسی کنید و دوباره وصل شوید.');
      });
    });
    peer.on('error', () => { setNozzleConnected(false); setRoomError('اتصال مستقیم آماده نشد؛ اینترنت هر دو گوشی را بررسی کنید.'); });
    return () => {
      if (nozzleHeldRef.current && nozzleConnRef.current?.open) {
        try { nozzleConnRef.current.send({ type: 'nozzle', pressed: false }); } catch { /* Connection is already closing. */ }
      }
      nozzleConnRef.current?.close(); nozzleConnRef.current = null;
      peer.destroy();
      if (nozzlePeerRef.current === peer) nozzlePeerRef.current = null;
      setNozzleConnected(false);
    };
  }, [displayRoom, screenMode]);

  function switchMode(mode: 'controller' | 'display') {
    if (mode === 'controller') releaseRemoteNozzle();
    setScreenMode(mode);
    const url = new URL(location.href);
    url.searchParams.set('screen', mode);
    history.replaceState({}, '', url);
    setRoomError('');
  }

  async function createProfile(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    const balance = Number(newBalance);
    if (!name || name.length > 24) return setNotice('نام بازیکن را حداکثر در ۲۴ نویسه وارد کنید.');
    if (!/^\d{4,8}$/.test(newPin)) return setNotice('رمز کارت باید ۴ تا ۸ رقم انگلیسی باشد.');
    if (!Number.isFinite(balance) || balance < 0 || balance > 1_000_000) return setNotice('اعتبار بازی باید بین صفر تا یک میلیون باشد.');
    const profile: Profile = { id: makeId(), name, pinHash: await hashPin(newPin), balance: Math.round(balance), card: String(Math.floor(10000000 + Math.random() * 90000000)) };
    setProfiles((current) => [...current, profile]);
    setSelectedId(profile.id); setNewName(''); setNewPin(''); setNewBalance('10000'); setNotice('کارت سوخت بازی ساخته شد. رمز را برای خودتان نگه دارید.');
  }

  async function verifyCard() {
    if (!activeProfile) return setNotice('اول کارت یکی از بازیکن‌ها را انتخاب کنید.');
    if (!/^\d{4,8}$/.test(pin)) return setNotice('رمز ۴ تا ۸ رقمی کارت را وارد کنید.');
    if (await hashPin(pin) !== activeProfile.pinHash) { setPin(''); return setNotice('رمز کارت درست نیست؛ دوباره امتحان کنید.'); }
    setPin(''); setAuthorized(true); setLatestReceipt(null); setNotice(`کارت ${activeProfile.name} تأیید شد.`);
  }

  function finishFuel(session: FuelSession) {
    if (fuelingRef.current && fuelingRef.current.id !== session.id) return;
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    fuelingRef.current = null;
    if (session.liters <= 0) { setFueling(null); return; }
    const sessionBalance = profiles.find((profile) => profile.id === session.profileId)?.balance ?? session.sale;
    const finalSale = Math.min(session.sale, Math.round(sessionBalance * 100) / 100);
    const receipt: Receipt = { id: session.id.slice(-8).toUpperCase(), name: session.playerName, liters: session.liters, sale: finalSale, at: new Date().toISOString() };
    setProfiles((current) => current.map((profile) => profile.id === session.profileId ? { ...profile, balance: Math.max(0, profile.balance - finalSale) } : profile));
    setReceipts((current) => [receipt, ...current].slice(0, 30));
    setLatestReceipt(receipt); setFueling(null); setAuthorized(false); setNotice(`سوخت‌گیری تمام شد؛ ${session.liters.toFixed(2)} لیتر برای ${money(finalSale)} اعتبار بازی.`);
  }

  function startFueling() {
    if (fuelingRef.current) return;
    if (!activeProfile || !authorized) return setNotice('برای شروع، کارت و رمز بازیکن را تأیید کنید.');
    const affordable = Math.floor((activeProfile.balance / PRICE) * 100) / 100;
    const target = Math.min(selectedLiters, affordable);
    if (target < 0.05) return setNotice('اعتبار بازی این کارت کافی نیست.');
    const session: FuelSession = { id: makeId(), profileId: activeProfile.id, playerName: activeProfile.name, target, liters: 0, sale: 0 };
    fuelingRef.current = session;
    setLatestReceipt(null); setFueling(session); setNotice('سوخت‌گیری شروع شد.');
    let liters = 0;
    timerRef.current = window.setInterval(() => {
      liters = Math.min(target, Math.round((liters + 0.1) * 100) / 100);
      const updated = { ...session, liters, sale: Math.round(liters * PRICE * 100) / 100 };
      fuelingRef.current = updated;
      setFueling(updated);
      if (liters >= target) finishFuel(updated);
    }, 120);
  }

  function sendNozzleSignal(pressed: boolean) {
    const connection = nozzleConnRef.current;
    if (!connection?.open) { if (pressed) setRoomError('گوشی نازل به پنل پمپ وصل نیست.'); return; }
    try { connection.send({ type: 'nozzle', pressed }); }
    catch { setRoomError('ارسال فرمان نازل انجام نشد؛ دوباره اتصال را بررسی کنید.'); }
  }

  function pressRemoteNozzle() {
    if (!displayRoom || !nozzleConnRef.current?.open || nozzleHeldRef.current) return;
    nozzleHeldRef.current = true; setNozzleHeld(true); sendNozzleSignal(true);
    if (nozzleHeartbeatRef.current !== null) window.clearInterval(nozzleHeartbeatRef.current);
    nozzleHeartbeatRef.current = window.setInterval(() => {
      if (nozzleHeldRef.current) sendNozzleSignal(true);
    }, 500);
  }

  function releaseRemoteNozzle() {
    const wasHeld = nozzleHeldRef.current;
    nozzleHeldRef.current = false; setNozzleHeld(false);
    if (nozzleHeartbeatRef.current !== null) { window.clearInterval(nozzleHeartbeatRef.current); nozzleHeartbeatRef.current = null; }
    if (wasHeld) sendNozzleSignal(false);
  }

  function connectDisplay() {
    if (!/^\d{10}$/.test(displayCode)) return setRoomError('کد اتصال باید ۱۰ رقم باشد.');
    setConnecting(true); setRoomError(''); setNozzleConnected(false);
    setDisplayRoom({ code: displayCode }); setRemoteScreen(initialScreen); setDisplayCode('');
    setConnecting(false);
  }

  function createDisplayRoom() {
    setConnecting(true); setRoomError(''); setStationReady(false); setStationConnected(false);
    const code = pairingCode();
    setRoom({ code });
    setNotice(`کد ${code} ساخته شد؛ پس از آماده‌شدن اتصال آن را در گوشی اول وارد کنید.`);
    setConnecting(false);
  }

  function disconnectDisplay() {
    stationConnRef.current?.close(); stationPeerRef.current?.destroy();
    stationConnRef.current = null; stationPeerRef.current = null;
    setStationReady(false); setStationConnected(false); setNozzleHeld(false);
    setRoom(null); setDisplayRoom(null); setRoomError(''); setNotice('اتصال دو گوشی بسته شد.');
  }

  function leaveDisplay() {
    releaseRemoteNozzle();
    nozzleConnRef.current?.close(); nozzlePeerRef.current?.destroy();
    nozzleConnRef.current = null; nozzlePeerRef.current = null;
    setNozzleConnected(false); setDisplayRoom(null); setRemoteScreen(initialScreen); setRoomError('');
  }

  function appendPin(value: string) { if (value === 'clear') setPin(''); else if (value === 'back') setPin((current) => current.slice(0, -1)); else if (pin.length < 8) setPin((current) => current + value); }

  startFuelingRef.current = startFueling;
  finishFuelRef.current = finishFuel;

  return <main className="tp-app">
    <header className="tp-topbar"><a className="tp-logo" href="./pump.html" aria-label="صفحهٔ پمپ‌بازی"><span>پ</span><strong>پمپ‌بازی</strong></a><div className="tp-top-caption">شبیه‌ساز امن پمپ‌بنزین برای بازی کودکانه</div><button className="tp-mode-button" onClick={() => switchMode(screenMode === 'controller' ? 'display' : 'controller')}>{screenMode === 'controller' ? 'گوشی اول: دستهٔ بنزین ↗' : '↙ گوشی دوم: پمپ و کارت‌خوان'}</button></header>
    <div className="tp-safety"><span>✳</span> فقط اعتبار و سوختِ بازی است؛ هیچ پرداخت بانکی یا سوخت واقعی انجام نمی‌شود.</div>

    {screenMode === 'display' ? <section className="tp-display-page">
      {!displayRoom ? <div className="tp-join-card"><div className="tp-join-icon">◉</div><p className="tp-kicker">گوشی اول · نازل دستی</p><h1>دستهٔ بنزین</h1><p>روی گوشی دوم پمپ و کارت‌خوان را باز کنید و کد اتصال را بگیرید؛ سپس کد ۱۰ رقمی را اینجا وارد کنید تا دسته به پمپ وصل شود.</p><form onSubmit={(event) => { event.preventDefault(); connectDisplay(); }} className="tp-join-form"><label htmlFor="display-code">کد پمپ گوشی دوم</label><input id="display-code" inputMode="numeric" maxLength={10} value={displayCode} onChange={(event) => setDisplayCode(event.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="مثلاً ۴۸۲۱۵۰۷۳۹۱" /><button className="tp-primary" disabled={connecting}>{connecting ? 'در حال اتصال…' : 'اتصال دسته به پمپ'}</button></form>{roomError && <p className="tp-error" role="alert">{roomError}</p>}<small>گوشی اول نقش دستهٔ نازل را دارد؛ گوشی دوم کارت‌خوان و نمایشگر است.</small></div> : <div className="tp-display-connected"><div className="tp-display-heading"><div><span className="tp-kicker">گوشی اول · {nozzleConnected ? 'نازل متصل' : 'در حال اتصال به پمپ'}</span><h1>دستهٔ بنزین بازی</h1></div><button className="tp-quiet-button" onClick={() => void leaveDisplay()}>قطع اتصال</button></div>{roomError && <p className="tp-error">{roomError}</p>}<NozzleRemote screen={remoteScreen} pressed={nozzleHeld} connected={nozzleConnected} onPress={pressRemoteNozzle} onRelease={releaseRemoteNozzle} /><div className="tp-display-foot"><span className="tp-green-dot" />برای بنزین زدن، دسته را روی این گوشی نگه دارید.</div></div>}
    </section> : <div className="tp-controller-layout">
      <section className="tp-main-column">
        <div className="tp-heading"><div><p className="tp-kicker">جایگاه بازی شما</p><h1>پمپ را روشن کنیم؟</h1><p>کارت بازی را انتخاب کنید، رمز بزنید و نازل را برای چند لیتر بنزین بازی فعال کنید.</p></div><div className="tp-pump-id"><span>جایگاه</span><strong>۰۱</strong></div></div>
        <PumpFace screen={pumpScreen} pin={pin} pinEnabled={Boolean(activeProfile) && !authorized} authorized={authorized} playerName={activeProfile?.name || ''} onPinKey={(key) => { if (key === 'clear' || key === 'back') appendPin(key); else if (activeProfile && !authorized && key !== '*' && key !== '#') appendPin(key); }} onVerify={() => void verifyCard()} />
        <div className="tp-howto"><span className="tp-step"><b>۱</b> انتخاب کارت</span><i>›</i><span className="tp-step"><b>۲</b> واردکردن رمز</span><i>›</i><span className="tp-step"><b>۳</b> شروع سوخت‌گیری</span></div>
      </section>
      <aside className="tp-control-column">
        <section className="tp-card tp-card-reader">
          <div className="tp-card-title"><div><span className="tp-kicker">کارت‌خوان بازی</span><h2>کارت سوخت را وارد کنید</h2></div><span className="tp-chip">▥</span></div>
          <label className="tp-label" htmlFor="player-select">بازیکن / کارت</label>
          <select id="player-select" value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setPin(''); setAuthorized(false); setLatestReceipt(null); }}>
            <option value="">انتخاب کارت بازیکن</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} ···· {profile.card.slice(-4)}</option>)}
          </select>
          {activeProfile ? <div className="tp-virtual-card"><img src="./pump/fuel-card.jpg" alt="کارت سوخت قرمز نمونه" /><div className="tp-card-overlay"><small>کارت سوخت مجازی بازی</small><strong>•••• •••• {activeProfile.card.slice(-4)}</strong><span>{activeProfile.name}</span></div><b className="tp-card-game-mark">بازی</b></div> : <div className="tp-empty-card">برای شروع، یکی از کارت‌های بازی را انتخاب کنید.</div>}
          {activeProfile && <div className="tp-balance-line"><span>اعتبار قابل‌استفاده</span><strong>{money(activeProfile.balance)} <small>اعتبار بازی</small></strong></div>}
          {!authorized ? <p className="tp-pin-hint">رمز کارت را با لمس کلیدهای روی عکس پمپ وارد کنید؛ کلید سبز برای تأیید است.</p> : <div className="tp-authorized"><span>✓</span><div><strong>کارت تأیید شد</strong><small>{activeProfile?.name} · آمادهٔ پرداخت بازی</small></div><button onClick={() => { setAuthorized(false); setPin(''); }}>خروج</button></div>}
        </section>

        <section className="tp-card tp-fuel-card">
          <div className="tp-card-title"><div><span className="tp-kicker">نازل بنزین</span><h2>مقدار سوخت را انتخاب کنید</h2></div><span className="tp-nozzle-badge">⛽</span></div>
          <div className="tp-fuel-options">{[1, 2, 5].map((amount) => <button key={amount} className={selectedLiters === amount ? 'selected' : ''} onClick={() => setSelectedLiters(amount)} disabled={!authorized || Boolean(fueling)}><strong>{amount}</strong><small>لیتر</small></button>)}</div>
          <div className="tp-estimate"><span>مبلغ تقریبی</span><strong>{money(selectedLiters * PRICE)} <small>اعتبار بازی</small></strong></div>
          {fueling && <div className="tp-progress"><i style={{ width: `${Math.min(100, (fueling.liters / fueling.target) * 100)}%` }} /></div>}
          <div className={`tp-station-command ${fueling ? 'active' : ''}`}><span className="tp-station-command-dot" /><div><strong>{fueling ? 'سوخت‌گیری فعال است' : authorized ? 'آمادهٔ دریافت بنزین' : 'منتظر کارت سوخت'}</strong><small>{fueling ? 'با رهاکردن دسته روی گوشی اول متوقف می‌شود.' : 'گوشی اول، دستهٔ نازل را نگه دارد تا جریان شروع شود.'}</small></div></div>
          <p className="tp-tiny-note">هر لیتر = {money(PRICE)} اعتبار بازی · اعتبار نمایشی، بدون پرداخت واقعی</p>
        </section>

        <section className="tp-card tp-pair-card"><div className="tp-card-title"><div><span className="tp-kicker">دو گوشی، یک بازی</span><h2>اتصال دستهٔ گوشی اول</h2></div><span className="tp-link-icon">⌁</span></div>{room ? <div className="tp-room-ready"><p>این کد را در گوشی اولِ دستهٔ بنزین وارد کنید:</p><strong className="tp-room-code" dir="ltr">{room.code}</strong><div className="tp-room-actions"><button className="tp-primary" onClick={() => { void navigator.clipboard?.writeText(room.code).then(() => setNotice('کد اتصال کپی شد.')).catch(() => setNotice(`کد اتصال: ${room.code}`)); }}>کپی کد</button><button className="tp-quiet-button" onClick={() => disconnectDisplay()}>بستن اتصال</button></div><small>{stationConnected ? 'گوشی نازل وصل است؛ پمپ آمادهٔ بازی است.' : stationReady ? 'کد آماده است؛ منتظر اتصال گوشی نازل…' : 'در حال آماده‌کردن اتصال؛ اگر خطا دیدید کد تازه بسازید.'}</small></div> : <><p className="tp-pair-copy">این گوشی پمپ، کارت‌خوان و نمایشگر است؛ با کد، دستهٔ نازل گوشی اول را وصل کنید.</p><button className="tp-secondary tp-full" onClick={() => createDisplayRoom()} disabled={connecting}>ساخت کد اتصال دستهٔ گوشی اول</button></>}{roomError && <p className="tp-error">{roomError}</p>}</section>

        <section className="tp-card tp-players-card"><div className="tp-card-title"><div><span className="tp-kicker">بازی گروهی</span><h2>کارت‌های بازیکنان</h2></div><span className="tp-users-icon">♙</span></div><div className="tp-player-list">{profiles.length === 0 ? <p className="tp-empty-users">هنوز کارتی نساخته‌اید.</p> : profiles.map((profile) => <div className="tp-player-row" key={profile.id}><span className="tp-player-avatar">{profile.name.slice(0, 1)}</span><div><strong>{profile.name}</strong><small>کارت ···· {profile.card.slice(-4)}</small></div><b>{money(profile.balance)} <small>اعتبار</small></b></div>)}</div><details className="tp-add-player"><summary>＋ افزودن بازیکن و ساخت کارت</summary><form onSubmit={(event) => void createProfile(event)} className="tp-player-form"><label className="tp-label" htmlFor="new-name">نام بازیکن</label><input id="new-name" value={newName} maxLength={24} onChange={(event) => setNewName(event.target.value)} placeholder="مثلاً آریا" required /><label className="tp-label" htmlFor="new-pin">رمز دلخواه (۴ تا ۸ رقم)</label><input id="new-pin" type="password" inputMode="numeric" maxLength={8} value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="رمز کارت خودش" required /><label className="tp-label" htmlFor="new-balance">اعتبار شروع بازی</label><input id="new-balance" type="number" min="0" max="1000000" value={newBalance} onChange={(event) => setNewBalance(event.target.value)} /><button className="tp-secondary tp-full">ساخت کارت مجازی</button><small>رمز و موجودی فقط روی همین گوشی ذخیره می‌شوند و به نمایشگر دوم فرستاده نمی‌شوند.</small></form></details></section>

        <section className="tp-card tp-history-card"><div className="tp-card-title"><div><span className="tp-kicker">رسیدهای بازی</span><h2>آخرین سوخت‌گیری‌ها</h2></div><span className="tp-receipt-icon">▤</span></div>{receipts.length === 0 ? <p className="tp-empty-users">هنوز رسیدی ثبت نشده است.</p> : receipts.slice(0, 4).map((receipt) => <div className="tp-receipt-row" key={receipt.id}><span>{new Date(receipt.at).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}</span><strong>{receipt.name}</strong><span>{receipt.liters.toFixed(2)} لیتر</span><b>{money(receipt.sale)}</b></div>)}</section>
      </aside>
    </div>}

    {notice && <div className="tp-toast" role="status"><span>✓</span>{notice}<button aria-label="بستن" onClick={() => setNotice('')}>×</button></div>}
    <footer className="tp-footer"><span>پمپ‌بازی · نسخهٔ نمایشی</span><span>ساخته‌شده برای خیال‌پردازی و بازی امن</span><button onClick={() => { setNotice('تمامی موجودی‌ها و پرداخت‌ها نمایشی و داخل همین بازی هستند.'); }}>دربارهٔ بازی</button></footer>
  </main>;
}

export default PumpApp;
