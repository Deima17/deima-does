// Plan: calendar like Google Calendar. Week (default), Day, Month.
// Vertical scroll is continuous: up = past, down = future.
import { get, mutate, canUndo, undo, category, addCategory, isPast } from '../store.js';
import { workoutName, pillPhase } from '../logic.js';
import {
  esc, icon, dayKey, fromKey, startOfDay, startOfWeek, startOfMonth, addDays, addMonths, sameDay,
  fmtTime, wdName, monthName, rgba, IMPORTANCE, MIN, HOUR, DAY, parseHM, hmFromMin, minutesOfDay, uid, PALETTE,
} from '../util.js';
import { openSheet, formData, segmented, importancePicker, toast } from '../ui.js';

const H = 44; // px per hour
const SNAP = 15; // minutes
let mode = sessionStorage.getItem('planMode') || 'week';
let root, scroller, range; // range: {first, last} section start times
let selected = null; // event id with resize handles
let focusDay = null; // jump target

export function renderPlan(el, params = {}) {
  root = el;
  if (params.day) focusDay = fromKey(params.day);
  root.innerHTML = `
  <header class="top plan-top">
    <h1>Plan</h1>
    <div class="plan-tools">
      <button class="icon-btn" id="undo" aria-label="Undo" ${canUndo() ? '' : 'disabled'}>${icon('undo')}</button>
      <button class="btn ghost small" id="today">Today</button>
      ${segmented('mode', [['day', 'Day'], ['week', 'Week'], ['month', 'Month']], mode)}
    </div>
  </header>
  <div class="plan-scroll mode-${mode}" id="ps"></div>`;
  scroller = root.querySelector('#ps');
  root.querySelector('#undo').onclick = () => { undo(); toast('Undone'); };
  root.querySelector('#today').onclick = () => { focusDay = new Date(); build(); };
  root.querySelectorAll('input[name=mode]').forEach((r) => r.onchange = () => {
    mode = r.value; sessionStorage.setItem('planMode', mode);
    scroller.className = `plan-scroll mode-${mode}`;
    build();
  });
  build();
  scroller.addEventListener('scroll', onScroll, { passive: true });
  scroller.addEventListener('contextmenu', (e) => e.preventDefault());
  attachGestures();
}

// Called when data changes: redraw blocks only, keep scroll position.
export function updatePlan() {
  if (!scroller || !document.body.contains(scroller)) return;
  const u = root.querySelector('#undo'); if (u) u.disabled = !canUndo();
  if (mode === 'month') scroller.querySelectorAll('.mo').forEach((m) => fillMonth(m));
  else scroller.querySelectorAll('.col').forEach(fillCol);
}

// ---------- building sections ----------
const unit = () => (mode === 'week' ? 'week' : mode === 'day' ? 'day' : 'month');
const first = (d) => (unit() === 'week' ? startOfWeek(d) : unit() === 'day' ? startOfDay(d) : startOfMonth(d));
const step = (d, n) => (unit() === 'week' ? addDays(d, 7 * n) : unit() === 'day' ? addDays(d, n) : addMonths(d, n));

function build() {
  const target = focusDay || new Date();
  focusDay = null;
  const t0 = first(target);
  const before = unit() === 'day' ? 7 : 3, after = unit() === 'day' ? 14 : 6;
  scroller.innerHTML = '';
  range = { first: step(t0, -before), last: step(t0, after) };
  for (let d = range.first; d <= range.last; d = step(d, 1)) scroller.appendChild(section(d));
  // Scroll to target section; in grids, to the current hour minus one.
  const sec = scroller.querySelector(`[data-start="${t0.getTime()}"]`);
  if (sec) {
    let y = sec.offsetTop;
    if (unit() !== 'month') {
      const hr = sameDay(target, new Date()) || unit() === 'week' ? Math.max(0, new Date().getHours() - 1) : 7;
      y += 52 + hr * H;
    }
    scroller.scrollTop = y;
  }
}

function onScroll() {
  if (scroller.scrollTop < 1200) {
    const h0 = scroller.scrollHeight;
    for (let i = 0; i < 3; i++) { range.first = step(range.first, -1); scroller.prepend(section(range.first)); }
    scroller.scrollTop += scroller.scrollHeight - h0;
  }
  if (scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 1200) {
    for (let i = 0; i < 3; i++) { range.last = step(range.last, 1); scroller.appendChild(section(range.last)); }
  }
}

function section(start) {
  const s = document.createElement('section');
  s.dataset.start = start.getTime();
  if (unit() === 'month') { s.className = 'mo'; fillMonth(s); return s; }
  const days = unit() === 'week' ? 7 : 1;
  s.className = unit() === 'week' ? 'wk' : 'dy';
  const todayK = dayKey(new Date());
  const st = get().settings;
  const open0 = parseHM(st.dayStart) / 60 * H, open1 = parseHM(st.dayEnd) / 60 * H;
  let head = `<div class="wk-head"><span class="gutter">${unit() === 'week' ? `<small>${monthName(start).slice(0, 3)}</small>` : ''}</span>`;
  let cols = '';
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i), k = dayKey(d);
    const ph = pillPhase(d);
    head += `<button class="dh ${k === todayK ? 'today' : ''}" data-goday="${k}"><small>${wdName(d)}</small><b>${d.getDate()}</b>${unit() === 'day' ? `<small>${monthName(d)}</small>` : ''}${ph === 'break' ? '<i class="brk" title="Pill break"></i>' : ''}</button>`;
    cols += `<div class="col ${k === todayK ? 'today' : ''}" data-day="${k}" style="--o0:${open0}px;--o1:${open1}px"></div>`;
  }
  head += '</div>';
  let gut = '<div class="gutter hours">';
  for (let h = 1; h < 24; h++) gut += `<span style="top:${h * H}px">${String(h).padStart(2, '0')}:00</span>`;
  gut += '</div>';
  s.innerHTML = `${head}<div class="wk-body" style="height:${24 * H}px">${gut}<div class="cols">${cols}</div></div>`;
  s.querySelectorAll('.col').forEach(fillCol);
  return s;
}

function eventsOn(k) {
  const d0 = fromKey(k).getTime(), d1 = d0 + DAY;
  return get().events.filter((e) => e.start < d1 && e.end > d0).sort((a, b) => a.start - b.start || b.end - a.end);
}

// Side-by-side columns for overlapping blocks.
function layout(evs) {
  const out = [];
  let group = [], groupEnd = 0;
  const flush = () => {
    const lanes = [];
    for (const e of group) {
      let lane = lanes.findIndex((end) => end <= e.start);
      if (lane < 0) { lane = lanes.length; lanes.push(0); }
      lanes[lane] = e.end;
      out.push({ e, lane });
    }
    out.slice(out.length - group.length).forEach((o) => (o.lanes = lanes.length));
    group = []; groupEnd = 0;
  };
  for (const e of evs) {
    if (group.length && e.start >= groupEnd) flush();
    group.push(e); groupEnd = Math.max(groupEnd, e.end);
  }
  if (group.length) flush();
  return out;
}

function fillCol(col) {
  const k = col.dataset.day;
  const d0 = fromKey(k).getTime();
  let html = '';
  const all = eventsOn(k);
  for (const e of all.filter((x) => x.kind === 'deadline')) {
    const c = category(e.catId);
    const top = (e.start - d0) / HOUR * H;
    html += `<div class="blk k-deadline ${e.done ? 'done' : ''} ${selected === e.id ? 'sel' : ''}" data-id="${e.id}" style="top:${top - 70}px;height:84px;left:0;width:100%;--c:${c ? c.color : '#FF4D4D'}">
      <span class="dl-flag"><b>${esc(e.title)}</b><small>${fmtTime(e.start)}</small></span>
    </div>`;
  }
  for (const { e, lane, lanes } of layout(all.filter((x) => x.kind !== 'deadline'))) {
    const top = Math.max(0, (e.start - d0) / HOUR * H);
    const bot = Math.min(24 * H, (e.end - d0) / HOUR * H);
    const c = category(e.catId);
    const color = e.kind === 'workout' ? '#39FF88' : c ? c.color : '#9a93a6';
    const imp = (e.kind === 'task' || e.kind === 'other') && e.importance ? IMPORTANCE[e.importance] : null;
    const title = e.kind === 'workout' ? workoutName(e) : e.title;
    const style = `top:${top}px;height:${Math.max(16, bot - top)}px;left:calc(${(lane / lanes) * 100}% + 1px);width:calc(${100 / lanes}% - 2px);--c:${imp || color}`;
    html += `<div class="blk k-${e.kind} ${e.done ? 'done' : ''} ${selected === e.id ? 'sel' : ''} ${imp ? 'imp' : ''}" data-id="${e.id}" style="${style}">
      <b>${esc(title)}</b><small>${fmtTime(e.start)}–${fmtTime(e.end)}${e.location ? ' · ' + esc(e.location) : ''}</small>
      ${selected === e.id ? '<span class="hdl top" data-h="top"></span><span class="hdl bot" data-h="bot"></span>' : ''}
    </div>`;
  }
  if (k === dayKey(new Date())) html += `<div class="now" style="top:${minutesOfDay(Date.now()) / 60 * H}px"></div>`;
  col.innerHTML = html;
}

function fillMonth(s) {
  const start = new Date(+s.dataset.start);
  const gridStart = startOfWeek(start);
  const todayK = dayKey(new Date());
  let html = `<h3 class="mo-title">${monthName(start)} ${start.getFullYear()}</h3><div class="mo-grid">`;
  html += ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span class="mo-wd">${x}</span>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    if (i >= 35 && d.getMonth() !== start.getMonth()) break;
    const k = dayKey(d), inM = d.getMonth() === start.getMonth();
    const evs = inM ? eventsOn(k) : [];
    html += `<button class="mo-day ${inM ? '' : 'out'} ${k === todayK ? 'today' : ''}" data-goday="${k}">
      <b>${d.getDate()}</b>
      <span class="mo-evs">${evs.slice(0, 3).map((e) => { const c = category(e.catId); const col = e.kind === 'workout' ? '#39FF88' : (e.importance && IMPORTANCE[e.importance]) || (c ? c.color : '#9a93a6'); return `<i class="${e.kind === 'deadline' ? 'dl' : ''}" style="--c:${e.kind === 'deadline' ? (c ? c.color : '#FF4D4D') : col}">${e.kind === 'deadline' ? '⚑ ' : ''}${esc(e.kind === 'workout' ? workoutName(e) : e.title)}</i>`; }).join('')}${evs.length > 3 ? `<i class="more">+${evs.length - 3}</i>` : ''}</span>
    </button>`;
  }
  s.innerHTML = html + '</div>';
}

// ---------- gestures ----------
// Tap empty slot: add. Tap block: edit. Press and hold block: handles appear;
// keep holding and drag to move the whole block. Drag a handle to move one edge.
function attachGestures() {
  let g = null; // gesture state
  const LONG = 420;

  const colAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    return el && el.closest('.col');
  };
  const minAt = (col, y) => {
    const r = col.getBoundingClientRect();
    return Math.round(((y - r.top) / H * 60) / SNAP) * SNAP;
  };

  scroller.addEventListener('pointerdown', (ev) => {
    if (mode === 'month' || ev.button > 0) return;
    const blk = ev.target.closest('.blk');
    const hdl = ev.target.closest('.hdl');
    const col = ev.target.closest('.col');
    if (!col) return;
    g = { x: ev.clientX, y: ev.clientY, blk, hdl, col, id: blk && blk.dataset.id, moved: false, active: false, pid: ev.pointerId };
    if (hdl) { startDrag(hdl.dataset.h); return; }
    if (blk) g.timer = setTimeout(() => { g && !g.moved && startDrag('move'); }, LONG);
  });

  function startDrag(kind) {
    const e = get().events.find((x) => x.id === g.id);
    if (!e) { g = null; return; }
    g.active = kind; g.orig = { start: e.start, end: e.end };
    g.grabMin = minAt(g.col, g.y) - minutesOfDay(e.start);
    g.preview = { start: e.start, end: e.end };
    if (navigator.vibrate) navigator.vibrate(15);
    selected = e.id;
    redrawEvent(e.id);
    try { scroller.setPointerCapture(g.pid); } catch (_) { /* ignore */ }
  }

  scroller.addEventListener('pointermove', (ev) => {
    if (!g) return;
    if (!g.active) {
      if (Math.abs(ev.clientX - g.x) > 8 || Math.abs(ev.clientY - g.y) > 8) { g.moved = true; clearTimeout(g.timer); }
      return;
    }
    const col = colAt(ev.clientX, ev.clientY) || g.col;
    const day = fromKey(col.dataset.day).getTime();
    const dur = g.orig.end - g.orig.start;
    const m = minAt(col, ev.clientY);
    if (g.active === 'move') {
      const startMin = Math.max(0, Math.min(24 * 60 - dur / MIN, m - Math.round(g.grabMin / SNAP) * SNAP));
      g.preview = { start: day + startMin * MIN, end: day + startMin * MIN + dur };
    } else if (g.active === 'top') {
      const base = startOfDay(g.orig.end).getTime();
      const t = Math.min(g.orig.end - SNAP * MIN, base + Math.max(0, minAt(g.col, ev.clientY)) * MIN);
      g.preview = { start: t, end: g.orig.end };
    } else if (g.active === 'bot') {
      const base = startOfDay(g.orig.start).getTime();
      const t = Math.max(g.orig.start + SNAP * MIN, base + Math.min(24 * 60, minAt(g.col, ev.clientY)) * MIN);
      g.preview = { start: g.orig.start, end: t };
    }
    drawPreview();
    autoScroll(ev.clientY);
  });

  // Stop the page from scrolling while a block is being dragged.
  scroller.addEventListener('touchmove', (ev) => { if (g && g.active) ev.preventDefault(); }, { passive: false });

  const end = (ev) => {
    if (!g) return;
    clearTimeout(g.timer);
    stopAutoScroll();
    const st = g; g = null;
    if (st.active) {
      const p = st.preview;
      if (p.start !== st.orig.start || p.end !== st.orig.end) {
        mutate((s) => { const e = s.events.find((x) => x.id === st.id); if (e) { e.start = p.start; e.end = p.end; } }, { undo: true });
      } else updatePlan();
      return;
    }
    if (st.moved || ev.type === 'pointercancel') return;
    // a tap
    if (st.blk) return editEventSheet(st.id);
    if (selected) { selected = null; updatePlan(); return; }
    const m = Math.floor(minAt(st.col, st.y - 10) / 30) * 30;
    addEventSheet(fromKey(st.col.dataset.day), m);
  };
  scroller.addEventListener('pointerup', end);
  scroller.addEventListener('pointercancel', end);

  scroller.addEventListener('click', (ev) => {
    const gd = ev.target.closest('[data-goday]');
    if (!gd) return;
    if (mode === 'day' && !ev.target.closest('.mo-day')) return;
    focusDay = fromKey(gd.dataset.goday);
    mode = 'day'; sessionStorage.setItem('planMode', mode);
    root.querySelector('input[name=mode][value=day]').checked = true;
    scroller.className = 'plan-scroll mode-day';
    build();
  });

  function drawPreview() {
    let ghost = scroller.querySelector('.blk.ghost');
    const e = get().events.find((x) => x.id === g.id);
    const k = dayKey(g.preview.start);
    const col = scroller.querySelector(`.col[data-day="${k}"]`);
    if (!col) return;
    if (!ghost) {
      ghost = document.createElement('div');
      ghost.className = 'blk ghost';
      const orig = scroller.querySelector(`.blk[data-id="${g.id}"]`);
      if (orig) { ghost.style.cssText = orig.style.cssText; orig.classList.add('dragging'); }
    }
    if (ghost.parentNode !== col) col.appendChild(ghost);
    const d0 = fromKey(k).getTime();
    ghost.style.top = (g.preview.start - d0) / HOUR * H + 'px';
    ghost.style.height = Math.max(16, (g.preview.end - g.preview.start) / HOUR * H) + 'px';
    ghost.style.left = '1px'; ghost.style.width = 'calc(100% - 2px)';
    ghost.innerHTML = `<b>${esc(e.kind === 'workout' ? workoutName(e) : e.title)}</b><small>${fmtTime(g.preview.start)}–${fmtTime(g.preview.end)}</small>`;
  }

  let asTimer = null, asSpeed = 0;
  function autoScroll(y) {
    const r = scroller.getBoundingClientRect();
    asSpeed = y < r.top + 60 ? -10 : y > r.bottom - 60 ? 10 : 0;
    if (asSpeed && !asTimer) asTimer = setInterval(() => { scroller.scrollTop += asSpeed; }, 16);
    if (!asSpeed) stopAutoScroll();
  }
  function stopAutoScroll() { clearInterval(asTimer); asTimer = null; }
}

function redrawEvent() { updatePlan(); }

// ---------- sheets ----------
function catChips(selectedId, name = 'catId') {
  const cats = get().categories.filter((c) => !isPast(c) || c.id === selectedId);
  return `<div class="chips" role="radiogroup">${cats.map((c) => `
    <label class="chip" style="--c:${c.color}"><input type="radio" name="${name}" value="${c.id}" ${c.id === selectedId ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('')}
    ${name === 'catId' ? `<button type="button" class="chip add" id="newcat">` : '<span hidden>'}${icon('plus', 14)} New${name === 'catId' ? '</button>' : '</span>'}</div>`;
}

export function addEventSheet(day, startMin = 9 * 60) {
  const s = get();
  const types = s.workoutTypes;
  openSheet({
    title: `Add · ${wdName(day)} ${day.getDate()} ${monthName(day).slice(0, 3)}`,
    body: `
      ${segmented('what', [['cat', 'Course'], ['task', 'Task'], ['workout', 'Workout'], ['deadline', 'Deadline']], s.categories.length ? 'cat' : 'task')}
      <div class="pane" data-pane="cat">
        ${catChips(null)}
        ${segmented('kind', [['study', 'Study block'], ['lecture', 'Lecture'], ['other', 'Other']], 'study')}
      </div>
      <div class="pane" data-pane="task">
        <label class="field"><span>Title</span><input name="title" placeholder="e.g. Hand in essay draft"></label>
        <div class="field"><span>Importance</span>${importancePicker('')}</div>
      </div>
      <div class="pane" data-pane="workout">
        ${types.length ? `<label class="field"><span>Type</span><select name="typeId">${types.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></label>` : ''}
        <label class="field"><span>${types.length ? 'Or a new type' : 'Type (first time: create it)'}</span><input name="newType" placeholder="e.g. Pilates 30 min"></label>
      </div>
      <div class="pane" data-pane="deadline">
        <label class="field"><span>What is due</span><input name="dlTitle" placeholder="e.g. Assignment 2"></label>
        <div class="field"><span>Course / project (optional, gives the colour)</span>${catChips(null, 'dlCat')}</div>
      </div>
      <div class="row3">
        <label class="field"><span>Day</span><input type="date" name="date" value="${dayKey(day)}"></label>
        <label class="field"><span id="startl">Start</span><input type="time" name="start" step="300" value="${hmFromMin(startMin)}"></label>
        <label class="field" id="endf"><span>End</span><input type="time" name="end" step="900" value="${hmFromMin(Math.min(23 * 60 + 45, startMin + 60))}"></label>
      </div>
      <label class="field"><span>Notes / link</span><textarea name="notes" rows="2" placeholder="Optional, e.g. a YouTube link"></textarea></label>
      <button class="btn primary wide" id="save">Add to plan</button>`,
    onMount(el, close) {
      const showPane = () => {
        const w = el.querySelector('input[name=what]:checked').value;
        el.querySelectorAll('.pane').forEach((p) => (p.hidden = p.dataset.pane !== w));
        el.querySelector('#endf').hidden = w === 'deadline';
        el.querySelector('#startl').textContent = w === 'deadline' ? 'Due at' : 'Start';
      };
      el.querySelectorAll('input[name=what]').forEach((r) => (r.onchange = showPane));
      showPane();
      wireNewCat(el);
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        const d = fromKey(f.date).getTime();
        let start = d + parseHM(f.start) * MIN, end = d + parseHM(f.end) * MIN;
        if (end <= start) end = start + HOUR;
        const ev = { id: uid(), start, end, notes: f.notes || '', done: false };
        if (f.what === 'cat') {
          if (!f.catId) return toast('Pick a course or project');
          const c = category(f.catId);
          Object.assign(ev, { catId: f.catId, kind: f.kind, title: c.name });
        } else if (f.what === 'task') {
          if (!f.title.trim()) return toast('Give it a title');
          Object.assign(ev, { kind: 'task', title: f.title.trim(), importance: f.importance || '' });
        } else if (f.what === 'deadline') {
          if (!f.dlTitle.trim()) return toast('Say what is due');
          Object.assign(ev, { kind: 'deadline', title: f.dlTitle.trim(), catId: f.dlCat || '', end: start + MIN });
        } else {
          let typeId = f.typeId;
          mutate((s2) => {
            if (f.newType && f.newType.trim()) { const t = { id: uid(), name: f.newType.trim() }; s2.workoutTypes.push(t); typeId = t.id; }
          });
          if (!typeId) return toast('Create a workout type first');
          Object.assign(ev, { kind: 'workout', typeId, title: '' });
        }
        mutate((s2) => s2.events.push(ev), { undo: true });
        close();
      };
    },
  });
}

function wireNewCat(el) {
  const b = el.querySelector('#newcat');
  if (!b) return;
  b.onclick = () => {
    const name = prompt('Name of the course or project');
    if (!name) return;
    let c;
    mutate((s) => { c = addCategory(name.trim(), 'course'); });
    const chips = el.querySelector('.chips');
    chips.outerHTML = catChips(c.id);
    wireNewCat(el);
  };
}

export function editEventSheet(id) {
  const s = get();
  const e = s.events.find((x) => x.id === id);
  if (!e) return;
  const isWorkout = e.kind === 'workout';
  const isDl = e.kind === 'deadline';
  const showImp = e.kind === 'task' || e.kind === 'other';
  openSheet({
    title: isWorkout ? 'Workout' : isDl ? 'Deadline' : 'Edit block',
    body: `
      ${isWorkout ? `<label class="field"><span>Type</span><select name="typeId">${s.workoutTypes.map((t) => `<option value="${t.id}" ${t.id === e.typeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>`
      : `<label class="field"><span>Title</span><input name="title" value="${esc(e.title)}"></label>`}
      ${!isWorkout && e.kind !== 'task' ? `<div class="field"><span>Course / project</span>${catChips(e.catId)}</div>` : ''}
      ${!isWorkout && !isDl ? segmented('kind', [['study', 'Study'], ['lecture', 'Lecture'], ['task', 'Task'], ['other', 'Other']], e.kind) : ''}
      ${showImp ? `<div class="field"><span>Importance</span>${importancePicker(e.importance)}</div>` : ''}
      <div class="row3">
        <label class="field"><span>Day</span><input type="date" name="date" value="${dayKey(e.start)}"></label>
        <label class="field"><span>${isDl ? 'Due at' : 'Start'}</span><input type="time" name="start" step="300" value="${fmtTime(e.start)}"></label>
        ${isDl ? '' : `<label class="field"><span>End</span><input type="time" name="end" step="900" value="${fmtTime(e.end)}"></label>`}
      </div>
      ${isDl ? `<label class="check-line"><input type="checkbox" name="done" ${e.done ? 'checked' : ''}> Handed in</label>` : ''}
      ${e.kind === 'lecture' ? `<label class="field"><span>Location</span><input name="location" value="${esc(e.location || '')}"></label>` : ''}
      <label class="field"><span>Notes / link</span><textarea name="notes" rows="2">${esc(e.notes || '')}</textarea></label>
      ${linkify(e.notes)}
      ${e.kind === 'study' && e.end < Date.now() ? `<a class="btn ghost wide" href="#/study/${e.catId}/${e.id}">Reality check this session</a>` : ''}
      <div class="row2">
        <button class="btn danger" id="del">${icon('trash', 16)} Delete</button>
        <button class="btn primary" id="save">Save</button>
      </div>`,
    onMount(el, close) {
      wireNewCat(el);
      el.querySelector('#del').onclick = () => {
        mutate((s2) => { if (e.icalKey) { s2.icalDeleted = s2.icalDeleted || {}; s2.icalDeleted[e.icalKey] = true; } s2.events = s2.events.filter((x) => x.id !== id); }, { undo: true });
        close(); toast('Deleted', { label: 'Undo', run: undo });
      };
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        const d = fromKey(f.date).getTime();
        let start = d + parseHM(f.start) * MIN, end = isDl ? start + MIN : d + parseHM(f.end) * MIN;
        if (end <= start) end = start + HOUR;
        mutate((s2) => {
          const x = s2.events.find((y) => y.id === id);
          Object.assign(x, { start, end, notes: f.notes });
          if (isDl) { x.title = f.title.trim() || x.title; x.catId = f.catId || ''; x.done = !!f.done; return; }
          if (isWorkout) x.typeId = f.typeId;
          else {
            x.title = f.title.trim() || x.title;
            if (f.kind) x.kind = f.kind;
            if (f.catId !== undefined) x.catId = f.catId || x.catId;
            if (f.location !== undefined) x.location = f.location;
            x.importance = (x.kind === 'task' || x.kind === 'other') ? (f.importance ?? x.importance ?? '') : '';
          }
        }, { undo: true });
        close();
      };
    },
  });
}

export function linkify(text) {
  const urls = String(text || '').match(/https?:\/\/\S+/g) || [];
  return urls.map((u) => `<a class="btn ghost wide" href="${esc(u)}" target="_blank" rel="noopener">${icon('link', 16)} Open link</a>`).join('');
}

export function selectNone() { selected = null; }
export { PALETTE };
