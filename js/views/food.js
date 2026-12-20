// Food: one permanent grocery list (ticked items move to "have"), and recipes.
import { get, mutate } from '../store.js';
import { esc, icon, uid } from '../util.js';
import { openSheet, formData, segmented, toast } from '../ui.js';

let tab = sessionStorage.getItem('foodTab') || 'grocery';
const CATS = [['meal', 'Meal'], ['snack', 'Snack'], ['dessert', 'Dessert']];

export function renderFood(root) {
  root.innerHTML = `
  <header class="top"><h1>Food</h1></header>
  ${segmented('tab', [['grocery', 'Grocery list'], ['recipes', 'Recipes']], tab)}
  <div id="pane"></div>`;
  root.querySelectorAll('input[name=tab]').forEach((r) => (r.onchange = () => { tab = r.value; sessionStorage.setItem('foodTab', tab); draw(root); }));
  draw(root);
}

function draw(root) {
  const pane = root.querySelector('#pane');
  if (tab === 'grocery') grocery(pane); else recipes(pane);
}

function grocery(pane) {
  const s = get();
  const need = s.grocery.reduce((a, sec) => a + sec.items.filter((i) => !i.checked).length, 0);
  pane.innerHTML = `
    <div class="add-bar"><p class="muted">${need} to buy</p><button class="btn primary small" id="add-item">${icon('plus', 16)} Add item</button></div>
    ${s.grocery.map((sec, si) => {
      const open = sec.items.filter((i) => !i.checked);
      const have = sec.items.filter((i) => i.checked);
      return `<section class="g-sec">
        <h3>${esc(sec.name)} ${open.length ? `<b class="count">${open.length}</b>` : ''}<button class="icon-btn" data-add="${si}" aria-label="Add to ${esc(sec.name)}">${icon('plus', 18)}</button></h3>
        <ul class="list">${open.map((i) => row(si, i)).join('')}</ul>
        ${have.length ? `<details class="have"><summary>Have (${have.length}) · tap to need again</summary><ul class="list">${have.map((i) => row(si, i)).join('')}</ul></details>` : ''}
      </section>`;
    }).join('')}`;
  pane.onclick = (e) => {
    const t = e.target.closest('[data-item]');
    if (t && !e.target.closest('[data-del]')) {
      const [si, id] = t.dataset.item.split(':');
      return mutate((st) => { const it = st.grocery[+si].items.find((x) => x.id === id); it.checked = !it.checked; });
    }
    const d = e.target.closest('[data-del]');
    if (d) { const [si, id] = d.dataset.del.split(':'); return mutate((st) => { st.grocery[+si].items = st.grocery[+si].items.filter((x) => x.id !== id); }); }
    const a = e.target.closest('[data-add]'); if (a) return itemSheet(+a.dataset.add);
    if (e.target.closest('#add-item')) return itemSheet(0);
  };
}

function row(si, i) {
  return `<li class="g-item ${i.checked ? 'is-done' : ''}" data-item="${si}:${i.id}">
    <span class="check ${i.checked ? 'on' : ''}">${icon('check', 14)}</span><span class="grow">${esc(i.name)}</span>
    ${i.checked ? `<button class="icon-btn" data-del="${si}:${i.id}" aria-label="Remove for good">${icon('trash', 16)}</button>` : ''}
  </li>`;
}

function itemSheet(si) {
  const s = get();
  openSheet({
    title: 'Add to grocery list',
    body: `
      <label class="field"><span>Item</span><input name="name" autofocus placeholder="e.g. Oat milk"></label>
      <label class="field"><span>Section</span><select name="sec">${s.grocery.map((g, i) => `<option value="${i}" ${i === si ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <button class="btn primary wide" id="save">Add</button>
      <p class="muted small">Press Enter to add several in a row.</p>`,
    onMount(el, close) {
      const add = (keep) => {
        const f = formData(el);
        const n = f.name.trim();
        if (!n) return;
        mutate((st) => {
          const sec = st.grocery[+f.sec];
          const ex = sec.items.find((x) => x.name.toLowerCase() === n.toLowerCase());
          if (ex) ex.checked = false; else sec.items.push({ id: uid(), name: n, checked: false });
        });
        if (keep) { el.querySelector('[name=name]').value = ''; toast(`Added ${n}`); } else close();
      };
      el.querySelector('#save').onclick = () => add(false);
      el.querySelector('[name=name]').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(true); } };
    },
  });
}

function stars(n) { return [1, 2, 3, 4, 5].map((i) => `<span class="${i <= n ? 'on' : ''}">★</span>`).join(''); }

function recipes(pane) {
  const s = get();
  pane.innerHTML = `
    <div class="add-bar"><p class="muted">${s.recipes.length} recipes</p><button class="btn primary small" id="add-rec">${icon('plus', 16)} Add recipe</button></div>
    ${CATS.map(([c, label]) => {
      const list = s.recipes.filter((r) => r.cat === c).sort((a, b) => (b.rating || 0) - (a.rating || 0));
      return `<h2 class="section-title">${label}</h2><ul class="list">${list.length ? list.map((r) => `
        <li class="todo-row tap" data-rec="${r.id}"><span class="grow"><b>${esc(r.name)}</b><small>${r.ingredients.length} ingredients</small></span><span class="stars">${stars(r.rating || 0)}</span></li>`).join('') : '<li class="empty">None yet.</li>'}</ul>`;
    }).join('')}`;
  pane.onclick = (e) => {
    if (e.target.closest('#add-rec')) return recipeSheet();
    const r = e.target.closest('[data-rec]'); if (r) recipeSheet(r.dataset.rec);
  };
}

function recipeSheet(id) {
  const r = id ? get().recipes.find((x) => x.id === id) : { name: '', cat: 'meal', ingredients: [], notes: '', rating: 0 };
  const ings = JSON.parse(JSON.stringify(r.ingredients));
  if (!ings.length) ings.push({ name: '', amount: '', unit: 'g' });
  openSheet({
    title: id ? r.name : 'New recipe',
    tall: true,
    body: `
      <label class="field"><span>Name</span><input name="name" value="${esc(r.name)}" placeholder="e.g. Banana pancakes"></label>
      ${segmented('cat', CATS, r.cat)}
      <div class="field"><span>Ingredients</span><ul class="ings" id="ings"></ul>
        <button class="btn ghost small" id="add-ing">${icon('plus', 16)} Ingredient</button></div>
      <label class="field"><span>Notes</span><textarea name="notes" rows="4">${esc(r.notes)}</textarea></label>
      <div class="field"><span>Rating</span><div class="rate">${[1, 2, 3, 4, 5].map((i) => `<label><input type="radio" name="rating" value="${i}" ${r.rating === i ? 'checked' : ''}><span>★</span></label>`).join('')}</div></div>
      <div class="row2">${id ? `<button class="btn danger" id="del">${icon('trash', 16)} Delete</button>` : '<span></span>'}<button class="btn primary" id="save">Save</button></div>`,
    onMount(el, close) {
      const list = el.querySelector('#ings');
      const draw = () => {
        list.innerHTML = ings.map((g, i) => `<li>
          <input data-i="${i}" data-k="name" value="${esc(g.name)}" placeholder="Ingredient">
          <input data-i="${i}" data-k="amount" value="${esc(g.amount)}" inputmode="decimal" placeholder="0">
          <select data-i="${i}" data-k="unit">${['g', 'ml', 'pcs', 'tbsp', 'tsp'].map((u) => `<option ${u === g.unit ? 'selected' : ''}>${u}</option>`).join('')}</select>
          <button class="icon-btn" data-x="${i}" aria-label="Remove">${icon('x', 16)}</button></li>`).join('');
      };
      draw();
      list.oninput = (e) => { const t = e.target; if (t.dataset.i) ings[+t.dataset.i][t.dataset.k] = t.value; };
      list.onchange = list.oninput;
      list.onclick = (e) => { const x = e.target.closest('[data-x]'); if (x) { ings.splice(+x.dataset.x, 1); draw(); } };
      el.querySelector('#add-ing').onclick = () => { ings.push({ name: '', amount: '', unit: 'g' }); draw(); list.querySelector('li:last-child input').focus(); };
      el.querySelector('#save').onclick = () => {
        const f = formData(el);
        if (!f.name.trim()) return toast('Name it');
        const data = { name: f.name.trim(), cat: f.cat, notes: f.notes, rating: +f.rating || 0, ingredients: ings.filter((g) => g.name.trim()) };
        mutate((st) => { if (id) Object.assign(st.recipes.find((x) => x.id === id), data); else st.recipes.push({ id: uid(), ...data }); });
        close();
      };
      const del = el.querySelector('#del');
      if (del) del.onclick = () => { if (confirm('Delete this recipe?')) { mutate((st) => { st.recipes = st.recipes.filter((x) => x.id !== id); }); close(); } };
    },
  });
}
