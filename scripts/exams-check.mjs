// End-to-end check of exam mode with the real built extension (dist/chrome) in real Chrome.
//   npm run build && node scripts/exams-check.mjs        (screenshots land in artifacts/exams-*.png)
// Fake portals serve invented pages: the sample dashboards and time table, and a seating plan built like the portal's own page with dates counted from today.
// Nothing here touches a real university site.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { readFile, writeFile, mkdir, readdir, cp } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const built = path.resolve(process.env.EXT_DIR || 'dist/chrome'), previewRoot = path.resolve('extension'), artifacts = path.resolve('artifacts');
const executable = process.env.STUDIO_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
await mkdir(artifacts, { recursive: true });
// The worker asks for https addresses and the fake portals here speak plain http, so a copy is used in which only that differs.
const extDir = path.join(artifacts, 'exams-extension'); await cp(built, extDir, { recursive: true, force: true });
for (const f of ['background.js', 'manifest.json']) { const file = path.join(extDir, f); await writeFile(file, (await readFile(file, 'utf8')).replace(/https:\/\/(cms|lms)\.bahria/g, 'http://$1.bahria').replace('/^https:\\/\\/(?:lms', '/^http:\\/\\/(?:lms')); }
const portal = { plan: 'labs', signedIn: true, asked: 0 };       // what the seating plan page answers when Campuslit asks for it
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = 86400000, PKT = 5 * 3600000, pad = n => String(n).padStart(2, '0');
const local = (d = new Date()) => d.getTime() - d.getTimezoneOffset() * 60000 - PKT;                       // the clock face, as the extension reads it
const ymd = offset => { const d = new Date(local() + PKT + offset * DAY); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
const dmy = offset => ymd(offset).split('-').reverse().join('/');

// ---- the seating plan page: the portal's structure, invented people and rooms ----
// plan: { semester, type, rows: [[title, day offset or null, time, room, row, column, defaulter, survey]] }
function seating(plan) {
  const cell = v => `<td>${v === null || v === undefined ? '&nbsp;' : v}</td>`;
  const rows = plan.rows.map(([title, day, time, room, row, column, owing, survey], i) => `<tr${day !== null && day < 0 ? ' style="text-decoration: line-through;"' : ''}>${[i + 1, title, 'BSE-5 (B) Morning', day === null ? null : dmy(day), day === null ? null : 'Session - III', time, room || 'N/A', row || 'N/A', column || 'N/A', 'N/A', owing || 'No', survey || 'Completed'].map(cell).join('')}</tr>`).join('');
  const heads = ['#', 'Title', 'Class', 'Date', 'Session', 'Start Time', 'Room', 'Row', 'Column', 'Status', 'Fee Defaulter', 'Surveys'].map(h => `<th scope="col">${h}</th>`).join('');
  return `<div id="pageHeading"><h1 id="pageTitle_h1">Exam Seating Plan</h1></div><div class="container-fluid"><div id="pageAlerts_up"></div>
  <div class="form-inline"><div class="form-group"><label>Semester:</label><select id="BodyPH_ddlSemesterIDFilter" class="form-control"><option selected>${plan.semester}</option></select></div><div class="form-group"><label>Exam Type:</label><select id="BodyPH_ddlExamTypeFilter" class="form-control"><option selected>${plan.type}</option></select></div></div>
  <table class="table table-bordered studentInfo"><caption>Student Information</caption><tbody><tr><th>Enrollment</th><td><span id="BodyPH_studentExamSeats_lbEnrollment">SECRET-ENROLLMENT</span></td><th>Name</th><td><span id="BodyPH_studentExamSeats_lblName">SECRET NAME</span></td></tr></tbody></table>
  <div class="table-responsive"><div><table class="table-bordered table-striped table-hover table AspireGridView" id="BodyPH_studentExamSeats_gvExamSeats"><caption>Exam Seating Plan</caption><thead><tr>${heads}</tr></thead><tbody>${rows}</tbody></table></div></div>
  <div class="modal fade" id="BodyPH_studentExamSeats_modalInstructions" style="display:none"><ol><li>You must wear university I.D. card around the neck and must have your admit slips.</li><li>Students will not be allowed to sit in the Exam after 5 minutes of start time.</li></ol></div></div>`;
}
const LABS = [['Networks Lab', null], ['AI Lab', null]];
const PLANS = {
  now: { semester: 'Fall-2026', type: 'Final-Term', rows: [...LABS, ['Computer Networks', -1, '02:30 PM', 'Q - 309', 3, 6], ['Software Construction', 1, '02:30 PM', 'Q - 202', 4, 1], ['Artificial Intelligence', 2, '02:30 PM', 'E-415', 3, 1], ['Media Studies', 4, '02:30 PM', 'E-307', 1, 3, 'Yes', 'Pending']] },
  moved: { semester: 'Fall-2026', type: 'Final-Term', rows: [...LABS, ['Computer Networks', -1, '02:30 PM', 'Q - 309', 3, 6], ['Software Construction', 1, '09:00 AM', 'E - 101', 2, 2], ['Artificial Intelligence', 2, '02:30 PM', 'E-415', 3, 1]] },
  old: { semester: 'Spring-2026', type: 'Final-Term', rows: [['Old Course', -180, '02:30 PM', 'Z-1', 1, 1]] },
  labs: { semester: 'Fall-2026', type: 'Final-Term', rows: LABS }
};
const ROUTES = { 'cms.bahria.edu.pk': { '/Sys/Student/Dashboard.aspx': 'preview/cms/dashboard.html', '/Sys/Student/CourseRegistration/TimeTable.aspx': 'preview/cms/timetable.html', '/Sys/Student/ExamSeatingPlan/ExamSeats': 'preview/cms/timetable.html' }, 'lms.bahria.edu.pk': { '/Student/Dashboard.php': 'preview/lms/dashboard.html' } };
const swapContent = (html, content) => html.replace(/<div id="pageHeading">[\s\S]*?(?=<footer id="footer">)/, () => content + '</div></div> ');
const server = http.createServer(async (req, res) => {
  try {
    const host = (req.headers.host || '').split(':')[0], url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname), route = ROUTES[host] && ROUTES[host][p];
    if (route) {
      const site = host.startsWith('cms') ? 'cms' : 'lms';
      let html = (await readFile(path.join(previewRoot, route), 'utf8')).replace(/<link rel="stylesheet" href="\.\.\/\.\.\/[a-z]+\.css">/g, '').replace(/<script src="\.\.\/[^"]*" defer[^>]*><\/script>/g, '').replace('<head>', '<head><base href="/preview/' + site + '/">');
      if (p.endsWith('/ExamSeats') && !url.search) {
        portal.asked++;
        if (!portal.signedIn) { res.statusCode = 302; res.setHeader('location', '/Logins/Student/Login.aspx'); return res.end(); }
        if (portal.plan === 'closed') { res.statusCode = 302; res.setHeader('location', '/Sys/Student/Dashboard.aspx'); return res.end(); }
      }
      if (p.endsWith('/ExamSeats')) html = url.searchParams.get('closed') ? await readFile(path.join(previewRoot, 'preview/cms/dashboard.html'), 'utf8') : swapContent(html, seating(PLANS[url.searchParams.get('plan') || portal.plan]));
      if (p.endsWith('/TimeTable.aspx')) {
        const today = '<div class="tt"><div class="tt-card"><div class="tt-card-head"><h3><span id="ttTodayTitle">Today</span></h3><span id="ttTodaySub"></span></div><div class="tt-card-body"><div class="tt-today" id="ttToday"><div class="tt-empty">No classes today. Your next class is Probe on Monday.</div></div></div></div><div class="tt-card"><div class="tt-legend" id="ttLegend">Courses</div></div></div>';
        html = html.replace(/<div class="table-responsive"><table id="timeTable">[\s\S]*?<\/table><\/div>/, today);
      }
      if (p.endsWith('/Dashboard.aspx') && url.searchParams.get('portal')) html = swapContent(html, await readFile(path.resolve('tests/fixtures/portal-dashboard-new.html'), 'utf8'));
      res.setHeader('content-type', types['.html']); return res.end(html);
    }
    if (p === '/Logins/Student/Login.aspx') { res.setHeader('content-type', types['.html']); return res.end('<!doctype html><title>Student Login</title><form><input type="password"></form><a id="in" href="/Sys/Student/Dashboard.aspx">in</a>'); }
    if (p.startsWith('/preview/') || p.startsWith('/fonts/')) {
      const file = path.resolve(previewRoot, '.' + p); if (!file.startsWith(previewRoot + path.sep)) { res.statusCode = 403; return res.end(); }
      res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream'); return res.end(await readFile(file));
    }
    res.statusCode = 404; res.end('not found');
  } catch { res.statusCode = 404; res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// ---- Chrome ----
const stamp = Date.now(), profile = path.join(artifacts, 'exams-profile-' + stamp), downloads = path.join(artifacts, 'exams-downloads-' + stamp); await mkdir(downloads, { recursive: true });
const chrome = spawn(executable, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--enable-unsafe-extension-debugging', '--remote-debugging-pipe', '--remote-debugging-port=0', '--remote-allow-origins=*',
  '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable', `--host-resolver-rules=MAP cms.bahria.edu.pk 127.0.0.1:${port}, MAP lms.bahria.edu.pk 127.0.0.1:${port}`, `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const waiting = new Map(); let buffer = '', pipeSeq = 0;
chrome.stdio[4].on('data', d => { buffer += d.toString(); let i; while ((i = buffer.indexOf('\0')) >= 0) { const m = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } } });
const pipeCall = (method, params = {}) => new Promise(r => { const id = ++pipeSeq; waiting.set(id, r); chrome.stdio[3].write(JSON.stringify({ id, method, params }) + '\0'); });
const tabs = []; let debugPort;
async function openTab(url) {
  const made = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURI(url)}`, { method: 'PUT' })).json(), ws = new WebSocket(made.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let seq = 0; const pending = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const w = pending.get(m.id); pending.delete(m.id); m.error ? w.no(Error(m.error.message)) : w.ok(m.result); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || '')); };
  const call = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; pending.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
  const waitFor = async (expression, label, ms = 10000) => { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await evaluate(expression); if (last) return last; } catch (e) { last = String(e).slice(0, 90); } await sleep(100); } throw Error('Timed out: ' + label + ' (last: ' + last + ')'); };
  const go = async to => { await call('Page.navigate', { url: to }); await sleep(250); await waitFor("document.readyState === 'complete' && !!document.documentElement.dataset.bahriaStudio", 'load ' + to); await sleep(350); };
  await call('Runtime.enable'); await call('Page.enable'); await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const tab = { call, evaluate, waitFor, go, errors, ws, url }; tabs.push(tab); await waitFor("document.readyState === 'complete'", 'load ' + url); return tab;
}
const shot = async (tab, name) => { await tab.call('Page.bringToFront'); await tab.evaluate('scrollTo(0, 0); 0'); await sleep(400); const r = await tab.call('Page.captureScreenshot', { format: 'png' }); await writeFile(path.join(artifacts, 'exams-' + name + '.png'), Buffer.from(r.data, 'base64')); };
const CMS = 'http://cms.bahria.edu.pk/Sys/Student/', LMS = 'http://lms.bahria.edu.pk/Student/Dashboard.php', SEATS = CMS + 'ExamSeatingPlan/ExamSeats', TT = CMS + 'CourseRegistration/TimeTable.aspx';
const SHOWN = "const shown = s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; }; const text = s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\\s+/g, ' ').trim() : ''; };";
const look = (tab, body) => tab.evaluate(`(() => { ${SHOWN} return ${body}; })()`);

try {
  for (let i = 0; i < 100 && !debugPort; i++) { try { debugPort = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; } catch { await sleep(100); } }
  await sleep(1000);
  const loaded = await pipeCall('Extensions.loadUnpacked', { path: extDir }); assert.ok(loaded.result?.id, 'Chrome refused the extension: ' + JSON.stringify(loaded).slice(0, 200));
  const options = await openTab(`chrome-extension://${loaded.result.id}/options.html`);
  const get = key => options.evaluate(`chrome.storage.local.get('${key}').then(d => JSON.stringify(d['${key}'] ?? null))`).then(JSON.parse);
  const put = (key, value) => options.evaluate(`chrome.storage.local.set({ ${key}: ${JSON.stringify(value)} }).then(() => 0)`);
  await put('bahriaStudioGuide', { v: 1, welcome: true, seen: ['attendance', 'assignments', 'timetable', 'search'] });
  // a class every day, late in the evening, so "Next class" always has something for today
  const classes = { v: 1, semester: 'Fall-2026', savedAt: local(), hint: false, events: [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, start: 1380, end: 1439, title: 'Daily Class', room: 'B-1', building: '', lab: false })) };
  await put('bahriaStudioTimetable', classes);
  const cms = await openTab(CMS + 'Dashboard.aspx'), lms = await openTab(LMS), seats = await openTab(SEATS + '?plan=labs'), tt = await openTab(TT);
  const CLASS = '.bs-next:not(.bs-exam)';
  const bothBack = async why => { for (const [name, tab] of [['CMS', cms], ['LMS', lms]]) { await tab.waitFor(`(() => { ${SHOWN} return shown('${CLASS}') && !document.querySelector('.bs-exam'); })()`, name + ': ' + why); assert.match(await look(tab, `text('${CLASS}')`), /Daily Class/); } };

  // 1. no exams known: everything as before
  await tt.waitFor("!!document.querySelector('.bs-tt-next')", 'time table drawn'); await sleep(600); await put('bahriaStudioTimetable', classes);   // opening the Time Table page refreshes the saved classes, as it should
  await bothBack('Next class shows when no seating plan is known'); assert.equal(await get('bahriaStudioExams'), null, 'a plan with labs only is not kept');
  await tt.waitFor("!!document.querySelector('.bs-tt-next')", 'time table drawn'); await sleep(400);
  assert.deepEqual(await look(tt, "[shown('.bs-tt-next'), shown('.tt-card:has(#ttToday)'), shown('.bs-exam')]"), [true, true, false]);
  await put('bahriaStudioTimetable', classes);
  console.log('no exams: dashboards and Time Table as before');

  // 2. the seating plan is opened: the note, the card, the rows
  await seats.go(SEATS + '?plan=now'); await seats.waitFor("!!document.querySelector('.bs-exam') && !!document.querySelector('.bs-exam-tools .bs-tt-export')", 'the seating plan gets its card and button');
  const note = await get('bahriaStudioExams');
  assert.equal(note.papers.length, 4); assert.deepEqual([note.semester, note.type, note.grace, note.slip], ['Fall-2026', 'Final-Term', 5, true]);
  assert.deepEqual(Object.keys(note.papers[0]).sort(), ['column', 'date', 'room', 'row', 'session', 'start', 'title']); assert.ok(!/SECRET|Yes|Pending/.test(JSON.stringify(note)), 'no name, enrollment, fee or survey status in the note');
  assert.deepEqual(await seats.evaluate("[...document.querySelectorAll('#BodyPH_studentExamSeats_gvExamSeats tbody tr')].map(r => r.getAttribute('data-bs-exam-row'))"), ['none', 'none', 'done', 'next', 'later', 'later']);
  assert.deepEqual(await seats.evaluate("[...document.querySelectorAll('#BodyPH_studentExamSeats_gvExamSeats tbody tr:last-child td')].slice(10).map(td => td.getAttribute('data-bs-status'))"), ['bad', 'warn'], 'a fee defaulter Yes is red, not green');
  assert.match(await look(seats, "text('.bs-exam-warn')"), /Surveys not completed: Media Studies\. Marked as fee defaulter: Media Studies/);
  assert.match(await look(seats, "text('.bs-exam')"), /Tomorrow ?Final exam ?Software Construction.*2:30 pm.*Q-202 ?Row 4, Column 1.*3 papers left/); await shot(seats, 'seating');
  const paint = await seats.evaluate("(() => { const of = k => { const c = getComputedStyle(document.querySelector('[data-bs-exam-row=' + k + '] td:nth-child(2)')); return { bg: c.backgroundColor, ink: c.color }; }; return { next: of('next'), later: of('later'), done: of('done'), none: of('none') }; })()");
  assert.notEqual(paint.next.bg, paint.later.bg, 'the next paper stands out'); assert.notEqual(paint.done.ink, paint.later.ink, 'papers that are over are dimmed'); assert.equal(paint.done.ink, paint.none.ink, 'and so are labs without a date');
  const list = await openTab('about:blank'); await list.call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await seats.evaluate("document.querySelector('.bs-exam-tools .bs-tt-export').click(); 0"); let file; for (let i = 0; i < 50 && !file; i++) { file = (await readdir(downloads)).find(f => f.endsWith('.ics')); await sleep(100); }
  assert.equal(file, 'campuslit-exams-Fall-2026-Final-Term.ics'); const ics = await readFile(path.join(downloads, file), 'utf8');
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 3); assert.ok(ics.includes('DTSTART;TZID=Asia/Karachi:' + ymd(1).replace(/-/g, '') + 'T143000')); assert.match(await look(seats, "text('.bs-exam-tools .bs-tt-exportmsg')"), /Downloaded 3 papers/);
  console.log('seating plan: note kept without private details, rows marked, fee and survey warnings, calendar file');

  // 3. the open pages follow without a reload, and Next class is off everywhere
  for (const [name, tab] of [['CMS', cms], ['LMS', lms]]) {
    await tab.waitFor(`(() => { ${SHOWN} return shown('.bs-exam') && !shown('${CLASS}'); })()`, name + ' dashboard switches to the exam card'); assert.match(await look(tab, "text('.bs-exam')"), /Software Construction.*Then ?.*2:30 pm ?Artificial Intelligence.*Seating plan/);
    assert.equal(await tab.evaluate("document.querySelector('.bs-exam-link').href"), 'https://cms.bahria.edu.pk/Sys/Student/ExamSeatingPlan/ExamSeats');
  }
  await tt.waitFor(`(() => { ${SHOWN} return shown('.bs-exam') && !shown('.bs-tt-next') && !shown('.tt-card:has(#ttToday)'); })()`, 'the Time Table page drops both next class lines');
  assert.equal(await look(tt, "shown('.bs-tt-list') && shown('.tt-card:has(#ttLegend)')"), true, 'the week itself stays');
  for (const [tab, url] of [[cms, CMS + 'Dashboard.aspx?portal=new'], [lms, LMS], [tt, TT]]) { await tab.go(url); await tab.waitFor("!!document.querySelector('.bs-exam')", 'after a reload'); assert.equal(await tab.evaluate("document.querySelectorAll('.bs-exam').length"), 1); assert.equal(await look(tab, `shown('${CLASS}') || shown('.bs-tt-next')`), false); }
  await shot(cms, 'cms'); await shot(lms, 'lms'); await shot(tt, 'timetable');
  await put('bahriaStudioTimetable', classes);
  console.log('exam days: card on both dashboards (old and new CMS) and the Time Table page, no next class anywhere');

  // 4. the plan changes; an old semester and a closed page change nothing
  await seats.go(SEATS + '?plan=moved'); await cms.waitFor("/E-101/.test(document.querySelector('.bs-exam').textContent) && /9:00 am/.test(document.querySelector('.bs-exam').textContent)", 'a new room and time reach the dashboard');
  await seats.go(SEATS + '?plan=old'); await sleep(500); assert.equal((await get('bahriaStudioExams')).papers[1].room, 'E - 101', 'an old semester does not replace current exams');
  await seats.go(SEATS + '?closed=1'); await sleep(500); assert.equal((await get('bahriaStudioExams')).papers.length, 3, 'the portal closing its page does not lose the note');
  await seats.go(SEATS + '?plan=labs'); await sleep(500); assert.equal(await get('bahriaStudioExams'), null, 'the same plan without dates is forgotten'); await bothBack('Next class is back when the plan is withdrawn');
  console.log('changed, old, closed and withdrawn plans');

  // 5. before the first paper both cards show; the exams end; the note goes away by itself
  const papers = offsets => ({ v: 1, semester: 'Fall-2026', type: 'Final-Term', savedAt: local(), grace: 5, slip: true, papers: offsets.map(([title, day, start]) => ({ title, date: ymd(day), start, session: 'Session - III', room: 'Q - 1', row: '1', column: '2' })) });
  await put('bahriaStudioExams', papers([['Far Paper', 5, 870]]));
  for (const tab of [cms, lms]) { await tab.waitFor(`(() => { ${SHOWN} return shown('.bs-exam') && shown('${CLASS}'); })()`, 'days before the first paper both cards show'); assert.equal(await tab.evaluate(`!!(document.querySelector('.bs-exam').compareDocumentPosition(document.querySelector('${CLASS}')) & 4)`), true, 'the exam card comes first'); }
  await lms.go(LMS); await lms.waitFor(`!!document.querySelector('.bs-exam') && !!document.querySelector('${CLASS}')`, 'both after a reload'); assert.equal(await lms.evaluate(`!!(document.querySelector('.bs-exam').compareDocumentPosition(document.querySelector('${CLASS}')) & 4)`), true, 'same order after a reload');
  const minutes = Math.floor((local() + PKT) % DAY / 60000);
  if (minutes > 155) { await put('bahriaStudioExams', papers([['Last Paper', 0, 0]])); await cms.waitFor("/Exams done/.test((document.querySelector('.bs-exam') || {}).textContent)", 'after the last paper'); assert.equal(await look(cms, `shown('${CLASS}')`), false, 'Next class waits until tomorrow'); }
  if (minutes > 5 && minutes < 1430) { await put('bahriaStudioExams', papers([['Live Paper', 0, minutes - 2], ['Another', 1, 870]])); await lms.waitFor("(document.querySelector('.bs-exam') || {dataset: {}}).dataset.state === 'live'", 'a paper that is on now'); assert.match(await look(lms, "text('.bs-exam')"), /Now ?Final exam ?Live Paper.*Entry closes at/); await shot(lms, 'live'); }
  await put('bahriaStudioExams', papers([['Gone', -1, 870]])); await cms.go(CMS + 'Dashboard.aspx'); await lms.go(LMS); await bothBack('the day after the last paper Next class is back');
  assert.equal(await get('bahriaStudioExams'), null, 'and the note has deleted itself');
  await tt.go(TT); await tt.waitFor(`(() => { ${SHOWN} return shown('.bs-tt-next') && shown('.tt-card:has(#ttToday)') && !document.querySelector('.bs-exam'); })()`, 'the Time Table page is as before'); await put('bahriaStudioTimetable', classes);
  console.log('before, during, last evening and after: Next class returns and the note deletes itself');

  // 6. the switch, the Forget button, and Campuslit switched off for the CMS
  await seats.go(SEATS + '?plan=now'); await cms.waitFor("!!document.querySelector('.bs-exam')", 'exams again');
  await options.waitFor("/Remembering 4 papers/.test(document.getElementById('remembered-exams').textContent)", 'settings say what is remembered');
  await options.evaluate("document.getElementById('exams').click(); document.getElementById('save').click(); 0"); await bothBack('switching exam mode off brings Next class back'); assert.equal(await get('bahriaStudioExams'), null, 'and forgets the note');
  await seats.go(SEATS + '?plan=now'); await sleep(400); assert.equal(await get('bahriaStudioExams'), null, 'nothing is kept while it is off');
  await options.evaluate("document.getElementById('exams').click(); document.getElementById('save').click(); 0"); await sleep(400); await seats.go(SEATS + '?plan=now'); await cms.waitFor("!!document.querySelector('.bs-exam')", 'on again');
  await options.waitFor("!document.getElementById('forget-exams').disabled", 'Forget is ready'); await options.evaluate("document.getElementById('forget-exams').click(); 0"); await bothBack('Forget brings Next class back');
  await seats.go(SEATS + '?plan=now'); await tt.waitFor("!!document.querySelector('.bs-exam')", 'exams once more');
  const prefs = await get('bahriaStudioPreferences'); await put('bahriaStudioPreferences', { ...prefs, cms: false }); await sleep(600);
  for (const tab of [seats, tt, cms]) assert.equal(await tab.evaluate("document.querySelectorAll('.bs-exam, .bs-exam-tools, [data-bs-exam-row], [data-bs-exam-off]').length"), 0, 'switched off, the portal page is exactly as it was');
  await put('bahriaStudioPreferences', { ...prefs, cms: true }); await seats.waitFor("!!document.querySelector('.bs-exam') && !!document.querySelector('[data-bs-exam-row=next]') && !!document.querySelector('.bs-exam-tools')", 'and back when switched on');
  console.log('settings switch, Forget, and switching the portal off');

  // 6b. nobody opens the seating plan: Campuslit reads it by itself
  const unasked = () => options.evaluate("chrome.storage.local.remove(['bahriaStudioExams', 'bahriaStudioExamLook']).then(() => 0)"), stamp2 = () => get('bahriaStudioExamLook');
  const aged = async (hours, extra) => { const l = await stamp2(); await put('bahriaStudioExamLook', { ...l, at: l.at - hours * 3600000, ...extra }); };
  const PROFILE = CMS + 'CourseRegistration/TimeTable.aspx';
  await seats.go(CMS + 'Dashboard.aspx'); await unasked(); portal.plan = 'now'; portal.asked = 0;
  await cms.go(CMS + 'Dashboard.aspx'); await cms.waitFor("/Software Construction/.test((document.querySelector('.bs-exam') || {}).textContent)", 'the CMS dashboard shows the next paper although the seating plan was never opened');
  assert.equal(await look(cms, `shown('${CLASS}')`), false, 'and no next class'); await lms.waitFor("!!document.querySelector('.bs-exam')", 'the open LMS dashboard follows');
  assert.equal((await stamp2()).state, 'ok'); assert.ok(!/SECRET|Pending/.test(JSON.stringify([await get('bahriaStudioExams'), await stamp2()])), 'nothing private is kept');
  await cms.go(CMS + 'Dashboard.aspx'); await cms.go(PROFILE); await lms.go(LMS); await sleep(700); assert.equal(portal.asked, 1, 'one request, not one per page');
  portal.plan = 'moved'; await aged(3); await cms.go(CMS + 'Dashboard.aspx'); await cms.waitFor("/E-101/.test(document.querySelector('.bs-exam').textContent)", 'a changed room arrives by itself');
  portal.plan = 'closed'; await aged(3); await cms.go(CMS + 'Dashboard.aspx'); await sleep(900); assert.equal((await stamp2()).state, 'none'); assert.equal((await get('bahriaStudioExams')).papers.length, 3, 'a closed page does not lose the note');
  // only the LMS is opened, with the CMS signed in
  await unasked(); portal.plan = 'now'; portal.asked = 0; for (const t of [cms, seats, tt]) await t.call('Page.navigate', { url: 'about:blank' });
  await lms.go(LMS); await lms.waitFor("/Software Construction/.test((document.querySelector('.bs-exam') || {}).textContent)", 'the LMS dashboard gets it through the worker'); assert.equal(portal.asked, 1); assert.equal(await look(lms, `shown('${CLASS}')`), false);
  // only the LMS, signed out of the CMS: in exam weeks one line says what to do; then signing in to the CMS fills it
  await unasked(); portal.signedIn = false; await lms.go(LMS); await sleep(900); assert.equal((await stamp2()).state, 'out'); assert.equal(await look(lms, `shown('${CLASS}')`), true, 'nothing is known, so classes carry on');
  const weeks = await options.evaluate("(() => { const d = new Date(), m = d.getMonth() + 1, x = d.getDate(); return (m === 12 && x >= 20) || (m === 1 && x <= 15); })()");
  assert.equal(await look(lms, "shown('.bs-exam')"), weeks); if (weeks) { assert.match(await look(lms, "text('.bs-exam')"), /Sign in to the CMS once/); await shot(lms, 'hint'); }
  portal.signedIn = true; await cms.go(CMS + 'Dashboard.aspx'); await sleep(300); await aged(0.1); await cms.go(CMS + 'Dashboard.aspx'); await lms.waitFor("/Software Construction/.test((document.querySelector('.bs-exam') || {}).textContent)", 'after the CMS sign-in the LMS card appears without a reload');
  if (weeks) { await unasked(); await put('bahriaStudioExamLook', { at: Date.now(), state: 'out', hint: false }); await lms.waitFor("!!document.querySelector('.bs-exam .bs-next-hide')", 'the line again'); await lms.evaluate("document.querySelector('.bs-exam .bs-next-hide').click(); 0"); await lms.waitFor("!document.querySelector('.bs-exam')", 'Hide hides it'); await lms.go(LMS); await sleep(500); assert.equal(await look(lms, "shown('.bs-exam')"), false, 'and it stays hidden'); }
  // a new sign-in on a shared computer: the plan is read again at once
  await unasked(); portal.plan = 'now'; await cms.go(CMS + 'Dashboard.aspx'); await cms.waitFor("!!document.querySelector('.bs-exam')", 'first student'); await aged(0.02); portal.plan = 'moved';
  await cms.call('Page.navigate', { url: 'http://cms.bahria.edu.pk/Logins/Student/Login.aspx' }); await cms.waitFor("!!document.getElementById('in')", 'sign-in page'); await cms.evaluate("document.getElementById('in').click(); 0"); await cms.waitFor("/E-101/.test((document.querySelector('.bs-exam') || {}).textContent)", 'the second student sees their own room');
  // off means no request at all
  const on = await get('bahriaStudioPreferences'); await put('bahriaStudioPreferences', { ...on, exams: false }); await sleep(500); assert.equal(await stamp2(), null); portal.asked = 0; await cms.go(CMS + 'Dashboard.aspx'); await lms.go(LMS); await sleep(800); assert.equal(portal.asked, 0, 'exam mode off: nothing is asked');
  await put('bahriaStudioPreferences', on); await cms.waitFor("!!document.querySelector('.bs-exam')", 'on again: read at once, without a reload');
  await seats.go(SEATS + '?plan=now');
  console.log('without opening the seating plan: read on the CMS, through the worker on the LMS, rarely, after a sign-in, with room changes, never when off');

  // 7. readable in every theme, and no sideways scroll on a narrow page
  const contrast = "(sel => { const rgba = c => { const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; }; const under = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(e); let bg = [255, 255, 255]; for (const e of chain) { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = 'rgb(' + bg + ')'; c.fillRect(0, 0, 1, 1); c.fillStyle = getComputedStyle(e).backgroundColor; c.fillRect(0, 0, 1, 1); bg = [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); } return bg; }; const lum = c => c.slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0); return sel.map(s => { const e = document.querySelector(s); if (!e) return s + ' missing'; const a = lum(rgba(getComputedStyle(e).color)), b = lum(under(e)), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); return r < 4.5 ? s + ' ' + r.toFixed(2) : ''; }).filter(Boolean); })";
  const TEXT = ['.bs-exam .bs-next-badge', '.bs-exam-tag', '.bs-exam .bs-next-main b', '.bs-exam .bs-next-when', '.bs-exam-seat strong', '.bs-exam-seat span', '.bs-exam .bs-next-then b', '.bs-exam-left'];
  for (const theme of ['navy', 'crystal', 'midnight', 'linen', 'sage', 'rose']) {
    await put('bahriaStudioPreferences', { ...prefs, cms: true, theme }); await sleep(500);
    for (const [name, tab, extra] of [['CMS', cms, ['.bs-exam-link']], ['LMS', lms, ['.bs-exam-link']], ['seating', seats, ['.bs-exam-warn', '[data-bs-exam-row=next] td:nth-child(2)', '[data-bs-exam-row=done] td:nth-child(2)', '[data-bs-exam-row=none] td:nth-child(2)']]]) assert.deepEqual(await tab.evaluate(contrast + '(' + JSON.stringify([...TEXT, ...extra]) + ')'), [], theme + ' ' + name + ': text is readable');
    if (theme === 'midnight') { await shot(seats, 'seating-midnight'); await shot(lms, 'lms-midnight'); }
  }
  for (const [name, tab] of [['cms', cms], ['lms', lms]]) { await tab.call('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(400); assert.equal(await tab.evaluate("(() => { const c = document.querySelector('.bs-exam'); return c.scrollWidth <= c.clientWidth + 1; })()"), true, name + ' fits a narrow page'); await shot(tab, name + '-narrow'); }
  for (const tab of tabs) assert.deepEqual(tab.errors, [], 'runtime exceptions on ' + tab.url);
  console.log('Exam mode checks passed in real Chrome: six themes, narrow pages, no errors.');
} finally { for (const tab of tabs) { try { tab.ws.close(); } catch { /* closed */ } } chrome.kill(); server.close(); }
