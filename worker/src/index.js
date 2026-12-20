// Deima does push server: one Cloudflare Worker + one Durable Object (free plan).
// The phone sends its upcoming reminders; the Durable Object wakes at each one
// with an alarm and sends a Web Push. No data other than reminder titles is kept.
import { DurableObject } from 'cloudflare:workers';
import { generateVapid, sendPush } from './webpush.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type',
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...CORS } });
const text = (t, status = 200, type = 'text/plain') => new Response(t, { status, headers: { 'content-type': type, ...CORS } });

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const stub = env.HUB.get(env.HUB.idFromName('main'));
    return stub.fetch(req);
  },
};

export class Hub extends DurableObject {
  async vapid() {
    let v = await this.ctx.storage.get('vapid');
    if (!v) { v = await generateVapid(); await this.ctx.storage.put('vapid', v); }
    return v;
  }

  async authed(req) {
    const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const saved = await this.ctx.storage.get('token');
    return tok && saved && tok === saved;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/$/, '');
    try {
      if (path === '' || path === '/health') return text('Deima does push server: ok');
      if (path === '/vapid') return json({ publicKey: (await this.vapid()).publicKey });

      if (path === '/register' && req.method === 'POST') {
        const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
        if (!tok || tok.length < 20) return text('missing key', 401);
        const saved = await this.ctx.storage.get('token');
        // The first phone to register owns this server; later ones must use the same key.
        if (saved && saved !== tok) return text('This server already belongs to another device. Reset it in Cloudflare to start over.', 403);
        const { subscription } = await req.json();
        if (!subscription || !subscription.endpoint || !subscription.keys) return text('bad subscription', 400);
        if (!saved) await this.ctx.storage.put('token', tok);
        await this.ctx.storage.put('sub', subscription);
        return json({ ok: true });
      }

      if (!(await this.authed(req))) return text('unauthorized', 401);

      if (path === '/schedule' && req.method === 'POST') {
        const { reminders } = await req.json();
        const now = Date.now();
        const list = (reminders || []).filter((r) => r && r.id && r.at > now - 60000).slice(0, 600).map((r) => ({
          id: String(r.id).slice(0, 120), at: +r.at, kind: String(r.kind || 'info').slice(0, 12),
          title: String(r.title || '').slice(0, 120), body: String(r.body || '').slice(0, 200), url: String(r.url || '').slice(0, 60),
        }));
        await this.ctx.storage.put('reminders', list);
        await this.rearm();
        return json({ ok: true, count: list.length, next: (await this.ctx.storage.getAlarm()) || null });
      }

      if (path === '/snooze' && req.method === 'POST') {
        const n = await req.json();
        const count = Math.min(3, +n.count || 1);
        const extra = (await this.ctx.storage.get('extra')) || [];
        extra.push({ id: String(n.id).slice(0, 120), kind: String(n.kind || 'task').slice(0, 12), title: String(n.title || '').slice(0, 120), body: '', url: String(n.url || '').slice(0, 60), count, at: Date.now() + Math.min(60, Math.max(1, +n.minutes || 7)) * 60000 });
        await this.ctx.storage.put('extra', extra);
        await this.rearm();
        return json({ ok: true });
      }

      if (path === '/test' && req.method === 'POST') {
        const r = await this.push({ id: 'test', kind: 'task', title: 'Test notification', body: 'Notifications work.', url: '#/today' });
        return r.status < 300 ? json({ ok: true }) : text(`push service said ${r.status} ${r.text}`, 502);
      }

      if (path === '/ical') {
        const target = url.searchParams.get('url') || '';
        let u;
        try { u = new URL(target.replace(/^webcal:/, 'https:')); } catch (e) { return text('bad url', 400); }
        if (u.protocol !== 'https:') return text('https only', 400);
        const r = await fetch(u.toString(), { headers: { 'user-agent': 'deima-does-calendar' } });
        if (!r.ok) return text('calendar fetch failed: ' + r.status, 502);
        const body = await r.text();
        if (!body.includes('BEGIN:VCALENDAR')) return text('not a calendar file', 502);
        return text(body, 200, 'text/calendar');
      }

      return text('not found', 404);
    } catch (e) {
      return text('error: ' + e.message, 500);
    }
  }

  async push(n) {
    const sub = await this.ctx.storage.get('sub');
    if (!sub) return { status: 0, text: 'no subscription' };
    const r = await sendPush(sub, n, await this.vapid(), {
      subject: this.env.VAPID_SUBJECT || 'https://deima17.github.io/deima-does/',
      ttl: n.kind === 'water' || n.kind === 'task' ? 3600 : 6 * 3600,
      topic: n.kind === 'water' ? 'water' : undefined,
    });
    if (r.status === 404 || r.status === 410) await this.ctx.storage.delete('sub');
    return r;
  }

  async rearm() {
    const lists = [(await this.ctx.storage.get('reminders')) || [], (await this.ctx.storage.get('extra')) || []];
    const next = Math.min(...lists.flat().map((r) => r.at));
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, next));
    else await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    const now = Date.now();
    for (const key of ['reminders', 'extra']) {
      const list = (await this.ctx.storage.get(key)) || [];
      const due = list.filter((r) => r.at <= now + 15000);
      const keep = list.filter((r) => r.at > now + 15000);
      for (const r of due) {
        if (r.at < now - 30 * 60000) continue; // too late to be useful
        try { await this.push(r); } catch (e) { console.log('push failed', e.message); }
      }
      await this.ctx.storage.put(key, keep);
    }
    await this.rearm();
  }
}
