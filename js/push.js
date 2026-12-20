// Push notifications via the free Cloudflare Worker, and inbox handling.
import { get, mutate, drainInbox, setSWConfig } from './store.js';
import { buildReminders } from './logic.js';
import { toast } from './ui.js';

const base = () => get().settings.workerUrl.replace(/\/$/, '');
const auth = () => ({ authorization: 'Bearer ' + get().settings.token, 'content-type': 'application/json' });

function b64uToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function enablePush() {
  if (!pushSupported()) throw new Error('This browser cannot do push. Install the app from Chrome.');
  if (!get().settings.workerUrl) throw new Error('Paste the server address first.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them in Android settings.');
  if (!get().settings.token) {
    const t = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    mutate((s) => { s.settings.token = t; });
  }
  const r = await fetch(base() + '/vapid');
  if (!r.ok) throw new Error('Server not reachable (' + r.status + ')');
  const { publicKey } = await r.json();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // Re-subscribe if the server key changed.
    const cur = new Uint8Array(sub.options.applicationServerKey || []);
    const want = b64uToBytes(publicKey);
    if (cur.length !== want.length || cur.some((v, i) => v !== want[i])) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
  const res = await fetch(base() + '/register', { method: 'POST', headers: auth(), body: JSON.stringify({ subscription: sub.toJSON() }) });
  if (!res.ok) throw new Error(await res.text());
  await setSWConfig({ workerUrl: base(), token: get().settings.token });
  await syncReminders(true);
}

let timer, lastSent = '';
export function scheduleSync() { clearTimeout(timer); timer = setTimeout(() => syncReminders(), 2500); }

export async function syncReminders(force = false) {
  const s = get();
  if (!s.settings.workerUrl || !s.settings.token) return;
  const reminders = buildReminders(14);
  const body = JSON.stringify({ reminders, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (!force && body === lastSent) return;
  try {
    const r = await fetch(base() + '/schedule', { method: 'POST', headers: auth(), body });
    if (r.ok) lastSent = body;
  } catch (e) { /* offline: try next time */ }
}

export async function testPush() {
  const r = await fetch(base() + '/test', { method: 'POST', headers: auth() });
  if (!r.ok) throw new Error(await r.text());
}

// Apply button presses made on notifications while the app was closed.
export async function applyInbox() {
  let items = [];
  try { items = await drainInbox(); } catch (e) { return; }
  if (!items.length) return;
  mutate((s) => {
    for (const it of items) {
      const [kind, a, b] = String(it.id).split(':');
      if (it.action !== 'done') continue;
      if (kind === 'pill') s.pillLog[a] = true;
      if (kind === 'ev') { const e = s.events.find((x) => x.id === a); if (e) e.done = true; }
      if (kind === 'wish') {
        const w = s.wishes.find((x) => x.id === a);
        if (w && w.type === 'ongoing') { (s.ongoingLog[w.id] = s.ongoingLog[w.id] || {})[b] = true; }
        else if (w) { w.done = true; w.doneAt = it.at; }
      }
    }
  });
  const n = items.filter((i) => i.action === 'done' && !String(i.id).startsWith('water')).length;
  if (n) toast(`${n} item${n > 1 ? 's' : ''} ticked from notifications`);
}
