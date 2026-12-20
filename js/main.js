import { subscribe, get } from './store.js';
import { icon } from './util.js';
import { renderToday } from './views/today.js';
import { renderPlan, updatePlan } from './views/plan.js';
import { renderWishes } from './views/wishes.js';
import { renderStudy } from './views/study.js';
import { renderBody } from './views/body.js';
import { renderFood } from './views/food.js';
import { renderSport } from './views/sport.js';
import { renderSettings } from './views/settings.js';
import { applyInbox, scheduleSync, syncReminders } from './push.js';
import { sheetOpen } from './ui.js';

const TABS = [
  ['today', 'Today'], ['plan', 'Plan'], ['wishes', 'Wishes'], ['study', 'Study'], ['body', 'Body'], ['food', 'Food'],
];

const view = document.getElementById('view');
const nav = document.getElementById('nav');
nav.innerHTML = TABS.map(([id, label]) => `<a href="#/${id}" data-tab="${id}">${icon(id, 22)}<span>${label}</span></a>`).join('');

let current = '';

function route() {
  const parts = (location.hash || '#/today').slice(2).split('/');
  const [name, a, b] = parts;
  return { name: name || 'today', a, b };
}

function render(keepScroll = false) {
  const r = route();
  const key = location.hash;
  const sy = keepScroll ? view.scrollTop : 0;
  const bs = keepScroll && view.querySelector('#bs') ? view.querySelector('#bs').scrollTop : null;
  view.className = 'view v-' + r.name;
  switch (r.name) {
    case 'plan': renderPlan(view, { day: r.a }); break;
    case 'wishes': renderWishes(view, { sub: r.a }); break;
    case 'study': renderStudy(view, { cat: r.a, ev: keepScroll ? null : r.b }); break;
    case 'body': renderBody(view); break;
    case 'food': renderFood(view); break;
    case 'sport': renderSport(view); break;
    case 'settings': renderSettings(view); break;
    default: renderToday(view);
  }
  view.scrollTop = sy;
  if (bs !== null && view.querySelector('#bs')) view.querySelector('#bs').scrollTop = bs;
  const tab = r.name === 'sport' || r.name === 'settings' ? 'today' : r.name;
  nav.querySelectorAll('a').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
  current = key;
}

window.addEventListener('hashchange', () => render(false));
subscribe((what) => {
  if (what === 'saved') { scheduleSync(); return; }
  const r = route();
  if (r.name === 'plan') return updatePlan();
  if (r.name === 'settings') return; // keep typed values
  render(true);
});

// Re-draw when coming back to the app (new day, ticks from notifications).
let lastDay = new Date().toDateString();
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  await applyInbox();
  if (new Date().toDateString() !== lastDay && !sheetOpen()) { lastDay = new Date().toDateString(); render(true); }
  syncReminders();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'inbox') applyInbox(); });
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

render();
applyInbox();
syncReminders();
window.__deima = { get };
