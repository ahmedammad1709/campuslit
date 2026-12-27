'use strict';
// Settings page. Edits a draft copy of the settings, shows it live in the preview frame, and saves only when asked.
const $ = id => document.getElementById(id);
const B = BahriaStudio;
let settings = B.normalize({});
let baseline = JSON.stringify(settings);
let previewSite = 'cms';
let busy = false;
const system = matchMedia('(prefers-color-scheme: dark)');
const isDirty = () => JSON.stringify(settings) !== baseline;
let snackTimer = 0;
// The live region always gets the message; sighted users get a short snackbar, but only for real events
// (saved, imported, reset...), never for every slider tick.
function status(message, toast = true) {
  $('status').textContent = message;
  if (!toast) return;
  const snack = $('snack'); snack.textContent = message; snack.hidden = false;
  clearTimeout(snackTimer); snackTimer = setTimeout(() => { snack.hidden = true; }, 4200);
}
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }

// ---------- theme gallery ----------
function sample(p) {
  const s = el('span', 'theme-sample'); s.setAttribute('aria-hidden', 'true');
  for (const [k, v] of [['bg', p.bg], ['nav', p.nav], ['surface', p.surface], ['accent', p.accent], ['ink', p.ink], ['navink', p.navInk]]) s.style.setProperty('--sw-' + k, v);
  const nav = el('span', 'ts-nav'); nav.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
  const main = el('span', 'ts-main'), cards = el('span', 'ts-cards'); cards.append(document.createElement('i'), document.createElement('i'));
  main.append(el('i', 'ts-bar'), cards, el('i', 'ts-btn'));
  s.append(nav, main);
  return s;
}
function checkMark() { const c = el('span', 'check'); c.setAttribute('aria-hidden', 'true'); c.innerHTML = StudioIcons.svg('check'); return c; }
function presetCard(id, theme) {
  const b = el('button', 'theme-card'); b.type = 'button'; b.dataset.theme = id; b.title = theme.name + ' · ' + theme.description;
  b.setAttribute('aria-pressed', String(settings.theme === id));
  b.append(sample(theme), el('strong', '', theme.name));
  if (settings.theme === id) b.append(checkMark());
  b.addEventListener('click', () => { selectTheme(id); $('theme-list').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); });
  return b;
}
function customCard() {
  const c = settings.custom, b = el('button', 'theme-card custom'); b.type = 'button'; b.dataset.theme = 'custom';
  if (!c) {
    b.classList.add('is-empty'); b.title = 'Design your own theme'; b.setAttribute('aria-pressed', 'false');
    const s = el('span', 'theme-sample'); s.setAttribute('aria-hidden', 'true'); const plus = el('span'); plus.innerHTML = StudioIcons.svg('plus'); s.append(plus);
    b.append(s, el('strong', '', 'Custom'));
    b.addEventListener('click', () => showSection('studio', true, true));
    return b;
  }
  const p = B.deriveCustom(c);
  b.title = c.name + ' · your custom theme'; b.setAttribute('aria-pressed', String(settings.theme === 'custom'));
  b.append(sample(p), el('span', 'badge', 'YOURS'), el('strong', '', c.name));
  if (settings.theme === 'custom') b.append(checkMark());
  b.addEventListener('click', () => { if (settings.theme !== 'custom') selectTheme('custom'); showSection('studio', false, true); });
  return b;
}
function renderThemes() {
  const grid = $('theme-list'); grid.replaceChildren();
  for (const [id, theme] of Object.entries(B.themes)) grid.append(presetCard(id, theme));
  grid.append(customCard());
}
function renderCustomCard() { const old = $('theme-list').querySelector('.theme-card.custom'); const next = customCard(); if (old) old.replaceWith(next); else $('theme-list').append(next); }
function selectTheme(id) {
  settings.theme = id; settings.accent = '';
  if (id !== 'custom') settings.mode = 'preset';
  afterChange(true);
}

// ---------- sidebar sections ----------
const SECTIONS = {
  themes: ['Themes', 'Pick a look. Changes show in the preview first and reach your portals when you save.'],
  text: ['Text & layout', 'Typeface, text size, spacing and how rounded the corners are.'],
  studio: ['Custom theme', 'Design a seventh theme. Pick a few colors and the rest is worked out for you.'],
  portals: ['Portals', 'Choose where Campuslit runs, and a couple of small extras.'],
  notifications: ['Notifications', 'Choose what Campuslit tells you about: new work, marks, attendance and deadlines.'],
  guide: ['Guide', 'What Campuslit adds, and where to find it.'],
  updates: ['Updates', 'Your version, what changed in each one, and a way to check for a new one.'],
  privacy: ['Privacy & data', 'What Campuslit stores, and your controls.']
};
function showSection(name, focusFirst, push = false) {
  if (!SECTIONS[name]) name = 'themes';
  for (const key of Object.keys(SECTIONS)) {
    const on = key === name;
    if (on) $('nav-' + key).setAttribute('aria-current', 'page'); else $('nav-' + key).removeAttribute('aria-current');
    $('section-' + key).hidden = !on;
  }
  $('share-bar').hidden = name !== 'studio';
  document.querySelector('.work').dataset.section = name;   // the Guide uses the full width: the live preview has nothing to show for it
  $('section-title').textContent = SECTIONS[name][0]; $('section-desc').textContent = SECTIONS[name][1];
  document.title = SECTIONS[name][0] + ' · Campuslit settings';
  if (name === 'studio') StudioUI.refresh();
  // Clicking a sidebar link adds a history entry (like any link), so Back returns to the previous section.
  if (location.hash !== '#' + name) history[push ? 'pushState' : 'replaceState'](null, '', '#' + name);
  if (focusFirst) $('section-' + name).querySelector('button:not([hidden]), input')?.focus({ preventScroll: true });
  scrollTo({ top: 0 });
}
document.querySelectorAll('.side-nav a').forEach(link => link.addEventListener('click', e => { e.preventDefault(); showSection(link.dataset.section, false, true); }));
addEventListener('hashchange', () => showSection(location.hash.slice(1), false));
$('goto-studio').addEventListener('click', () => showSection('studio', true, true));

// ---------- controls <-> settings ----------
const setPct = input => input.style.setProperty('--pct', ((input.value - input.min) / (input.max - input.min) * 100) + '%');
const NOTIFY_SWITCHES = ['enabled', 'attendance', 'quizzes', 'assignments', 'lectures', 'due2d', 'due24h', 'due7h', 'sessionAlert'];
function syncNotify() {
  const n = settings.notify;
  for (const key of NOTIFY_SWITCHES) $('n-' + key).checked = n[key];
  document.querySelectorAll('#n-interval button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.interval === n.interval)));
  for (const id of ['n-kinds', 'n-due', 'n-how']) $(id).classList.toggle('is-off', !n.enabled);
}
function syncControls() {
  syncNotify();
  for (const key of ['enabled', 'cms', 'lms', 'cleanBackground', 'motion', 'reminders', 'nextClass', 'exams', 'quickSearch', 'tips', 'openingAnimation']) $(key).checked = settings[key];
  $('font').value = settings.font; $('fontSize').value = settings.fontSize; $('radius').value = settings.radius; $('semesterWeeks').value = settings.semesterWeeks;
  setPct($('fontSize')); setPct($('radius')); setPct($('semesterWeeks')); $('weeks-output').textContent = settings.semesterWeeks + ' weeks';
  $('size-output').textContent = settings.fontSize + ' px'; $('radius-output').textContent = settings.radius + ' px';
  document.querySelector('.radius-demo').style.setProperty('--demo-r', settings.radius + 'px');
  document.querySelectorAll('#density-seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.density === settings.density)));
  $('system').checked = settings.mode === 'system';
  const custom = settings.theme === 'custom', p = B.palette(settings, system.matches);
  $('accent').value = settings.accent || p.accent; $('accent-chip').style.setProperty('--c', $('accent').value);
  document.querySelectorAll('[data-accent]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.accent.toLowerCase() === p.accent.toLowerCase())));
  $('accent-group').classList.toggle('is-locked', custom); $('accent-lock').hidden = !custom; $('accent-hint').hidden = custom;
  $('reset-accent').hidden = custom; $('accent').disabled = custom;
  document.querySelectorAll('[data-accent]').forEach(b => { b.disabled = custom; });
  $('system-note').textContent = custom ? 'Your custom theme stays exactly as designed, even on a dark device.' : 'Switch to Midnight when your device goes dark.';
  $('type-specimen').style.fontFamily = B.fonts[settings.font];
}

// ---------- live preview (real sample pages in a frame, styled by the real portal stylesheets) ----------
const frame = () => $('preview-frame');
const PREVIEW_WIDTH = 860;   // the preview always lays out like an 860px-wide browser, scaled down when the column is narrower
function sendToPreview() { const target = frame().contentWindow; if (target) target.postMessage({ type: 'campuslit-settings', settings }, location.origin); }
function loadPreview() {
  const src = 'preview/' + previewSite + '/dashboard.html';
  $('preview-url').textContent = previewSite + '.bahria.edu.pk';
  let here = ''; try { here = frame().contentWindow.location.pathname; } catch { /* not loaded yet */ }
  if (!here.endsWith('/' + src)) frame().src = src; else sendToPreview();
}
function fitPreview() {
  const wrap = frame().parentElement, width = wrap.clientWidth;
  if (!width) return;
  const height = Math.round(Math.min(640, Math.max(400, innerHeight - 300)));
  const scale = Math.min(1, width / PREVIEW_WIDTH);
  wrap.style.height = height + 'px';
  frame().style.width = (scale < 1 ? PREVIEW_WIDTH : width) + 'px';
  frame().style.height = Math.round(height / scale) + 'px';
  frame().style.transform = scale < 1 ? 'scale(' + scale.toFixed(4) + ')' : '';
}
new ResizeObserver(fitPreview).observe(frame().parentElement);
addEventListener('resize', fitPreview);
fitPreview();
frame().addEventListener('load', () => {
  // The sample page can navigate itself (its sidebar links); keep the portal switch in step with where it ended up.
  try {
    const match = /\/preview\/(cms|lms)\/([a-z]+)\.html$/.exec(frame().contentWindow.location.pathname);
    if (match && match[1] !== previewSite) {
      previewSite = match[1];
      document.querySelectorAll('[data-preview]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preview === previewSite)));
      $('preview-url').textContent = previewSite + '.bahria.edu.pk'; preview();
    }
  } catch { /* ignore */ }
  sendToPreview();
});
addEventListener('message', event => { if (event.origin === location.origin && event.source === frame().contentWindow && event.data && event.data.type === 'campuslit-ready') sendToPreview(); });
document.querySelectorAll('[data-preview]').forEach(button => button.addEventListener('click', () => {
  previewSite = button.dataset.preview;
  document.querySelectorAll('[data-preview]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  loadPreview(); preview();
}));
function preview() {
  sendToPreview();
  const p = B.palette(settings, system.matches);
  $('preview-theme-name').textContent = p.name + (settings.accent ? ' · Personalized' : '');
  const off = !settings.enabled || !settings[previewSite];
  $('preview-off').hidden = !off;
  $('preview-off-text').textContent = !settings.enabled ? 'Campuslit is switched off. This is roughly how the original looks.' : 'Campuslit is switched off for the ' + previewSite.toUpperCase() + '. This is roughly how the original looks.';
}

// ---------- change plumbing ----------
function updateDirty() {
  const dirty = isDirty();
  $('dirty').hidden = !dirty;
  if (dirty) $('save-label').textContent = 'Save changes';
  status(dirty ? 'Preview updated. Save to apply to your portals.' : 'Your saved appearance.', false);
}
function afterChange(rebuildThemes) {
  if (rebuildThemes) renderThemes(); else renderCustomCard();
  syncControls(); preview(); StudioUI.refresh(); updateDirty();
}
function renderAll() { renderThemes(); syncControls(); preview(); StudioUI.refresh(); $('dirty').hidden = !isDirty(); }

StudioUI.init({
  get: () => settings,
  setCustom(next) { const c = B.normalizeCustom(next); if (!c) return; const wasCustom = settings.theme === 'custom'; settings.custom = c; settings.theme = 'custom'; settings.accent = ''; afterChange(!wasCustom); },
  restoreCustom(custom, theme) { settings.custom = custom; settings.theme = custom ? theme : (theme === 'custom' ? B.defaults.theme : theme); afterChange(true); },
  removeCustom() { settings.custom = null; if (settings.theme === 'custom') settings.theme = B.defaults.theme; afterChange(true); status('Custom theme removed. Save to apply.'); },
  selectCustom() { selectTheme('custom'); }
});

document.querySelectorAll('[data-accent]').forEach(button => button.addEventListener('click', () => { settings.accent = button.dataset.accent; syncControls(); preview(); updateDirty(); }));
$('accent').addEventListener('input', e => { settings.accent = e.target.value; syncControls(); preview(); updateDirty(); });
$('reset-accent').addEventListener('click', () => { settings.accent = ''; syncControls(); preview(); updateDirty(); });
$('font').addEventListener('change', e => { settings.font = e.target.value; syncControls(); preview(); updateDirty(); });
for (const key of ['fontSize', 'radius', 'semesterWeeks']) $(key).addEventListener('input', e => { settings[key] = Number(e.target.value); syncControls(); preview(); updateDirty(); });
document.querySelectorAll('#density-seg button').forEach(b => b.addEventListener('click', () => { settings.density = b.dataset.density; syncControls(); preview(); updateDirty(); }));
$('system').addEventListener('change', e => { settings.mode = e.target.checked ? 'system' : 'preset'; renderAll(); updateDirty(); });
system.addEventListener('change', () => { syncControls(); preview(); renderThemes(); });
for (const key of ['cleanBackground', 'motion', 'reminders', 'nextClass', 'exams', 'quickSearch', 'tips', 'openingAnimation']) $(key).addEventListener('change', e => { settings[key] = e.target.checked; preview(); updateDirty(); });
for (const key of NOTIFY_SWITCHES) $('n-' + key).addEventListener('change', e => { settings.notify = { ...settings.notify, [key]: e.target.checked }; syncNotify(); updateDirty(); });
document.querySelectorAll('#n-interval button').forEach(b => b.addEventListener('click', () => { settings.notify = { ...settings.notify, interval: +b.dataset.interval }; syncNotify(); updateDirty(); }));
for (const key of ['enabled', 'cms', 'lms']) $(key).addEventListener('change', e => { Object.assign(settings, B.power(settings, key, e.target.checked)); syncControls(); preview(); updateDirty(); });

// ---------- save / export / import / reset ----------
$('save').addEventListener('click', async () => {
  if (busy) return; busy = true; $('save').disabled = true;
  $('save-label').textContent = 'Saving…';
  const snapshot = B.normalize(settings);
  try {
    await StudioStorage.write(snapshot); baseline = JSON.stringify(snapshot);
    if (snapshot.nextClass === false) { try { await StudioStorage.forgetTimetable(); showTimetable(); } catch { /* the dashboards forget it on their next visit */ } }
    if (snapshot.exams === false) { try { await StudioStorage.forgetExams(true); showExams(); } catch { /* the dashboards forget it on their next visit */ } }
    $('save-label').textContent = 'Saved';
    status(JSON.stringify(settings) === baseline ? (StudioStorage.isExtension ? 'Saved. Your open portals update automatically.' : 'Saved to this browser preview.') : 'Saved. You have additional unsaved changes.');
    $('dirty').hidden = !isDirty();
  } catch { $('save-label').textContent = 'Try again'; status('Could not save. Your preview is intact; please try again.'); }
  finally { busy = false; $('save').disabled = false; }
});
$('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ format: 'campuslit', version: 1, settings: B.normalize(settings) }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'campuslit-theme.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  status('Appearance exported, including your custom theme. No student data is included.');
});
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    if (file.size > 16384) throw new Error('size');
    const data = JSON.parse(await file.text());
    if ((data.format !== 'campuslit' && data.format !== 'bahria-studio') || data.version !== 1 || !data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) throw new Error('format');
    settings = B.normalize(data.settings); renderAll(); updateDirty(); status('Theme imported into the preview. Save to apply.');
  } catch { status('Choose a valid Campuslit settings file under 16 KB.'); }
  e.target.value = '';
});
async function showRemembered() {
  try {
    const n = await StudioStorage.remembered();
    $('remembered').textContent = n.items ? 'Remembering ' + n.items + (n.items === 1 ? ' assignment' : ' assignments') + ' from ' + n.courses + (n.courses === 1 ? ' course' : ' courses') + '.' : 'Nothing is remembered right now.';
    $('forget-reminders').disabled = !n.items;
  } catch { $('remembered').textContent = ''; }
}
$('forget-reminders').addEventListener('click', async () => {
  try { await StudioStorage.forgetReminders(); await showRemembered(); status('Forgot the remembered assignments.'); }
  catch { status('Could not forget them. Please try again.'); }
});
showRemembered();
async function showTimetable() {
  try {
    const t = await StudioStorage.timetable(), n = t.events.length;
    $('remembered-tt').textContent = n ? 'Remembering ' + n + (n === 1 ? ' class' : ' classes') + (t.semester ? ' from ' + t.semester : '') + '.' : 'Nothing remembered yet. Open your Time Table on the CMS once.';
    $('forget-timetable').disabled = !n;
  } catch { $('remembered-tt').textContent = ''; }
}
$('forget-timetable').addEventListener('click', async () => {
  try { await StudioStorage.forgetTimetable(); await showTimetable(); status('Forgot the saved time table.'); }
  catch { status('Could not forget it. Please try again.'); }
});
showTimetable();
async function showExams() {
  try {
    const t = await StudioStorage.exams(), n = t.papers.length;
    $('remembered-exams').textContent = n ? 'Remembering ' + n + (n === 1 ? ' paper' : ' papers') + (t.type ? ' (' + t.type + ')' : '') + '.' : 'Nothing remembered right now.';
    $('forget-exams').disabled = !n;
  } catch { $('remembered-exams').textContent = ''; }
}
$('forget-exams').addEventListener('click', async () => {
  try { await StudioStorage.forgetExams(); await showExams(); status('Forgot the saved exams.'); }
  catch { status('Could not forget them. Please try again.'); }
});
showExams();
// ---------- updates ----------
// The list is bundled in the extension (whatsnew.js). "Check for updates" asks the browser's own updater (Chrome); nothing is sent to anyone else.
(function updates() {
  const api = globalThis.browser || globalThis.chrome, W = BahriaWhatsNew;
  let version = ''; try { version = api.runtime.getManifest().version; } catch { /* preview page */ }
  $('upd-ver').textContent = version ? 'Campuslit ' + version : 'Campuslit';
  const list = $('upd-list');
  for (const r of W.RELEASES) {
    const li = document.createElement('li'); li.className = 'upd-item';
    const head = document.createElement('div'); head.className = 'upd-head';
    const name = document.createElement('strong'); name.textContent = 'Version ' + r.version; head.append(name);
    if (r.version === version) { const tag = document.createElement('span'); tag.className = 'upd-current'; tag.textContent = 'Current'; head.append(tag); }
    const when = document.createElement('span'); when.className = 'upd-date'; when.textContent = r.date; head.append(when);
    const ul = document.createElement('ul'); for (const t of r.items) { const i = document.createElement('li'); i.textContent = t; ul.append(i); }
    li.append(head, ul); list.append(li);
  }
  const canCheck = !!(StudioStorage.isExtension && api.runtime && typeof api.runtime.requestUpdateCheck === 'function');
  if (!canCheck) {
    $('upd-check').hidden = true;
    $('upd-result').textContent = StudioStorage.isExtension ? 'Firefox updates add-ons by itself, usually within a day.' : 'Updates show here in the installed extension.';
    return;
  }
  const say = text => { $('upd-result').textContent = text; };
  $('upd-check').addEventListener('click', async () => {
    const button = $('upd-check'); button.disabled = true; say('Checking\u2026');
    try {
      const result = await api.runtime.requestUpdateCheck(), status = result && (result.status || (Array.isArray(result) ? result[0] : ''));
      if (status === 'update_available') { say('A new version' + (result.version ? ' (' + result.version + ')' : '') + ' is ready. Restart Campuslit to use it, then reload your portal tabs.'); $('upd-reload').hidden = false; }
      else if (status === 'throttled') say('Your browser checked a moment ago. Try again in a few minutes.');
      else say('You have the latest version.');
    } catch { say('Your browser could not check right now. It will keep looking by itself.'); }
    finally { button.disabled = false; }
  });
  $('upd-reload').addEventListener('click', () => { try { api.runtime.reload(); } catch { say('Please restart your browser to finish the update.'); } });
})();

// ---------- guide ----------
document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => showSection(b.dataset.goto, true, true)));
function showGuideState(guide) {
  const p = BahriaGuide.progress(guide);
  $('guide-progress').textContent = p.seen ? p.seen + ' of ' + p.total + ' hints dismissed.' : 'No hints dismissed yet.';
}
StudioStorage.guide().then(showGuideState).catch(() => { $('guide-progress').textContent = ''; });
StudioStorage.subscribeGuide(showGuideState);
$('reset-guide').addEventListener('click', async () => {
  try { showGuideState(await StudioStorage.updateGuide(BahriaGuide.clearHints)); status('The hints will show again, once each.'); }
  catch { status('Could not reset the hints. Please try again.'); }
});
// "Take the tour again": ask for the welcome and tour at the next popup open, and try to open the popup right now (not every browser allows that).
$('retake-tour').addEventListener('click', async () => {
  try { await StudioStorage.updateGuide(BahriaGuide.requestTour); }
  catch { status('Could not set up the tour. Please try again.'); return; }
  const api = globalThis.browser || globalThis.chrome;
  if (StudioStorage.isExtension && api.action && typeof api.action.openPopup === 'function') {
    try { await api.action.openPopup(); status('The tour is starting in the toolbar popup.'); return; } catch { /* fall through to the message */ }
  }
  status('The tour starts the next time you open Campuslit from the toolbar.');
});
if (StudioStorage.isExtension) chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.bahriaStudioReminders) showRemembered(); if (area === 'local' && changes.bahriaStudioTimetable) showTimetable(); if (area === 'local' && changes.bahriaStudioExams) showExams(); });
$('reset').addEventListener('click', () => $('reset-dialog').showModal());
$('cancel-reset').addEventListener('click', () => $('reset-dialog').close());
$('confirm-reset').addEventListener('click', async () => {
  try { await StudioStorage.clear(); settings = B.normalize({}); baseline = JSON.stringify(settings); renderAll(); showRemembered(); $('reset-dialog').close(); status('Preferences removed. Bahria theme restored.'); }
  catch { $('reset-dialog').close(); status('Could not reset preferences. Please try again.'); }
});
StudioStorage.subscribe(value => {
  if (busy) return;
  if (isDirty()) { status('Settings changed in another window. Save here to keep your current preview.'); return; }
  settings = value; baseline = JSON.stringify(value); renderAll(); status('Updated from your other settings window.');
});
addEventListener('beforeunload', e => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

(async () => {
  $('demo-notice').hidden = StudioStorage.isExtension;
  try { settings = await StudioStorage.read(); baseline = JSON.stringify(settings); renderAll(); status('Your style stays on this browser.', false); }
  catch { renderAll(); status('Could not read saved preferences. Showing the default preview.', true); }
  showSection(location.hash.slice(1), false);
})();

// ---------- notifications: talk to the background worker ----------
(function () {
  const api = globalThis.browser || globalThis.chrome, live = StudioStorage.isExtension && api && api.runtime && api.runtime.sendMessage;
  const ask = action => new Promise(resolve => { try { const r = api.runtime.sendMessage({ bsNotify: action }, res => resolve(res || { ok: false })); if (r && r.then) r.then(resolve, () => resolve({ ok: false })); } catch (e) { resolve({ ok: false }); } });
  const when = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
  // how long a sign-in lasts, as seen by the checker: this is what tells us whether regular checks keep the portal session alive
  const span = ms => { const m = Math.max(1, Math.round(ms / 60000)); if (m < 60) return m + ' min'; const h = Math.floor(m / 60), r = m % 60; return h < 48 ? h + ' h' + (r ? ' ' + r + ' min' : '') : Math.round(h / 24) + ' days'; };
  const line = (name, state, i) => state === 'ok' && i.since ? name + ': signed in, working for ' + span(Date.now() - i.since) + ' (last good look ' + when(i.lastOk) + ')'
    : state === 'expired' && i.endedAt ? name + ': session ended ' + when(i.endedAt) + (i.since && i.lastOk > i.since ? ', after at least ' + span(i.lastOk - i.since) + ' of working' : '') + '. Sign in again.' + (i.why ? ' The portal answered with ' + i.why + '.' : '')
    : state === 'ok' ? name + ': signed in (the timer starts at the next look)'
    : state === 'expired' ? name + ': session ended. Sign in again.'
    : name + ': not checked yet';
  async function showStatus() {
    if (!live) return;
    const st = await ask('status'), el = $('n-status');
    if (!st.ok) { el.textContent = 'Not checked yet.'; return; }
    const info = st.info || { lms: {}, cms: {} };
    el.replaceChildren(...[(st.lastRun ? 'Last checked ' + when(st.lastRun) + (st.last && st.last.error ? ' (' + st.last.error + ')' : '') : 'Not checked yet') + '. Watching ' + st.courses + (st.courses === 1 ? ' course' : ' courses') + '.', line('LMS', st.session.lms, info.lms || {}), line('CMS', st.session.cms, info.cms || {})].flatMap((text, i) => (i ? [document.createElement('br'), document.createTextNode(text)] : [document.createTextNode(text)])));
  }
  if (!live) { for (const id of ['n-test', 'n-check', 'n-forget']) $(id).disabled = true; $('n-hint').hidden = false; $('n-status').textContent = 'Not available in the browser preview.'; return; }
  $('n-test').addEventListener('click', async () => { const r = await ask('test'); status(r.ok ? 'Test notification sent.' : 'Could not show a notification. Check your computer\'s notification settings.'); });
  $('n-check').addEventListener('click', async () => {
    $('n-check').disabled = true; $('n-status').textContent = 'Checking…';
    const r = await ask('check'); $('n-check').disabled = false;
    status(r.off ? 'Turn notifications on and save first.' : r.ok ? 'Checked. ' + (r.shown ? r.shown + ' new notification' + (r.shown === 1 ? '' : 's') + '.' : 'Nothing new.') : (r.error || 'Could not check right now.'));
    showStatus();
  });
  $('n-forget').addEventListener('click', async () => { await ask('forget'); status('Forgot what it remembered. The next look starts fresh and announces nothing old.'); showStatus(); });
  document.getElementById('nav-notifications').addEventListener('click', showStatus);
  if (location.hash === '#notifications') showStatus();
  addEventListener('hashchange', () => { if (location.hash === '#notifications') showStatus(); });
})();
