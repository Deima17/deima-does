// Study: courses with hours, gap warnings, reality check, lecture import.
import { get, mutate, category, isPast } from '../store.js';
import { studyStats, pastStudySessions, plannedMin, doneMin, studyGaps } from '../logic.js';
import { esc, icon, uid, fmtHM, fmtDate, fmtTime, parseHM, startOfDay, MIN, PALETTE, daysBetween, dayKey, fromKey } from '../util.js';
import { openSheet, formData, segmented, toast } from '../ui.js';
import { parseICS } from '../ical.js';

const KINDS = [['course', 'Course'], ['project', 'Uni project'], ['work', 'Extra work'], ['other', 'Other']];

export function renderStudy(root, params = {}) {
  if (params.cat) return renderCourse(root, params.cat, params.ev);
  const s = get();
  const gaps = studyGaps();
  root.innerHTML = `
  <header class="top"><h1>Study</h1><button class="icon-btn add big" id="add" aria-label="New course or project">${icon('plus', 24)}</button></header>
  ${gaps.map((g) => `<div class="banner warn"><span class="dot" style="background:${g.cat.color}"></span><p><b>${esc(g.cat.name)}</b>: ${g.days}-day gap.</p><button class="icon-btn" data-dismiss="${esc(g.key)}" aria-label="Dismiss forever">${icon('x', 18)}</button></div>`).join('')}
  <ul class="list courses">
    ${s.categories.length ? [...s.categories].sort((a, b) => isPast(a) - isPast(b) || String(a.from || '').localeCompare(String(b.from || ''))).map((c) => {
      const st = studyStats(c.id);
      const since = st.last ? daysBetween(st.last, new Date()) : null;
      return `<li class="course ${isPast(c) ? 'past' : ''}" style="--c:${c.color}">
        <a class="grow" href="#/study/${c.id}">
          <span class="row"><span class="dot"></span><b>${esc(c.name)}</b>${c.resit ? '<span class="tag">resit</span>' : ''}<span class="tag dim">${esc((KINDS.find((k) => k[0] === c.kind) || [, ''])[1])}</span></span>
          ${c.from || c.to ? `<small>${c.from ? esc(fmtDate(fromKey(c.from))) : '…'} – ${c.to ? esc(fmtDate(fromKey(c.to))) : '…'}${isPast(c) ? ' · ended' : ''}</small>` : ''}
          <span class="stat-row small">
            <span><b>${fmtHM(st.done)}</b><small>done</small></span>
            <span><b>${fmtHM(st.future)}</b><small>planned ahead</small></span>
            <span><b>${since === null ? '–' : since === 0 ? 'today' : since + 'd'}</b><small>since last</small></span>
          </span>
        </a>
        <button class="icon-btn" data-edit="${c.id}" aria-label="Edit">${icon('edit', 18)}</button>
      </li>`;
    }).join('') : '<li class="empty">Add your 3 courses (and any resit) first. Each gets one colour, used everywhere.</li>'}
  </ul>
  <h2 class="section-title">Lectures from your calendar</h2>
  <section class="card">
    <p class="muted small">Every 6 weeks: import the timetable. Either paste your Google Calendar secret iCal link (needs the notification server) or upload the .ics file from the uni site.</p>
    <div class="row2">
      <button class="btn ghost" id="ical-url">${icon('link', 16)} From link</button>
      <label class="btn ghost">${icon('plus', 16)} Upload .ics<input type="file" accept=".ics,text/calendar" id="ical-file" hidden></label>
    </div>
  </section>`;

  root.onclick = (e) => {
    if (e.target.closest('#add')) return catSheet();
    const ed = e.target.closest('[data-edit]'); if (ed) return catSheet(ed.dataset.edit);
    const d = e.target.closest('[data-dismiss]'); if (d) return mutate((st) => { st.dismissed[d.dataset.dismiss] = true; });
    if (e.target.closest('#ical-url')) return icalUrlSheet();
  };
  root.querySelector('#ical-file').onchange = async (e) => {
    const f = e.target.files[0];
    if (f) importICS(await f.text());
  };
}

function catSheet(id) {
  const c = id ? category(id) : { name: '', kind: 'course', color: PALETTE[get().categories.length % PALETTE.length] };
  openSheet({
    title: id ? 'Edit' : 'New course or project',
    body: `
      <label class="field"><span>Name</span><input name="name" value="${esc(c.name)}" ${id ? '' : 'autofocus'} placeholder="e.g. Statistics II"></label>
      ${segmented('kind', KINDS, c.kind)}
      <div class="row2">
        <label class="field"><span>Period starts</span><input type="date" name="from" value="${esc(c.from || '')}"></label>
        <label class="field"><span>Period ends</span><input type="date" name="to" value="${esc(c.to || '')}"></label>
      </div>
      <p class="muted small">Optional. After the end date the course stops showing gap warnings and leaves the add list. Its hours stay.</p>
      <label class="check-line"><input type="checkbox" name="resit" ${c.resit ? 'checked' : ''}> Resit (no lectures, practice only)</label>
      <div class="field"><span>Colour</span><div class="swatches">${PALETTE.map((p) => `<label class="sw" style="--c:${p}"><input type="radio" name="color" value="${p}" ${p === c.color ? 'checked' : ''}><span></span></label>`).join('')}
      <label class="sw custom"><input type="color" name="custom" value="${c.color}"></label></div></div>
      <div class="row2">${id ? `<button class="btn danger" id="del">${icon('trash', 16)} Delete</button>` : '<span></span>'}<button class="btn primary" id="save">Save</button></div>`,
    onMount(el, close) {
      el.querySelector('[name=custom]').oninput = () => el.querySelectorAll('[name=color]').forEach((r) => (r.checked = false));
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        if (!f.name.trim()) return;
        const color = f.color || f.custom;
        mutate((s) => {
          if (id) Object.assign(s.categories.find((x) => x.id === id), { name: f.name.trim(), kind: f.kind, resit: f.resit, color, from: f.from, to: f.to });
          else s.categories.push({ id: uid(), name: f.name.trim(), kind: f.kind, resit: f.resit, color, from: f.from, to: f.to });
        });
        close();
      };
      const del = el.querySelector('#del');
      if (del) del.onclick = () => {
        const n = get().events.filter((e) => e.catId === id).length;
        if (!confirm(n ? `Delete it and its ${n} blocks in the plan?` : 'Delete it?')) return;
        mutate((s) => { s.categories = s.categories.filter((x) => x.id !== id); s.events = s.events.filter((e) => e.catId !== id); }, { undo: true });
        close();
      };
    },
  });
}

// ---------- One course: reality check ----------
function renderCourse(root, catId, evId) {
  const c = category(catId);
  if (!c) { location.hash = '#/study'; return; }
  const st = studyStats(catId);
  const sessions = pastStudySessions(catId);
  root.innerHTML = `
  <header class="top"><div><a class="back" href="#/study">${icon('back', 18)} Study</a><h1 style="color:${c.color}">${esc(c.name)}</h1></div></header>
  <section class="card"><div class="stat-row">
    <div><b class="big">${fmtHM(st.done)}</b><small>really done</small></div>
    <div><b class="big">${fmtHM(st.planned)}</b><small>was planned</small></div>
    <div><b class="big">${fmtHM(st.future)}</b><small>ahead</small></div>
  </div></section>
  <h2 class="section-title">Reality check</h2>
  <p class="muted small">Every past block counts as done. Tap one that went differently.</p>
  <ul class="list">
    ${sessions.length ? sessions.map((e) => `
      <li class="todo-row tap" data-ev="${e.id}">
        <span class="time">${esc(fmtDate(e.start))}<br><small>${fmtTime(e.start)}–${fmtTime(e.end)}</small></span>
        <span class="grow"><b>${fmtHM(doneMin(e))} of ${fmtHM(plannedMin(e))}</b>${e.reality && e.reality.note ? `<small>${esc(e.reality.note)}</small>` : ''}</span>
        ${e.reality ? '<span class="tag">changed</span>' : ''}
      </li>`).join('') : '<li class="empty">No past study blocks yet.</li>'}
  </ul>`;
  root.onclick = (e) => { const r = e.target.closest('[data-ev]'); if (r) realitySheet(r.dataset.ev); };
  if (evId) setTimeout(() => realitySheet(evId), 50);
}

const REAL = [['plan', 'As planned'], ['none', "Didn't do it"], ['stop', 'Stopped at'], ['late', 'Started at'], ['gap', 'Break from–to']];

function realitySheet(id) {
  const e = get().events.find((x) => x.id === id);
  if (!e) return;
  const r = e.reality || { mode: 'plan' };
  openSheet({
    title: `${fmtDate(e.start)} · ${fmtTime(e.start)}–${fmtTime(e.end)}`,
    body: `
      ${segmented('mode', REAL, r.mode)}
      <div class="row2">
        <label class="field" data-show="stop late gap"><span id="t1l">Time</span><input type="time" name="t1" step="300" value="${esc(r.t1 || fmtTime(e.start + (e.end - e.start) / 2))}"></label>
        <label class="field" data-show="gap"><span>Until</span><input type="time" name="t2" step="300" value="${esc(r.t2 || fmtTime(e.end))}"></label>
      </div>
      <label class="field"><span>What happened (optional)</span><input name="note" value="${esc(r.note || '')}" placeholder="e.g. from 2pm I took a nap"></label>
      <p class="result" id="res"></p>
      <button class="btn primary wide" id="save">Save</button>`,
    onMount(el, close) {
      const calc = () => {
        const f = formData(el);
        const d0 = startOfDay(e.start).getTime();
        const t1 = d0 + parseHM(f.t1) * MIN, t2 = d0 + parseHM(f.t2) * MIN;
        const clamp = (t) => Math.min(e.end, Math.max(e.start, t));
        let m = plannedMin(e);
        if (f.mode === 'none') m = 0;
        if (f.mode === 'stop') m = (clamp(t1) - e.start) / MIN;
        if (f.mode === 'late') m = (e.end - clamp(t1)) / MIN;
        if (f.mode === 'gap') m = plannedMin(e) - Math.max(0, clamp(t2) - clamp(t1)) / MIN;
        el.querySelectorAll('[data-show]').forEach((x) => (x.hidden = !x.dataset.show.split(' ').includes(f.mode)));
        el.querySelector('#t1l').textContent = f.mode === 'gap' ? 'From' : f.mode === 'late' ? 'Started at' : 'Stopped at';
        el.querySelector('#res').textContent = `Counts as ${fmtHM(m)} of ${fmtHM(plannedMin(e))}`;
        return { m, f };
      };
      el.oninput = calc; el.onchange = calc; calc();
      el.querySelector('#save').onclick = () => {
        const { m, f } = calc();
        mutate((s) => {
          const x = s.events.find((y) => y.id === id);
          x.reality = f.mode === 'plan' && !f.note ? null : { mode: f.mode, t1: f.t1, t2: f.t2, note: f.note, doneMin: Math.round(m) };
        });
        close();
      };
    },
  });
}

// ---------- Lecture import ----------
function icalUrlSheet() {
  const s = get();
  openSheet({
    title: 'Import from calendar link',
    body: `
      <p class="muted small">Google Calendar on a computer → Settings → your uni calendar → "Secret address in iCal format". Paste it once; then one tap re-imports.</p>
      <label class="field"><span>Secret iCal link</span><input name="url" value="${esc(s.settings.icalUrl)}" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"></label>
      <button class="btn primary wide" id="go">Import</button>`,
    onMount(el, close) {
      el.querySelector('#go').onclick = async () => {
        const url = el.querySelector('[name=url]').value.trim();
        if (!url) return;
        mutate((st) => { st.settings.icalUrl = url; });
        if (!s.settings.workerUrl) return toast('Set up the notification server first (Settings)');
        try {
          const r = await fetch(`${s.settings.workerUrl.replace(/\/$/, '')}/ical?url=${encodeURIComponent(url)}`, { headers: { authorization: 'Bearer ' + s.settings.token } });
          if (!r.ok) throw new Error(await r.text());
          close();
          importICS(await r.text());
        } catch (err) { toast('Import failed: ' + err.message); }
      };
    },
  });
}

export function importICS(text) {
  const all = parseICS(text);
  const from = startOfDay(new Date()).getTime() - 7 * 86400000;
  const evs = all.filter((e) => e.end >= from);
  if (!evs.length) return toast('No upcoming lectures in that file');
  const s = get();
  const names = [...new Set(evs.map((e) => e.summary))].sort();
  const cats = s.categories;
  openSheet({
    title: `${evs.length} lectures found`,
    tall: true,
    body: `
      <p class="muted small">Match each calendar name to a course once. Next time it is remembered.</p>
      ${names.map((n, i) => {
        const mapped = s.lectureMap[n];
        return `<label class="field"><span>${esc(n)} <small class="muted">(${evs.filter((e) => e.summary === n).length})</small></span>
          <select data-name="${i}">
            <option value="__new" ${!mapped ? 'selected' : ''}>New course: "${esc(n.slice(0, 30))}"</option>
            ${cats.map((c) => `<option value="${c.id}" ${mapped === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            <option value="__skip" ${mapped === '__skip' ? 'selected' : ''}>Skip these</option>
          </select></label>`;
      }).join('')}
      <button class="btn primary wide" id="go">Add to plan</button>`,
    onMount(el, close) {
      el.querySelector('#go').onclick = () => {
        let added = 0;
        mutate((st) => {
          st.icalDeleted = st.icalDeleted || {};
          const map = {};
          el.querySelectorAll('select[data-name]').forEach((sel) => {
            const n = names[+sel.dataset.name];
            let v = sel.value;
            if (v === '__new') {
              const c = { id: uid(), name: n.slice(0, 40), kind: 'course', color: PALETTE[st.categories.length % PALETTE.length] };
              st.categories.push(c); v = c.id;
            }
            map[n] = v; st.lectureMap[n] = v;
          });
          const have = new Set(st.events.filter((e) => e.icalKey).map((e) => e.icalKey));
          for (const e of evs) {
            const catId = map[e.summary];
            if (catId === '__skip' || have.has(e.key) || st.icalDeleted[e.key]) continue;
            st.events.push({ id: uid(), kind: 'lecture', title: e.summary, catId, start: e.start, end: e.end, location: e.location, icalKey: e.key, source: 'ical', notes: '' });
            added++;
          }
        }, { undo: true });
        close();
        toast(`${added} lectures added`);
      };
    },
  });
}
