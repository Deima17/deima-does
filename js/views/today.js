import { get, mutate } from '../store.js';
import { dayItems, studyGaps, missedWishes } from '../logic.js';
import { esc, icon, fmtTime, fmtDateLong, dayKey, rgba, IMPORTANCE, fromKey, fmtDate } from '../util.js';
import { openSheet, formData, toast } from '../ui.js';
import { editWorkoutSheet } from './sport.js';

export function renderToday(root) {
  const s = get();
  const now = new Date();
  const items = dayItems(now);
  const schedule = items.filter((i) => i.kind === 'lecture' || i.kind === 'study' || i.kind === 'other');
  const workouts = items.filter((i) => i.kind === 'workout');
  const todos = items.filter((i) => !['lecture', 'study', 'other', 'workout'].includes(i.kind));
  const left = todos.filter((i) => !i.done).length + workouts.filter((i) => !i.done).length;
  const gaps = studyGaps();
  const missed = missedWishes();

  root.innerHTML = `
  <header class="top">
    <div><p class="eyebrow">${esc(fmtDateLong(now))}</p><h1>Today</h1></div>
    <a class="icon-btn" href="#/settings" aria-label="Settings">${icon('settings')}</a>
  </header>
  ${gaps.map((g) => `
    <div class="banner warn" role="status">
      <span class="dot" style="background:${g.cat.color}"></span>
      <p><b>${esc(g.cat.name)}</b>: ${g.days} days without study ${g.to ? `(${esc(fmtDate(fromKey(g.from)))} → ${esc(fmtDate(fromKey(g.to)))})` : `since ${esc(fmtDate(fromKey(g.from)))}`}.</p>
      <button class="icon-btn" data-dismiss="${esc(g.key)}" aria-label="Dismiss forever">${icon('x', 18)}</button>
    </div>`).join('')}
  ${missed.length ? `<a class="banner info" href="#/wishes/missed"><p>${missed.length} missed wish${missed.length > 1 ? 'es' : ''}. Delete or reschedule.</p>${icon('chev', 18)}</a>` : ''}

  <section class="card summary">
    <div class="big">${left}</div><div><b>left to do</b><p class="muted">${schedule.length} scheduled block${schedule.length === 1 ? '' : 's'}</p></div>
  </section>

  ${workouts.map((w) => `
  <section class="card workout ${w.done ? 'is-done' : ''}">
    <button class="check ${w.done ? 'on' : ''}" data-toggle="${esc(w.key)}" aria-label="Workout done">${icon('check', 16)}</button>
    <div class="grow"><p class="eyebrow">${fmtTime(w.time)}</p><h3>${esc(w.title)}</h3></div>
    <button class="btn ghost small" data-change="${esc(w.ref.id)}">Change</button>
  </section>`).join('')}

  <h2 class="section-title">To do <button class="icon-btn add" id="add-todo" aria-label="Add a to-do">${icon('plus')}</button></h2>
  <ul class="list todo">
    ${todos.length ? todos.map(todoRow).join('') : '<li class="empty">Nothing due. Add a to-do or plan a wish.</li>'}
  </ul>

  <h2 class="section-title">Schedule <a class="link" href="#/plan">Open plan</a></h2>
  <ul class="list sched">
    ${schedule.length ? schedule.map((i) => `
      <li class="sched-row ${i.end < Date.now() ? 'past' : ''}" style="--c:${i.color || '#888'}">
        <span class="time">${fmtTime(i.time)}<br><small>${fmtTime(i.end)}</small></span>
        <span class="bar"></span>
        <span class="grow"><b>${esc(i.title)}</b>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span>
        ${i.importance ? `<span class="imp-dot" style="background:${IMPORTANCE[i.importance]}"></span>` : ''}
      </li>`).join('') : '<li class="empty">No blocks today.</li>'}
  </ul>`;

  root.onclick = (e) => {
    const t = e.target.closest('[data-toggle]');
    if (t) return toggleItem(t.dataset.toggle, items);
    const d = e.target.closest('[data-dismiss]');
    if (d) return mutate((st) => { st.dismissed[d.dataset.dismiss] = true; });
    const c = e.target.closest('[data-change]');
    if (c) return editWorkoutSheet(c.dataset.change);
    if (e.target.closest('#add-todo')) return addTodoSheet();
  };
}

function todoRow(i) {
  const imp = i.importance ? IMPORTANCE[i.importance] : null;
  return `<li class="todo-row ${i.done ? 'is-done' : ''}" ${imp ? `style="--imp:${imp};background:${rgba(imp, 0.10)}"` : ''}>
    <button class="check ${i.done ? 'on' : ''}" data-toggle="${esc(i.key)}" aria-label="${i.done ? 'Mark not done' : 'Mark done'}">${icon('check', 16)}</button>
    <span class="grow"><b>${esc(i.title)}</b>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span>
    ${i.time ? `<span class="time">${fmtTime(i.time)}</span>` : ''}
  </li>`;
}

export function toggleItem(key, items) {
  const it = items.find((i) => i.key === key);
  if (!it) return;
  const k = dayKey(new Date());
  mutate((s) => {
    if (it.kind === 'ongoing') {
      const log = s.ongoingLog[it.ref.id] = s.ongoingLog[it.ref.id] || {};
      if (log[k]) delete log[k]; else log[k] = true;
    } else if (key.startsWith('ev:')) {
      const ev = s.events.find((x) => x.id === it.ref.id); if (ev) ev.done = !ev.done;
    } else if (it.kind === 'wish' || it.kind === 'deadline') {
      const w = s.wishes.find((x) => x.id === it.ref.id); if (w) { w.done = true; w.doneAt = Date.now(); }
    } else if (it.kind === 'subtask') {
      const w = s.wishes.find((x) => x.id === it.ref.wish.id);
      const st = w && w.subtasks.find((x) => x.id === it.ref.sub.id); if (st) st.done = !st.done;
    }
  });
  if (!key.startsWith('ev:') && (it.kind === 'wish' || it.kind === 'deadline')) toast('Done', { label: 'Undo', run: () => mutate((s) => { const w = s.wishes.find((x) => x.id === it.ref.id); if (w) w.done = false; }) });
  if (it.kind === 'subtask') toast('Done', { label: 'Undo', run: () => mutate((s) => { const w = s.wishes.find((x) => x.id === it.ref.wish.id); const st = w && w.subtasks.find((x) => x.id === it.ref.sub.id); if (st) st.done = false; }) });
}

function addTodoSheet() {
  openSheet({
    title: 'New to-do',
    body: `
      <label class="field"><span>What</span><input name="title" autofocus required placeholder="e.g. Call the dentist"></label>
      <div class="row2">
        <label class="field"><span>Day</span><input type="date" name="date" value="${dayKey(new Date())}"></label>
        <label class="field"><span>Remind at (optional)</span><input type="time" name="time"></label>
      </div>
      <button class="btn primary wide" id="save">Add</button>`,
    onMount(el, close) {
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        if (!f.title.trim()) return;
        mutate((s) => s.wishes.push({ id: crypto.randomUUID(), title: f.title.trim(), type: 'short', date: f.date || dayKey(new Date()), time: f.time || '', importance: '', subtasks: [], createdAt: Date.now() }));
        close();
      };
    },
  });
}
