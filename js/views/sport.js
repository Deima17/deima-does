// Sport: workout types, weekly planning with frequency presets, history.
import { get, mutate } from '../store.js';
import { workoutName } from '../logic.js';
import { esc, icon, uid, dayKey, fromKey, startOfWeek, addDays, fmtDate, fmtTime, parseHM, MIN, DAY, daysBetween } from '../util.js';
import { openSheet, formData, toast, segmented } from '../ui.js';
import { linkify } from './plan.js';

const PRESETS = [
  ['every3', 'Every 3 days'],
  ['every2', 'Every 2 days'],
  ['daily', 'Daily'],
  ['mwf', 'Mon · Wed · Fri'],
  ['tf', 'Tue · Fri'],
];

function planWeekStart() {
  const now = new Date();
  // On Sunday you plan the week ahead.
  return now.getDay() === 0 ? addDays(startOfWeek(now), 7) : startOfWeek(now);
}

function presetDays(preset, weekStart) {
  const s = get();
  const N = preset === 'every3' ? 3 : preset === 'every2' ? 2 : preset === 'daily' ? 1 : 0;
  if (!N) return (preset === 'mwf' ? [0, 2, 4] : [1, 4]).map((i) => addDays(weekStart, i));
  // Keep the rhythm from the last workout before this week.
  const before = s.events.filter((e) => e.kind === 'workout' && e.start < weekStart.getTime()).sort((a, b) => b.start - a.start)[0];
  let d = before ? addDays(new Date(before.start), N) : new Date(weekStart);
  d.setHours(0, 0, 0, 0);
  while (d < weekStart) d = addDays(d, N);
  const out = [];
  for (; daysBetween(weekStart, d) < 7; d = addDays(d, N)) out.push(new Date(d));
  return out;
}

export function renderSport(root) {
  const s = get();
  const ws = planWeekStart();
  const we = addDays(ws, 7);
  const week = s.events.filter((e) => e.kind === 'workout' && e.start >= ws.getTime() && e.start < we.getTime()).sort((a, b) => a.start - b.start);
  // Last 4 full weeks: done vs planned
  const w0 = addDays(startOfWeek(new Date()), -28).getTime(), w1 = startOfWeek(new Date()).getTime();
  const past = s.events.filter((e) => e.kind === 'workout' && e.start >= w0 && e.start < w1);
  const done = past.filter((e) => e.done).length;

  root.innerHTML = `
  <header class="top"><div><a class="back" href="#/today">${icon('back', 18)} Today</a><h1>Sport</h1></div></header>
  <section class="card">
    <p class="eyebrow">Last 4 weeks</p>
    <div class="stat-row"><div><b class="big">${done}</b><small>done</small></div><div><b class="big">${past.length}</b><small>planned</small></div>
    <div><b class="big">${past.length ? Math.round(done / past.length * 100) : 0}%</b><small>kept</small></div></div>
    <p class="muted small">Ramp up to the next package only when this stays high.</p>
  </section>

  <h2 class="section-title">Week of ${esc(fmtDate(ws))} <button class="btn primary small" id="plan-week">Plan week</button></h2>
  <ul class="list">
    ${week.length ? week.map((e) => `
      <li class="todo-row ${e.done ? 'is-done' : ''}">
        <span class="time">${esc(fmtDate(e.start))}<br><small>${fmtTime(e.start)}</small></span>
        <span class="grow"><b>${esc(workoutName(e))}</b>${e.notes ? `<small>${esc(e.notes.slice(0, 60))}</small>` : ''}</span>
        <button class="btn ghost small" data-edit="${e.id}">Change</button>
      </li>`).join('') : '<li class="empty">No workouts planned for this week.</li>'}
  </ul>

  <h2 class="section-title">Workout types <button class="icon-btn add" id="add-type" aria-label="New workout type">${icon('plus')}</button></h2>
  <ul class="list">
    ${s.workoutTypes.length ? s.workoutTypes.map((t) => `<li class="todo-row"><span class="grow"><b>${esc(t.name)}</b></span><button class="icon-btn" data-deltype="${t.id}" aria-label="Delete type">${icon('trash', 16)}</button></li>`).join('') : '<li class="empty">Create your first type, e.g. "Yoga 20 min".</li>'}
  </ul>`;

  root.onclick = (ev) => {
    if (ev.target.closest('#plan-week')) return planWeekSheet(ws);
    if (ev.target.closest('#add-type')) return newTypeSheet();
    const ed = ev.target.closest('[data-edit]'); if (ed) return editWorkoutSheet(ed.dataset.edit);
    const dt = ev.target.closest('[data-deltype]');
    if (dt) {
      const used = s.events.some((e) => e.typeId === dt.dataset.deltype);
      if (used) return toast('This type is used by planned workouts');
      mutate((st) => { st.workoutTypes = st.workoutTypes.filter((t) => t.id !== dt.dataset.deltype); });
    }
  };
}

function newTypeSheet(after) {
  openSheet({
    title: 'New workout type',
    body: `<label class="field"><span>Name</span><input name="name" autofocus placeholder="e.g. Yoga with Adriene 20 min"></label>
      <button class="btn primary wide" id="save">Create</button>`,
    onMount(el, close) {
      el.querySelector('#save').onclick = () => {
        const n = el.querySelector('[name=name]').value.trim();
        if (!n) return;
        mutate((s) => s.workoutTypes.push({ id: uid(), name: n }));
        close();
        after && setTimeout(after, 250);
      };
    },
  });
}

function planWeekSheet(ws) {
  const s = get();
  if (!s.workoutTypes.length) return newTypeSheet(() => planWeekSheet(ws));
  openSheet({
    title: `Plan week of ${fmtDate(ws)}`,
    body: `
      <div class="field"><span>Package</span>${segmented('preset', PRESETS, 'every3')}</div>
      <label class="field"><span>Type</span><select name="typeId">${s.workoutTypes.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></label>
      <div class="row2">
        <label class="field"><span>Time</span><input type="time" name="time" value="18:00" step="900"></label>
        <label class="field"><span>Minutes</span><input type="number" name="dur" value="30" min="5" step="5"></label>
      </div>
      <label class="field"><span>Notes / link</span><textarea name="notes" rows="2" placeholder="Optional YouTube link"></textarea></label>
      <p class="muted small" id="preview"></p>
      <button class="btn primary wide" id="save">Add to plan</button>
      <p class="muted small">Then move single workouts in Plan by press-and-hold.</p>`,
    onMount(el, close) {
      const prev = () => {
        const p = el.querySelector('input[name=preset]:checked').value;
        el.querySelector('#preview').textContent = 'Days: ' + presetDays(p, ws).map(fmtDate).join(', ');
      };
      el.querySelectorAll('input[name=preset]').forEach((r) => (r.onchange = prev));
      prev();
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        const days = presetDays(f.preset, ws);
        const dur = Math.max(5, +f.dur || 30) * MIN;
        mutate((st) => {
          for (const d of days) {
            const start = d.getTime() + parseHM(f.time) * MIN;
            st.events.push({ id: uid(), kind: 'workout', typeId: f.typeId, title: '', start, end: start + dur, notes: f.notes || '', done: false });
          }
        }, { undo: true });
        close(); toast(`${days.length} workouts added`);
      };
    },
  });
}

export function editWorkoutSheet(id) {
  const s = get();
  const e = s.events.find((x) => x.id === id);
  if (!e) return;
  openSheet({
    title: 'Change workout',
    body: `
      <label class="field"><span>Type</span><select name="typeId">${s.workoutTypes.map((t) => `<option value="${t.id}" ${t.id === e.typeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
      <div class="row3">
        <label class="field"><span>Day</span><input type="date" name="date" value="${dayKey(e.start)}"></label>
        <label class="field"><span>Start</span><input type="time" name="start" step="900" value="${fmtTime(e.start)}"></label>
        <label class="field"><span>Minutes</span><input type="number" name="dur" min="5" step="5" value="${Math.round((e.end - e.start) / MIN)}"></label>
      </div>
      <label class="field"><span>Notes / link</span><textarea name="notes" rows="2">${esc(e.notes || '')}</textarea></label>
      ${linkify(e.notes)}
      <div class="row2"><button class="btn danger" id="del">${icon('trash', 16)} Delete</button><button class="btn primary" id="save">Save</button></div>`,
    onMount(el, close) {
      el.querySelector('#del').onclick = () => { mutate((st) => { st.events = st.events.filter((x) => x.id !== id); }, { undo: true }); close(); };
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        const start = fromKey(f.date).getTime() + parseHM(f.start) * MIN;
        mutate((st) => { const x = st.events.find((y) => y.id === id); Object.assign(x, { typeId: f.typeId, start, end: start + Math.max(5, +f.dur || 30) * MIN, notes: f.notes }); }, { undo: true });
        close();
      };
    },
  });
}
