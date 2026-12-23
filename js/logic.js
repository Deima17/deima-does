// Derived data: today's list, pill cycle, study gaps, missed wishes, reminders.
import { get, category, isCurrent } from './store.js';
import { dayKey, fromKey, startOfDay, addDays, daysBetween, parseHM, atMinutes, MIN, DAY, fmtTime } from './util.js';

// ---------- Pill cycle ----------
// Returns 'active' | 'break' | null (before the first pack) for a day.
export function pillPhase(day) {
  const s = get();
  const k = dayKey(day);
  let packStart = fromKey(s.pill.packStart);
  if (fromKey(k) < packStart) return null;
  const active = s.pill.active || 21, brk = s.pill.brk || 7;
  for (let guard = 0; guard < 400; guard++) {
    const skip = !!s.pill.skipBreaks[dayKey(packStart)];
    const len = active + (skip ? 0 : brk);
    const d = daysBetween(packStart, fromKey(k));
    if (d < len) return d < active ? 'active' : 'break';
    packStart = addDays(packStart, len);
  }
  return null;
}
// Start key of the pack that contains a day (for "skip this break").
export function packStartOf(day) {
  const s = get();
  let packStart = fromKey(s.pill.packStart);
  const target = startOfDay(day);
  if (target < packStart) return null;
  for (let guard = 0; guard < 400; guard++) {
    const skip = !!s.pill.skipBreaks[dayKey(packStart)];
    const len = (s.pill.active || 21) + (skip ? 0 : (s.pill.brk || 7));
    if (daysBetween(packStart, target) < len) return dayKey(packStart);
    packStart = addDays(packStart, len);
  }
  return null;
}

// ---------- Wishes ----------
export function ongoingDue(w, day) {
  if (w.type !== 'ongoing' || !w.startDate) return false;
  const d = daysBetween(fromKey(w.startDate), day);
  return d >= 0 && d % (w.every || 1) === 0;
}
export function isMissed(w, today = new Date()) {
  return w.type === 'long' && !w.done && w.deadline && fromKey(w.deadline) < startOfDay(today);
}
export function missedWishes() {
  return get().wishes.filter((w) => isMissed(w)).sort((a, b) => b.deadline.localeCompare(a.deadline));
}

// ---------- Today ----------
// Items: {key, kind, title, sub, time, color, importance, done, ref}
export function dayItems(day) {
  const s = get();
  const k = dayKey(day);
  const isToday = k === dayKey(new Date());
  const items = [];
  const d0 = startOfDay(day).getTime(), d1 = d0 + DAY;

  for (const e of s.events) {
    if (e.start >= d1 || e.end <= d0) continue;
    const c = category(e.catId);
    items.push({
      key: 'ev:' + e.id, kind: e.kind, title: e.kind === 'workout' ? workoutName(e) : e.title,
      sub: e.kind === 'workout' ? '' : [c && e.kind !== 'task' ? c.name : '', e.location].filter(Boolean).join(' · '),
      time: e.start, end: e.end, color: c ? c.color : null, importance: e.importance, done: !!e.done, ref: e,
    });
  }
  for (const w of s.wishes) {
    if (w.done) continue;
    if (w.type === 'short' && w.date) {
      // Short-term wishes drag forward day by day until done.
      if (w.date === k || (isToday && w.date < k)) {
        items.push({ key: 'w:' + w.id, kind: 'wish', title: w.title, sub: w.date < k ? `carried from ${w.date.slice(5)}` : (w.durationMin ? `needs ${w.durationMin} min` : ''), time: w.time ? atMinutes(day, parseHM(w.time)) : null, importance: w.importance, done: false, ref: w });
      }
    }
    if (w.type === 'ongoing' && ongoingDue(w, day)) {
      const done = !!(s.ongoingLog[w.id] || {})[k];
      items.push({ key: 'o:' + w.id + ':' + k, kind: 'ongoing', title: w.title, sub: w.every > 1 ? `every ${w.every} days` : 'daily', time: w.time ? atMinutes(day, parseHM(w.time)) : null, importance: w.importance, done, ref: w });
    }
    if (w.type === 'long' || w.type === 'short') {
      for (const st of w.subtasks || []) {
        if (st.done || !st.date) continue;
        if (st.date === k || (isToday && st.date < k)) {
          items.push({ key: 's:' + w.id + ':' + st.id, kind: 'subtask', title: st.title, sub: w.title + (st.date < k ? ` · carried from ${st.date.slice(5)}` : ''), time: null, importance: w.importance, done: false, ref: { wish: w, sub: st } });
        }
      }
    }
    if (w.type === 'long' && w.deadline === k) {
      items.push({ key: 'dl:' + w.id, kind: 'deadline', title: w.title, sub: 'deadline today', time: null, importance: w.importance, done: false, ref: w });
    }
  }
  // Done items sink to the bottom; the rest by time (untimed after timed).
  items.sort((a, b) => (a.done - b.done) || ((a.time ?? 9e15) - (b.time ?? 9e15)) || a.title.localeCompare(b.title));
  return items;
}

export function workoutName(e) {
  const t = get().workoutTypes.find((x) => x.id === e.typeId);
  return t ? t.name : (e.title || 'Workout');
}

// ---------- Study ----------
export function plannedMin(e) { return Math.max(0, (e.end - e.start) / MIN); }
export function doneMin(e) {
  if (e.end > Date.now()) return 0;
  return e.reality ? e.reality.doneMin : plannedMin(e); // done as planned by default
}
export function studyStats(catId) {
  const s = get();
  const now = Date.now();
  const evs = s.events.filter((e) => e.catId === catId && (e.kind === 'study' || e.kind === 'lecture'));
  let done = 0, planned = 0, future = 0, last = null;
  for (const e of evs) {
    if (e.end <= now) {
      planned += plannedMin(e); done += doneMin(e);
      if ((!e.reality || e.reality.doneMin > 0) && (!last || e.start > last)) last = e.start;
    } else future += plannedMin(e);
  }
  return { done, planned, future, last, count: evs.length };
}
export function pastStudySessions(catId) {
  const now = Date.now();
  return get().events.filter((e) => e.catId === catId && e.kind === 'study' && e.end <= now).sort((a, b) => b.start - a.start);
}

// A gap is more than 5 days between two study days of one course (past or planned),
// or more than 5 days since the last one when nothing is planned.
export function studyGaps(limitDays = 5) {
  const s = get();
  const today = startOfDay(new Date());
  const gaps = [];
  for (const c of s.categories.filter((c) => c.kind === 'course' && isCurrent(c))) {
    const days = [...new Set(s.events
      .filter((e) => e.catId === c.id && e.kind === 'study' && !(e.reality && e.reality.doneMin === 0))
      .map((e) => dayKey(e.start)))].sort();
    if (!days.length) continue;
    for (let i = 0; i < days.length; i++) {
      const a = fromKey(days[i]);
      const b = i + 1 < days.length ? fromKey(days[i + 1]) : null;
      const gapEnd = b || today;
      const len = daysBetween(a, gapEnd);
      if (len > limitDays && gapEnd >= today && (b || a < today)) {
        gaps.push({ cat: c, from: days[i], to: b ? days[i + 1] : null, days: len, key: `gap:${c.id}:${days[i]}` });
      }
    }
  }
  return gaps.filter((g) => !s.dismissed[g.key]);
}

// ---------- Reminders sent to the push server ----------
export function buildReminders(daysAhead = 14) {
  const s = get();
  const out = [];
  const now = Date.now();
  const today = startOfDay(new Date());
  for (let i = 0; i < daysAhead; i++) {
    const day = addDays(today, i);
    const k = dayKey(day);
    if (s.settings.waterOn) {
      const from = parseHM(s.settings.waterFrom), to = parseHM(s.settings.waterTo), step = Math.max(30, +s.settings.waterEvery || 120);
      for (let m = from; m <= to; m += step) {
        out.push({ id: `water:${k}:${m}`, at: atMinutes(day, m), kind: 'water', title: 'Drink a glass of water', body: '', url: '#/today' });
      }
    }
    if (s.settings.pillOn && pillPhase(day) === 'active' && !s.pillLog[k]) {
      out.push({ id: `pill:${k}`, at: atMinutes(day, parseHM(s.settings.pillTime)), kind: 'pill', title: 'Take your pill', body: '', url: '#/body' });
    }
    if (s.settings.planReminder && day.getDay() === 0) {
      out.push({ id: `plan:${k}`, at: atMinutes(day, 18 * 60), kind: 'info', title: 'Plan next week', body: 'Set your workouts for the week ahead.', url: '#/sport' });
    }
    for (const w of s.wishes) {
      if (w.done || !w.time) continue;
      const due = (w.type === 'short' && w.date === k) || (w.type === 'ongoing' && ongoingDue(w, day) && !(s.ongoingLog[w.id] || {})[k]);
      if (due) out.push({ id: `wish:${w.id}:${k}`, at: atMinutes(day, parseHM(w.time)), kind: 'task', title: w.title, body: '', url: '#/today' });
    }
  }
  const end = today.getTime() + daysAhead * DAY;
  for (const e of s.events) {
    if (e.done || e.start < now || e.start > end) continue;
    if (e.kind === 'workout') out.push({ id: `ev:${e.id}`, at: e.start, kind: 'task', title: workoutName(e), body: `Workout at ${fmtTime(e.start)}`, url: '#/today' });
    else if (e.kind === 'task') out.push({ id: `ev:${e.id}`, at: e.start, kind: 'task', title: e.title, body: fmtTime(e.start), url: '#/today' });
  }
  return out.filter((r) => r.at > now).sort((a, b) => a.at - b.at);
}
