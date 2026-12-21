// The Quick fill reel: every frame is a pure function of time. The pages are saved copies of the real CMS evaluation form and survey list
// (anonymised, in video/shots/portal, never committed), with the extension's own scripts and styles running on them. The times come from
// the words of the narration (video/out/<scene>/timing.json), so the same pictures fit a recorded voice and a synthetic one.
'use strict';
const $ = s => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const io = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const out = x => 1 - Math.pow(1 - x, 3);
const back = x => x <= 0 ? 0 : 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);
const mix = (a, b, x) => a + (b - a) * x;
const env = (t, a, b, f = .22) => Math.min(seg(t, a, a + f), 1 - seg(t, b - f, b));

let E, words = [], duration = 32;
const doc = {};                       // the four pages: formA, card (the close-up of the same form), list, formB
const win_ = id => $('#' + id).contentWindow;

// ---------- finding things on the portal page ----------
const lists = d => [...d.querySelectorAll('.AspireRadioButtonList[id^="BodyPH_surveyUserControl_"]')];
const card = d => d.querySelector('.bs-sv:not(.bs-sv-list)');
const radio = (d, q, k) => lists(d)[q].querySelectorAll('input')[k];
const label = (d, q, k) => radio(d, q, k).closest('label');
const group = (d, q) => lists(d)[q].closest('.form-group');
const submitBtn = d => d.getElementById('BodyPH_surveyUserControl_btnSubmit');
// questions on this form (by their place among all radio questions): 3 is attendance, 29-33 are full/part time, disability, gender, age, campus
const GENDER = 31, AGE = 32, OTHERS = [[3, 0], [29, 1], [30, 1], [31, 0], [32, 0], [33, 1]];
const SHOWN = [6, 7, 8, 9, 10];       // the five questions in the split view; their rating numbers are 5-9, so a diagonal runs corner to corner
const RANDOM = [2, 0, 3, 1, 4, 1, 3, 0, 4, 2, 0, 3, 1, 4, 2, 3, 0, 2, 4, 1, 3, 1, 0, 4, 2, 0, 3, 1];

window.__init = async function (scene = 'quickfill') {
  const timing = await (await fetch(`/__out/${scene}/timing.json`)).json();
  words = timing.lines.filter(l => l.id !== 'qa_hook').flatMap(l => l.sentences.flatMap(s => s.words));
  duration = timing.duration || 32;
  const T = i => words[i].t0;
  if (scene === 'quickfill') {   // in the recording the two diagonals are said very quickly; these are set from its loudness
    const fix = (i, a, b) => { words[i].t0 = a; words[i].t1 = b; };
    fix(22, 8.10, 8.35); fix(23, 8.35, 8.72); fix(24, 8.95, 9.20); fix(25, 9.20, 9.66); fix(26, 9.72, 9.90); fix(27, 9.90, 10.30);
  }
  E = {
    hookEnd: T(0), fillNow: T(6), logo: T(11) - .25, demo: T(14) - .65, split: T(14) + .45, agree: T(19), left: T(22), right: T(24), random: T(26),
    merge: T(28), allDone: T(33) + .35, demog: T(34) - .5, gender: T(36), age: T(37), stuff: T(40), up: T(43) - .2, tick: T(48), remember: T(49),
    saved: T(52), down: T(58) - .35, submit: T(61), list: T(61) + .22, next: T(67) - .45, fill2: T(70), prev: T(75) - .45, end: T(77) - .3,
    thoughts: T(83), thanks: T(86)
  };
  for (const id of ['formA', 'card', 'list', 'formB']) {
    for (let i = 0; i < 300 && !win_(id).__portalReady; i++) await new Promise(r => setTimeout(r, 100));
    if (!win_(id).__portalReady) throw new Error('page not ready: ' + id);
    doc[id] = win_(id).document;
    await doc[id].fonts.ready;
  }
  await document.fonts.ready;
  await Promise.all([...document.images].map(i => i.decode().catch(() => {})));
  window.__frame(0);
  return duration;
};

// ---------- what is ticked at time t ----------
const BLANK = () => ({ rating: () => null, others: false, pressed: -1, remember: false });
const after = (t, at, col) => r => t >= at + clamp(r - 5, 0, 4) * .085 ? col(r) : null;
function stateA(t) {
  const s = BLANK();
  if (t < E.fillNow) {   // the slow way: one circle at a time
    const ticks = [[0, 1], [1, 1], [2, 0]];
    s.plain = ticks.map(([q, k], i) => t >= .55 + i * .55 ? [q, k] : null).filter(Boolean);
  } else if (t < E.demo) { s.plain = [0, 1, 2].map((q, i) => t >= E.fillNow + i * .12 ? [q, i + 1] : null).filter(Boolean); }
  else {
    if (t >= E.merge) { s.rating = () => 1; s.pressed = 1; }
    else if (t >= E.random) {
      const flick = Math.floor((t - E.random) / .07);
      s.rating = t < E.random + .4 ? r => (r * 3 + flick * 2 + (flick * r) % 3) % 5 : r => RANDOM[r]; s.pressed = 7;
    } else if (t >= E.right) { s.rating = after(t, E.right, r => 4 - r % 5); s.pressed = 6; if (t < E.right + .4) s.before = r => r % 5; }
    else if (t >= E.left) { s.rating = after(t, E.left, r => r % 5); s.pressed = 5; if (t < E.left + .4) s.before = () => 1; }
    else if (t >= E.agree) { s.rating = after(t, E.agree, () => 1); s.pressed = 1; }
    s.gender = t >= E.gender + .25; s.age = t >= E.age + .3; s.others = t >= E.stuff;
    s.remember = t >= E.remember + .05;
  }
  return s;
}
function stateB(t) {
  const s = BLANK(); s.remember = true;
  if (t >= E.fill2) { s.rating = () => 1; s.pressed = 1; s.others = t >= E.fill2 + .3; s.gender = s.age = s.others; }
  return s;
}
const last = {};
function apply(id, s) {
  const d = doc[id], all = lists(d);
  let r = 0;
  const want = all.map((list, q) => {
    if (list.querySelectorAll('input').length === 5 && /Strongly/.test(list.textContent)) {
      const n = r++, v = s.rating(n);
      return v === null && s.before ? s.before(n) : v;
    }
    const other = OTHERS.find(o => o[0] === q);
    if (q === GENDER) return s.gender || s.others ? 0 : null;
    if (q === AGE) return s.age || s.others ? 0 : null;
    return s.others && other ? other[1] : null;
  });
  for (const [q, k] of s.plain || []) want[q] = k;
  const key = JSON.stringify([want, s.pressed, s.remember]);
  if (last[id] === key) return;
  last[id] = key;
  all.forEach((list, q) => list.querySelectorAll('input').forEach((input, k) => { input.checked = want[q] === k; }));
  const box = card(d);
  box.querySelectorAll('.bs-sv-pick').forEach((b, i) => b.setAttribute('aria-pressed', String(i === s.pressed)));
  box.querySelector('.bs-sv-remember input').checked = s.remember;
  all[0].dispatchEvent(new (d.defaultView.Event)('change', { bubbles: true }));   // the card recounts, as it would
  const tail = d.querySelector('.bs-sv-tail'); if (tail) tail.hidden = s.pressed < 0;
}

// ---------- cameras ----------
// A camera is { s: page pixels to stage pixels, x: left edge in page pixels, y: the page height shown at the top of the pane }.
const docTop = el => el.getBoundingClientRect().top + el.ownerDocument.defaultView.scrollY;
const FULL = () => ({ s: .5, x: 0, y: 0 });
const view = (s, x, y) => () => ({ s, x, y: y() });
function along(keys, t) {
  let i = 0; while (i < keys.length - 2 && t >= keys[i + 1][0]) i++;
  const [a, from] = keys[i], [b, to] = keys[i + 1], k = io(seg(t, a, b)), p = from(), q = to();
  return { s: mix(p.s, q.s, k), x: mix(p.x, q.x, k), y: mix(p.y, q.y, k) };
}
const cams = {};
function aim(id, cam) {
  const w = win_(id);
  const top = Math.min(cam.y, 62 * clamp((cam.s - .5) / .15));       // zoomed in, the portal's fixed top bar is left just above the picture
  w.scrollTo(0, Math.max(0, cam.y - top));
  const cy = cam.y - w.scrollY;
  $('#' + id).style.transform = `scale(${cam.s}) translate(${-cam.x}px, ${-cy}px)`;
  cams[id] = { s: cam.s, x: cam.x, cy };
}
function cameraA(t) {
  const d = doc.formA;
  const cardTop = () => docTop(card(d)) - 14;
  const rows = () => docTop(group(d, SHOWN[0])) - 16;
  const demo = () => docTop(group(d, 29)) - 70;
  const sub = () => docTop(submitBtn(d)) - 500;
  const close = view(.665, 252, rows);
  return along([
    [0, FULL], [E.split, FULL], [E.split + .55, close], [E.merge, close], [E.merge + .5, view(.66, 248, cardTop)], [E.merge + .65, view(.66, 248, cardTop)],
    [E.allDone + .2, view(.66, 248, sub)], [E.demog, view(.66, 248, sub)], [E.demog + .6, view(.78, 268, demo)], [E.up, view(.78, 268, demo)],
    [E.up + .75, view(.72, 285, cardTop)], [E.down, view(.72, 285, cardTop)], [E.down + .8, view(.75, 270, sub)], [E.list, view(.75, 270, sub)], [999, view(.75, 270, sub)]
  ], t);
}
function cameraB(t) {
  const d = doc.formB;
  const cardTop = view(.68, 262, () => docTop(card(d)) - 250);
  const rows = view(.68, 262, () => docTop(group(d, SHOWN[0])) - 40);
  const demo = view(.78, 268, () => docTop(group(d, 29)) - 70);
  return along([[0, FULL], [E.fill2 - .35, FULL], [E.fill2 + .1, cardTop], [E.fill2 + .75, cardTop], [E.prev - .25, rows], [E.prev, rows], [E.prev + .65, demo], [999, demo]], t);
}
function cameraList(t) {
  const d = doc.list;
  const zoom = view(.7, 268, () => docTop(d.getElementById('pageAlerts_up')) - 120);
  return along([[0, FULL], [E.list + .15, FULL], [E.list + .65, zoom], [999, zoom]], t);
}

// ---------- layout ----------
const VIEW_FULL = 588, TOP = 158;
function layout(t) {
  const k = io(seg(t, E.demo - .25, E.demo + .5));
  const win = $('#win'), top = mix(328, 76, k), height = mix(376, 624, k);
  const rise = out(seg(t, 0, .45)), leave = io(seg(t, E.end - .1, E.end + .35));
  let punch = 0;
  for (const at of [E.fillNow, E.agree, E.left, E.right, E.random, E.fill2]) punch = Math.max(punch, env(t, at, at + .32, .12));
  win.style.top = `${top + (1 - rise) * 30 + leave * 60}px`; win.style.height = `${height}px`;
  win.style.transform = `scale(${1 + punch * .012 - leave * .08})`; win.style.opacity = String(1 - leave);
  const viewH = height - 36;
  $('#view').style.height = `${viewH}px`;
  const split = io(seg(t, E.split, E.split + .5)) * (1 - io(seg(t, E.merge, E.merge + .45)));
  const topH = TOP * split;
  Object.assign($('#topPane').style, { top: '0px', height: `${topH}px`, display: split > 0 ? 'block' : 'none' });
  Object.assign($('#split').style, { top: `${topH}px`, opacity: String(clamp((split - .85) / .15)) });   // the divider is gone as soon as the panes start to merge
  const gap = split > 0 ? 5 * clamp(split * 3) : 0;
  Object.assign($('#main').style, { top: `${topH + gap}px`, height: `${viewH - topH - gap}px` });

  // which page is in front: the form, the list after Submit, the next form
  const a = io(seg(t, E.list - .02, E.list + .4)), b = io(seg(t, E.next - .15, E.next + .35));
  $('#slideA').style.transform = `translateX(${-512 * a}px)`;
  $('#slideL').style.transform = `translateX(${512 * (1 - a) - 512 * b}px)`;
  $('#slideB').style.transform = `translateX(${512 * (1 - b)}px)`;
  $('#slideA').style.visibility = a < 1 ? 'visible' : 'hidden';
  $('#slideL').style.visibility = a > 0 && b < 1 ? 'visible' : 'hidden';
  $('#slideB').style.visibility = b > 0 ? 'visible' : 'hidden';
}
function cardShape(d, t) {   // hidden while the hook shows the form the old way, then it arrives
  const box = card(d), k = io(seg(t, E.demo, E.demo + .55));
  box.style.display = k > 0 ? '' : 'none';
  box.style.opacity = String(k);
  box.style.maxHeight = k >= 1 ? 'none' : `${430 * k}px`; box.style.overflow = 'hidden';
}
function pages(t) {
  apply('formA', stateA(t)); apply('card', stateA(t)); apply('formB', stateB(t));
  cardShape(doc.formA, t);
  const press = env(t, E.submit - .02, E.submit + .2, .09);
  submitBtn(doc.formA).style.transform = `scale(${1 - press * .08})`;
  if ($('#topPane').style.display !== 'none') aim('card', { s: .69, x: 277, y: docTop(card(doc.card)) - 2 });
  aim('formA', cameraA(t)); aim('list', cameraList(t)); aim('formB', cameraB(t));
}

// ---------- where things are on the stage ----------
const PANE = { formA: 'main', formB: 'main', list: 'main', card: 'topPane' };
const SLIDE = { formA: 'slideA', formB: 'slideB', list: 'slideL', card: null };
function on(id, el, pad = 0) {   // an element of one of the pages, in stage pixels
  const frame = $('#' + id).getBoundingClientRect(), c = cams[id];
  const k = frame.width / 1024, r = el.getBoundingClientRect();
  return { x: frame.left + r.left * k - pad, y: frame.top + r.top * k - pad, w: r.width * k + pad * 2, h: r.height * k + pad * 2 };
}
const span = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) });
function option(id, q, k) {      // one circle with its words
  const d = doc[id], a = on(id, radio(d, q, k)), l = label(d, q, k);
  const range = d.createRange(); range.selectNodeContents(l);
  const text = on(id, { getBoundingClientRect: () => range.getBoundingClientRect() });
  const b = span(a, text);
  return { x: b.x - 4, y: b.y - 3, w: b.w + 9, h: b.h + 6 };
}

// ---------- highlights ----------
function add(cls, r, o, pop = o) {
  const el = document.createElement('div'); el.className = cls;
  Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: r.w === undefined ? '' : `${r.w}px`, height: r.h === undefined ? '' : `${r.h}px`, opacity: String(o), transform: `scale(${.86 + .14 * back(clamp(pop))})` });
  $('#marks').append(el);
  return el;
}
function marks(t) {
  const layer = $('#marks'); layer.textContent = '';
  // never draw outside the browser window
  const v = $('#view').getBoundingClientRect();
  layer.style.clipPath = `inset(${v.top}px ${540 - v.right}px ${960 - v.bottom}px ${v.left}px)`;
  const patterns = [[E.agree, E.left - .04, () => 1], [E.left, E.right - .04, r => r % 5], [E.right, E.random - .04, r => 4 - r % 5]];
  for (const [a, b, col] of patterns) {
    if (t < a || t >= b) continue;
    SHOWN.forEach((q, i) => {
      const at = a + i * .085, o = env(t, at, b, .1);
      if (o > 0) add('pill', option('formA', q, col(5 + i)), o, seg(t, at, at + .25));
    });
  }
  const ring = (id, rect, a, b, pad = 0) => { const o = env(t, a, b); if (o > 0) add('ring', { x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 }, o); };
  const block = (id, q) => span(span(on(id, group(doc[id], q).querySelector('label.control-label')), option(id, q, 0)), option(id, q, lists(doc[id])[q].querySelectorAll('input').length - 1));
  if (t >= E.gender && t < E.up) ring('formA', block('formA', GENDER), E.gender, E.up, 7);
  if (t >= E.age && t < E.up) ring('formA', block('formA', AGE), E.age, E.up, 7);
  if (t >= E.stuff && t < E.up) for (const q of [29, 30, 33]) ring('formA', block('formA', q), E.stuff, E.up, 7);
  if (t >= E.tick && t < E.down) ring('formA', on('formA', card(doc.formA).querySelector('.bs-sv-remember')), E.tick, E.down + .1, 7);
  if (t >= E.down + .6 && t < E.list) ring('formA', on('formA', submitBtn(doc.formA)), E.down + .6, E.list + .1, 7);
  if (t >= E.list + .55 && t < E.next) ring('list', on('list', doc.list.querySelector('.bs-sv-list')), E.list + .55, E.next, 6);
  // the next form: what was remembered
  if (t >= E.prev + .5 && t < E.end) {
    [GENDER, AGE].forEach((q, i) => {
      const a = E.prev + .55 + i * .14, o = env(t, a, E.end);
      if (o <= 0) return;
      const r = block('formB', q);
      ring('formB', r, a, E.end, 7);
      add('tag', { x: r.x + r.w - 18, y: r.y - 20 }, o, seg(t, a, a + .3)).textContent = '✓ Remembered';
    });
  }
  if (t >= E.saved && t < E.down) {
    const r = on('formA', card(doc.formA).querySelector('.bs-sv-remember'));
    add('tag', { x: r.x + r.w - 190, y: r.y - 30 }, env(t, E.saved, E.down), seg(t, E.saved, E.saved + .3)).textContent = '✓ Saved on your device';
  }
}

// ---------- cursor and taps ----------
const centre = r => [r.x + r.w / 2, r.y + r.h / 2];
const mid = (id, el, dx = 0, dy = 0) => () => { const [x, y] = centre(on(id, el())); return [x + dx, y + dy]; };
const at = (x, y) => () => [x, y];
function cursorPlan() {
  const pick = i => () => card(doc.card).querySelectorAll('.bs-sv-pick')[i];
  const opt = (q, k) => () => radio(doc.formA, q, k);
  // [arrive, where, tap?]
  return [
    [[0, at(450, 640)], [.55, mid('formA', opt(0, 1)), 1], [1.1, mid('formA', opt(1, 1)), 1], [1.65, mid('formA', opt(2, 0)), 1], [E.fillNow, at(480, 660)]],
    [[E.split + .45, at(470, 420)], [E.agree - .03, mid('card', pick(1), 8, 4), 1], [E.left - .02, mid('card', pick(5), 16, 4), 1], [E.right - .02, mid('card', pick(6), 16, 4), 1],
      [E.random - .02, mid('card', pick(7), 12, 4), 1], [E.merge, at(480, 420)]],
    [[E.demog + .45, at(440, 620)], [E.gender + .24, mid('formA', opt(GENDER, 0), 2, 3), 1], [E.age + .29, mid('formA', opt(AGE, 0), 2, 3), 1], [E.stuff + .5, at(440, 560)]],
    [[E.up + .6, at(430, 560)], [E.remember + .03, mid('formA', () => card(doc.formA).querySelector('.bs-sv-remember input'), 2, 2), 1], [E.remember + .8, at(440, 640)]],
    [[E.down + .35, at(440, 640)], [E.submit - .01, mid('formA', () => submitBtn(doc.formA), 18, 4), 1], [E.list, mid('formA', () => submitBtn(doc.formA), 18, 4)]]
  ];
}
let plan;
function cursorAt(t) {
  plan = plan || cursorPlan();
  const cur = $('#cursor');
  const run = plan.find(p => t >= p[0][0] && t <= p[p.length - 1][0] + .05);
  const fx = $('#fx'); fx.textContent = '';
  if (!run) { cur.style.opacity = '0'; return; }
  let i = 0; while (i < run.length - 2 && t >= run[i + 1][0]) i++;
  const [a, from] = run[i], [b, to] = run[i + 1];
  const x = io(seg(t, a + Math.min(.14, (b - a) * .25), b - .04));
  const p = from(), q = to();
  const tapped = run.filter(k => k[2] && t >= k[0] && t < k[0] + .45);
  const squash = tapped.length ? 1 - env(t, tapped[0][0] - .02, tapped[0][0] + .2, .08) * .16 : 1;
  cur.style.opacity = String(env(t, run[0][0], run[run.length - 1][0] + .05, .12));
  cur.style.transform = `translate(${mix(p[0], q[0], x) - 4}px, ${mix(p[1], q[1], x) - 3}px) scale(${squash})`;
  for (const [when, where] of tapped) {
    const k = seg(t, when, when + .42), [cx, cy] = where(), r = 8 + out(k) * 34;
    const ring = document.createElement('div'); ring.className = 'ripple';
    Object.assign(ring.style, { left: `${cx - r}px`, top: `${cy - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, opacity: String(1 - k) });
    fx.append(ring);
  }
}

// ---------- words on screen ----------
const CHUNKS = [[0, 4], [5, 8], [9, 13], [14, 17], [18, 21], [22, 23], [24, 25], [26, 27], [28, 33], [34, 38], [39, 42], [43, 47], [48, 49], [50, 53], [54, 57], [58, 61], [62, 68], [69, 76], [77, 81], [82, 85], [86, 86]];
let capKey = -1;
function captions(t) {
  const cap = $('#cap');
  let n = -1;
  CHUNKS.forEach(([a], i) => { if (t >= words[a].t0 - .06) n = i; });
  const [a, b] = n < 0 ? [0, 0] : CHUNKS[n];
  if (n < 0 || t > words[b].t1 + .7) { cap.style.opacity = '0'; return; }
  if (n !== capKey) { capKey = n; cap.innerHTML = words.slice(a, b + 1).map(w => `<span>${w.w}</span>`).join(''); }
  [...cap.children].forEach((s, i) => {
    const w = words[a + i], next = words[a + i + 1];
    s.className = t >= w.t0 - .03 && (i === b - a || t < next.t0 - .03) ? 'on' : t < w.t0 - .03 ? 'later' : '';
  });
  const k = out(seg(t, words[a].t0 - .06, words[a].t0 + .14));
  cap.style.opacity = String(k); cap.style.transform = `translateY(${(1 - k) * 12}px)`;
}

// ---------- headline, brand, chip, end card ----------
function chrome_(t) {
  const show = (el, o, y = 0, s = 1) => { el.style.opacity = String(o); el.style.transform = `translateY(${y}px) scale(${s})`; };
  show($('#h1'), 1 - seg(t, E.fillNow - .12, E.fillNow + .06), -seg(t, E.fillNow - .12, E.fillNow + .06) * 30);
  const h2 = back(seg(t, E.fillNow, E.fillNow + .35));
  show($('#h2'), t >= E.fillNow ? (1 - seg(t, E.logo - .15, E.logo + .05)) : 0, 0, .8 + .2 * h2);
  const lock = back(seg(t, E.logo, E.logo + .45));
  show($('#lock'), seg(t, E.logo, E.logo + .2) * (1 - seg(t, E.demo - .25, E.demo)), -seg(t, E.demo - .25, E.demo) * 40, .7 + .3 * lock);

  const chips = [[E.agree, E.left - .03, 'Agree, for all of them'], [E.left, E.right - .03, '↘ Left diagonal'], [E.right, E.random - .03, '↙ Right diagonal'],
    [E.random, E.merge, '⇄ Random'], [E.merge + .1, E.demog, '✓ 28 ratings, done'], [E.demog + .2, E.up, 'Gender, age and the rest'],
    [E.up, E.tick, 'Fill it just once'], [E.tick, E.saved - .05, 'Tick “Remember”'], [E.saved, E.down, '✓ Saved on your device'],
    [E.down + .3, E.list + .2, 'Press Submit'], [E.list + .3, E.next + .2, 'Next form, by itself'], [E.fill2, E.prev, '✓ Filled the same way'], [E.prev + .1, E.end - .05, '✓ Gender and age too']];
  const c = chips.find(([a, b]) => t >= a && t < b), chip = $('#chip');
  if (c) {
    chip.firstElementChild.textContent = c[2];
    const k = back(seg(t, c[0], c[0] + .28));
    show(chip, seg(t, c[0], c[0] + .1), 0, .65 + .35 * k);
  } else chip.style.opacity = '0';
  $('#brand').style.opacity = String(c ? 0 : seg(t, E.demo, E.demo + .35) * (1 - seg(t, E.end - .2, E.end)));

  const end = $('#end');
  end.style.opacity = t >= E.end ? '1' : '0';
  const rise = (id, at, pop) => { const el = $(id), k = seg(t, at, at + .45); show(el, out(k), (1 - out(k)) * 34, pop ? .6 + .4 * back(k) : 1); };
  rise('#e1', E.end + .05, true); rise('#e2', E.end + .18); rise('#e3', E.end + .34); rise('#e4', E.end + .62); rise('#e5', E.end + .76);
  rise('#e6', E.end + .95, true); rise('#e7', E.thoughts, true); rise('#e8', E.end + 1.2);
  const beat = t > E.end + 1.4 ? Math.pow(Math.max(0, Math.sin((t - E.end) * 4.2)), 6) : 0;
  $('#bio').style.transform = `scale(${1 + beat * .07})`;
  $('#count').textContent = `${Math.round(2000 * out(seg(t, E.end + .76, E.end + 1.7))).toLocaleString('en-US')}+`;
}

// confetti only where it covers no words of the form: the end card
function confetti(t) {
  const fx = $('#fx');
  for (const [at, cx, cy, n] of [[E.end + .1, 270, 190, 70], [E.thanks, 270, 640, 30]]) {
    const k = t - at;
    if (k < 0 || k > 1.3) continue;
    for (let i = 0; i < n; i++) {
      const r = v => { const x = Math.sin(i * 127.1 + v * 311.7 + at) * 43758.5453; return x - Math.floor(x); };
      const angle = r(1) * Math.PI * 2, speed = 120 + r(2) * 260;
      const bit = document.createElement('div'); bit.className = 'bit';
      Object.assign(bit.style, {
        left: `${cx + Math.cos(angle) * speed * out(clamp(k / 1.1))}px`, top: `${cy + Math.sin(angle) * speed * out(clamp(k / 1.1)) + 190 * k * k}px`,
        background: ['#f2b84b', '#2f5bea', '#22b06c', '#ff6b8a', '#ffffff'][i % 5], opacity: String(1 - seg(k, .75, 1.3)), transform: `rotate(${r(3) * 360 + k * 500 * (r(4) - .5)}deg)`
      });
      fx.append(bit);
    }
  }
}

function background(t) {
  const a = 30 + Math.sin(t * .35) * 14, b = 70 + Math.cos(t * .28) * 14;
  $('#bg').style.background = `radial-gradient(420px 420px at ${a}% 14%, rgba(47,91,234,.55), transparent 70%), radial-gradient(460px 460px at ${b}% 82%, rgba(122,76,230,.34), transparent 70%), linear-gradient(180deg, #0b1d40, #06102a)`;
  $('#grid').style.transform = `translateY(${-(t * 6) % 26}px)`;
  let f = 0;
  for (const [at, peak] of [[E.fillNow, .5], [E.end, .35]]) f = Math.max(f, t >= at ? peak * (1 - seg(t, at, at + .28)) : 0);
  $('#flash').style.opacity = String(f);
}

window.__frame = function (t) {
  layout(t);
  pages(t);
  background(t);
  chrome_(t);
  cursorAt(t);
  marks(t);
  confetti(t);
  captions(t);
};

// the sound effects sit on the same times as the picture
window.__sfx = function () {
  const list = [];
  const add = (kind, at, gain = 0) => list.push({ id: `${kind}${list.length}`, kind, at: Math.round(Math.max(0, at) * 1000) / 1000, gain });
  [.55, 1.1, 1.65].forEach(t => add('tick', t, -4));
  add('riser', E.fillNow - 1.6, -10); add('hit', E.fillNow, -4); add('pop', E.logo, -3); add('whoosh', E.demo - .45, -7);
  add('swish', E.split - .1, -10);
  [E.agree, E.left, E.right, E.random].forEach(t => add('tick', t, -1));
  [0, 1, 2, 3, 4].forEach(i => add('pop', E.agree + i * .085, -16));
  add('whoosh', E.merge - .2, -9); add('ding', E.allDone, -11); add('swish', E.demog, -9);
  add('tick', E.gender + .25, -3); add('tick', E.age + .3, -3); add('swish', E.up, -9); add('tick', E.remember, -1); add('pop', E.saved, -5);
  add('swish', E.down, -9); add('tick', E.submit, 0); add('whoosh', E.list - .3, -9); add('ding', E.list + .2, -9); add('whoosh', E.next - .45, -8);
  [0, 1, 2, 3, 4].forEach(i => add('pop', E.fill2 + i * .09, -13));
  add('swish', E.prev, -10); add('pop', E.prev + .55, -8); add('whoosh', E.end - .5, -7); add('hit', E.end, -6); add('ding', E.end + .95, -12); add('pop', E.thoughts, -6);
  return list;
};
