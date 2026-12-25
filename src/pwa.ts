import { api } from './api.ts';

const ua = navigator.userAgent;
export const platform: 'ios' | 'android' | 'desktop' =
  /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) ? 'ios'
    : /android/i.test(ua) ? 'android' : 'desktop';
/** Facebook, Messenger, Instagram, etc. can't install apps: the user must open the link in Safari/Chrome. */
export const inAppBrowser = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Messenger|WhatsApp|Snapchat|TikTok/i.test(ua);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

// ---------- install ----------

let deferred: any = null;
const installListeners = new Set<() => void>();
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; installListeners.forEach((f) => f()); });
export const canPromptInstall = () => deferred !== null;
export const onInstallReady = (f: () => void) => { installListeners.add(f); return () => { installListeners.delete(f); }; };
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  return outcome === 'accepted';
}

// ---------- push ----------

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const permission = () => (pushSupported() ? Notification.permission : 'denied');

export const swReady = 'serviceWorker' in navigator
  // Some in-app browsers refuse service workers; the app still works there, just without alerts.
  ? navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).catch(() => null)
  : Promise.resolve(null);

function keyBytes(b64: string) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Ask for permission (must be called from a tap) and register this device. */
export async function enablePush(): Promise<string | null> {
  if (!pushSupported()) return platform === 'ios' ? 'Add the app to your Home Screen first, then open it from there.' : 'This browser does not support notifications.';
  if ((await Notification.requestPermission()) !== 'granted') return 'Notifications are blocked. Turn them on in your phone settings for Port City Padel.';
  return syncPush();
}

/** Make sure the server has this device's subscription. Returns an error message or null. */
export async function syncPush(): Promise<string | null> {
  if (permission() !== 'granted') return null;
  const reg = await swReady;
  const { key } = await api<{ key: string | null }>('/push/key');
  if (!reg) return "This browser can't show notifications. Open the app from your home screen.";
  if (!key) return 'Notifications are not set up on the server yet.';
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await api('/push/subscribe', { body: sub.toJSON() });
  localStorage.setItem('pushEndpoint', sub.endpoint); // so logging out can stop alerts on this phone
  return null;
}

// ---------- updates ----------

const builtFiles = (html: string) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]).sort().join();

/** True when the server has a newer build than the one running. */
export async function updateAvailable(): Promise<boolean> {
  const mine = builtFiles(document.head.outerHTML);
  if (!mine) return false; // dev server
  try {
    const live = builtFiles(await (await fetch('/', { cache: 'no-store' })).text());
    return !!live && live !== mine;
  } catch { return false; }
}
