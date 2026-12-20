// Settings: notifications server, water, open hours, backup.
import { get, mutate, exportJSON, replaceAll } from '../store.js';
import { enablePush, testPush, pushSupported, syncReminders } from '../push.js';
import { esc, icon, dayKey } from '../util.js';
import { formData, toast } from '../ui.js';

export function renderSettings(root) {
  const s = get().settings;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  root.innerHTML = `
  <header class="top"><div><a class="back" href="#/today">${icon('back', 18)} Today</a><h1>Settings</h1></div></header>

  <h2 class="section-title">Notifications</h2>
  <section class="card form">
    <label class="field"><span>Server address (Cloudflare Worker)</span><input name="workerUrl" value="${esc(s.workerUrl)}" placeholder="https://deima-push.<you>.workers.dev" inputmode="url"></label>
    <p class="muted small">Status: ${perm === 'granted' && s.token ? '<b class="ok">on</b>' : perm === 'denied' ? 'blocked in Android settings' : 'off'}${pushSupported() ? '' : ' · open the installed app, not a browser tab'}</p>
    <div class="row2"><button class="btn primary" id="enable">${icon('bell', 16)} ${s.token ? 'Reconnect' : 'Turn on'}</button><button class="btn ghost" id="test" ${s.token ? '' : 'disabled'}>Send test</button></div>
  </section>

  <h2 class="section-title">Water</h2>
  <section class="card form">
    <label class="check-line"><input type="checkbox" name="waterOn" ${s.waterOn ? 'checked' : ''}> Remind me to drink</label>
    <div class="row3">
      <label class="field"><span>From</span><input type="time" name="waterFrom" value="${esc(s.waterFrom)}"></label>
      <label class="field"><span>Until</span><input type="time" name="waterTo" value="${esc(s.waterTo)}"></label>
      <label class="field"><span>Every (min)</span><input type="number" name="waterEvery" min="30" step="15" value="${esc(s.waterEvery)}"></label>
    </div>
    <p class="muted small">"Remind later" comes back after 7 min, at most 3 times.</p>
  </section>

  <h2 class="section-title">Planning</h2>
  <section class="card form">
    <div class="row2">
      <label class="field"><span>Study day starts</span><input type="time" name="dayStart" value="${esc(s.dayStart)}"></label>
      <label class="field"><span>Study day ends</span><input type="time" name="dayEnd" value="${esc(s.dayEnd)}"></label>
    </div>
    <label class="check-line"><input type="checkbox" name="planReminder" ${s.planReminder ? 'checked' : ''}> Sunday 18:00: remind me to plan workouts</label>
    <a class="btn ghost wide" href="#/sport">${icon('sport', 16)} Sport and workout types</a>
  </section>
  <button class="btn primary wide" id="save">Save settings</button>

  <h2 class="section-title">Backup</h2>
  <section class="card">
    <p class="muted small">Your data lives only on this phone. Export now and then, and pick Google Drive in the share menu. On a new phone: install the app, then Restore.</p>
    <div class="row2">
      <button class="btn ghost" id="export">Export</button>
      <label class="btn ghost">Restore<input type="file" accept="application/json,.json" id="import" hidden></label>
    </div>
  </section>
  <p class="muted small center">Deima does · v1</p>`;

  const save = (quiet) => {
    const f = formData(root);
    mutate((st) => {
      Object.assign(st.settings, {
        workerUrl: f.workerUrl.trim().replace(/\/$/, ''), waterOn: f.waterOn, waterFrom: f.waterFrom, waterTo: f.waterTo,
        waterEvery: Math.max(30, +f.waterEvery || 120), dayStart: f.dayStart, dayEnd: f.dayEnd, planReminder: f.planReminder,
      });
    });
    syncReminders(true);
    if (!quiet) toast('Saved');
  };
  root.querySelector('#save').onclick = () => save();
  root.querySelector('#enable').onclick = async () => {
    save(true);
    try { await enablePush(); toast('Notifications on'); renderSettings(root); } catch (e) { toast(e.message); }
  };
  root.querySelector('#test').onclick = async () => { try { await testPush(); toast('Sent. It should arrive in a few seconds.'); } catch (e) { toast('Failed: ' + e.message); } };
  root.querySelector('#export').onclick = async () => {
    const blob = new Blob([exportJSON()], { type: 'application/json' });
    const file = new File([blob], `deima-does-backup-${dayKey(new Date())}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Deima does backup' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  };
  root.querySelector('#import').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'deima-does' || !j.data) throw new Error('Not a Deima does backup');
      if (!confirm('Replace everything on this phone with this backup?')) return;
      replaceAll(j.data);
      toast('Restored');
    } catch (err) { toast(err.message); }
  };
}
