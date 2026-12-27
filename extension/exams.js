(function (root) {
  'use strict';
  // "Exam mode": your next paper (when, which room, which seat) on the dashboards, from the CMS's Exam Seating Plan page.
  // The student does not have to open that page: see look() below.
  //
  // The portal shows the seating plan on its own page only, so Campuslit keeps a short note on this device: for each paper the course, the date, the
  // start time, the session, the room and the seat (row and column). Never the name, the enrollment number or the fee status, and it is never sent anywhere.
  //
  //   before the exams   the card counts down to the first paper; classes carry on as usual
  //   during the exams   from the day of the first paper to the day of the last one, "Next class" is paused (see pauses())
  //   after the last     "Exams done" until midnight; then the note is deleted, the card goes away and Next class is back
  //
  // Nothing here depends on the portal keeping its page open: the dates in the note decide. The portal gives a start time but no end time, so the length
  // comes from the type of exam: finals 2.5 hours, mid-terms 1.5 hours. "Now" is what the clock on this device shows, as in nextclass.js.
  const KEY = 'bahriaStudioExams';
  const PAGE = 'https://cms.bahria.edu.pk/Sys/Student/ExamSeatingPlan/ExamSeats';
  const MINUTE = 60000, HOUR = 3600000, DAY = 86400000, PKT = 5 * HOUR;
  const FINAL = 150, MID = 90;                        // minutes
  const MAX_PAPERS = 40, TEXT = 90;
  const PAST = 60 * DAY, AHEAD = 120 * DAY;           // a paper dated outside this, counted from the day the plan was saved, is a mistake and is left out
  const GAP = 10 * DAY;                               // papers further apart than this are two separate sets: classes run in between
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const NC = () => root.BahriaNextClass;

  const clip = (v, n = TEXT) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u00a0\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).replace(/[\ud800-\udbff]$/, '') : '');
  const known = (v, n) => { const t = clip(v, n); return /^(?:n\/?a|tba|tbd|nil|none|-+)$/i.test(t) ? '' : t; };
  const pad = n => String(n).padStart(2, '0');

  // ---- dates and times as the portal writes them ------------------------------------------------------------------------------------------
  // "28/12/2026" (day first) -> "2026-12-28", or ''.
  function parseDate(text) {
    const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(clip(text)); if (!m) return '';
    const out = m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
    return Number.isNaN(dayStart(out)) ? '' : out;
  }
  // "02:30 PM" -> 870 minutes, or null.
  function parseTime(text) {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?(?:m\.?)?$/i.exec(clip(text)); if (!m) return null;
    let h = Number(m[1]); const min = Number(m[2]);
    if (min > 59 || h > 23 || (m[3] && (h < 1 || h > 12))) return null;
    if (m[3]) h = h % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0);
    return h * 60 + min;
  }
  // "2026-12-28" -> the epoch at which that day begins in Pakistan, or NaN (31 February and friends).
  function dayStart(date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof date === 'string' ? date : ''); if (!m) return NaN;
    const utc = Date.UTC(+m[1], m[2] - 1, +m[3]), back = new Date(utc);
    return back.getUTCFullYear() === +m[1] && back.getUTCMonth() === m[2] - 1 && back.getUTCDate() === +m[3] ? utc - PKT : NaN;
  }
  const midnight = ms => Math.floor((ms + PKT) / DAY) * DAY - PKT;
  const lengthOf = type => (/mid/i.test(type) ? MID : FINAL);

  // ---- the note ---------------------------------------------------------------------------------------------------------------------------
  const empty = () => ({ v: 1, semester: '', type: '', savedAt: 0, grace: 0, slip: false, papers: [] });
  // Anything read from the page or from storage is checked: wrong types, impossible dates and oversized lists are dropped, never trusted.
  function sanitize(raw) {
    const out = empty();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    out.semester = clip(raw.semester, 40); out.type = clip(raw.type, 40);
    out.savedAt = Number.isFinite(raw.savedAt) && raw.savedAt > 0 && raw.savedAt < Date.UTC(2100, 0, 1) ? Math.floor(raw.savedAt) : 0;
    out.grace = Number.isInteger(raw.grace) && raw.grace > 0 && raw.grace <= 60 ? raw.grace : 0;
    out.slip = raw.slip === true;
    const seen = new Set();
    for (const p of (Array.isArray(raw.papers) ? raw.papers : []).slice(0, MAX_PAPERS * 2)) {
      if (!p || typeof p !== 'object' || out.papers.length >= MAX_PAPERS) continue;
      const title = clip(p.title), at = dayStart(p.date);
      if (!title || Number.isNaN(at) || !out.savedAt || at < out.savedAt - PAST || at > out.savedAt + AHEAD) continue;
      const start = Number.isInteger(p.start) && p.start >= 0 && p.start < 1440 ? p.start : null;
      const item = { title, date: p.date, start, session: known(p.session, 30), room: known(p.room, 30), row: known(p.row, 8), column: known(p.column, 8) };
      const id = [title, item.date, item.start].join('|');
      if (seen.has(id)) continue; seen.add(id);
      out.papers.push(item);
    }
    return out;
  }
  const samePlan = (a, b) => a.semester === b.semester && a.type === b.type;
  // What to keep after the seating plan page has been read (null: forget the note).
  // An old semester chosen in the page's list never replaces exams that are still going on. The same plan read again always does: rooms and dates change.
  function merge(previous, plan, now) {
    const prev = sanitize(previous), made = sanitize({ ...plan, savedAt: now });
    if (made.papers.length && endOfExams(made) > now) return made;
    if (prev.papers.length && samePlan(prev, made)) return null;
    return prev.papers.length ? prev : null;
  }

  // ---- where we are in the exams ----------------------------------------------------------------------------------------------------------
  // The papers in order, each with its start and end. One with a date but no time yet lasts, for our purposes, until the end of that day.
  function timeline(record) {
    const length = lengthOf(record.type) * MINUTE;
    return record.papers.map(p => {
      const day = dayStart(p.date), startMs = p.start === null ? day : day + p.start * MINUTE;
      return { paper: p, day, startMs, endMs: p.start === null ? day + DAY : startMs + length };
    }).sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  }
  const endOfExams = record => record.papers.reduce((last, p) => Math.max(last, dayStart(p.date) + DAY), 0);   // midnight after the last paper's day
  // The stretches of days taken by exams: [{ from, to }], whole days.
  function blocks(record) {
    const out = [];
    for (const { day } of timeline(record)) { const last = out[out.length - 1]; if (last && day - last.to < GAP) last.to = Math.max(last.to, day + DAY); else out.push({ from: day, to: day + DAY }); }
    return out;
  }
  const inside = (record, ms) => blocks(record).some(b => ms >= b.from && ms < b.to);
  // Should a class be kept off the screen? Yes on exam days, and also when the class it would announce falls on one (the evening before the first paper).
  function pausesFor(record, now, classStartMs) {
    const r = sanitize(record);
    return !!r.papers.length && (inside(r, now) || (Number.isFinite(classStartMs) && inside(r, classStartMs)));
  }
  // null when there is nothing to show; { over: true } when the note has done its job; { finished: true } on the rest of the last day; else the next paper.
  function progress(record, now) {
    const r = sanitize(record); if (!r.papers.length || !Number.isFinite(now)) return null;
    if (now >= endOfExams(r)) return { over: true };
    const list = timeline(r), left = list.filter(p => p.endMs > now), total = list.length;
    if (!left.length) return { finished: true, total };
    const pick = left[0], timed = pick.paper.start !== null;
    return { ...pick, timed, live: timed && pick.startMs <= now, offset: Math.round((pick.day - midnight(now)) / DAY), left: left.length, total, following: left[1] || null, record: r };
  }

  // ---- the words --------------------------------------------------------------------------------------------------------------------------
  const dateOf = ms => { const d = new Date(ms + PKT); return { week: DAYS[d.getUTCDay()], day: d.getUTCDate(), month: MONTHS[d.getUTCMonth()] }; };
  const longDay = ms => { const d = dateOf(ms); return d.week + ' ' + d.day + ' ' + d.month; };
  const shortDay = ms => { const d = dateOf(ms); return d.day + ' ' + d.month.slice(0, 3); };
  const nearDay = (offset, ms) => (offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : offset < 7 ? dateOf(ms).week : shortDay(ms));
  const clockOf = ms => NC().clock(Math.round((ms - midnight(ms)) / MINUTE));
  const roomOf = p => p.room.replace(/\s*-\s*/g, '-');              // "Q - 202" and "E-415" are written the same way
  const seatOf = p => [p.row && 'Row ' + p.row, p.column && 'Column ' + p.column].filter(Boolean).join(', ');
  function describe(s, now) {
    if (s.finished) return { state: 'done', badge: 'Done', title: 'Exams done', when: 'That was your last paper. Well done.', room: '', seat: '', notes: [], left: '', following: null };
    const p = s.paper, r = s.record, notes = [];
    const out = { title: p.title, room: roomOf(p) || 'Room not given yet', seat: seatOf(p), notes, left: s.left === 1 ? 'Last paper' : s.left + ' papers left', following: null };
    if (s.live) {
      const closes = s.startMs + r.grace * MINUTE;
      out.state = 'live'; out.badge = 'Now';
      out.when = 'Started at ' + clockOf(s.startMs) + ' · until about ' + clockOf(s.endMs);
      if (r.grace && now < closes) notes.push('Entry closes at ' + clockOf(closes) + '.');
    } else if (!s.timed) {
      out.state = s.offset === 0 ? 'soon' : 'later'; out.badge = nearDay(s.offset, s.day);
      out.when = longDay(s.day) + ' · time not given yet';
    } else if (s.offset === 0) {
      out.state = 'soon'; out.badge = 'Today';
      out.when = 'Starts in ' + NC().wait(s.startMs - now) + ' · ' + clockOf(s.startMs);
      if (r.grace) notes.push('Entry closes at ' + clockOf(s.startMs + r.grace * MINUTE) + '.');
      if (r.slip) notes.push('Bring your ID card and admit slip.');
    } else {
      out.state = 'later'; out.badge = nearDay(s.offset, s.day);
      out.when = longDay(s.day) + ' · ' + clockOf(s.startMs);
    }
    out.tag = /mid/i.test(r.type) ? 'Mid-term exam' : /final/i.test(r.type) ? 'Final exam' : 'Exam';
    if (p.session) out.when += ' · ' + p.session.replace(/\s*-\s*/g, ' ');
    const age = Math.max(0, Math.round((midnight(now) - midnight(r.savedAt)) / DAY));
    if (age && !s.live && s.offset <= 1) notes.push('Saved ' + (age === 1 ? 'yesterday' : age + ' days ago') + ': check the room again before you go.');
    out.stale = age > 0;
    if (s.following) out.following = { title: s.following.paper.title, day: nearDay(Math.round((s.following.day - midnight(now)) / DAY), s.following.day), at: s.following.paper.start === null ? '' : clockOf(s.following.startMs) };
    return out;
  }

  // ---- reading the portal's page ----------------------------------------------------------------------------------------------------------
  const TABLE = '#BodyPH_studentExamSeats_gvExamSeats';
  const cellText = n => clip(n ? n.textContent : '');
  // Columns are found by their heading, not their place. Returns null when this is not a seating plan that can be read.
  // { semester, type, grace, slip, papers, rows: [{ tr, cells: { surveys, defaulter }, paper or null }] }
  function readPage(doc) {
    const table = doc.querySelector(TABLE); if (!table) return null;
    const heads = [...table.querySelectorAll('thead th')].map(th => cellText(th).toLowerCase()), at = name => heads.indexOf(name);
    const col = { title: at('title'), date: at('date'), time: at('start time'), session: at('session'), room: at('room'), row: at('row'), column: at('column'), surveys: at('surveys'), defaulter: at('fee defaulter') };
    if (col.title < 0 || col.date < 0 || col.time < 0) return null;
    const rows = [...table.querySelectorAll('tbody > tr')].filter(tr => tr.children.length === heads.length).map(tr => {
      const td = key => (col[key] < 0 ? null : tr.children[col[key]]), title = cellText(td('title')), date = parseDate(cellText(td('date')));
      const paper = title && date ? { title, date, start: parseTime(cellText(td('time'))), session: cellText(td('session')), room: cellText(td('room')), row: cellText(td('row')), column: cellText(td('column')) } : null;
      return { tr, paper, title, cells: { surveys: td('surveys'), defaulter: td('defaulter') } };
    });
    const chosen = id => { const s = doc.getElementById(id); return s && s.selectedOptions && s.selectedOptions[0] ? cellText(s.selectedOptions[0]) : ''; };
    const rules = clip((doc.getElementById('BodyPH_studentExamSeats_modalInstructions') || {}).textContent || '', 8000);
    const grace = /after (\d{1,2}) minutes? of (?:the )?start time/i.exec(rules);   // the portal's own rule, said back only if it is on the page
    return {
      semester: chosen('BodyPH_ddlSemesterIDFilter') || cellText(doc.getElementById('BodyPH_studentExamSeats_lblOfferedSemester')), type: chosen('BodyPH_ddlExamTypeFilter'),
      grace: grace ? Number(grace[1]) : 0, slip: /admit slip/i.test(rules), papers: rows.map(r => r.paper).filter(Boolean), rows
    };
  }

  // ---- the note on this device ------------------------------------------------------------------------------------------------------------
  const api = () => root.browser || root.chrome;
  const area = () => { const a = api(); return a && a.storage && a.storage.local ? a.storage.local : null; };
  const io = {
    async read() { const a = area(); return a ? sanitize((await a.get(KEY))[KEY]) : empty(); },
    async write(record) { const a = area(); if (!a) return; if (record) await a.set({ [KEY]: sanitize(record) }); else await a.remove(KEY); },
    async forget(all) { const a = area(); if (a) await a.remove(all ? [KEY, LOOK_KEY] : KEY); }
  };

  // ---- looking at the seating plan without waiting for the student to open it -------------------------------------------------------------
  // Most students print their plan once and never open the page again. So when a signed-in portal page is open, Campuslit asks the CMS for that one page
  // (the same address the student would open, with the student's own sign-in) and reads it as above. On the CMS the page script asks; on the LMS, which may not
  // read the CMS, the background worker does. Only when a look happened, and how it went, is kept: { at, state, hint }.
  const LOOK_KEY = 'bahriaStudioExamLook';
  // ok: papers are coming; none: signed in, no plan (or exams over); out: not signed in to the CMS; fail: no answer (or a look that was cut short)
  const LOOK_WAIT = { cms: { ok: 2 * HOUR, none: 6 * HOUR, out: 2 * MINUTE, fail: 2 * MINUTE }, lms: { ok: 2 * HOUR, none: 6 * HOUR, out: HOUR, fail: 10 * MINUTE } };
  const cleanLook = raw => { const r = raw && typeof raw === 'object' ? raw : {}; return { at: Number.isFinite(r.at) && r.at > 0 ? r.at : 0, state: ['ok', 'none', 'out', 'fail'].includes(r.state) ? r.state : '', hint: r.hint === true }; };
  // fresh: the student has just signed in to the CMS, so what is kept may be old, or on a shared computer someone else's
  function lookDue(raw, now, site, fresh) {
    const l = cleanLook(raw);
    if (!l.at || !l.state || l.at > now) return true;
    return now - l.at >= (fresh ? 20000 : LOOK_WAIT[site === 'cms' ? 'cms' : 'lms'][l.state]);
  }
  // The end-of-semester exam weeks. Only then does the LMS mention that the CMS has to be opened once (see hintWanted).
  const examWeeks = now => { const d = new Date(now + PKT), m = d.getUTCMonth() + 1, day = d.getUTCDate(); return (m === 12 && day >= 20) || (m === 1 && day <= 15); };
  function seatsUrl() { const l = root.location; return l && l.hostname === 'cms.bahria.edu.pk' ? l.origin + new URL(PAGE).pathname : ''; }
  async function askCms() {
    const safe = seatsUrl(); if (!safe) return null;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
    try { const res = await fetch(safe, { credentials: 'same-origin', cache: 'no-store', signal: ctl.signal }); return { ok: res.ok, url: res.url || safe, text: (await res.text()).slice(0, 2000000) }; }
    catch (e) { return null; } finally { clearTimeout(timer); }
  }
  async function askWorker() {
    try { const r = await api().runtime.sendMessage({ bsExams: 'seats' }); return r && r.done === true && typeof r.text === 'string' ? { ok: r.ok === true, url: String(r.url || ''), text: r.text } : null; } catch (e) { return null; }
  }
  // -> 'ok' | 'none' | 'out' | 'fail', after keeping what was read
  async function readAnswer(res) {
    if (!res) return 'fail';
    const N = root.BahriaNotify;
    if (N && !N.signedIn('cms', res.text, res.url)) return res.ok ? 'out' : 'fail';
    if (!res.ok) return 'fail';
    const plan = readPage(new root.DOMParser().parseFromString(res.text, 'text/html'));      // a parsed copy: nothing in it runs or loads
    if (!plan) return 'none';                                                                // the portal closes this page outside exams: what is kept stays
    await remember(plan);
    return state.record && state.record.papers.length ? 'ok' : 'none';
  }
  async function look(site, fresh) {
    const a = area(); if (!a || !state.on || state.looking) return;
    state.looking = true; state.site = site;
    try {
      await ready();
      const kept = cleanLook((await a.get(LOOK_KEY))[LOOK_KEY]); state.look = kept;
      if (!lookDue(kept, Date.now(), site, fresh)) { paint(); return; }
      const at = Date.now(); await a.set({ [LOOK_KEY]: { ...kept, at, state: 'fail' } });     // said first, so other tabs do not ask as well
      const result = await readAnswer(await (site === 'cms' ? askCms() : askWorker()));
      if (!state.on) return;                                                                  // switched off meanwhile: nothing is kept
      const hint = cleanLook((await a.get(LOOK_KEY))[LOOK_KEY]).hint;
      state.look = { at, state: result, hint }; await a.set({ [LOOK_KEY]: state.look }); state.version++; paint();
    } catch (e) { /* tried again later */ } finally { state.looking = false; }
  }
  const hintWanted = now => state.on && state.loaded && state.site === 'lms' && !!(state.opts && state.opts.link) && !!state.look && state.look.state === 'out' && !state.look.hint && examWeeks(now);

  // ---- one shared state per page ----------------------------------------------------------------------------------------------------------
  // The card, the Next class card and the Time Table page all look at the same note, so they can never disagree.
  const state = { on: true, record: null, loaded: false, loading: null, subscribed: false, timer: 0, watchers: new Set(), node: null, sig: '', version: 0, opts: null, forgot: false, look: null, looking: false, site: '' };
  const nowMs = () => NC().clockNow();
  function changed() { state.version++; state.watchers.forEach(fn => { try { fn(); } catch (e) { /* the others carry on */ } }); paint(); }
  function take(record) {
    state.record = record; state.loaded = true;
    const s = progress(record, nowMs());
    if (s && s.over) { state.record = empty(); io.forget().catch(() => { /* tried again on the next page */ }); }   // the exams are over: the note has done its job
    changed();
  }
  function ready() {
    if (!state.loading) state.loading = io.read().catch(() => empty()).then(take);
    if (!state.subscribed) {
      state.subscribed = true; const a = api();
      if (a && a.storage && a.storage.onChanged) a.storage.onChanged.addListener((changes, name) => { if (name === 'local' && changes[KEY]) { state.record = sanitize(changes[KEY].newValue); state.loaded = true; changed(); } if (name === 'local' && changes[LOOK_KEY]) { state.look = cleanLook(changes[LOOK_KEY].newValue); state.version++; paint(); } });
    }
    if (!state.timer) state.timer = setInterval(() => { if (!root.document || !root.document.hidden) { if (state.loaded && (progress(state.record, nowMs()) || {}).over) take(state.record); else changed(); if (state.site && !(state.look && !lookDue(state.look, Date.now(), state.site))) look(state.site); } }, 30000);
    return state.loading;
  }
  // Turned off in settings: the note is forgotten (once) and nothing is paused.
  function power(on) {
    if (state.on === on && (on || state.forgot)) return;
    state.on = on;
    if (on) state.forgot = false; else { state.forgot = true; state.record = empty(); state.look = null; io.forget(true).catch(() => {}); }
    changed();
  }
  const isLoaded = () => !state.on || state.loaded;
  const pauses = classStartMs => state.on && state.loaded && pausesFor(state.record, nowMs(), classStartMs);
  const watch = fn => { state.watchers.add(fn); if (area()) ready(); else state.loaded = true; };
  // The page has been read: keep the note up to date.
  function remember(plan) {
    if (!state.on || !area()) return Promise.resolve();
    return io.read().then(previous => { const next = merge(previous, plan, nowMs()); state.record = next || empty(); state.loaded = true; changed(); return io.write(next); });
  }

  // ---- the card ---------------------------------------------------------------------------------------------------------------------------
  function mk(doc, tag, cls, text) { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function fill(doc, node, s, now, link) {
    const d = describe(s, now);
    node.replaceChildren(); node.dataset.state = d.state;
    const main = mk(doc, 'div', 'bs-next-main');
    if (d.tag) main.append(mk(doc, 'span', 'bs-exam-tag', d.tag));   // so nobody takes it for a class
    main.append(mk(doc, 'b', '', d.title), mk(doc, 'span', 'bs-next-when', d.when));
    if (d.room) { const seat = mk(doc, 'div', 'bs-exam-seat'); seat.append(mk(doc, 'strong', '', d.room)); if (d.seat) seat.append(mk(doc, 'span', '', d.seat)); main.append(seat); }
    if (d.notes.length) main.append(mk(doc, 'small', d.stale ? 'bs-next-old' : '', d.notes.join(' ')));
    node.append(mk(doc, 'div', 'bs-next-badge', d.badge), main);
    if (d.left || link) {
      const side = mk(doc, 'div', 'bs-next-then');
      if (d.following) side.append(mk(doc, 'span', '', 'Then'), mk(doc, 'b', '', [d.following.day, d.following.at].filter(Boolean).join(', ')), mk(doc, 'small', '', d.following.title));
      if (d.left) side.append(mk(doc, 'small', 'bs-exam-left', d.left));
      if (link && d.left) { const a = mk(doc, 'a', 'bs-exam-link', 'Seating plan'); a.href = link; side.append(a); }
      if (side.childNodes.length) node.append(side);
    }
    node.setAttribute('aria-label', d.state === 'done' ? d.title : 'Your next paper: ' + [d.title, d.when, d.room, d.seat].filter(Boolean).join('. '));
  }
  // On the LMS, in exam weeks, when nobody is signed in to the CMS: say how to get the card, once, with a way to hide it.
  function fillHint(doc, node) {
    node.replaceChildren(); node.dataset.state = 'hint'; node.setAttribute('aria-label', 'Exam mode');
    const main = mk(doc, 'div', 'bs-next-main'), side = mk(doc, 'div', 'bs-next-actions'), open = mk(doc, 'a', 'bs-next-btn', 'Open the CMS'), hide = mk(doc, 'button', 'bs-next-hide', 'Hide');
    main.append(mk(doc, 'b', '', 'Got exams? See your next paper here'), mk(doc, 'span', 'bs-next-when', 'Sign in to the CMS once and your papers, rooms and seats show here too.'));
    open.href = 'https://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx'; hide.type = 'button';
    hide.addEventListener('click', () => { const a = area(); state.look = { ...cleanLook(state.look), hint: true }; state.version++; paint(); if (a) a.set({ [LOOK_KEY]: state.look }).catch(() => {}); });
    side.append(open, hide); node.append(main, side);
  }
  // Drawn again only when what it shows may have changed (see nextclass.js: redrawing on every page change would swallow clicks).
  function paint() {
    const o = state.opts; if (!o) return;
    const now = nowMs(), s = state.on && state.loaded ? progress(state.record, now) : null;
    const hint = (!s || s.over) && hintWanted(now);
    if ((!s || s.over) && !hint) { if (state.node) { state.node.remove(); state.node = null; } return; }
    if (!state.node || !state.node.isConnected) {
      if (state.node) state.node.remove();
      const node = mk(o.doc, 'section', 'bs-next bs-exam'); node.setAttribute('role', 'region');
      if (!o.place(node)) { state.node = null; return; }
      state.node = node; state.sig = '';
    }
    const sig = state.version + ':' + Math.floor(now / 15000);
    if (sig === state.sig && state.node.childNodes.length) return;
    state.sig = sig; if (hint) fillHint(o.doc, state.node); else fill(o.doc, state.node, s, now, o.link);
  }
  // opts: { place(node) -> true when the card was put on the page, link: address of the seating plan or null }. Safe to call again and again.
  function mount(doc, opts) {
    if (!area() || !doc || !opts) return;
    state.opts = { doc, ...opts }; if (state.on) ready(); paint();
  }
  function unmount() { clearInterval(state.timer); state.timer = 0; if (state.node) state.node.remove(); state.node = null; state.opts = null; state.sig = ''; }

  root.BahriaExams = { KEY, LOOK_KEY, lookDue, examWeeks, look, PAGE, FINAL, MID, TABLE, empty, sanitize, parseDate, parseTime, dayStart, lengthOf, merge, timeline, blocks, endOfExams, pausesFor, progress, describe, readPage, roomOf, seatOf, longDay, io, ready, power, isLoaded, pauses, watch, remember, mount, unmount, now: nowMs };
})(globalThis);
