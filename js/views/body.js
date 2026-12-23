// Body: pill, period, tags, emotions on a scrollable month calendar.
import { get, mutate, EMOTIONS, BODY_TAGS } from '../store.js';
import { pillPhase, packStartOf } from '../logic.js';
import { esc, icon, dayKey, fromKey, startOfMonth, startOfWeek, addMonths, addDays, monthName, fmtDateLong, mix, daysBetween, fmtDate } from '../util.js';
import { openSheet, formData, toast } from '../ui.js';

const PASTEL = '#E6D6F8';
const DEEP = '#AB47BC'; // Pixel (Noto) purple circle

export function emotionAvg(k) {
  const e = get().emotions[k];
  if (!e || !e.entries || !e.entries.length) return null;
  // Emotions not logged that day count as 0.
  return e.entries.reduce((a, x) => a + x.level, 0) / EMOTIONS.length;
}
// One shade step per 0.25 of the 0–5 average.
export function purpleFor(avg) {
  const steps = Math.min(20, Math.floor(avg / 0.25));
  return mix(PASTEL, DEEP, steps / 20);
}

let range;

export function renderBody(root) {
  const s = get();
  const today = new Date();
  const k = dayKey(today);
  const ph = pillPhase(today);
  const ps = packStartOf(today);
  const packDay = ps ? daysBetween(fromKey(ps), today) + 1 : null;
  root.innerHTML = `
  <header class="top"><h1>Body</h1><button class="icon-btn" id="pill-set" aria-label="Pill settings">${icon('settings')}</button></header>
  <section class="card pill-card">
    <div class="grow">
      <p class="eyebrow">${ph === 'active' ? `Pill day ${packDay} of ${s.pill.active}` : ph === 'break' ? `Break day ${packDay - s.pill.active} of ${s.pill.brk}` : 'Set your pack start'}</p>
      <h3>${ph === 'active' ? (s.pillLog[k] ? 'Taken today' : `Take at ${esc(s.settings.pillTime)}`) : ph === 'break' ? 'Pill break' : '–'}</h3>
    </div>
    ${ph === 'active' ? `<button class="btn ${s.pillLog[k] ? 'ghost' : 'primary'}" id="pill-today">${s.pillLog[k] ? 'Undo' : 'Taken'}</button>` : ''}
  </section>
  <div class="body-legend" aria-hidden="true"></div>
  <div class="body-scroll" id="bs"></div>`;
  const sc = root.querySelector('#bs');
  const t0 = startOfMonth(today);
  range = { first: addMonths(t0, -3), last: addMonths(t0, 3) };
  for (let d = range.first; d <= range.last; d = addMonths(d, 1)) sc.appendChild(month(d));
  sc.scrollTop = sc.querySelector(`[data-start="${t0.getTime()}"]`).offsetTop - 8;
  sc.addEventListener('scroll', () => {
    if (sc.scrollTop < 400) {
      const h0 = sc.scrollHeight;
      range.first = addMonths(range.first, -1); sc.prepend(month(range.first));
      sc.scrollTop += sc.scrollHeight - h0;
    }
    if (sc.scrollTop + sc.clientHeight > sc.scrollHeight - 400) { range.last = addMonths(range.last, 1); sc.appendChild(month(range.last)); }
  }, { passive: true });

  root.onclick = (e) => {
    if (e.target.closest('#pill-set')) return pillSettings();
    if (e.target.closest('#pill-today')) return mutate((st) => { if (st.pillLog[k]) delete st.pillLog[k]; else st.pillLog[k] = true; });
    const d = e.target.closest('[data-day]'); if (d) daySheet(d.dataset.day);
  };
}

function month(start) {
  const s = get();
  const el = document.createElement('section');
  el.className = 'bm'; el.dataset.start = start.getTime();
  const gs = startOfWeek(start);
  const todayK = dayKey(new Date());
  let html = `<h3 class="mo-title">${monthName(start)} ${start.getFullYear()}</h3><div class="bm-grid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span class="mo-wd">${x}</span>`).join('')}`;
  for (let i = 0; i < 42; i++) {
    const d = addDays(gs, i);
    if (i >= 35 && d.getMonth() !== start.getMonth()) break;
    if (d.getMonth() !== start.getMonth()) { html += '<span class="bd out"></span>'; continue; }
    const k = dayKey(d);
    const ph = pillPhase(d);
    const avg = emotionAvg(k);
    const tags = s.tags[k] || [];
    const fill = avg !== null ? purpleFor(avg) : null;
    const cls = ['bd', k === todayK ? 'today' : '', s.pillLog[k] ? 'taken' : '', ph === 'break' ? 'brk' : '', fill ? 'filled' : ''].join(' ');
    const dark = avg !== null && avg < 2.5;
    html += `<button class="${cls}" data-day="${k}" style="${fill ? `--fill:${fill};color:${dark ? '#1a1320' : '#fff'}` : ''}" aria-label="${esc(fmtDateLong(d))}">
      <b>${d.getDate()}</b>
      <span class="marks">
        ${tags.includes('protected') || tags.includes('unprotected') ? '<i class="heart full">♥</i>' : ''}
        ${tags.includes('masturbation') ? '<i class="heart hollow">♡</i>' : ''}
        ${s.period[k] ? '<i class="drop"></i>' : ''}
        ${tags.includes('spotting') ? '<i class="spot"></i>' : ''}
      </span>
    </button>`;
  }
  el.innerHTML = html + '</div>';
  return el;
}

function daySheet(k) {
  const s = get();
  const d = fromKey(k);
  const ph = pillPhase(d);
  const tags = s.tags[k] || [];
  const em = s.emotions[k] || { entries: [], note: '' };
  const lvl = (name) => (em.entries.find((x) => x.type === name) || { level: 0 }).level;
  openSheet({
    title: fmtDateLong(d),
    tall: true,
    body: `
      ${k <= dayKey(new Date()) || ph === 'active' ? `<label class="check-line big"><input type="checkbox" name="pill" ${s.pillLog[k] ? 'checked' : ''}> Pill taken</label>` : ''}
      ${ph === 'break' ? '<p class="muted">Planned pill break day</p>' : ''}
      <label class="check-line big"><input type="checkbox" name="period" ${s.period[k] ? 'checked' : ''}> Real period day</label>
      <div class="field"><span>Tags</span><div class="chips">${BODY_TAGS.map((t) => `<label class="chip"><input type="checkbox" name="tag_${t.id}" ${tags.includes(t.id) ? 'checked' : ''}><span>${esc(t.label)}</span></label>`).join('')}</div></div>
      <div class="field"><span>Emotions (0 = none)</span>
        ${EMOTIONS.map((e) => `<div class="emo-row"><span>${e}</span><div class="seg lv">${[0, 1, 2, 3, 4, 5].map((n) => `<label class="seg-opt"><input type="radio" name="emo_${e}" value="${n}" ${lvl(e) === n ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></div>`).join('')}
      </div>
      <label class="field"><span>Note</span><textarea name="note" rows="2">${esc(em.note || '')}</textarea></label>
      <button class="btn primary wide" id="save">Save</button>`,
    onMount(el, close) {
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        mutate((st) => {
          if (f.pill) st.pillLog[k] = true; else delete st.pillLog[k];
          if (f.pill) movePackStart(st, k);
          if (f.period) st.period[k] = true; else delete st.period[k];
          const t = BODY_TAGS.filter((x) => f['tag_' + x.id]).map((x) => x.id);
          if (t.length) st.tags[k] = t; else delete st.tags[k];
          const entries = EMOTIONS.map((e) => ({ type: e, level: +f['emo_' + e] || 0 })).filter((x) => x.level > 0);
          if (entries.length || f.note) st.emotions[k] = { entries, note: f.note }; else delete st.emotions[k];
        });
        close();
      };
    },
  });
}

function pillSettings() {
  const s = get();
  const ps = packStartOf(new Date());
  openSheet({
    title: 'Pill',
    body: `
      <label class="field"><span>First day of a pack</span><input type="date" name="packStart" value="${esc(s.pill.packStart)}"></label>
      <div class="row3">
        <label class="field"><span>Pill days</span><input type="number" name="active" min="1" value="${s.pill.active}"></label>
        <label class="field"><span>Break days</span><input type="number" name="brk" min="0" value="${s.pill.brk}"></label>
        <label class="field"><span>Reminder</span><input type="time" name="pillTime" value="${esc(s.settings.pillTime)}"></label>
      </div>
      ${ps ? `<label class="check-line"><input type="checkbox" name="skip" ${s.pill.skipBreaks[ps] ? 'checked' : ''}> Skip the break after this pack (start the next pack right away)</label>` : ''}
      <label class="check-line"><input type="checkbox" name="pillOn" ${s.settings.pillOn ? 'checked' : ''}> Daily reminder notification</label>
      <button class="btn primary wide" id="save">Save</button>
      <button class="btn ghost wide" id="past">Add past periods</button>
      <button class="btn ghost wide" id="pastpill">Add past pill days</button>`,
    onMount(el, close) {
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        mutate((st) => {
          st.pill.packStart = f.packStart || st.pill.packStart;
          st.pill.active = Math.max(1, +f.active || 21); st.pill.brk = Math.max(0, +f.brk || 0);
          st.settings.pillTime = f.pillTime || '09:00'; st.settings.pillOn = f.pillOn;
          if (ps) { if (f.skip) st.pill.skipBreaks[ps] = true; else delete st.pill.skipBreaks[ps]; }
        });
        close(); toast('Saved');
      };
      el.querySelector('#past').onclick = () => { close(); setTimeout(() => pastSheet('period'), 250); };
      el.querySelector('#pastpill').onclick = () => { close(); setTimeout(() => pastSheet('pill'), 250); };
    },
  });
}

// Paste period dates from another app. Adds to what is there; removes nothing.
// One per line: YYYY-MM-DD..YYYY-MM-DD or a single YYYY-MM-DD.
function pastSheet(kind) {
  const pill = kind === 'pill';
  openSheet({
    title: pill ? 'Add past pill days' : 'Add past periods',
    tall: true,
    body: `
      <p class="muted small">Paste dates, one range per line: <b>YYYY-MM-DD..YYYY-MM-DD</b>, or a single day. Days are added as ${pill ? 'pill taken' : 'period days'}; nothing else changes.</p>
      <label class="field"><span>Dates</span><textarea name="dates" rows="12" placeholder="YYYY-MM-DD..YYYY-MM-DD"></textarea></label>
      <p class="result" id="res"></p>
      <button class="btn primary wide" id="go">Add</button>`,
    onMount(el, close) {
      const parse = () => {
        const days = new Set(); let bad = 0;
        for (const line of el.querySelector('[name=dates]').value.split(/\n/)) {
          const t = line.trim(); if (!t) continue;
          const m = /^(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|–|-|to)\s*(\d{4}-\d{2}-\d{2}))?$/.exec(t);
          if (!m) { bad++; continue; }
          const a = fromKey(m[1]), b = fromKey(m[2] || m[1]);
          if (isNaN(a) || isNaN(b) || b < a || daysBetween(a, b) > (pill ? 120 : 20)) { bad++; continue; }
          for (let d = a; d <= b; d = addDays(d, 1)) days.add(dayKey(d));
        }
        el.querySelector('#res').textContent = `${days.size} days found${bad ? `, ${bad} lines not understood` : ''}`;
        return days;
      };
      el.querySelector('[name=dates]').oninput = parse;
      el.querySelector('#go').onclick = () => {
        const days = parse();
        if (!days.size) return;
        mutate((st) => {
          days.forEach((k) => { if (pill) st.pillLog[k] = true; else st.period[k] = true; });
          if (pill) syncPackStart(st);
        });
        close(); toast(`${days.size} ${pill ? 'pill' : 'period'} days added`);
      };
    },
  });
}

// Logging a pill before the current pack start means the pack began earlier:
// move the start back to the first day of that run of taken pills.
export function movePackStart(st, k) {
  if (k >= st.pill.packStart) return;
  let d = fromKey(k);
  while (st.pillLog[dayKey(addDays(d, -1))] && daysBetween(addDays(d, -1), fromKey(st.pill.packStart)) < (st.pill.active || 21)) d = addDays(d, -1);
  // Only when the run reaches the current pack (no gap between them).
  let gap = false;
  for (let x = fromKey(k); dayKey(x) < st.pill.packStart; x = addDays(x, 1)) if (!st.pillLog[dayKey(x)]) { gap = true; break; }
  if (!gap) st.pill.packStart = dayKey(d);
}

// After importing pill days: the current pack starts where the latest run of
// taken days (ending today or yesterday) begins, at most one pack long.
function syncPackStart(st) {
  const today = new Date();
  let end = st.pillLog[dayKey(today)] ? today : st.pillLog[dayKey(addDays(today, -1))] ? addDays(today, -1) : null;
  if (!end) return;
  let d = end;
  const max = st.pill.active || 21;
  while (st.pillLog[dayKey(addDays(d, -1))] && daysBetween(addDays(d, -1), end) < max) d = addDays(d, -1);
  st.pill.packStart = dayKey(d);
}
