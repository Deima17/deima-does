// All app data lives here, saved to the phone (localStorage).
import { uid, dayKey, PALETTE } from './util.js';

const KEY = 'deima-v1';

export const GROCERY_SECTIONS = ['Fruits', 'Vegetables', 'Dairy', 'Meat / fish / tofu', 'Dry foods', 'Canned foods', 'Cooking extras', 'Hygiene', 'Snacks', 'Other'];
export const EMOTIONS = ['Depression', 'Anxiety', 'Libido', 'Fatigue', 'Obsession', 'Motivation'];
export const BODY_TAGS = [
  { id: 'unprotected', label: 'Unprotected sex' },
  { id: 'protected', label: 'Protected sex' },
  { id: 'masturbation', label: 'Masturbation' },
  { id: 'spotting', label: 'Spotting' },
];

function fresh() {
  return {
    v: 1,
    settings: {
      waterOn: true, waterFrom: '06:00', waterTo: '22:00', waterEvery: 120,
      pillOn: true, pillTime: '09:00',
      planReminder: true, // Sunday evening "plan your workouts"
      workerUrl: '', token: '', icalUrl: '',
      dayStart: '07:00', dayEnd: '21:00',
    },
    categories: [], // {id,name,color,kind:'course'|'project'|'work'|'other', resit}
    events: [], // {id,title,start,end,catId,kind:'study'|'lecture'|'task'|'workout'|'other',importance,location,notes,done,source,uid,typeId,reality,wishId,subId}
    wishes: [], // see views/wishes.js
    ongoingLog: {}, // wishId -> {dayKey:true}
    workoutTypes: [], // {id,name}
    pill: { packStart: dayKey(new Date()), active: 21, brk: 7, skipBreaks: {} }, // skipBreaks: packStartKey -> true
    pillLog: {}, // dayKey -> true
    period: {}, // dayKey -> true (real period days)
    tags: {}, // dayKey -> [tagId]
    emotions: {}, // dayKey -> {entries:[{type,level}], note}
    recipes: [], // {id,name,cat,ingredients:[{name,amount,unit}],notes,rating}
    grocery: GROCERY_SECTIONS.map((s) => ({ name: s, items: [] })), // items {id,name,checked}
    dismissed: {}, // banner keys dismissed forever
    lectureMap: {}, // ical summary -> catId
    icalDeleted: {}, // lecture instances the user removed
  };
}

let state = load();
const listeners = new Set();
const undoStack = [];

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return Object.assign(fresh(), JSON.parse(raw));
  } catch (e) { console.error(e); }
  return fresh();
}

export const get = () => state;
export const subscribe = (fn) => listeners.add(fn);

let saveTimer;
function persist() {
  localStorage.setItem(KEY, JSON.stringify(state));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => listeners.forEach((fn) => fn('saved')), 400);
}

// mutate(fn, {undo:true}) runs fn(state), saves, re-renders.
export function mutate(fn, opts = {}) {
  if (opts.undo) {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length > 40) undoStack.shift();
  }
  fn(state);
  persist();
  listeners.forEach((fn2) => fn2('change'));
}

export const canUndo = () => undoStack.length > 0;
export function undo() {
  const prev = undoStack.pop();
  if (!prev) return;
  state = JSON.parse(prev);
  persist();
  listeners.forEach((fn) => fn('change'));
}

export function replaceAll(data) {
  state = Object.assign(fresh(), data);
  undoStack.length = 0;
  persist();
  listeners.forEach((fn) => fn('change'));
}

export function exportJSON() {
  return JSON.stringify({ app: 'deima-does', exportedAt: new Date().toISOString(), data: state }, null, 1);
}

export function category(id) { return state.categories.find((c) => c.id === id); }
// A course is current when today is inside its period (or it has no period).
export function isCurrent(c, day = new Date()) {
  const k = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  return (!c.from || c.from <= k) && (!c.to || c.to >= k);
}
export function isPast(c, day = new Date()) {
  const k = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  return !!c.to && c.to < k;
}

export function addCategory(name, kind = 'course') {
  const c = { id: uid(), name, kind, color: PALETTE[state.categories.length % PALETTE.length] };
  state.categories.push(c);
  return c;
}

// Actions written by the service worker (notification buttons) while the app was closed.
export async function drainInbox() {
  const db = await openDB();
  const items = await new Promise((res, rej) => {
    const tx = db.transaction('inbox', 'readwrite');
    const st = tx.objectStore('inbox');
    const all = st.getAll();
    all.onsuccess = () => { st.clear(); res(all.result); };
    all.onerror = () => rej(all.error);
  });
  return items;
}
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('deima-sw', 2);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('inbox')) db.createObjectStore('inbox', { autoIncrement: true });
      if (!db.objectStoreNames.contains('config')) db.createObjectStore('config');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

// The service worker reads the server address and key from here.
export async function setSWConfig(cfg) {
  const db = await openDB();
  await new Promise((res, rej) => {
    const tx = db.transaction('config', 'readwrite');
    tx.objectStore('config').put(cfg, 'cfg');
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}
