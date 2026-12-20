// Minimal iCalendar (.ics) reader for lecture timetables.
// Handles timed events, weekly/daily RRULE (UNTIL, COUNT, INTERVAL, BYDAY) and EXDATE.

function unfold(text) { return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, ''); }

function parseDate(val, params) {
  // 20261221T090000Z | 20261221T090000 (local / TZID) | 20261221 (all day)
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(val.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h) return { allDay: true, t: new Date(+y, +mo - 1, +d).getTime() };
  if (z) return { t: Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) };
  // TZID times are read as the phone's local time (the uni and the phone share a zone).
  return { t: new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime() };
}

function unescape(s) { return s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }

export function parseICS(text) {
  const lines = unfold(text).split('\n');
  const out = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; continue; }
    if (line === 'END:VEVENT') { if (cur) out.push(...expand(cur)); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const val = line.slice(i + 1);
    switch (name.toUpperCase()) {
      case 'UID': cur.uid = val; break;
      case 'SUMMARY': cur.summary = unescape(val); break;
      case 'LOCATION': cur.location = unescape(val); break;
      case 'DESCRIPTION': cur.description = unescape(val); break;
      case 'DTSTART': cur.start = parseDate(val, params); break;
      case 'DTEND': cur.end = parseDate(val, params); break;
      case 'DURATION': cur.duration = parseDuration(val); break;
      case 'RRULE': cur.rrule = Object.fromEntries(val.split(';').map((p) => p.split('='))); break;
      case 'EXDATE': val.split(',').forEach((v) => { const d = parseDate(v, params); if (d) cur.exdates.push(d.t); }); break;
      case 'STATUS': cur.status = val; break;
      default:
    }
  }
  return out;
}

function parseDuration(v) {
  const m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(v);
  if (!m) return 0;
  return ((+m[1] || 0) * 24 * 60 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 60000;
}

const WD = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 0 };

function expand(ev) {
  if (!ev.start || ev.start.allDay || ev.status === 'CANCELLED') return [];
  const dur = ev.end ? ev.end.t - ev.start.t : (ev.duration || 3600000);
  const base = { uid: ev.uid || ev.summary + ev.start.t, summary: (ev.summary || 'Lecture').trim(), location: ev.location || '' };
  const one = (t) => ({ ...base, start: t, end: t + dur, key: `${base.uid}|${t}` });
  if (!ev.rrule) return [one(ev.start.t)];
  const r = ev.rrule;
  const freq = r.FREQ, interval = +(r.INTERVAL || 1);
  const until = r.UNTIL ? parseDate(r.UNTIL).t : Infinity;
  const count = r.COUNT ? +r.COUNT : Infinity;
  const limit = Date.now() + 400 * 86400000;
  const res = [];
  const s0 = new Date(ev.start.t);
  if (freq === 'WEEKLY') {
    const days = r.BYDAY ? r.BYDAY.split(',').map((d) => WD[d.slice(-2)]) : [s0.getDay()];
    const weekStart = new Date(s0); weekStart.setDate(s0.getDate() - ((s0.getDay() + 6) % 7));
    for (let w = 0; res.length < count; w += interval) {
      let stop = false;
      for (const wd of [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) {
        const d = new Date(weekStart); d.setDate(weekStart.getDate() + w * 7 + ((wd + 6) % 7));
        d.setHours(s0.getHours(), s0.getMinutes(), s0.getSeconds(), 0);
        const t = d.getTime();
        if (t < ev.start.t) continue;
        if (t > until || t > limit || res.length >= count) { stop = true; break; }
        res.push(t);
      }
      if (stop) break;
    }
  } else if (freq === 'DAILY') {
    for (let i = 0; res.length < count; i += interval) {
      const d = new Date(s0); d.setDate(s0.getDate() + i);
      const t = d.getTime();
      if (t > until || t > limit) break;
      res.push(t);
    }
  } else res.push(ev.start.t);
  return res.filter((t) => !ev.exdates.includes(t)).map(one);
}
