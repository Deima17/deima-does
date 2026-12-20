// Wishes: long term, short term, ongoing, "if free time", missed.
import { get, mutate } from '../store.js';
import { isMissed, missedWishes } from '../logic.js';
import { esc, icon, uid, dayKey, fromKey, daysBetween, fmtDate, IMPORTANCE, rgba, startOfDay } from '../util.js';
import { openSheet, formData, segmented, importancePicker, toast } from '../ui.js';

const TYPES = [['long', 'Long term'], ['short', 'Short term'], ['ongoing', 'Ongoing'], ['free', 'If free time']];

export function renderWishes(root, params = {}) {
  if (params.sub === 'free') return renderList(root, 'If free time', (w) => w.type === 'free' && !w.done, 'free');
  if (params.sub === 'missed') return renderMissed(root);
  if (params.sub === 'done') return renderList(root, 'Done', (w) => w.done, null);
  const s = get();
  const open = s.wishes.filter((w) => !w.done && w.type !== 'free' && !isMissed(w));
  const groups = [['long', 'Long term'], ['short', 'Short term'], ['ongoing', 'Ongoing']];
  const missed = missedWishes().length;
  const free = s.wishes.filter((w) => w.type === 'free' && !w.done).length;
  root.innerHTML = `
  <header class="top"><h1>Wishes</h1><button class="icon-btn add big" id="add" aria-label="New wish">${icon('plus', 24)}</button></header>
  <nav class="pill-links">
    <a href="#/wishes/free">If free time <b>${free}</b></a>
    <a href="#/wishes/missed" class="${missed ? 'hot' : ''}">Missed <b>${missed}</b></a>
    <a href="#/wishes/done">Done</a>
  </nav>
  ${groups.map(([t, label]) => {
    const list = open.filter((w) => w.type === t).sort(sortWish);
    return `<h2 class="section-title">${label}</h2><ul class="list wishes">${list.length ? list.map(wishCard).join('') : `<li class="empty">No ${label.toLowerCase()} wishes.</li>`}</ul>`;
  }).join('')}`;
  wire(root);
}

const rank = { red: 0, brown: 1, beige: 2, '': 3, undefined: 3 };
function sortWish(a, b) {
  return (rank[a.importance] - rank[b.importance]) || String(a.deadline || a.date || 'z').localeCompare(String(b.deadline || b.date || 'z'));
}

function wishCard(w) {
  const imp = w.importance ? IMPORTANCE[w.importance] : null;
  const subs = w.subtasks || [];
  const doneN = subs.filter((x) => x.done).length;
  let meta = '';
  if (w.type === 'long' && w.deadline) {
    const d = daysBetween(new Date(), fromKey(w.deadline));
    meta = d < 0 ? `missed ${fmtDate(fromKey(w.deadline))}` : d === 0 ? 'deadline today' : `${d} days left · ${fmtDate(fromKey(w.deadline))}`;
  } else if (w.type === 'short') meta = [w.date ? fmtDate(fromKey(w.date)) : 'no day', w.durationMin ? `${w.durationMin} min` : ''].filter(Boolean).join(' · ');
  else if (w.type === 'ongoing') meta = w.every > 1 ? `every ${w.every} days` : 'daily';
  return `<li class="wish ${w.done ? 'is-done' : ''}" data-open="${w.id}" ${imp ? `style="--imp:${imp};background:${rgba(imp, 0.10)}"` : ''}>
    <div class="grow"><b>${esc(w.title)}</b><small>${esc(meta)}</small>
    ${subs.length ? `<div class="prog"><i style="width:${doneN / subs.length * 100}%"></i></div><small>${doneN}/${subs.length} steps</small>` : ''}</div>
    ${icon('chev', 18)}
  </li>`;
}

function renderList(root, title, filter, type) {
  const list = get().wishes.filter(filter).sort(sortWish);
  root.innerHTML = `
  <header class="top"><div><a class="back" href="#/wishes">${icon('back', 18)} Wishes</a><h1>${title}</h1></div>
  ${type ? `<button class="icon-btn add big" id="add" data-type="${type}" aria-label="Add">${icon('plus', 24)}</button>` : ''}</header>
  <ul class="list wishes">${list.length ? list.map(wishCard).join('') : '<li class="empty">Nothing here.</li>'}</ul>`;
  wire(root);
}

function renderMissed(root) {
  const list = missedWishes();
  root.innerHTML = `
  <header class="top"><div><a class="back" href="#/wishes">${icon('back', 18)} Wishes</a><h1>Missed</h1></div></header>
  <p class="muted">Newest miss first. Delete it, or give it a new deadline.</p>
  <ul class="list wishes">${list.length ? list.map((w) => `
    <li class="wish missed">
      <div class="grow"><b>${esc(w.title)}</b><small>missed ${esc(fmtDate(fromKey(w.deadline)))}</small></div>
      <input type="date" aria-label="New deadline" data-resched="${w.id}" min="${dayKey(new Date())}">
      <button class="icon-btn" data-del="${w.id}" aria-label="Delete">${icon('trash', 18)}</button>
    </li>`).join('') : '<li class="empty">Nothing missed.</li>'}</ul>`;
  root.onchange = (e) => {
    const r = e.target.closest('[data-resched]');
    if (r && r.value) { mutate((s) => { s.wishes.find((w) => w.id === r.dataset.resched).deadline = r.value; }); toast('Rescheduled'); }
  };
  root.onclick = (e) => {
    const d = e.target.closest('[data-del]');
    if (d) mutate((s) => { s.wishes = s.wishes.filter((w) => w.id !== d.dataset.del); });
  };
}

function wire(root) {
  root.onclick = (e) => {
    const a = e.target.closest('#add'); if (a) return wishSheet(null, a.dataset.type);
    const o = e.target.closest('[data-open]'); if (o) return wishSheet(o.dataset.open);
  };
}

export function wishSheet(id, presetType) {
  const s = get();
  const w = id ? s.wishes.find((x) => x.id === id) : { type: presetType || 'long', subtasks: [], importance: '' };
  let subs = JSON.parse(JSON.stringify(w.subtasks || []));
  openSheet({
    title: id ? 'Wish' : 'New wish',
    tall: true,
    body: `
      <label class="field"><span>I wish to…</span><input name="title" value="${esc(w.title || '')}" ${id ? '' : 'autofocus'} placeholder="e.g. Pass the statistics exam"></label>
      ${segmented('type', TYPES, w.type)}
      <div class="pane" data-pane="long">
        <label class="field"><span>Deadline</span><input type="date" name="deadline" value="${esc(w.deadline || '')}"></label>
      </div>
      <div class="pane" data-pane="short">
        <div class="row3">
          <label class="field"><span>Day</span><input type="date" name="date" value="${esc(w.date || dayKey(new Date()))}"></label>
          <label class="field"><span>Needs (min)</span><input type="number" name="durationMin" min="0" step="15" value="${esc(w.durationMin || '')}"></label>
          <label class="field"><span>Remind</span><input type="time" name="time" value="${esc(w.time || '')}"></label>
        </div>
        <p class="muted small">Not done that day? It moves to the next day.</p>
      </div>
      <div class="pane" data-pane="ongoing">
        <div class="row3">
          <label class="field"><span>Every (days)</span><input type="number" name="every" min="1" value="${esc(w.every || 1)}"></label>
          <label class="field"><span>From</span><input type="date" name="startDate" value="${esc(w.startDate || dayKey(new Date()))}"></label>
          <label class="field"><span>Remind</span><input type="time" name="otime" value="${esc(w.time || '')}"></label>
        </div>
        <p class="muted small">A missed day is just missed. The rhythm stays.</p>
      </div>
      <div class="field"><span>Importance</span>${importancePicker(w.importance)}</div>
      <div class="field subs-field"><span>Steps to get there</span>
        <ul class="subs" id="subs"></ul>
        <div class="row-add"><input id="newsub" placeholder="Add a step, e.g. Topic 1: probability"><button class="btn ghost small" id="addsub">${icon('plus', 16)}</button></div>
      </div>
      <label class="field"><span>Notes</span><textarea name="notes" rows="2">${esc(w.notes || '')}</textarea></label>
      <div class="row2">
        ${id ? `<button class="btn danger" id="del">${icon('trash', 16)} Delete</button>` : '<span></span>'}
        <button class="btn primary" id="save">${id ? 'Save' : 'Add wish'}</button>
      </div>
      ${id && !w.done ? '<button class="btn ghost wide" id="done">Mark the whole wish done</button>' : ''}
      ${id && w.done ? '<button class="btn ghost wide" id="reopen">Reopen</button>' : ''}`,
    onMount(el, close) {
      const showPane = () => {
        const t = el.querySelector('input[name=type]:checked').value;
        el.querySelectorAll('.pane').forEach((p) => (p.hidden = p.dataset.pane !== t));
      };
      el.querySelectorAll('input[name=type]').forEach((r) => (r.onchange = showPane));
      showPane();
      const drawSubs = () => {
        el.querySelector('#subs').innerHTML = subs.map((st, i) => `
          <li class="${st.done ? 'is-done' : ''}">
            <button class="check ${st.done ? 'on' : ''}" data-si="${i}" aria-label="Step done">${icon('check', 14)}</button>
            <span class="grow">${esc(st.title)}</span>
            <input type="date" value="${esc(st.date || '')}" data-sd="${i}" aria-label="Do on day">
            <button class="icon-btn" data-sx="${i}" aria-label="Remove step">${icon('x', 16)}</button>
          </li>`).join('');
      };
      drawSubs();
      el.querySelector('#subs').onclick = (e) => {
        const c = e.target.closest('[data-si]'); if (c) { subs[+c.dataset.si].done = !subs[+c.dataset.si].done; drawSubs(); }
        const x = e.target.closest('[data-sx]'); if (x) { subs.splice(+x.dataset.sx, 1); drawSubs(); }
      };
      el.querySelector('#subs').onchange = (e) => { const d = e.target.closest('[data-sd]'); if (d) subs[+d.dataset.sd].date = d.value; };
      const addSub = () => {
        const inp = el.querySelector('#newsub');
        if (!inp.value.trim()) return;
        subs.push({ id: uid(), title: inp.value.trim(), done: false, date: '' });
        inp.value = ''; drawSubs(); inp.focus();
      };
      el.querySelector('#addsub').onclick = addSub;
      el.querySelector('#newsub').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } };

      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        if (!f.title.trim()) return toast('Name the wish');
        const data = {
          title: f.title.trim(), type: f.type, importance: f.importance || '', notes: f.notes, subtasks: subs,
          deadline: f.type === 'long' ? f.deadline : '',
          date: f.type === 'short' ? f.date : '', durationMin: f.type === 'short' ? +f.durationMin || 0 : 0,
          time: f.type === 'short' ? f.time : f.type === 'ongoing' ? f.otime : '',
          every: f.type === 'ongoing' ? Math.max(1, +f.every || 1) : 0, startDate: f.type === 'ongoing' ? f.startDate : '',
        };
        mutate((st) => {
          if (id) Object.assign(st.wishes.find((x) => x.id === id), data);
          else st.wishes.push({ id: uid(), createdAt: Date.now(), done: false, ...data });
        });
        close();
      };
      const del = el.querySelector('#del');
      if (del) del.onclick = () => { if (confirm('Delete this wish?')) { mutate((st) => { st.wishes = st.wishes.filter((x) => x.id !== id); }); close(); } };
      const done = el.querySelector('#done');
      if (done) done.onclick = () => { mutate((st) => { const x = st.wishes.find((y) => y.id === id); x.done = true; x.doneAt = Date.now(); }); close(); toast('Wish done'); };
      const re = el.querySelector('#reopen');
      if (re) re.onclick = () => { mutate((st) => { st.wishes.find((y) => y.id === id).done = false; }); close(); };
    },
  });
}
