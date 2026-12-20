// Bottom sheets and toasts.
import { esc, icon } from './util.js';

let current = null;

export function openSheet({ title, body, onMount, tall = false }) {
  closeSheet();
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <section class="sheet ${tall ? 'tall' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grip"></div>
      <header class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="sheet-body">${body}</div>
    </section>`;
  document.body.appendChild(wrap);
  const close = () => closeSheet();
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  current = wrap;
  history.pushState({ sheet: true }, '');
  requestAnimationFrame(() => wrap.classList.add('open'));
  onMount && onMount(wrap.querySelector('.sheet-body'), close);
  const first = wrap.querySelector('input[autofocus]');
  if (first) setTimeout(() => first.focus(), 50);
  return close;
}

export function closeSheet(fromPop = false) {
  if (!current) return;
  const el = current;
  current = null;
  el.classList.remove('open');
  setTimeout(() => el.remove(), 200);
  if (!fromPop && history.state && history.state.sheet) history.back();
}
window.addEventListener('popstate', () => closeSheet(true));
export const sheetOpen = () => !!current;

export function toast(msg, action) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  document.body.appendChild(t);
  if (action) t.querySelector('button').onclick = () => { action.run(); t.remove(); };
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, action ? 5000 : 2500);
}

// Read all named inputs of a form into an object.
export function formData(root) {
  const o = {};
  root.querySelectorAll('[name]').forEach((el) => {
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else o[el.name] = el.value;
  });
  return o;
}

export function segmented(name, options, value) {
  return `<div class="seg" role="radiogroup">${options.map(([v, l]) => `
    <label class="seg-opt"><input type="radio" name="${name}" value="${esc(v)}" ${v === value ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
}

export function importancePicker(value) {
  const opts = [['', 'None'], ['beige', ''], ['brown', ''], ['red', '']];
  return `<div class="seg imp">${opts.map(([v, l]) => `
    <label class="seg-opt imp-${v || 'none'}" aria-label="${v || 'no importance'}"><input type="radio" name="importance" value="${v}" ${(value || '') === v ? 'checked' : ''}><span>${l || '&nbsp;'}</span></label>`).join('')}</div>`;
}
