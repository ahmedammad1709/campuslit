// End-to-end check with the real built extension (dist/chrome) loaded into Chrome.
//   npm run build && node scripts/extension-check.mjs
// It maps cms.bahria.edu.pk and lms.bahria.edu.pk to a local server that serves the invented sample pages in their
// "original" look, so the real manifest, content scripts, extension storage, popup and settings page all run for real:
// change a theme in the settings page and the open portal tabs restyle live, exactly as for a student.
// Needs Chrome (set STUDIO_CHROME for another path). Nothing here touches the real university sites.
import {spawn} from 'node:child_process';
import http from 'node:http';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const extDir = path.resolve(process.env.EXT_DIR || 'dist/chrome');   // EXT_DIR: test an unzipped release package instead
const previewRoot = path.resolve('extension');
const artifacts = path.resolve('artifacts'); await mkdir(artifacts, {recursive: true});
const executable = process.env.STUDIO_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let extId = '';
const types = {'.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2'};

// ---- fake portals ----------------------------------------------------------------------------------------------
const ROUTES = {
  'cms.bahria.edu.pk': {'/Sys/Student/Dashboard.aspx': 'preview/cms/dashboard.html', '/Sys/Student/CourseRegistration/TimeTable.aspx': 'preview/cms/timetable.html', '/Sys/Student/ClassAttendance/StudentWiseAttendance.aspx': 'preview/cms/attendance.html', '/Sys/Student/Profile.aspx': 'preview/cms/timetable.html'},
  'lms.bahria.edu.pk': {'/Student/Dashboard.php': 'preview/lms/dashboard.html', '/Student/Assignments.php': 'preview/lms/assignments.html'}
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function portalDate(hoursFromNow) {
  const d = new Date(Date.now() + hoursFromNow * 3600000 + 5 * 3600000), h = d.getUTCHours() % 12 || 12;
  return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ' - ' + h + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' ' + (d.getUTCHours() < 12 ? 'am' : 'pm');
}
// The university's new pages (December 2026), rebuilt with invented data: the Time Table with its own banner, Today, My Week and Courses sections, and the Profile page with its own hero card.
// The design rules are the portal's (tests/fixtures); the people, numbers and classes are made up.
const decodeJson = v => v.replace(/&quot;/g, '"').replace(/&amp;/g, '&'), encodeJson = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
async function newTimetable(html, q) {
  const snippet = await readFile(path.resolve('tests/fixtures/portal-timetable-new.html'), 'utf8');
  html = html.replace(/<div class="table-responsive"><table id="timeTable">[\s\S]*?<\/table><\/div>/, q.get('portal') || q.get('bad') ? snippet : '');   // (a tab opened by address keeps only the first ?flag, so each flag works alone)
  return html.replace(/(id="BodyPH_hfCalendarJson" value=")([^"]*)(")/, (m, a, v, c) => {
    if (q.get('bad')) return a + '{' + c;                                   // a schedule Campuslit cannot read
    const data = JSON.parse(decodeJson(v));
    if (q.get('reg')) data.eventsData.forEach((e, i) => { e.data.registered = i < 3; });   // only three are the student's own sections
    if (q.get('sun')) { const e = JSON.parse(JSON.stringify(data.eventsData[0])); e.weekDay = 7; e.data.courseTitle = 'Sunday Seminar'; e.data.shortCourseTitle = 'SS'; data.eventsData.push(e); }   // the portal numbers Sunday 7
    return a + encodeJson(JSON.stringify(data)) + c;
  });
}
async function newProfile(html) {
  const page = await readFile(path.resolve('tests/fixtures/portal-profile-new.html'), 'utf8');
  return html.replace(/<div id="pageHeading">[\s\S]*?(?=<footer id="footer">)/, () => page + '</div></div> ');
}
async function newDashboard(html, mode) {
  let page = await readFile(path.resolve('tests/fixtures/portal-dashboard-new.html'), 'utf8');
  if (mode === 'nodata') page = page.replace(/renderAttendanceSemester\(\{"courses":\[[\s\S]*?\]\}\);/, 'renderAttendanceSemester({"courses":[]});');   // a semester with nothing recorded yet
  return html.replace(/<div id="pageHeading">[\s\S]*?(?=<footer id="footer">)/, () => page + '</div></div> ');
}
function original(html, site) {   // the sample page as the university would serve it: none of our styles or scripts
  html = html.replace('collapse in list-group-subMenu', 'collapse list-group-subMenu').replace(/class="list-group-item  " data-parent="#sideMenuList" data-toggle="collapse"/g, 'class="list-group-item collapsed " data-parent="#sideMenuList" data-toggle="collapse"')
    .replace('href="timetable.html"', 'href="/Sys/Student/CourseRegistration/TimeTable.aspx"').replace('href="attendance.html"', 'href="/Sys/Student/ClassAttendance/StudentWiseAttendance.aspx"');   // the real portal collapses every submenu and uses real links
  if (site === 'lms') html = html.replace(/href="dashboard\.html"/g, 'href="/Student/Dashboard.php"').replace(/href="assignments\.html"/g, 'href="/Student/Assignments.php"');   // the real LMS menu uses its .php routes
  return html.replace(/<link rel="stylesheet" href="\.\.\/\.\.\/[a-z]+\.css">/g, '').replace(/<script src="\.\.\/[^"]*" defer[^>]*><\/script>/g, '').replace('<head>', '<head><base href="/preview/' + site + '/">');
}
const server = http.createServer(async (req, res) => {
  try {
    const host = (req.headers.host || '').split(':')[0], url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
    const route = ROUTES[host] && ROUTES[host][p];
    if (host.startsWith('cms') && p === '/Logins/Student/Login.aspx') {   // the student sign-in page (December 2026 design), rebuilt from its public structure with invented text
      res.setHeader('content-type', types['.html']);
      return res.end('<!doctype html><html><head><meta charset="utf-8"><title>Student Login</title><style>body { background: #8aa url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) }.portal-welcome h1 { color: #13305C; font-size: 32px }.portal-welcome-divider::before { content: \"\"; display: block; width: 90px; height: 2px; background: #E0B13A }footer#footer { font-size: 14px; color: #333 }</style></head><body><form id="form1" method="post" action="/Logins/Student/Login.aspx"><div id="pageContainer"><header id="header" class="navbar navbar-fixed-top"><div class="container-fluid"><a href="Default.aspx" id="brandName" class="navbar-brand Name">Bahria University</a></div></header><div id="pageContent"><div class="container-fluid"><div class="overlay"><div class="portal-welcome"><h1>Welcome to Bahria University</h1><div class="portal-welcome-divider" aria-hidden="true"></div></div><div class="row"><div class="col-md-4 col-md-offset-4"><div class="panel panel-default"><div class="panel-heading"><h3 class="panel-title">Student Sign in</h3></div><div class="panel-body"><div class="form-group"><label for="enr">Enrollment:</label><input id="enr" name="enr" type="text"></div><div class="form-group"><label for="pw">Password:</label><input id="pw" name="pw" type="password"></div><input type="submit" class="btn btn-primary" value="Sign In"></div></div></div></div></div></div></div></div><footer id="footer">2026 &copy; <a href="https://bahria.edu.pk/">Bahria University</a></footer></form></body></html>');
    }
    if (host.startsWith('cms') && p === '/') {   // the portal chooser, rebuilt from its public structure with invented text
      const card = (kind, title, label) => `<div class="portal-card ${kind}"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" class="portal-icon" alt=""><div class="portal-content"><h2>${title}</h2><a class="portal-btn btn btn-default" href="/Logins/${title}/Login.aspx">${label}</a></div></div>`;
      res.setHeader('content-type', types['.html']);
      return res.end('<!doctype html><html><head><meta charset="utf-8"><title>Campus Management System</title><base href="/"><link rel="apple-touch-icon" sizes="180x180" href="data:image/gif;base64,R0lGODlhAQABAAAAACw="><style>#header a.navbar-brand#brandName::before, #header a.navbar-brand#brandShortName::before, #header a.navbar-brand#brandAlias::before { content: ""; display: inline-block; width: 27px; height: 32px; background: #c9a227; }.portal-welcome h1 { color: #13305C; }.portal-welcome-divider::before { content: \"\"; display: block; width: 90px; height: 2px; background: #E0B13A }</style></head><body class="Asphalt"><form id="form1"><div id="pageContainer" class="HideSideBar"><header id="header" class="navbar navbar-fixed-top"><div class="container-fluid"><div class="navbar-header"><a href="Default.aspx" id="brandName" class="navbar-brand Name">Bahria University</a><a href="Default.aspx" id="brandShortName" class="navbar-brand ShortName">Bahria University</a><a href="Default.aspx" id="brandAlias" class="navbar-brand Alias">Bahria University</a></div></div></header><div id="pageContent"><div class="container-fluid"><div class="overlay"><div class="portal-welcome"><h1>Welcome to Bahria University</h1><p>Please select your portal to proceed</p><div class="portal-welcome-divider" aria-hidden="true"></div></div><div class="portal-container">' + [['candidate', 'Admissions', 'Apply Online'], ['student', 'Student', 'Sign In'], ['faculty', 'Faculty', 'Sign In'], ['alumni', 'Alumni', 'Sign In'], ['staff', 'Staff', 'Sign In'], ['executive', 'Executive', 'Sign In']].map(c => card(...c)).join('') + '</div></div></div></div></div><footer id="footer">Footer</footer></form></body></html>');
    }
    if (route) {
      let html = original(await readFile(path.join(previewRoot, route), 'utf8'), host.startsWith('cms') ? 'cms' : 'lms');
      if (host.startsWith('cms') && p === '/Sys/Student/CourseRegistration/TimeTable.aspx' && ['portal', 'reg', 'sun', 'bad'].some(k => url.searchParams.get(k))) html = await newTimetable(html, url.searchParams);
      if (host.startsWith('cms') && p === '/Sys/Student/Profile.aspx') html = await newProfile(html);
      if (host.startsWith('cms') && p === '/Sys/Student/Dashboard.aspx' && url.searchParams.get('portal')) html = await newDashboard(html, url.searchParams.get('portal'));
      if (host.startsWith('lms') && url.searchParams.get('nocourse')) html = html.replace('<option selected>Data Structures</option>', '<option value="" selected>Select Course</option><option>Data Structures</option>').replace(/<tr><td>\d+<\/td>[\s\S]*?<\/tr>/g, '').replace('</tbody>', '<tr><td colspan="8">Please select a course to display the respective assignments.</td></tr></tbody>');
      if (host.startsWith('lms')) html = html.replace(/(<small [^>]*data-sample-due-hours='(-?\d+)'>)[^<]*/g, (m, open, hours) => open + (url.searchParams.get('bad') ? 'TBA' : portalDate(Number(hours))));
      if (url.searchParams.get('bad') && !host.startsWith('lms')) html = html.replace(':91.67%', ':50%').replace('"percentage": "91.67"', '"percentage": "50"');   // the portal contradicts its own hours for one course
      res.setHeader('content-type', types['.html']); return res.end(html);
    }
    if (p.startsWith('/preview/') || p.startsWith('/fonts/')) {
      const file = path.resolve(previewRoot, '.' + p); if (!file.startsWith(previewRoot + path.sep)) { res.statusCode = 403; return res.end(); }
      res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream'); return res.end(await readFile(file));
    }
    res.statusCode = 404; res.end('not found');
  } catch { res.statusCode = 404; res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// ---- Chrome ----------------------------------------------------------------------------------------------------
const profile = path.join(artifacts, 'ext-profile-' + Date.now());
// Chrome ignores --load-extension from the command line; the supported route is the DevTools "Extensions" domain,
// which is only reachable over a debugging pipe (the normal debugging port is used for everything else).
const chrome = spawn(executable, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--enable-unsafe-extension-debugging', '--remote-debugging-pipe', '--remote-debugging-port=0', '--remote-allow-origins=*',
  '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable', `--host-resolver-rules=MAP cms.bahria.edu.pk 127.0.0.1:${port}, MAP lms.bahria.edu.pk 127.0.0.1:${port}`, `--user-data-dir=${profile}`, 'about:blank'],
  {windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']});
const pipeWaiters = new Map(); let pipeBuf = '', pipeSeq = 0;
chrome.stdio[4].on('data', d => { pipeBuf += d.toString(); let i; while ((i = pipeBuf.indexOf(' ')) >= 0) { const msg = JSON.parse(pipeBuf.slice(0, i)); pipeBuf = pipeBuf.slice(i + 1); if (msg.id && pipeWaiters.has(msg.id)) { pipeWaiters.get(msg.id)(msg); pipeWaiters.delete(msg.id); } } });
const pipeCall = (method, params = {}) => new Promise(r => { const id = ++pipeSeq; pipeWaiters.set(id, r); chrome.stdio[3].write(JSON.stringify({id, method, params}) + ' '); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tabs = [];
let debugPort;
async function openTab(url) {
  const created = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURI(url)}`, {method: 'PUT'})).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl); await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0; const pending = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || '')); };
  const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; const t = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout ' + method + ' on ' + url)); }, 20000); pending.set(id, {resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); }}); ws.send(JSON.stringify({id, method, params})); });
  const evaluate = async expression => { const r = await call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result.value; };
  const waitFor = async (expression, label = expression, ms = 12000) => { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await evaluate(expression); if (last) return last; } catch (e) { last = String(e).slice(0, 80); } await sleep(120); } throw Error('Timed out: ' + label + ' (last: ' + last + ')'); };
  await call('Runtime.enable'); await call('Page.enable'); await call('Page.bringToFront');   // a tab that is not in front cannot be captured
  const tab = {id: created.id, call, evaluate, waitFor, errors, ws, url}; tabs.push(tab);
  await waitFor("document.readyState === 'complete'", 'load ' + url); return tab;
}
const rootVar = (tab, name) => tab.evaluate(`document.documentElement.style.getPropertyValue('${name}')`);
const styled = tab => tab.evaluate("document.documentElement.dataset.bahriaStudio || ''");

try {
  for (let i = 0; i < 80 && !debugPort; i++) { try { debugPort = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; } catch { await sleep(100); } }
  assert.ok(debugPort, 'Chrome did not start');
  await sleep(1200);
  const loaded = await pipeCall('Extensions.loadUnpacked', {path: extDir});
  assert.ok(loaded.result && loaded.result.id, 'Chrome refused to load the extension: ' + JSON.stringify(loaded).slice(0, 200));
  extId = loaded.result.id;

  // 1. the extension itself loads, and its pages run with real extension storage
  const options = await openTab(`chrome-extension://${extId}/options.html`);
  assert.equal(await options.evaluate('typeof chrome.runtime.id === "string" && StudioStorage.isExtension'), true, 'options page runs as an extension page (extension id ' + extId + ')');
  assert.equal(await options.evaluate("document.getElementById('demo-notice').hidden"), true, 'browser-demo notice hidden inside the extension');
  await options.waitFor("document.querySelectorAll('#theme-list .theme-card').length === 7", 'seven theme cards');
  // the preview iframe works inside the extension (same-origin sample pages, postMessage)
  await options.waitFor("document.getElementById('preview-frame').contentDocument.documentElement.dataset.bahriaStudio === 'cms'", 'preview frame styled by the real scripts');
  console.log('extension loaded: id', extId);
  // the first-run guide has its own step further down; every step before it runs with the welcome and all hints already dismissed
  await options.evaluate("chrome.storage.local.set({bahriaStudioGuide: {v: 1, welcome: true, seen: ['attendance', 'assignments', 'timetable', 'search']}}).then(() => 0)");

  // 2. portals: the real content scripts restyle the fake CMS and LMS pages
  const cms = await openTab('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx');
  const lms = await openTab('http://lms.bahria.edu.pk/Student/Dashboard.php');
  await cms.waitFor("document.documentElement.dataset.bahriaStudio === 'cms'", 'CMS styled by the content script');
  await lms.waitFor("document.documentElement.dataset.bahriaStudio === 'lms'", 'LMS styled by the content script');
  assert.equal(await rootVar(cms, '--bs-accent'), '#2f5bea', 'default Bahria theme');
  await cms.waitFor("!!document.querySelector('.bs-att .bs-att-row')", 'CMS attendance redrawn from the page data');
  await lms.waitFor("!!document.querySelector('.bs-hero') && document.querySelectorAll('.bs-chip').length > 3", 'LMS dashboard cards');
  console.log('portals styled by the real content scripts');

  // 3. design a custom theme in the settings page, save, and watch both portal tabs restyle live
  await options.evaluate("document.getElementById('nav-studio').click(); document.querySelector('.studio-empty .btn.primary').click(); 0");
  await options.waitFor("!document.querySelector('.studio-editor').hidden", 'studio editor');
  await options.evaluate("(() => { const h = document.querySelector('input[name=\"hex-brand\"]'); h.value = '#e11d48'; h.dispatchEvent(new Event('input', {bubbles: true})); document.querySelector('.quick [data-mode=\"dark\"]').click(); document.querySelector('.quick [data-side=\"tinted\"]').click(); document.querySelector('.quick .btn.primary').click(); const n = document.getElementById('studio-name'); n.value = 'Rose Night'; n.dispatchEvent(new Event('input', {bubbles: true})); return 1; })()");
  assert.equal(await rootVar(cms, '--bs-accent'), '#2f5bea', 'portals do not change before Save');
  await options.evaluate("document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved');
  const accent = await options.evaluate("BahriaStudio.palette(JSON.parse(JSON.stringify(window.settings || settings))).accent");
  await cms.waitFor(`document.documentElement.style.getPropertyValue('--bs-accent') === '${accent}'`, 'CMS restyled live with the custom theme');
  await lms.waitFor(`document.documentElement.style.getPropertyValue('--bs-accent') === '${accent}'`, 'LMS restyled live with the custom theme');
  assert.equal(await cms.evaluate("document.documentElement.dataset.bsDark"), 'true', 'dark custom theme reached the CMS');
  const stored = await options.evaluate("new Promise(r => chrome.storage.local.get('bahriaStudioPreferences', d => r(JSON.stringify(d.bahriaStudioPreferences))))");
  assert.equal(JSON.parse(stored).custom.name, 'Rose Night'); assert.equal(JSON.parse(stored).theme, 'custom');
  console.log('custom theme saved to extension storage and applied live to both portals');

  // 4. the popup: master and children, in real extension storage, live on the open tabs
  const popup = await openTab(`chrome-extension://${extId}/popup.html`);
  await popup.waitFor("document.querySelector('.pop-swatch.custom .pop-name')?.textContent === 'Rose Night' && document.querySelector('.pop-swatch.custom').getAttribute('aria-pressed') === 'true'", 'popup shows the custom theme as the seventh, active');
  const flags = () => popup.evaluate("['enabled','cms','lms'].map(k => document.getElementById(k).checked).join('/')");
  await popup.evaluate("document.getElementById('cms').click(); 0");
  await cms.waitFor("!document.documentElement.dataset.bahriaStudio", 'CMS back to its original look');
  assert.equal(await styled(lms), 'lms', 'LMS keeps its look when only the CMS is off');
  assert.equal(await flags(), 'true/false/true');
  await popup.evaluate("document.getElementById('lms').click(); 0");
  await lms.waitFor("!document.documentElement.dataset.bahriaStudio", 'LMS original');
  await popup.waitFor("['enabled','cms','lms'].map(k => document.getElementById(k).checked).join('/') === 'false/false/false'", 'both children off turns the master off');
  await popup.evaluate("document.getElementById('enabled').click(); 0");
  await cms.waitFor("document.documentElement.dataset.bahriaStudio === 'cms'", 'master on restores the CMS');
  await lms.waitFor("document.documentElement.dataset.bahriaStudio === 'lms'", 'master on restores the LMS');
  assert.equal(await flags(), 'true/true/true');
  // choosing a preset from the popup keeps the custom theme saved
  await popup.evaluate("document.querySelectorAll('.pop-swatch')[2].click(); 0");
  await cms.waitFor("document.documentElement.style.getPropertyValue('--bs-nav') === '#1f2028'", 'Midnight applied from the popup');
  assert.equal(JSON.parse(await options.evaluate("new Promise(r => chrome.storage.local.get('bahriaStudioPreferences', d => r(JSON.stringify(d.bahriaStudioPreferences))))")).custom.name, 'Rose Night', 'custom theme still saved');
  await popup.evaluate("document.querySelector('.pop-swatch.custom').click(); 0");
  await cms.waitFor(`document.documentElement.style.getPropertyValue('--bs-accent') === '${accent}'`, 'custom theme back from the popup');
  console.log('popup switches and themes work against real extension storage');

  // 5. another CMS page and an LMS page pick the saved theme up on load; time table and assignments are drawn
  const tt = await openTab('http://cms.bahria.edu.pk/Sys/Student/CourseRegistration/TimeTable.aspx');
  await tt.waitFor(`document.documentElement.style.getPropertyValue('--bs-accent') === '${accent}'`, 'time table page themed on load');
  // the submenu holding the current page is opened for you, once; collapsing it by hand sticks
  await tt.waitFor("document.querySelector('#sideMenuList_2').classList.contains('in') && ![...document.querySelectorAll('aside a')].find(a => a.getAttribute('href') === '#sideMenuList_2').classList.contains('collapsed')", 'Courses submenu opened because Time Table is the current page');
  assert.equal(await tt.evaluate("document.querySelector('a[data-bs-current]').textContent.trim()"), 'Time Table');
  assert.equal(await tt.evaluate("document.querySelector('#sideMenuList_1').classList.contains('in')"), false, 'other submenus stay closed');
  // the fake portal has no Bootstrap script, so collapse it by hand, then cause a page change: Campuslit must not re-open it
  await tt.evaluate("(() => { document.querySelector('#sideMenuList_2').classList.remove('in'); [...document.querySelectorAll('aside a')].find(a => a.getAttribute('href') === '#sideMenuList_2').classList.add('collapsed'); document.body.append(document.createElement('div')); return 1; })()");
  await sleep(800);
  assert.equal(await tt.evaluate("document.querySelector('#sideMenuList_2').classList.contains('in')"), false, 'a submenu you collapsed is not re-opened by Campuslit');
  await tt.waitFor("!!document.querySelector('.bs-tt .bs-tt-item')", 'time table redrawn from the page data');
  const asg = await openTab('http://lms.bahria.edu.pk/Student/Assignments.php');
  await asg.waitFor(`document.documentElement.style.getPropertyValue('--bs-accent') === '${accent}'`, 'assignments page themed on load');
  console.log('time table and assignments pages themed and redrawn');


  // 6a. time table -> calendar file, downloaded for real into a temp folder and read back from disk
  const downloads = path.join(artifacts, 'downloads-' + Date.now()); await mkdir(downloads, {recursive: true});
  await tt.call('Page.setDownloadBehavior', {behavior: 'allow', downloadPath: downloads});
  const classCount = await tt.evaluate("document.querySelectorAll('.bs-tt-item').length");
  assert.ok(classCount >= 10, 'the sample time table has its classes: ' + classCount);
  assert.equal(await tt.evaluate("document.getElementById('bs-tt-exportpanel').hidden"), true, 'the panel starts closed');
  await tt.evaluate("document.querySelector('.bs-tt-export').click(); 0");
  await tt.waitFor("!document.getElementById('bs-tt-exportpanel').hidden && document.activeElement.id === 'bs-tt-start' && document.querySelector('.bs-tt-export').getAttribute('aria-expanded') === 'true'", 'panel opens and focuses the first field');
  assert.match(await tt.evaluate("document.getElementById('bs-tt-start').value"), /^\d{4}-\d{2}-\d{2}$/, 'a first day is suggested');
  assert.equal(await tt.evaluate("new Date(document.getElementById('bs-tt-start').value + 'T00:00:00').getDay()"), 1, 'and it is a Monday');
  assert.equal(await tt.evaluate("document.getElementById('bs-tt-weeks').value"), '16', 'weeks come from the semester-length setting (16 by default)');
  // a bad choice is explained, nothing is downloaded
  await tt.evaluate("document.getElementById('bs-tt-start').value = ''; document.querySelector('.bs-tt-exportgo').click(); 0");
  await tt.waitFor("document.querySelector('.bs-tt-exportmsg').dataset.bad === 'true' && document.querySelector('.bs-tt-exportmsg').textContent === 'Choose the first day of classes.'", 'bad date explained');
  assert.equal((await readdir(downloads)).length, 0, 'no file for a bad choice');
  await tt.evaluate("document.getElementById('bs-tt-start').value = '2026-10-12'; document.getElementById('bs-tt-weeks').value = '99'; document.querySelector('.bs-tt-exportgo').click(); 0");
  await tt.waitFor("document.querySelector('.bs-tt-exportmsg').textContent === 'Weeks must be between 1 and 30.'", 'bad weeks explained');
  assert.equal((await readdir(downloads)).length, 0);
  // Enter inside the panel must not submit the portal's own form
  assert.equal(await tt.evaluate("(() => { let prevented = null; document.addEventListener('keydown', e => { if (e.key === 'Enter') prevented = e.defaultPrevented; }, {once: true}); document.getElementById('bs-tt-weeks').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); return prevented; })()"), true, 'Enter is handled here, not left to submit the page form');
  // the real download
  await tt.evaluate("document.getElementById('bs-tt-weeks').value = '12'; document.getElementById('bs-tt-alarm').value = '30'; document.querySelector('.bs-tt-exportgo').click(); 0");
  let file = null;
  for (let i = 0; i < 60 && !file; i++) { const names = (await readdir(downloads)).filter(n => n.endsWith('.ics')); if (names.length) file = names[0]; else await sleep(150); }
  assert.equal(file, 'campuslit-timetable-Fall-2026.ics', 'a file named after the semester was downloaded');
  const ics = await readFile(path.join(downloads, file), 'utf8');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'), 'a calendar file with CRLF line endings');
  assert.equal(ics.split('BEGIN:VEVENT').length - 1, classCount, 'one event for every class on the page');
  assert.equal(ics.split('END:VEVENT').length - 1, classCount);
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;UNTIL=20270103T185959Z;BYDAY='), '12 weeks from 12 Oct ends on 3 January, Pakistan time');
  assert.equal(ics.split('TRIGGER:-PT30M').length - 1, classCount, 'the chosen reminder is on every event');
  assert.ok(ics.includes('DTSTART;TZID=Asia/Karachi:2026101') && ics.includes('TZID:Asia/Karachi'), 'times are tied to Pakistan time');
  assert.ok(!/ATTENDEE|ORGANIZER|URL:|http/i.test(ics), 'no addresses or people other than the class details');
  assert.equal(await tt.evaluate("document.querySelector('.bs-tt-exportmsg').dataset.bad"), 'false');
  assert.match(await tt.evaluate("document.querySelector('.bs-tt-exportmsg').textContent"), new RegExp('^Downloaded ' + classCount + ' classes, repeating every week until 3 January 2027\\.'));
  // Escape closes the panel and returns to the button
  await tt.evaluate("document.getElementById('bs-tt-start').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); 0");
  await tt.waitFor("document.getElementById('bs-tt-exportpanel').hidden && document.activeElement.classList.contains('bs-tt-export')", 'Escape closes the panel');
  assert.equal(await tt.evaluate("document.querySelectorAll('input[name], select[name]').length - document.querySelectorAll('#bs-tt-exportpanel input[name], #bs-tt-exportpanel select[name]').length"), await tt.evaluate("document.querySelectorAll('input[name], select[name]').length"), 'the panel adds no named form fields to the page form');
  // 6a2. time table -> picture and PDF: the button sits in the "Time Table" heading row, in the theme's accent, and saves real files
  const dlGeom = await tt.evaluate("(() => { const g = document.querySelector('.bs-tt-dl'), b = g && g.querySelector('.bs-tt-dlbtn'), h = document.querySelector('#pageHeading'); if (!g) return null; const r = g.getBoundingClientRect(), hr = h.getBoundingClientRect(), t = document.querySelector('#pageHeading h1').getBoundingClientRect(); return { inHeading: g.parentElement === h, sameRow: Math.abs((r.top + r.height / 2) - (t.top + t.height / 2)) < 30, rightEdge: Math.round(hr.right - r.right), bg: getComputedStyle(b).backgroundColor, accent: getComputedStyle(document.documentElement).getPropertyValue('--bs-accent').trim(), options: [...g.querySelectorAll('option')].map(o => o.value), formats: g.querySelector('select').value, named: g.querySelector('select').hasAttribute('name') }; })()");
  assert.ok(dlGeom && dlGeom.inHeading && dlGeom.sameRow && dlGeom.rightEdge < 80 && dlGeom.rightEdge >= 0, 'the Download button is at the right end of the Time Table heading row: ' + JSON.stringify(dlGeom));
  assert.deepEqual([dlGeom.options, dlGeom.formats, dlGeom.named], [['png', 'pdf'], 'png', false], 'a PNG or PDF choice, PNG first, with no form field name');
  const rgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h); return m ? 'rgb(' + [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).join(', ') + ')' : h; };
  assert.equal(dlGeom.bg, rgb(dlGeom.accent), 'the button is the theme accent colour: ' + JSON.stringify(dlGeom));
  const pngDir = path.join(artifacts, 'downloads-img-' + Date.now()); await mkdir(pngDir, {recursive: true});
  await tt.call('Page.setDownloadBehavior', {behavior: 'allow', downloadPath: pngDir});
  const waitFile = async ext => { for (let i = 0; i < 80; i++) { const names = (await readdir(pngDir)).filter(n => n.endsWith(ext)); if (names.length) { await sleep(250); return names[0]; } await sleep(150); } return null; };
  await tt.evaluate("document.querySelector('.bs-tt-dlbtn').click(); 0");
  const pngName = await waitFile('.png');
  assert.equal(pngName, 'Time Table - Fall-2026.png', 'a picture named after the semester');
  const png = await readFile(path.join(pngDir, pngName));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'a real PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2339, 1654], 'A4 landscape at 200 dpi');
  assert.ok(png.length > 40000 && png.subarray(-8, -4).toString('latin1') === 'IEND', 'it has content and ends properly: ' + png.length);
  assert.match(await tt.evaluate("document.querySelector('.bs-tt-dltext').textContent"), /^Saved/, 'the button says it saved');
  await tt.evaluate("document.querySelector('.bs-tt-dlfmt').value = 'pdf'; document.querySelector('.bs-tt-dlbtn').click(); 0");
  const pdfName = await waitFile('.pdf');
  assert.equal(pdfName, 'Time Table - Fall-2026.pdf');
  const pdf = await readFile(path.join(pngDir, pdfName)), pdfText = pdf.toString('latin1');
  assert.ok(pdfText.startsWith('%PDF-1.4') && pdfText.trimEnd().endsWith('%%EOF') && pdfText.includes('/MediaBox [0 0 842 595]') && pdfText.includes('/Width 2339 /Height 1654') && pdfText.includes('/DCTDecode'), 'a one-page A4 landscape PDF around the picture');
  const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(pdfText)[1]);
  assert.equal(pdfText.slice(xrefAt, xrefAt + 4), 'xref', 'its index points where it says');
  assert.ok(!/<<[^>]*\/(?:JS|JavaScript|OpenAction|Launch|URI)\b/.test(pdfText.slice(0, 2000)), 'no scripts or links in the PDF');
  assert.ok(!/02-\d{6}-\d{3}|@student|\.edu\.pk/i.test(pdfText.slice(0, 600)), 'no name, enrolment number or address in the file header');
  assert.equal(await tt.evaluate("document.querySelectorAll('.bs-tt-dl').length"), 1, 'one Download button, however often the page redraws');
  console.log('time table: calendar file downloaded and checked (' + classCount + ' classes, Pakistan time, weekly until the chosen end, reminder, bad input explained)');

  // 6b. assignments: the due-soon card and a status under every deadline (sample deadlines are 53 h and 190 h ahead; one submitted, one closed)
  await asg.waitFor("!!document.querySelector('.bs-due-main') && document.querySelectorAll('.bs-due-chip').length === 4", 'due-soon card and four row statuses');
  assert.equal(await asg.evaluate("[...document.querySelectorAll('tr[data-bs-due]')].map(r => r.dataset.bsDue).join(',')"), 'submitted,open,open,closed');
  const dueMain = await asg.evaluate("document.querySelector('.bs-due-main').textContent");
  assert.match(dueMain, /^Next: Assignment 2: Trees and Graphs due in 2 days [45] hrs/, 'the nearest open deadline, counted down: ' + dueMain);
  assert.equal(await asg.evaluate("document.querySelector('.bs-due').dataset.level"), 'warn', 'under three days left');
  assert.equal(await asg.evaluate("[...document.querySelectorAll('.bs-due-counts li')].map(li => li.textContent).join('|')"), '2 open|1 submitted|1 closed, not submitted');
  assert.deepEqual(await asg.evaluate("[...document.querySelectorAll('.bs-due-chip')].map(c => c.textContent.replace(/\\d+/g, 'N') + '/' + c.dataset.level)"), ['Submitted/ok', 'Due in N days N hrs/warn', 'Due in N days N hrs/info', 'Closed N days N hrs ago, not submitted/bad']);
  assert.equal(await asg.evaluate("document.querySelectorAll('td > div[style*=\"background:red\"]').length"), 2, 'the portal\'s own Deadline Exceeded boxes are left alone');
  assert.equal(await asg.evaluate("document.querySelectorAll('td > a[data-toggle=modal]').length"), 2, 'the portal\'s own Submit links are still there, untouched');
  assert.equal(await asg.evaluate("[...document.querySelectorAll('td > a[data-toggle=modal]')].every(a => a.getAttribute('href') === '#' && a.dataset.target === '#modal-assignment-solution-1' && /^\\s*Submit\\s*$/.test(a.textContent))"), true, 'same address, same modal target, same words');
  // the Submit button: even space either side of its words (the portal gives the box no side padding), and a visible hover
  const submitBox = () => asg.evaluate("(() => { const box = document.querySelector('td > a[data-toggle=modal] > div'), cs = getComputedStyle(box), icon = box.querySelector('i').getBoundingClientRect(), r = box.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(box.lastChild); const words = range.getBoundingClientRect(); return {padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight), left: icon.left - r.left, right: r.right - words.right, height: r.height, width: r.width, bg: cs.backgroundColor, filter: getComputedStyle(box.parentElement).filter}; })()");
  const submitIdle = await submitBox();
  assert.ok(submitIdle.padL >= 18 && submitIdle.padL === submitIdle.padR, 'padding is even and roomy: ' + JSON.stringify(submitIdle));
  assert.ok(submitIdle.height >= 38 && submitIdle.height <= 42, 'as tall as the other buttons (40px): ' + JSON.stringify(submitIdle));
  assert.ok(submitIdle.width <= 125, 'not stretched: ' + JSON.stringify(submitIdle));
  assert.ok(Math.abs(submitIdle.left - submitIdle.right) <= 1.5, 'space before the icon equals space after the last letter: ' + JSON.stringify(submitIdle));
  assert.equal(submitIdle.bg, 'rgb(0, 128, 0)', 'the portal\'s own green is kept');
  const submitAt = await asg.evaluate("(() => { const n = document.querySelector('td > a[data-toggle=modal] > div'); n.scrollIntoView({block: 'center'}); const r = n.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()");
  await asg.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: submitAt.x, y: submitAt.y}); await sleep(450);
  assert.notEqual((await submitBox()).filter, submitIdle.filter, 'the Submit button reacts when pointed at');
  if (process.env.SHOT_DIR) await writeFile(process.env.SHOT_DIR + '/submit-hover.png', Buffer.from((await asg.call('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  await asg.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 2, y: 2});
  assert.equal(await asg.evaluate("document.querySelectorAll('small.label-warning').length + ':' + document.querySelectorAll('small.label-info').length"), '4:4', 'the portal Extended and Actual date labels are still there');
  // the table can change under the card (the course menu may reload it in place): the card follows
  await asg.evaluate("document.querySelectorAll('table tr')[4].remove(); 0");
  await asg.waitFor("[...document.querySelectorAll('.bs-due-counts li')].map(li => li.textContent).join('|') === '2 open|1 submitted'", 'card follows a changed table');
  await asg.evaluate("document.querySelectorAll('table tr').forEach((tr, i) => { if (i) tr.remove(); }); 0");
  await asg.waitFor("document.querySelector('.bs-due-main').textContent === 'No assignments are listed for this course.' && !document.querySelector('.bs-due-counts li')", 'an empty table says so');
  // a page the extension cannot read dates from must not invent a countdown
  const noDates = await openTab('http://lms.bahria.edu.pk/Student/Assignments.php?bad=1');
  await noDates.waitFor("!!document.querySelector('.bs-due-main')", 'due card on a page with unreadable dates');
  assert.equal(await noDates.evaluate("document.querySelector('.bs-due-main').textContent"), 'Open, but the deadline could not be checked here. See the portal.');
  assert.deepEqual(await noDates.evaluate("[...document.querySelectorAll('.bs-due-chip')].map(c => c.textContent)"), ['Submitted', 'Open. Check the deadline on the portal', 'Open. Check the deadline on the portal', 'Closed, not submitted']);
  // that tab has done its job; closing it so it cannot re-save an empty note for the same course later
  noDates.ws.close(); await fetch(`http://127.0.0.1:${debugPort}/json/close/${noDates.id}`);
  // switching the LMS off removes everything it added
  const popupL = await openTab(`chrome-extension://${extId}/popup.html`);
  await popupL.evaluate("document.getElementById('lms').click(); 0");
  await asg.waitFor("!document.querySelector('.bs-due') && !document.querySelector('.bs-due-chip') && !document.querySelector('tr[data-bs-due]')", 'due-soon card removed when the LMS is switched off');
  await popupL.evaluate("document.getElementById('lms').click(); 0");
  await asg.waitFor("!!document.querySelector('.bs-due')", 'and back when it is switched on again');
  console.log('assignments page: due-soon card, row statuses, unreadable dates handled, removed when switched off');

  // 6c. the reminder popup: remembered from the Assignments page, shown on other LMS pages, can be crossed away, can be turned off and forgotten
  await sleep(900);   // let the writes from toggling the LMS settle before the next reload
  const note = () => options.evaluate("chrome.storage.local.get('bahriaStudioReminders').then(d => JSON.stringify(d.bahriaStudioReminders === undefined ? null : d.bahriaStudioReminders))").then(JSON.parse);
  await asg.evaluate("window.__old = true; location.reload(); 0");
  try { await options.waitFor("chrome.storage.local.get('bahriaStudioReminders').then(d => !!d.bahriaStudioReminders && d.bahriaStudioReminders.entries.length === 1)", 'assignments remembered'); }
  catch (e) { throw Error(e.message + ' | note: ' + JSON.stringify(await note()).slice(0, 500) + ' | page: ' + await asg.evaluate("JSON.stringify({site: document.documentElement.dataset.bahriaStudio, route: document.documentElement.dataset.bsRoute, card: !!document.querySelector('.bs-due-main'), main: (document.querySelector('.bs-due-main')||{}).textContent, chips: [...document.querySelectorAll('.bs-due-chip')].map(c=>c.textContent), course: (document.querySelector('#courseId option[selected]')||{}).textContent, ready: document.readyState, rows: document.querySelectorAll('table tr').length})")); }
  let saved = await note();
  assert.deepEqual(Object.keys(saved).sort(), ['dismissed', 'entries', 'v']);
  assert.deepEqual(Object.keys(saved.entries[0]).sort(), ['course', 'items', 'key', 'savedAt', 'semester'], 'only course, semester, time and the items are kept');
  assert.equal(saved.entries[0].course, 'Data Structures'); assert.equal(saved.entries[0].semester, 'Fall-2026');
  assert.deepEqual(saved.entries[0].items.map(i => i.title), ['Assignment 2: Trees and Graphs', 'Lab Task 3: Hash Tables'], 'open and not submitted only (not the submitted or closed ones)');
  assert.deepEqual(Object.keys(saved.entries[0].items[0]).sort(), ['due', 'title'], 'a title and a deadline, nothing else (no links, no marks)');
  assert.ok(!/href|download|http|\.php|k=/i.test(JSON.stringify(saved)), 'no link addresses are stored');
  await lms.waitFor("!!document.querySelector('.bs-remind')", 'reminder popup on the dashboard');
  assert.equal(await lms.evaluate("document.querySelector('.bs-remind-kicker').textContent"), 'Not submitted yet');
  assert.equal(await lms.evaluate("document.querySelector('.bs-remind-title').textContent"), 'Assignment 2: Trees and Graphs');
  assert.match(await lms.evaluate("document.querySelector('.bs-remind-meta').textContent"), /^Data Structures \u00b7 due in 2 days [45] hrs$/);
  assert.equal(await lms.evaluate("document.querySelector('.bs-remind').dataset.level"), 'warn', 'under three days');
  assert.equal(await lms.evaluate("document.querySelector('.bs-remind-more').hidden"), true, 'the lab task is more than a week away, so it is not announced');
  assert.equal(await lms.evaluate("document.querySelector('.bs-remind-go').getAttribute('href')"), (await lms.evaluate("[...document.querySelectorAll('.sidebar-menu a')].find(a => /^\\s*assignments\\s*$/i.test(a.textContent)).getAttribute('href')")) + '#course=Data%20Structures', 'links to the portal\'s own Assignments page');
  assert.equal(await asg.evaluate("document.querySelectorAll('.bs-remind').length"), 0, 'no popup on the Assignments page itself (the card is there)');
  // the cross shows a visible hover state (a real mouse move, not a script click)
  const crossLook = () => lms.evaluate("(() => { const cs = getComputedStyle(document.querySelector('.bs-remind-x')); return {bg: cs.backgroundColor, color: cs.color, cursor: cs.cursor}; })()");
  const crossAt = await lms.evaluate("(() => { const r = document.querySelector('.bs-remind-x').getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()");
  await lms.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 5, y: 5});
  await sleep(250); const crossIdle = await crossLook();
  await lms.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: crossAt.x, y: crossAt.y});
  await sleep(350); const crossHover = await crossLook();
  assert.equal(crossIdle.bg, 'rgba(0, 0, 0, 0)', 'the cross has no background until you point at it');
  assert.notEqual(crossHover.bg, crossIdle.bg, 'pointing at the cross gives it a background: ' + JSON.stringify(crossHover));
  assert.notEqual(crossHover.color, crossIdle.color, 'and a stronger colour');
  assert.equal(crossHover.cursor, 'pointer');
  if (process.env.SHOT_DIR) await writeFile(process.env.SHOT_DIR + '/cross-hover.png', Buffer.from((await lms.call('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  await lms.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 5, y: 5});
  // crossing it away
  await lms.evaluate("document.querySelector('.bs-remind-x').click(); 0");
  await lms.waitFor("!document.querySelector('.bs-remind')", 'popup crossed away');
  await options.waitFor("chrome.storage.local.get('bahriaStudioReminders').then(d => d.bahriaStudioReminders.dismissed.length === 1)", 'the dismissal is remembered');
  await lms.evaluate("window.__old = true; location.reload(); 0"); await lms.waitFor("!window.__old && document.readyState === 'complete' && !!document.querySelector('.bs-hero')", 'dashboard reloaded');
  await sleep(900);
  assert.equal(await lms.evaluate("!!document.querySelector('.bs-remind')"), false, 'it stays away after a reload (crossed away for a few hours)');
  // forgetting
  await options.evaluate("document.getElementById('nav-portals').click(); 0");
  await options.waitFor("!document.getElementById('forget-reminders').disabled && /Remembering 2 assignments from 1 course/.test(document.getElementById('remembered').textContent)", 'settings page says what is remembered');
  await options.evaluate("document.getElementById('forget-reminders').click(); 0");
  await options.waitFor("chrome.storage.local.get('bahriaStudioReminders').then(d => d.bahriaStudioReminders === undefined)", 'forgotten');
  await options.waitFor("document.getElementById('remembered').textContent === 'Nothing is remembered right now.' && document.getElementById('forget-reminders').disabled", 'settings page agrees');
  // the settings preview shows sample data and never writes real storage
  await options.evaluate("document.getElementById('preview-frame').src = 'preview/lms/dashboard.html'; 0");
  await options.waitFor("!!document.getElementById('preview-frame').contentDocument.querySelector('.bs-remind')", 'sample reminder in the settings preview');
  await options.evaluate("document.getElementById('preview-frame').src = 'preview/lms/assignments.html'; 0");
  await options.waitFor("!!document.getElementById('preview-frame').contentDocument.querySelector('.bs-due-main')", 'sample assignments in the settings preview');
  await sleep(700);
  assert.equal(await note(), null, 'the settings preview never writes the reminder note');
  await options.evaluate("document.getElementById('preview-frame').src = 'preview/cms/dashboard.html'; 0");
  // turning reminders off: nothing is saved and the popup does not appear
  await options.evaluate("document.getElementById('nav-portals').click(); document.getElementById('reminders').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with reminders off');
  await asg.evaluate("window.__old = true; location.reload(); 0"); await asg.waitFor("!window.__old && !!document.querySelector('.bs-due-main')", 'assignments reloaded');
  await sleep(900);
  assert.equal(await note(), null, 'with reminders off nothing is remembered');
  assert.equal(await lms.evaluate("!!document.querySelector('.bs-remind')"), false);
  // and on again
  await options.evaluate("document.getElementById('reminders').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with reminders on');
  await asg.evaluate("window.__old = true; location.reload(); 0"); await asg.waitFor("!window.__old && !!document.querySelector('.bs-due-main')", 'assignments reloaded again');
  await lms.waitFor("!!document.querySelector('.bs-remind')", 'popup back once reminders are on and the assignments have been seen');
  // a damaged note must not break anything
  await options.evaluate("chrome.storage.local.set({ bahriaStudioReminders: { v: 1, entries: 'x', dismissed: 7 } }); 0");
  await lms.waitFor("!document.querySelector('.bs-remind')", 'a damaged note shows nothing');
  await options.evaluate("chrome.storage.local.set({ bahriaStudioReminders: 'garbage' }); 0"); await sleep(500);
  assert.equal(await lms.evaluate("!!document.querySelector('.bs-hero')"), true, 'the dashboard is fine with a damaged note');
  await asg.evaluate("window.__old = true; location.reload(); 0"); await asg.waitFor("!window.__old && !!document.querySelector('.bs-due-main')", 'assignments reloaded to repair the note');
  await lms.waitFor("!!document.querySelector('.bs-remind')", 'popup back after the note is rewritten');
  // switching the LMS off removes the popup too
  await popupL.evaluate("document.getElementById('lms').click(); 0");
  await lms.waitFor("!document.querySelector('.bs-remind') && !document.documentElement.dataset.bahriaStudio", 'popup removed when the LMS is switched off');
  await popupL.evaluate("document.getElementById('lms').click(); 0");
  try { await lms.waitFor("!!document.querySelector('.bs-remind')", 'popup back when the LMS is switched on'); }
  catch (e) { throw Error(e.message + ' | page: ' + await lms.evaluate("JSON.stringify({site: document.documentElement.dataset.bahriaStudio, route: document.documentElement.dataset.bsRoute, side: !!document.querySelector('.main-sidebar'), top: window.top === window, ready: document.readyState})") + ' | note: ' + JSON.stringify(await note()).slice(0, 600) + ' | now: ' + Date.now()); }
  console.log('reminder popup: remembered, shown, crossed away, forgotten, off switch, damaged note, removed on switch-off');

  // 6d. the real portal's Assignments page before a course is chosen ("Please select a course ..."): the card must not claim there are no assignments
  const before = await note();
  const none = await openTab('http://lms.bahria.edu.pk/Student/Assignments.php?nocourse=1');
  await none.waitFor("!!document.querySelector('.bs-due-main')", 'card on the no-course page');
  assert.equal(await none.evaluate("document.querySelector('.bs-due-main').textContent"), 'Choose a course below to see what is due in it.');
  assert.equal(await none.evaluate("document.querySelector('.bs-due-head span').textContent"), 'No course chosen');
  assert.equal(await none.evaluate("document.querySelectorAll('.bs-due-counts li, .bs-due-chip').length"), 0, 'no counts or statuses without a course');
  await none.waitFor("document.querySelectorAll('.bs-due-others li').length === 1", 'what is open elsewhere, from the note');
  assert.match(await none.evaluate("document.querySelector('.bs-due-others li').textContent"), /^Assignment 2: Trees and Graphs \u00b7 Data Structures \u00b7 due in 2 days [45] hrs$/);
  assert.equal(await none.evaluate("document.querySelector('.bs-due-sub').textContent"), 'Not submitted yet, in courses you have opened');
  // the reminder's link names the course (#course=...): with no course chosen yet, the page picks that course in its dropdown, once, and only on an exact single match
  const openAt = async url => { const t = await openTab('about:blank'); await t.call('Page.navigate', {url}); await t.waitFor("location.hostname === 'lms.bahria.edu.pk' && document.readyState === 'complete'", 'load ' + url); return t; };   // the tail (#...) is not carried by a new tab's address, so go there
  const picked = await openAt('http://lms.bahria.edu.pk/Student/Assignments.php?nocourse=1#course=Database%20Systems');
  await picked.waitFor("document.querySelector('#courseId') && document.querySelector('#courseId').selectedOptions[0].textContent === 'Database Systems'", 'the course named in the link is chosen');
  assert.equal(await picked.evaluate('location.hash'), '', 'and the tail is taken off the address');
  const unknown = await openAt('http://lms.bahria.edu.pk/Student/Assignments.php?nocourse=1#course=No%20Such%20Course');
  await unknown.waitFor("!!document.querySelector('.bs-due-main')", 'card on the page with an unknown course name'); await sleep(500);
  assert.equal(await unknown.evaluate("document.querySelector('#courseId').selectedOptions[0].textContent"), 'Select Course', 'an unknown name changes nothing');
  const hostile = await openAt('http://lms.bahria.edu.pk/Student/Assignments.php?nocourse=1#course=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E'); await sleep(900);
  assert.equal(await hostile.evaluate("document.querySelector('#courseId').selectedOptions[0].textContent"), 'Select Course', 'odd text in the link is only ever compared with the course names');
  for (const t of [picked, unknown, hostile]) { t.ws.close(); await fetch(`http://127.0.0.1:${debugPort}/json/close/${t.id}`); }
  const sameNote = n => JSON.stringify(n && { ...n, entries: (n.entries || []).map(e => ({ ...e, savedAt: 0 })) });   // another open Assignments tab may refresh a time stamp meanwhile; what the note says is what counts
  assert.equal(sameNote(await note()), sameNote(before), 'a page with no course writes nothing to the note');
  assert.equal(await none.evaluate("document.querySelectorAll('.bs-remind').length"), 0);
  none.ws.close(); await fetch(`http://127.0.0.1:${debugPort}/json/close/${none.id}`);
  console.log('assignments page with no course chosen: prompt and other courses listed, nothing written');

  // 6e. quick search: real key presses, results, hostile menu links, the off switch
  const press = async (tab, key, code, vk, modifiers = 0, text) => {
    await tab.call('Input.dispatchKeyEvent', {type: text ? 'keyDown' : 'rawKeyDown', modifiers, key, code, windowsVirtualKeyCode: vk, text});
    await tab.call('Input.dispatchKeyEvent', {type: 'keyUp', modifiers, key, code, windowsVirtualKeyCode: vk});
  };
  const typeInto = (tab, text) => tab.call('Input.insertText', {text});
  const qsNames = tab => tab.evaluate("[...document.querySelectorAll('.bs-qs-name')].map(n => n.textContent)");
  const qsOpen = tab => tab.evaluate("!!document.querySelector('dialog.bs-qs') && document.querySelector('dialog.bs-qs').open");
  const qc = await openTab('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx');
  const ql = await openTab('http://lms.bahria.edu.pk/Student/Dashboard.php');
  try { await qc.waitFor("!!document.querySelector('#header .bs-qs-btn')", 'search button in the CMS header'); }
  catch (e) { throw Error(e.message + ' | ' + await qc.evaluate("JSON.stringify({site: document.documentElement.dataset.bahriaStudio, header: !!document.querySelector('#header .navbar-header'), menu: document.querySelectorAll('aside#sideBar a[href]').length, btn: document.querySelectorAll('.bs-qs-btn').length, ready: document.readyState})") + ' | errors: ' + JSON.stringify(qc.errors).slice(0, 400)); }
  await ql.waitFor("!!document.querySelector('.navbar-custom-menu .bs-qs-btn')", 'search button in the LMS header');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-btn').getAttribute('aria-label')"), 'Search pages');
  assert.equal(await ql.evaluate("document.querySelectorAll('.bs-qs-btn').length"), 1, 'one button, however often the page is re-processed');
  assert.equal(await qsOpen(ql), false, 'closed to start with');
  // Ctrl+K opens it, focused and listing every page; Ctrl+K again closes it
  await press(ql, 'k', 'KeyK', 75, 2);
  await ql.waitFor("document.querySelector('dialog.bs-qs') && document.querySelector('dialog.bs-qs').open && document.activeElement.id === 'bs-qs-input'", 'Ctrl+K opens the search with the cursor in the box');
  assert.ok((await qsNames(ql)).includes('Assignments') && (await qsNames(ql)).includes('Dashboard'), 'every page of the menu is listed');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-item[data-here=\"true\"] .bs-qs-here').textContent"), 'You are here');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-item[aria-selected=\"true\"]').dataset.here"), undefined, 'the page you are on is not the one pre-selected');
  await press(ql, 'k', 'KeyK', 75, 2);
  await ql.waitFor("!document.querySelector('dialog.bs-qs').open", 'Ctrl+K again closes it');
  // typing finds pages by related words; the first result is selected; the address is the portal\'s own
  await press(ql, 'k', 'KeyK', 75, 2); await ql.waitFor("document.querySelector('dialog.bs-qs').open", 'reopened');
  await typeInto(ql, 'homework');
  await ql.waitFor("document.querySelectorAll('.bs-qs-item').length === 1", 'one result for "homework"');
  assert.deepEqual(await qsNames(ql), ['Assignments']);
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-link').href"), 'http://lms.bahria.edu.pk/Student/Assignments.php');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-input').getAttribute('aria-activedescendant')"), 'bs-qs-opt-0');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-live').textContent"), '1 page');
  // a half-remembered name still works, nothing matching says so
  await ql.evaluate("document.querySelector('.bs-qs-input').select(); 0"); await typeInto(ql, 'asignmnts');
  await ql.waitFor("document.querySelector('.bs-qs-name') && document.querySelector('.bs-qs-name').textContent === 'Assignments'", 'a typo still finds it');
  await ql.evaluate("document.querySelector('.bs-qs-input').select(); 0"); await typeInto(ql, 'zzzzqq');
  await ql.waitFor("!document.querySelector('.bs-qs-empty').hidden && document.querySelectorAll('.bs-qs-item').length === 0", 'empty state');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-empty').textContent"), 'No page matches \u201czzzzqq\u201d.');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-input').hasAttribute('aria-activedescendant')"), false);
  await press(ql, 'Enter', 'Enter', 13, 0, '\r');
  assert.equal(new URL(await ql.evaluate("location.href")).pathname, '/Student/Dashboard.php', 'Enter with no result goes nowhere');
  // Escape closes, and the search can be reopened
  await press(ql, 'Escape', 'Escape', 27);
  await ql.waitFor("!document.querySelector('dialog.bs-qs').open", 'Escape closes it');
  // "/" opens it, but never while typing in a field
  await ql.evaluate("(() => { const i = document.createElement('input'); i.id = 'scratch'; i.type = 'text'; document.body.append(i); i.focus(); return 1; })()");
  await press(ql, '/', 'Slash', 191, 0, '/');
  await sleep(300);
  assert.equal(await qsOpen(ql), false, '"/" typed into a text box does not open the search');
  assert.equal(await ql.evaluate("document.getElementById('scratch').value"), '/', 'and the character is typed as normal');
  await ql.evaluate("document.getElementById('scratch').remove(); document.activeElement.blur(); 0");
  await press(ql, '/', 'Slash', 191, 0, '/');
  await ql.waitFor("document.querySelector('dialog.bs-qs').open", '"/" opens the search');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-input').value"), '', 'without typing a "/" into the box');
  // arrows move, Enter opens the page
  await typeInto(ql, 'a');
  await ql.waitFor("document.querySelectorAll('.bs-qs-item').length >= 2", 'several results for "a"');
  const selectedBefore = await ql.evaluate("document.querySelector('.bs-qs-input').getAttribute('aria-activedescendant')");
  await press(ql, 'ArrowDown', 'ArrowDown', 40);
  assert.notEqual(await ql.evaluate("document.querySelector('.bs-qs-input').getAttribute('aria-activedescendant')"), selectedBefore, 'ArrowDown moves the selection');
  await press(ql, 'ArrowUp', 'ArrowUp', 38); await press(ql, 'ArrowUp', 'ArrowUp', 38);
  assert.ok(await ql.evaluate("document.querySelector('.bs-qs-item[aria-selected=\"true\"]') !== null && document.querySelectorAll('.bs-qs-item[aria-selected=\"true\"]').length === 1"), 'one item is selected, and it wraps around');
  await ql.evaluate("document.querySelector('.bs-qs-input').select(); 0"); await typeInto(ql, 'assign');
  await ql.waitFor("document.querySelector('.bs-qs-name') && document.querySelector('.bs-qs-name').textContent === 'Assignments'", 'assign finds Assignments');
  assert.equal(await ql.evaluate("document.querySelector('.bs-qs-name mark').textContent"), 'Assign', 'the matched letters are highlighted');
  await press(ql, 'Enter', 'Enter', 13, 0, '\r');
  await ql.waitFor("location.pathname === '/Student/Assignments.php' && !!document.querySelector('.bs-due-main')", 'Enter opens the page');
  // the CMS: groups are shown, only safe links are listed
  await qc.evaluate("(() => { const list = document.getElementById('sideMenuList'); for (const [href, text] of [['javascript:alert(document.domain)', 'Evil script'], ['https://evil.example/phish', 'Evil site'], ['https://bahria.edu.pk.evil.example/x', 'Evil lookalike'], ['data:text/html,x', 'Evil data']]) { const a = document.createElement('a'); a.className = 'list-group-item'; a.href = href; a.textContent = text; list.append(a); } return 1; })()");
  await press(qc, 'k', 'KeyK', 75, 2);
  await qc.waitFor("document.querySelector('dialog.bs-qs') && document.querySelector('dialog.bs-qs').open", 'Ctrl+K on the CMS');
  assert.ok(!(await qsNames(qc)).some(n => /^Evil/.test(n)), 'menu links to other sites or scripts are never listed: ' + (await qsNames(qc)).join(', '));
  await typeInto(qc, 'evil');
  await qc.waitFor("!document.querySelector('.bs-qs-empty').hidden", 'nothing for the hostile links');
  await qc.evaluate("document.querySelector('.bs-qs-input').select(); 0"); await typeInto(qc, 'atendance');
  await qc.waitFor("document.querySelector('.bs-qs-name') && document.querySelector('.bs-qs-name').textContent === 'Attendance'", 'CMS typo search');
  assert.equal(await qc.evaluate("document.querySelector('.bs-qs-group').textContent"), 'Courses', 'the submenu it lives in is shown');
  assert.equal(await qc.evaluate("document.querySelector('.bs-qs-link').href"), 'http://cms.bahria.edu.pk/Sys/Student/ClassAttendance/StudentWiseAttendance.aspx');
  await press(qc, 'Escape', 'Escape', 27);
  assert.equal(await qc.evaluate("document.querySelector('aside a[href*=\"TimeTable\"]').getAttribute('href')"), '/Sys/Student/CourseRegistration/TimeTable.aspx', 'the portal menu links are left exactly as they were');
  // the off switch: no button, no shortcut
  await options.evaluate("document.getElementById('nav-portals').click(); document.getElementById('quickSearch').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with quick search off');
  await qc.waitFor("!document.querySelector('.bs-qs-btn') && !document.querySelector('dialog.bs-qs')", 'button and window removed when quick search is off');
  await press(qc, 'k', 'KeyK', 75, 2); await sleep(300);
  assert.equal(await qc.evaluate("!!document.querySelector('dialog.bs-qs')"), false, 'Ctrl+K does nothing when it is off');
  await options.evaluate("document.getElementById('quickSearch').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with quick search on');
  await qc.waitFor("!!document.querySelector('#header .bs-qs-btn')", 'back when it is turned on');
  // the settings preview shows it too, and switching a portal off removes it
  await options.waitFor("!!document.getElementById('preview-frame').contentDocument.querySelector('.bs-qs-btn')", 'search button in the settings preview');
  await options.evaluate("document.getElementById('preview-frame').src = 'preview/lms/dashboard.html'; 0");
  await options.waitFor("!!document.getElementById('preview-frame').contentDocument.querySelector('.navbar-custom-menu .bs-qs-btn')", 'search button in the LMS settings preview (the LMS page, not the previous one)');
  await options.evaluate("document.getElementById('preview-frame').contentDocument.querySelector('.bs-qs-btn').click(); 0");
  await options.waitFor("document.getElementById('preview-frame').contentDocument.querySelector('.bs-qs-here') && document.getElementById('preview-frame').contentDocument.querySelector('.bs-qs-here').textContent === 'You are here'", 'the page you are on is marked, in the settings preview');
  assert.equal(await options.evaluate("document.getElementById('preview-frame').contentDocument.querySelector('.bs-qs-item[aria-selected=\"true\"]').dataset.here"), undefined, 'and it is not the pre-selected one');
  await options.evaluate("document.getElementById('preview-frame').src = 'preview/cms/dashboard.html'; 0");
  await popupL.evaluate("document.getElementById('lms').click(); 0");
  await ql.waitFor("!document.querySelector('.bs-qs-btn') && !document.querySelector('dialog.bs-qs')", 'removed with the LMS');
  await popupL.evaluate("document.getElementById('lms').click(); 0");
  await ql.waitFor("!!document.querySelector('.bs-qs-btn')", 'and back');
  for (const tab of [qc, ql]) { tab.ws.close(); await fetch(`http://127.0.0.1:${debugPort}/json/close/${tab.id}`); }
  console.log('quick search: Ctrl+K and /, results, typo tolerance, hostile links ignored, Enter and Escape, off switch');

  // 6f. the portal chooser: every card looks alike; the one you point at lights up (icon and button together) in the theme's colour
  const ce = await openTab('http://cms.bahria.edu.pk/');
  await ce.call('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});   // a desktop window: the sidebar rules only apply from 768 px wide
  await ce.waitFor("document.querySelectorAll('.bs-card-icon').length === 6", 'six cards drawn');
  // the header over the photo: the page has no sidebar, so it stays see-through with light lettering, in light themes as well as dark ones
  const landHead = () => ce.evaluate("(() => { const h = document.querySelector('#header'), cs = getComputedStyle(h), n = document.querySelector('#header a.navbar-brand.Name') || document.querySelector('#header a.navbar-brand'); return { bgImage: cs.backgroundImage, bgColor: cs.backgroundColor, brand: getComputedStyle(n).color, shown: n.getBoundingClientRect().width > 0, hide: document.getElementById('pageContainer').classList.contains('HideSideBar'), sidebar: !!document.querySelector('aside#sideBar'), height: Math.round(h.getBoundingClientRect().height) }; })()");
  const lh = await landHead();
  assert.ok(lh.bgImage === 'none' && /^rgba\(0, 0, 0, 0\)$|^transparent$/.test(lh.bgColor), 'the landing-page header is see-through, not a coloured or white bar: ' + JSON.stringify(lh));
  assert.equal(lh.brand, 'rgb(255, 255, 255)', 'its lettering is white, on the photo: ' + JSON.stringify(lh));
  assert.equal(await ce.evaluate("parseInt(getComputedStyle(document.querySelector('#footer')).marginLeft, 10)"), 0, 'and the footer is not pushed aside for a sidebar rail that is not there');
  // December 2026: the university draws its own crest before the brand name and a navy "Welcome" heading; Campuslit shows one crest, and its own white heading
  assert.deepEqual(await ce.evaluate("(() => { const b = document.querySelector('#brandName'); return { mine: !!document.querySelector('#header .bs-emblem'), theirs: getComputedStyle(b, '::before').content, welcome: [getComputedStyle(document.querySelector('.portal-welcome')).display, getComputedStyle(document.querySelector('.portal-welcome h1')).color, getComputedStyle(document.querySelector('.portal-welcome-divider'), '::before').backgroundColor], heroShown: getComputedStyle(document.querySelector('.bs-landing-hero')).display, footer: getComputedStyle(document.querySelector('#footer')).color }; })()"), { mine: true, theirs: 'none', welcome: ['block', 'rgb(255, 255, 255)', 'rgb(242, 184, 75)'], heroShown: 'none', footer: 'rgba(255, 255, 255, 0.86)' }, 'the landing page: one crest, the welcome heading in white with its gold lines, and a footer that can be read');
  const lg = await openTab('http://cms.bahria.edu.pk/Logins/Student/Login.aspx');
  await lg.waitFor("!!document.documentElement.dataset.bsLogin && !!document.querySelector('.bs-login-header')", 'the sign-in page is themed'); await sleep(900);   // colours ease in
  assert.deepEqual(await lg.evaluate("(() => { const f = getComputedStyle(document.querySelector('#footer')); return { welcome: getComputedStyle(document.querySelector('.portal-welcome')).display, heading: getComputedStyle(document.querySelector('.portal-welcome h1')).color, line: getComputedStyle(document.querySelector('.portal-welcome-divider'), '::before').backgroundColor, footer: f.color, size: f.fontSize, link: getComputedStyle(document.querySelector('#footer a')).color, brand: document.querySelectorAll('.bs-login-brand').length }; })()"), { welcome: 'block', heading: 'rgb(255, 255, 255)', line: 'rgb(242, 184, 75)', footer: 'rgba(255, 255, 255, 0.88)', size: '12px', link: 'rgb(255, 255, 255)', brand: 1 }, 'the sign-in page: the welcome heading is kept, white on the dark photo with its gold lines; one brand; a footer that can be read');
  lg.ws.close(); await fetch(`http://127.0.0.1:${debugPort}/json/close/${lg.id}`);
  const cardLook = () => ce.evaluate("[...document.querySelectorAll('.portal-card')].map(c => { const i = getComputedStyle(c.querySelector('.bs-card-icon')), b = getComputedStyle(c.querySelector('.portal-btn')); return {kind: c.className.replace('portal-card ', ''), iconBg: i.backgroundColor, iconInk: i.color, btnBg: b.backgroundColor, btnInk: b.color}; })");
  const centre = sel => ce.evaluate("(() => { const n = document.querySelector(" + JSON.stringify(sel) + "); n.scrollIntoView({block: 'center'}); const r = n.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()");
  await ce.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 2, y: 2}); await sleep(450);
  const idle = await cardLook();
  assert.equal(new Set(idle.map(c => c.iconBg)).size, 1, 'at rest every icon looks the same (Student is not singled out): ' + JSON.stringify(idle));
  assert.equal(new Set(idle.map(c => c.btnBg)).size, 1, 'and so does every button');
  for (const kind of ['student', 'faculty', 'candidate']) {
    const at = await centre('.portal-card.' + kind + ' .portal-content h2');
    await ce.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: at.x, y: at.y}); await sleep(450);
    const now = await cardLook(), lit = now.find(c => c.kind === kind);
    assert.notEqual(lit.iconBg, idle[0].iconBg, kind + ': the icon lights up on hover');
    assert.notEqual(lit.btnBg, idle[0].btnBg, kind + ': the button lights up on hover');
    assert.equal(lit.iconBg, lit.btnBg, kind + ': icon and button take the same colour (the theme accent)');
    assert.equal(lit.iconInk, lit.btnInk, kind + ': and the same readable ink');
    assert.deepEqual(now.filter(c => c.kind !== kind).map(c => [c.iconBg, c.btnBg]), idle.filter(c => c.kind !== kind).map(c => [c.iconBg, c.btnBg]), kind + ': the other cards stay as they were');
  }
  await ce.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 2, y: 2});
  if (process.env.SHOT_DIR) { const at = await centre('.portal-card.faculty .portal-content h2'); await ce.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: at.x, y: at.y}); await sleep(450); await writeFile(process.env.SHOT_DIR + '/chooser-hover.png', Buffer.from((await ce.call('Page.captureScreenshot', {format: 'png'})).data, 'base64')); }
  ce.ws.close(); await fetch(`http://127.0.0.1:${debugPort}/json/close/${ce.id}`);
  console.log('portal chooser: all cards alike, the hovered one lights up in the theme colour');

  // 6g. first-run guide: the popup welcome, the Guide page, and the one-time hints on the portals
  const ALL_SEEN = {v: 1, welcome: true, notifyAsked: true, seen: ['attendance', 'assignments', 'timetable', 'search']};
  const guideNow = () => options.evaluate("chrome.storage.local.get('bahriaStudioGuide').then(d => JSON.stringify(d.bahriaStudioGuide === undefined ? null : d.bahriaStudioGuide))").then(JSON.parse);
  const setGuide = value => options.evaluate(value === null ? "chrome.storage.local.remove('bahriaStudioGuide').then(() => 0)" : "chrome.storage.local.set({bahriaStudioGuide: " + JSON.stringify(value) + "}).then(() => 0)");
  const closeTab = async tab => { tab.ws.close(); await fetch(`http://127.0.0.1:${debugPort}/json/close/${tab.id}`); };
  const front = async url => { const tab = await openTab(url); await tab.call('Page.bringToFront'); return tab; };
  const tipsOf = tab => tab.evaluate("[...document.querySelectorAll('.bs-tip')].map(t => t.dataset.key)");
  const geometry = (tab, anchorSel) => tab.evaluate("(() => { const t = document.querySelector('.bs-tip').getBoundingClientRect(), a = document.querySelector(" + JSON.stringify(anchorSel) + ").getBoundingClientRect(); return {tipTop: t.top, tipBottom: t.bottom, tipLeft: t.left, tipRight: t.right, anchorTop: a.top, anchorBottom: a.bottom, anchorMid: (a.left + a.right) / 2, width: innerWidth}; })()");

  // the popup welcome and tour
  await setGuide(null);
  const wp = await front(`chrome-extension://${extId}/popup.html`);
  await wp.waitFor("document.body.classList.contains('is-welcome') && !document.getElementById('welcome').hidden", 'welcome on the first open');
  assert.equal(await wp.evaluate("document.body.dataset.anim"), 'on', 'the opening animation is on by default');
  assert.equal(await wp.evaluate("document.getElementById('w-title').textContent"), 'Welcome to Campuslit');
  assert.equal(await wp.evaluate("document.getElementById('w-key').textContent"), 'Press Ctrl+K');
  assert.equal(await wp.evaluate("getComputedStyle(document.querySelector('.pop-list')).display"), 'none', 'the controls wait behind the welcome');
  assert.equal(await wp.evaluate("document.querySelector('#welcome .ring').getAnimations().length > 0 && document.querySelector('#welcome .dot').getAnimations().length > 0"), true, 'the logo animates');
  assert.ok(await wp.evaluate("document.body.getBoundingClientRect().height") < 580, 'the welcome fits in a browser popup (600px at most)');
  assert.equal(await wp.evaluate("document.activeElement.id"), 'w-tour', 'the first button has the focus');
  await options.waitFor("chrome.storage.local.get('bahriaStudioGuide').then(d => !!d.bahriaStudioGuide && d.bahriaStudioGuide.welcome === true)", 'showing the welcome is remembered at once (it never nags, even if the popup is closed)');
  await press(wp, 'Escape', 'Escape', 27);
  await wp.waitFor("document.getElementById('welcome').hidden && !document.getElementById('notify-ask').hidden", 'Escape skips the welcome, and the one-time notifications question follows');
  assert.equal(await wp.evaluate("document.getElementById('tour').hidden"), true, 'and no tour starts');
  assert.equal(await wp.evaluate("document.getElementById('na-title').textContent"), 'Get alerts?');
  assert.equal(await wp.evaluate("document.activeElement.id"), 'na-yes', 'the question has the focus');
  assert.ok(await wp.evaluate("document.body.getBoundingClientRect().height") < 580, 'the question fits in a browser popup (600px at most)');
  assert.equal(await wp.evaluate("getComputedStyle(document.querySelector('.pop-list')).display"), 'none', 'the controls wait behind the question');
  await options.evaluate("chrome.storage.local.get('bahriaStudioPreferences').then(d => JSON.stringify(!!(d.bahriaStudioPreferences && d.bahriaStudioPreferences.notify && d.bahriaStudioPreferences.notify.enabled)))").then(v => assert.equal(v, 'false', 'nothing is switched on before the answer'));
  await wp.evaluate("document.getElementById('na-no').click(); 0");
  await wp.waitFor("document.getElementById('notify-ask').hidden && !document.body.classList.contains('is-welcome')", 'Not now closes the question');
  await options.waitFor("chrome.storage.local.get('bahriaStudioGuide').then(d => d.bahriaStudioGuide.notifyAsked === true)", 'the answer is remembered, so it never nags');
  assert.notEqual(await wp.evaluate("getComputedStyle(document.querySelector('.pop-list')).display"), 'none', 'the controls are back');
  assert.ok(await wp.evaluate("document.querySelector('.pop-brand .ring').getAnimations().length > 0"), 'and the header logo animates when the popup opens');
  await closeTab(wp);
  const wp2 = await front(`chrome-extension://${extId}/popup.html`);
  await wp2.waitFor("document.querySelectorAll('.pop-swatch').length === 7", 'popup drawn'); await sleep(700);
  assert.equal(await wp2.evaluate("document.body.classList.contains('is-welcome')"), false, 'the welcome does not come back');
  assert.ok(await wp2.evaluate("document.body.getBoundingClientRect().height") < 590, 'the popup fits in a browser popup (600px at most), with the theme cards well spaced');
  // the tour, from the footer: every step has a skip button, the card never covers what it points at, and it stays inside the popup
  await wp2.call('Emulation.setDeviceMetricsOverride', {width: 360, height: 553, deviceScaleFactor: 1, mobile: false});
  await wp2.evaluate("document.getElementById('tour-link').click(); 0");
  await wp2.waitFor("!document.getElementById('tour').hidden && document.getElementById('tour').dataset.mode === 'spot' && document.getElementById('tour-title').textContent === 'Switch it on or off'", 'tour step 1');
  assert.equal(await wp2.evaluate("document.getElementById('tour-count').textContent"), 'Step 1 of 4');
  assert.equal(await wp2.evaluate("document.querySelector('.pop-list').inert"), true, 'the popup behind the tour cannot be clicked or tabbed into');
  const TARGETS = ['.pop-list', '#themes', '#system', '#customize'];
  for (let i = 0; i < 4; i++) {
    await wp2.waitFor("document.getElementById('tour-count').textContent === 'Step " + (i + 1) + " of 4'", 'step ' + (i + 1)); await sleep(350);
    const tg = await wp2.evaluate("(() => { const sel = " + JSON.stringify(TARGETS[i]) + ", t = (sel === '#system' ? document.getElementById('system').closest('.pop-list') : document.querySelector(sel)).getBoundingClientRect(), c = document.querySelector('.tour-card').getBoundingClientRect(), sp = document.querySelector('.tour-spot').getBoundingClientRect(); return {t: [t.left, t.top, t.right, t.bottom], c: [c.left, c.top, c.right, c.bottom], sp: [sp.left, sp.top, sp.right, sp.bottom], w: innerWidth, h: innerHeight, skip: !document.getElementById('tour-skip').hidden, back: !document.getElementById('tour-back').hidden}; })()");
    assert.ok(tg.skip, 'step ' + (i + 1) + ' has a skip button');
    assert.equal(tg.back, i > 0, 'back from the second step on');
    assert.ok(tg.sp[0] <= tg.t[0] && tg.sp[1] <= tg.t[1] && tg.sp[2] >= tg.t[2] && tg.sp[3] >= tg.t[3], 'the spotlight surrounds ' + TARGETS[i] + ': ' + JSON.stringify(tg));
    assert.ok(tg.c[0] >= 0 && tg.c[2] <= tg.w && tg.c[1] >= 0 && tg.c[3] <= tg.h, 'the card stays inside the popup: ' + JSON.stringify(tg));
    assert.ok(tg.c[3] <= tg.t[1] || tg.c[1] >= tg.t[3], 'the card does not cover what it explains: ' + JSON.stringify(tg));
    if (i < 3) await wp2.evaluate("document.getElementById('tour-next').click(); 0");
  }
  await press(wp2, 'ArrowLeft', 'ArrowLeft', 37);
  await wp2.waitFor("document.getElementById('tour-count').textContent === 'Step 3 of 4'", 'the left arrow goes back');
  await press(wp2, 'ArrowRight', 'ArrowRight', 39); await press(wp2, 'ArrowRight', 'ArrowRight', 39);
  await wp2.waitFor("document.getElementById('tour').dataset.mode === 'center' && document.getElementById('tour-title').textContent === 'You are all set'", 'the last step');
  assert.equal(await wp2.evaluate("document.getElementById('tour-skip').hidden && !document.getElementById('tour-guide').hidden && document.getElementById('tour-next').textContent === 'Done'"), true, 'the last step offers the full guide and Done');
  await wp2.evaluate("document.getElementById('tour-next').click(); 0");
  await wp2.waitFor("document.getElementById('tour').hidden && document.querySelector('.pop-list').inert === false", 'Done ends the tour and gives the popup back');
  // skipping, at any step
  await wp2.evaluate("document.getElementById('tour-link').click(); 0");
  await wp2.waitFor("!document.getElementById('tour').hidden && document.getElementById('tour-title').textContent === 'Switch it on or off'", 'tour again from the footer');
  await wp2.evaluate("document.getElementById('tour-next').click(); 0");
  await wp2.waitFor("document.getElementById('tour-count').textContent === 'Step 2 of 4'", 'step 2');
  await wp2.evaluate("document.getElementById('tour-skip').click(); 0");
  await wp2.waitFor("document.getElementById('tour').hidden && document.querySelector('.pop-list').inert === false", 'Skip tour ends it from the middle');
  await wp2.evaluate("document.getElementById('tour-link').click(); 0");
  await wp2.waitFor("!document.getElementById('tour').hidden", 'tour once more');
  await press(wp2, 'Escape', 'Escape', 27);
  await wp2.waitFor("document.getElementById('tour').hidden", 'Escape skips the tour');
  await closeTab(wp2);
  // "Take the tour again" in settings asks for the whole welcome and tour at the next open, even though it was seen already
  await options.evaluate("document.getElementById('nav-guide').click(); 0");
  await options.waitFor("!document.getElementById('section-guide').hidden", 'Guide section');
  await options.evaluate("document.getElementById('retake-tour').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('tour')", 'the settings page says what happens');
  let replay = (await guideNow()).tour === true;
  if (replay) {
    const wp4 = await front(`chrome-extension://${extId}/popup.html`);
    await wp4.waitFor("document.body.classList.contains('is-welcome') && !document.getElementById('welcome').hidden", 'the welcome plays again');
    await wp4.evaluate("document.getElementById('w-tour').click(); 0");
    await wp4.waitFor("!document.getElementById('tour').hidden && document.getElementById('tour-title').textContent === 'Switch it on or off'", 'and the tour follows when you take it');
    await wp4.evaluate("document.getElementById('tour-skip').click(); 0");
    await options.waitFor("chrome.storage.local.get('bahriaStudioGuide').then(d => d.bahriaStudioGuide.tour === false && d.bahriaStudioGuide.welcome === true)", 'the request is used up once the welcome shows');
    await closeTab(wp4);
  }   // otherwise the browser opened the toolbar popup itself, which is what the button tries first
  // the opening animation can be turned off in settings, and then nothing animates
  await options.evaluate("document.getElementById('nav-portals').click(); document.getElementById('openingAnimation').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with the opening animation off');
  const wa = await front(`chrome-extension://${extId}/popup.html`);
  await wa.waitFor("document.querySelectorAll('.pop-swatch').length === 7", 'popup drawn'); await sleep(700);
  assert.equal(await wa.evaluate("document.body.dataset.anim"), 'off');
  assert.equal(await wa.evaluate("document.getAnimations().length"), 0, 'nothing animates with the setting off');
  assert.equal(await wa.evaluate("getComputedStyle(document.querySelector('.pop-brand .ring')).strokeDashoffset"), '0px', 'the logo is simply drawn');
  await closeTab(wa);
  await options.evaluate("document.getElementById('openingAnimation').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with the opening animation back on');
  await sleep(400);

  // the Guide page in settings
  await options.evaluate("document.getElementById('nav-guide').click(); 0");
  await options.waitFor("!document.getElementById('section-guide').hidden", 'Guide section');
  assert.equal(await options.evaluate("document.getElementById('section-title').textContent"), 'Guide');
  assert.equal(await options.evaluate("document.querySelectorAll('.guide-item').length"), 12, 'every feature is described in the Guide (six earlier ones, five added in 1.3.0, exam mode)');
  assert.equal(await options.evaluate("getComputedStyle(document.querySelector('.preview')).display"), 'none', 'the live preview steps aside for the guide');
  assert.equal(await options.evaluate("document.getElementById('guide-progress').textContent"), 'No hints dismissed yet.');
  await setGuide({v: 1, welcome: true, seen: ['search', 'timetable']});
  await options.waitFor("document.getElementById('guide-progress').textContent === '2 of 4 hints dismissed.'", 'progress follows the stored record');
  await options.evaluate("document.getElementById('reset-guide').click(); 0");
  await options.waitFor("chrome.storage.local.get('bahriaStudioGuide').then(d => !!d.bahriaStudioGuide && d.bahriaStudioGuide.seen.length === 0 && d.bahriaStudioGuide.welcome === true)", 'Show the hints again clears the hints but keeps the welcome as seen');
  await options.waitFor("document.getElementById('guide-progress').textContent === 'No hints dismissed yet.'", 'progress after the reset');
  await options.evaluate("document.querySelector('.guide-go[data-goto=portals]').click(); 0");
  await options.waitFor("!document.getElementById('section-portals').hidden && document.getElementById('section-guide').hidden", 'a guide link opens the matching settings page');

  // hints on the portals: one per page, once each, pointing at the thing they describe
  await setGuide(null);
  const ta = await front('http://lms.bahria.edu.pk/Student/Assignments.php');
  await ta.waitFor("document.querySelectorAll('.bs-tip').length > 0", 'the Assignments hint');
  assert.deepEqual(await tipsOf(ta), ['assignments'], 'one hint on the page, the one about this page');
  assert.equal(await ta.evaluate("document.querySelector('.bs-tip').previousElementSibling.classList.contains('bs-due')"), true, 'it sits under the Due soon card');
  assert.equal(await ta.evaluate("document.querySelector('.bs-tip-title').textContent"), 'Due soon, at a glance');
  await ta.evaluate("document.querySelector('.bs-tip-ok').click(); 0");
  await ta.waitFor("!document.querySelector('.bs-tip')", 'Got it removes the hint');
  await options.waitFor("chrome.storage.local.get('bahriaStudioGuide').then(d => { const g = d.bahriaStudioGuide; return !!g && g.v === 1 && g.welcome === false && g.seen.join() === 'assignments' && g.tour === false && Object.keys(g).length === 5; })", 'only that one hint is remembered');
  await ta.evaluate("window.__old = true; location.reload(); 0"); await ta.waitFor("!window.__old && !!document.querySelector('.bs-due-main')", 'reloaded');
  await ta.waitFor("document.querySelectorAll('.bs-tip').length > 0", 'the search hint is next');
  assert.deepEqual(await tipsOf(ta), ['search'], 'the Assignments hint does not come back, and still only one hint');
  let g = await geometry(ta, '.bs-qs-btn');
  assert.ok(g.tipTop >= g.anchorBottom && g.tipLeft >= 0 && g.tipRight <= g.width && g.tipLeft <= g.anchorMid && g.anchorMid <= g.tipRight, 'it sits under the search button and inside the window: ' + JSON.stringify(g));
  assert.equal(await ta.evaluate("document.querySelector('.bs-qs-btn').classList.contains('bs-tip-target')"), true, 'the button is ringed');
  assert.match(await ta.evaluate("document.querySelector('.bs-tip-text').textContent"), /^Press Ctrl\+K or \//);
  await press(ta, 'Escape', 'Escape', 27);
  await ta.waitFor("!document.querySelector('.bs-tip') && !document.querySelector('.bs-tip-target')", 'Escape dismisses it and removes the ring');
  await options.waitFor("chrome.storage.local.get('bahriaStudioGuide').then(d => d.bahriaStudioGuide.seen.join() === 'assignments,search')", 'and remembers it');
  await ta.evaluate("window.__old = true; location.reload(); 0"); await ta.waitFor("!window.__old && !!document.querySelector('.bs-due-main')", 'reloaded again');
  await sleep(2600);
  assert.deepEqual(await tipsOf(ta), [], 'nothing left to show on this page');
  await closeTab(ta);
  const tt3 = await front('http://cms.bahria.edu.pk/Sys/Student/CourseRegistration/TimeTable.aspx');
  await tt3.waitFor("document.querySelectorAll('.bs-tip').length > 0", 'the time table hint');
  assert.deepEqual(await tipsOf(tt3), ['timetable']);
  g = await geometry(tt3, '.bs-tt-export');
  assert.ok((g.tipTop >= g.anchorBottom || g.tipBottom <= g.anchorTop) && g.tipLeft >= 0 && g.tipRight <= g.width, 'it points at the Add to calendar button: ' + JSON.stringify(g));
  await tt3.evaluate("document.querySelector('.bs-tip-ok').click(); 0");
  await tt3.waitFor("!document.querySelector('.bs-tip')", 'dismissed');
  await closeTab(tt3);
  await setGuide({v: 1, welcome: true, seen: ['assignments', 'timetable', 'search']});
  const dash = await front('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx');
  await dash.waitFor("document.querySelectorAll('.bs-tip').length > 0", 'the attendance hint');
  assert.deepEqual(await tipsOf(dash), ['attendance']);
  assert.match(await dash.evaluate("document.querySelector('.bs-tip-text').textContent"), /finish above 75%/);
  await dash.evaluate("document.querySelector('.bs-tip-ok').click(); 0");
  await dash.waitFor("!document.querySelector('.bs-tip')", 'dismissed');
  await closeTab(dash);
  // someone who finds quick search by themselves is never told about it
  await setGuide(null);
  const ld = await front('http://lms.bahria.edu.pk/Student/Dashboard.php');
  await ld.waitFor("!!document.querySelector('.bs-qs-btn')", 'search button');
  await press(ld, 'k', 'KeyK', 75, 2);
  await ld.waitFor("document.querySelector('dialog.bs-qs') && document.querySelector('dialog.bs-qs').open", 'quick search opened');
  await options.waitFor("chrome.storage.local.get('bahriaStudioGuide').then(d => !!d.bahriaStudioGuide && d.bahriaStudioGuide.seen.includes('search'))", 'using search counts as seeing its hint');
  await press(ld, 'Escape', 'Escape', 27);
  await sleep(2600);
  assert.deepEqual(await tipsOf(ld), [], 'no search hint');
  await closeTab(ld);
  // the off switch: no welcome, no hints, and the settings preview never shows any
  await setGuide(null);
  await options.evaluate("document.getElementById('nav-guide').click(); document.getElementById('tips').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with tips off');
  const wq = await front(`chrome-extension://${extId}/popup.html`);
  await wq.waitFor("document.querySelectorAll('.pop-swatch').length === 7", 'popup drawn'); await sleep(900);
  assert.equal(await wq.evaluate("document.body.classList.contains('is-welcome')"), false, 'no welcome with tips off');
  await closeTab(wq);
  const lq = await front('http://lms.bahria.edu.pk/Student/Assignments.php');
  await lq.waitFor("!!document.querySelector('.bs-due-main')", 'assignments page'); await sleep(2800);
  assert.deepEqual(await tipsOf(lq), [], 'no hints with tips off');
  await closeTab(lq);
  await options.evaluate("document.getElementById('tips').click(); document.getElementById('save').click(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved with tips back on');
  await options.evaluate("document.getElementById('nav-themes').click(); 0");
  await sleep(1800);
  assert.equal(await options.evaluate("document.getElementById('preview-frame').contentDocument.querySelectorAll('.bs-tip').length"), 0, 'the settings preview never shows hints');
  await setGuide(ALL_SEEN);
  console.log('first-run guide: welcome and tour (skip at any step, replay, animation switch), Guide page, one hint per page shown once and pointing at its feature, off switch, reset');

  // 6h. LMS sidebar: the rail, the header's logo block and the page margin always agree (expanded, collapsed, and while the edge is dragged)
  const sb = await front('http://lms.bahria.edu.pk/Student/Dashboard.php');
  await sb.call('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
  await sb.waitFor("!!document.querySelector('.bs-resizer') && document.documentElement.dataset.bahriaStudio === 'lms'", 'LMS sidebar with its resizer');
  await sb.waitFor("(() => { const side = document.querySelector('.main-sidebar').getBoundingClientRect(), strip = document.querySelector('.bs-resizer'); const hit = document.elementFromPoint(side.right - 4, side.top + 300); return strip.parentElement === document.body && strip.getBoundingClientRect().left >= side.right - 1 && !(hit && hit.closest('.bs-resizer')); })()", 'LMS: the drag strip sits outside the sidebar, so it never covers the menu scrollbar');
  const railWidths = () => sb.evaluate("(() => { const q = s => document.querySelector(s) || (() => { throw new Error('missing ' + s); })(), w = s => Math.round(q(s).getBoundingClientRect().width), m = s => Math.round(parseFloat(getComputedStyle(q(s)).marginLeft)); try { return {rail: w('.main-sidebar'), logo: w('.main-header .logo'), page: m('.content-wrapper'), foot: m('.main-footer'), bar: m('.main-header .navbar')}; } catch (e) { return {error: e.message}; } })()");
  const settle = () => sb.evaluate("document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* already done */ } }); 0");   // a background-less headless tab does not always advance time: jump easing to its end
  const easing = () => sb.evaluate("document.getAnimations().filter(a => a.transitionProperty === 'width' || a.transitionProperty === 'margin-left').length");
  const agree = (v, label) => assert.ok(!v.error && v.rail === v.logo && v.logo === v.page && v.page === v.bar && v.bar === v.foot, label + ': ' + JSON.stringify(v));
  await sb.evaluate("document.body.classList.remove('hold-transition'); 0");   // AdminLTE's own script does this once the page has loaded; the fake portal has no such script
  await sleep(500); let rw = await railWidths(); agree(rw, 'expanded'); assert.equal(rw.rail, 250, 'default width');
  const edge = await sb.evaluate("(() => { const r = document.querySelector('.bs-resizer').getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + 200}; })()");
  await sb.call('Input.dispatchMouseEvent', {type: 'mousePressed', x: edge.x, y: edge.y, button: 'left', clickCount: 1});
  for (const dx of [20, 55, 90, 130, 60, -20]) {
    await sb.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: edge.x + dx, y: edge.y, button: 'left'}); await sleep(60);
    assert.equal(await easing(), 0, 'no easing while dragging by ' + dx + ' (each piece would otherwise lag behind the pointer by a different amount): ' + await sb.evaluate("document.getAnimations().filter(a => a.transitionProperty).map(a => a.effect.target.tagName + '.' + a.effect.target.className + ' ' + a.transitionProperty).join(' | ') + ' // html=' + document.documentElement.className"));
    agree(await railWidths(), 'while dragging by ' + dx);
  }
  await sb.call('Input.dispatchMouseEvent', {type: 'mouseReleased', x: edge.x - 20, y: edge.y, button: 'left'}); await sleep(200); await settle();
  rw = await railWidths(); agree(rw, 'after the drag'); assert.ok(rw.rail >= 200 && rw.rail <= 420 && rw.rail !== 250, 'the new width stuck: ' + rw.rail);
  // dragging as far left as it goes stops where the header block still fits (the name and emblem are never cut off)
  const edge2 = await sb.evaluate("(() => { const r = document.querySelector('.bs-resizer').getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + 200}; })()");
  await sb.call('Input.dispatchMouseEvent', {type: 'mousePressed', x: edge2.x, y: edge2.y, button: 'left', clickCount: 1});
  await sb.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 5, y: edge2.y, button: 'left'}); await sleep(80);
  const narrow = await sb.evaluate("(() => { const logo = document.querySelector('.main-header .logo'), r = document.querySelector('.bs-resizer'); return {rail: Math.round(document.querySelector('.main-sidebar').getBoundingClientRect().width), fits: logo.scrollWidth <= logo.clientWidth + 1, min: Number(r.getAttribute('aria-valuemin'))}; })()");
  await sb.call('Input.dispatchMouseEvent', {type: 'mouseReleased', x: 5, y: edge2.y, button: 'left'}); await sleep(150); await settle();
  assert.ok(narrow.fits, 'at the narrowest, the name still fits: ' + JSON.stringify(narrow));
  assert.equal(narrow.rail, narrow.min, 'it stops at the measured minimum: ' + JSON.stringify(narrow));
  assert.ok(narrow.min >= 200 && narrow.min <= 300, 'a sensible minimum: ' + JSON.stringify(narrow));
  const justUnder = await sb.evaluate("(() => { const root = document.documentElement, was = root.style.getPropertyValue('--bs-side'); root.classList.add('bs-instant'); root.style.setProperty('--bs-side', (" + narrow.min + " - 6) + 'px'); const logo = document.querySelector('.main-header .logo'), cut = logo.scrollWidth > logo.clientWidth + 1; root.style.setProperty('--bs-side', was); root.classList.remove('bs-instant'); return cut; })()");
  assert.equal(justUnder, true, 'and the minimum really is the edge: a few pixels narrower would cut the name off');
  await sb.evaluate("document.body.classList.toggle('sidebar-collapse'); 0");   // what AdminLTE's own script does on the menu button (the fake portal does not load it)
  await sleep(150); assert.ok(await easing() > 0, 'toggling the menu eases the width, all pieces together'); await settle();
  rw = await railWidths(); agree(rw, 'collapsed'); assert.equal(rw.rail, 68, 'the collapsed rail is 68px wide: ' + JSON.stringify(rw));
  const centres = await sb.evaluate("(() => { const logo = document.querySelector('.main-header .logo .logo-mini img, .main-header .logo .logo-mini').getBoundingClientRect(), icon = document.querySelector('.sidebar-menu > li > a > .fa').getBoundingClientRect(); return {logo: Math.round(logo.left + logo.width / 2), icon: Math.round(icon.left + icon.width / 2)}; })()");
  assert.ok(Math.abs(centres.logo - centres.icon) <= 1, 'the emblem sits right above the icons: ' + JSON.stringify(centres));
  // the collapsed rail names an item when you point at it (the portal's own bubble never showed)
  const sbItem = await sb.evaluate("(() => { const a = document.querySelectorAll('.sidebar-menu > li > a')[2], r = a.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: a.textContent.replace(/\\s+/g, ' ').trim() }; })()");
  await sb.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: sbItem.x, y: sbItem.y}); await sleep(350);
  const sbTip = await sb.evaluate("(() => { const t = document.querySelector('.bs-rail-tip'); return t ? { on: t.dataset.on, text: t.textContent, left: parseInt(t.style.left, 10) } : null; })()");
  assert.ok(sbTip && sbTip.on === 'true' && sbTip.text === sbItem.label && sbTip.left >= 58, 'pointing at an icon of the collapsed LMS rail names it: ' + JSON.stringify([sbTip, sbItem]));
  await sb.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 700, y: 500}); await sleep(300);
  assert.equal(await sb.evaluate("document.querySelector('.bs-rail-tip').dataset.on"), 'false', 'and the label goes away');
  if (process.env.SHOT_DIR) await writeFile(process.env.SHOT_DIR + '/lms-collapsed.png', Buffer.from((await sb.call('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  await sb.evaluate("document.body.classList.toggle('sidebar-collapse'); 0"); await sleep(150); await settle();
  agree(await railWidths(), 'expanded again');
  await closeTab(sb);
  console.log('LMS sidebar: rail, logo block and page margin agree when expanded, collapsed and while dragging');

  // 6i. CMS sidebar: with a long campus name, dragging left stops where the name still fits inside the header
  const cs = await front('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx');
  await cs.call('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
  await cs.waitFor("!!document.querySelector('.bs-resizer') && document.documentElement.dataset.bahriaStudio === 'cms'", 'CMS sidebar with its resizer');
  await cs.waitFor("(() => { const side = document.querySelector('aside#sideBar').getBoundingClientRect(), strip = document.querySelector('.bs-resizer'); const hit = document.elementFromPoint(side.right - 4, side.top + 300); return strip.parentElement === document.body && strip.getBoundingClientRect().left >= side.right - 1 && !(hit && hit.closest('.bs-resizer')); })()", 'CMS: the drag strip sits outside the sidebar, so it never covers the menu scrollbar');
  await cs.evaluate("document.getElementById('brandName').textContent = 'Bahria University Karachi Campus'; document.getElementById('brandShortName').textContent = 'Karachi Campus'; 0");
  const cmsEdge = await cs.evaluate("(() => { const r = document.querySelector('.bs-resizer').getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + 200}; })()");
  await cs.call('Input.dispatchMouseEvent', {type: 'mousePressed', x: cmsEdge.x, y: cmsEdge.y, button: 'left', clickCount: 1});
  await cs.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 5, y: cmsEdge.y, button: 'left'}); await sleep(80);
  const cmsNarrow = await cs.evaluate("(() => { const h = document.querySelector('#header .navbar-header'), r = document.querySelector('.bs-resizer'); return {side: Math.round(document.querySelector('aside#sideBar').getBoundingClientRect().width), fits: h.scrollWidth <= h.clientWidth + 1 && h.scrollHeight <= h.clientHeight + 1, min: Number(r.getAttribute('aria-valuemin'))}; })()");
  await cs.call('Input.dispatchMouseEvent', {type: 'mouseReleased', x: 5, y: cmsEdge.y, button: 'left'});
  assert.ok(cmsNarrow.fits, 'the long campus name still fits at the narrowest: ' + JSON.stringify(cmsNarrow));
  assert.equal(cmsNarrow.side, cmsNarrow.min, 'it stops at the measured minimum: ' + JSON.stringify(cmsNarrow));
  assert.ok(cmsNarrow.min >= 200 && cmsNarrow.min <= 340, 'a sensible minimum: ' + JSON.stringify(cmsNarrow));
  const cmsCut = await cs.evaluate("(() => { const root = document.documentElement; root.classList.add('bs-instant'); root.style.setProperty('--bs-side', (" + cmsNarrow.min + " - 24) + 'px'); const h = document.querySelector('#header .navbar-header'), cut = h.scrollWidth > h.clientWidth + 1 || h.scrollHeight > h.clientHeight + 1 || [...h.querySelectorAll('a.navbar-brand')].some(n => n.id !== 'aSideBar' && n.offsetWidth && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1)); root.style.removeProperty('--bs-side'); root.classList.remove('bs-instant'); return cut; })()");
  assert.equal(cmsCut, true, 'and narrower than the minimum plus its small margin would cut the name off');
  await closeTab(cs);
  console.log('sidebars: dragging stops where the header name still fits (LMS and CMS)');
  // the CMS sidebar folds to an icon rail (like the LMS): the portal's own button adds HideSideBar, which the portal uses to hide the sidebar completely
  const rl = await openTab('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx');
  await rl.call('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
  await rl.waitFor("!!document.querySelector('#aSideBar') && !!document.querySelector('#sideMenuList')", 'sidebar and button');
  await rl.evaluate("document.getElementById('aSideBar').addEventListener('click', () => document.getElementById('pageContainer').classList.toggle('HideSideBar')); document.querySelectorAll('[data-toggle=collapse]').forEach(a => a.addEventListener('click', e => e.preventDefault())); 0");   // the portal's own script does this; the sample page here comes without it
  await sleep(600);
  const railM = () => rl.evaluate("(() => { const w = s => Math.round(document.querySelector(s).getBoundingClientRect().width), l = s => Math.round(document.querySelector(s).getBoundingClientRect().left); return { hide: document.getElementById('pageContainer').classList.contains('HideSideBar'), aside: w('aside#sideBar'), asideLeft: l('aside#sideBar'), content: l('#pageContent'), footer: l('#footer'), btn: w('#aSideBar'), item: Math.round(document.querySelector('#sideMenuList > a.list-group-item').getBoundingClientRect().height), labelHidden: getComputedStyle(document.querySelector('#sideMenuList > a.list-group-item')).fontSize, scroll: document.documentElement.scrollWidth <= innerWidth + 1 }; })()");
  const openM = await railM(); assert.equal(openM.hide, false); assert.ok(openM.aside > 200, 'open: the full sidebar ' + JSON.stringify(openM));
  await rl.evaluate("document.getElementById('aSideBar').click(); 0"); await sleep(500);
  const railed = await railM();
  assert.deepEqual([railed.hide, railed.aside, railed.asideLeft, railed.content, railed.footer, railed.btn, railed.scroll], [true, 68, 0, 68, 68, 68, true], 'folded: a 68 px icon rail, the page and footer start beside it, the menu button fills the top of the rail: ' + JSON.stringify(railed));
  assert.ok(railed.item >= 40 && railed.labelHidden === '0px', 'icons only: ' + JSON.stringify(railed));
  // whatever the portal draws inside a menu link (a caret as an element, a mark made with ::after, a badge) must not push the icon off the middle of the rail
  await rl.evaluate("(() => { const st = document.createElement('style'); st.textContent = 'aside#sideBar a.list-group-item[data-toggle=collapse]::after { content: \"\\u203a\"; position: static; margin-left: auto; font-size: 20px; } aside#sideBar a.list-group-item > i { display: inline-block !important; margin-left: auto; }'; document.head.append(st); const b = document.createElement('b'); b.textContent = 'NEW'; b.style.cssText = 'margin-left:auto;font-size:10px'; document.querySelector('#sideMenuList > a.list-group-item').append(b); })(); 0");
  await sleep(300);
  const centred = await rl.evaluate("[...document.querySelectorAll('#sideMenuList > a.list-group-item')].filter(a => a.querySelector('.menu-icon')).map(a => { const r = a.querySelector('.menu-icon').getBoundingClientRect(), q = a.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round((r.top + r.height / 2) - (q.top + q.height / 2))]; })");
  assert.ok(centred.length >= 4 && centred.every(c => Math.abs(c[0] - 34) <= 1 && Math.abs(c[1]) <= 1), 'every icon sits in the middle of its tile and of the 68 px rail, across and down, whatever else the portal puts in the link: ' + JSON.stringify(centred));
  const labels = await rl.evaluate("[...document.querySelectorAll('#sideMenuList > a.list-group-item')].every(a => a.getAttribute('data-bs-label') && a.getAttribute('data-bs-label').length > 1) && [...document.querySelectorAll('#sideMenuList .list-group-subMenu')].every(d => getComputedStyle(d).display === 'none')");
  assert.equal(labels, true, 'every item has a label for the tooltip, and the sub-menus are not drawn inside the rail');
  const itemAt = await rl.evaluate("(() => { const r = document.querySelectorAll('#sideMenuList > a.list-group-item')[2].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: document.querySelectorAll('#sideMenuList > a.list-group-item')[2].getAttribute('data-bs-label') }; })()");
  await rl.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: itemAt.x, y: itemAt.y}); await sleep(350);
  const tipOn = await rl.evaluate("(() => { const t = document.querySelector('.bs-rail-tip'); return t ? { on: t.dataset.on, text: t.textContent, left: parseInt(t.style.left, 10) } : null; })()");
  assert.ok(tipOn && tipOn.on === 'true' && tipOn.text === itemAt.label && tipOn.left >= 68, 'hovering an icon names it: ' + JSON.stringify(tipOn));
  await rl.call('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 600, y: 400}); await sleep(300);
  assert.equal(await rl.evaluate("document.querySelector('.bs-rail-tip').dataset.on"), 'false', 'and the label goes away');
  // a menu with sub-pages opens the full sidebar again (through the portal's own button)
  await rl.evaluate("document.querySelector('#sideMenuList > a[data-toggle=collapse]').click(); 0"); await sleep(600);
  const back = await railM(); assert.ok(!back.hide && back.aside > 200 && back.content > 200, 'a menu with sub-pages opens the full sidebar: ' + JSON.stringify(back));
  // switched off: the portal's own behaviour returns (fully hidden), and nothing of the rail stays
  await rl.evaluate("document.getElementById('aSideBar').click(); 0"); await sleep(400);
  const popupR = await openTab(`chrome-extension://${extId}/popup.html`); await popupR.evaluate("document.getElementById('cms').click(); 0"); await sleep(700);
  assert.equal(await rl.evaluate("!document.querySelector('.bs-rail-tip') && !document.querySelector('[data-bs-label]')"), true, 'switched off: no label or tooltip left behind');
  await popupR.evaluate("document.getElementById('cms').click(); 0"); await sleep(500); await closeTab(popupR); await closeTab(rl);
  console.log('sidebar rail: the CMS folds to an icon rail, labels on hover, a menu with sub-pages opens the full sidebar, gone when switched off');


  // 7. attendance planner (dashboard rows and the Attendance page), on the plain rule "more than 75%"
  await cms.evaluate("window.__beforeReload = true; location.reload(); 0"); try { await cms.waitFor("!window.__beforeReload && document.readyState === 'complete' && document.querySelectorAll('.bs-att-row').length > 0", 'dashboard reloaded (the new page, not the old one)', 20000); }
  catch (e) { throw Error(e.message + ' | page: ' + await cms.evaluate("JSON.stringify({old: !!window.__beforeReload, ready: document.readyState, site: document.documentElement.dataset.bahriaStudio, att: !!document.querySelector('.bs-att'), rows: document.querySelectorAll('.bs-att-row').length, body: !!document.querySelector('.attendance-container .attendance-body'), scripts: [...document.querySelectorAll('script:not([src])')].filter(x => x.textContent.includes('renderAttendanceSummaryChart(')).length})").catch(x => 'eval failed: ' + x)); }
  const notes = await cms.evaluate("[...document.querySelectorAll('.bs-att-row')].map(r => r.querySelector('b').textContent + '|' + r.dataset.level + '|' + r.querySelector('.bs-att-note').textContent).join('\\n')");
  assert.equal(notes.split('\n').length, 8, 'a row and a note for every course: ' + JSON.stringify(notes).slice(0, 700));
  assert.match(notes, /CSC 220\|ok\|Can miss up to 11 hrs of the remaining 24 hrs and still finish above 75%/);
  assert.match(notes, /CEN 223\|bad\|Attend at least 22 hrs of the remaining 27 hrs to finish above 75%/);
  assert.match(notes, /CSL 220\|ok\|Can miss up to 3 lab sessions \(9 hrs\) of the remaining 27 hrs/, 'a 1-credit lab is a 3-hour session a week, so 3 whole sessions');
  assert.match(notes, /CSC 360\|ok\|Can miss up to 7 hrs of the remaining 24 hrs/);
  assert.equal(await cms.evaluate("document.querySelector('.bs-att-summary').textContent"), '1 course is at or below 75%: CEN 223', 'banner names the course');
  assert.equal(await cms.evaluate("document.querySelector('.bs-att-row b').textContent"), 'CEN 223', 'the course at risk is listed first');
  assert.equal(await cms.evaluate("[...document.querySelectorAll('.bs-att-row b')].slice(1).map(b => b.textContent).join(',')"), 'CSC 220,CSL 220,CSC 340,CSL 340,CSC 360,SEN 311,CEL 223', "the rest keep the portal's order");
  const att = await openTab('http://cms.bahria.edu.pk/Sys/Student/ClassAttendance/StudentWiseAttendance.aspx');
  await att.waitFor("!!document.querySelector('.bs-plan .bs-att-row')", 'planner card on the Attendance page');
  assert.equal(await att.evaluate("document.querySelectorAll('.bs-plan .bs-att-row').length"), 8);
  assert.equal(await att.evaluate("document.querySelectorAll('#pageContent table tbody tr').length"), 8, "the portal's own table is left as it was");
  assert.match(await att.evaluate("document.querySelector('.bs-plan-head').textContent"), /Attendance planner.*Fall-2026/);
  // a corrupted record: that one course says so and nothing else breaks
  const bad = await openTab('http://cms.bahria.edu.pk/Sys/Student/ClassAttendance/StudentWiseAttendance.aspx?bad=1');
  await bad.waitFor("!!document.querySelector('.bs-plan .bs-att-row')", 'planner with a corrupted record');
  const badNotes = await bad.evaluate("[...document.querySelectorAll('.bs-plan .bs-att-row')].map(r => r.querySelector('b').textContent + '|' + r.querySelector('.bs-att-note').textContent).join('\\n')");
  assert.match(badNotes, /CSC 340\|Cannot work this out from the numbers on the page/); assert.match(badNotes, /CSC 220\|Can miss up to 11 hrs/, 'other courses unaffected');
  const badDash = await openTab('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx?bad=1');
  await badDash.waitFor("!!document.querySelector('.bs-att')", 'dashboard with a corrupted record');
  assert.match(await badDash.evaluate("[...document.querySelectorAll('.bs-att-row')].find(r => r.querySelector('b').textContent === 'CSC 340').querySelector('.bs-att-note').textContent"), /Cannot work this out/);
  // the semester length is a setting: changing it rewrites the rows on the open tabs (14 weeks: 42 hrs in the semester, 18 to go, attend at least 8)
  await options.evaluate("document.getElementById('nav-portals').click(); (() => { const w = document.getElementById('semesterWeeks'); w.value = '14'; w.dispatchEvent(new Event('input', {bubbles: true})); document.getElementById('save').click(); })(); 0");
  await options.waitFor("document.getElementById('status').textContent.includes('Saved')", 'saved the semester length');
  assert.equal(await options.evaluate("document.getElementById('weeks-output').textContent"), '14 weeks');
  await cms.waitFor("[...document.querySelectorAll('.bs-att-row')].find(r => r.querySelector('b').textContent === 'CSC 220')?.querySelector('.bs-att-note').textContent === 'Can miss up to 10 hrs of the remaining 18 hrs and still finish above 75%'", 'rows rewritten for a 14-week semester');
  await att.waitFor("!!document.querySelector('.bs-plan .bs-att-row') && document.querySelector('.bs-plan').textContent.includes('remaining 18 hrs')", 'the Attendance page follows the setting too');
  assert.equal(JSON.parse(await options.evaluate("new Promise(r => chrome.storage.local.get('bahriaStudioPreferences', d => r(JSON.stringify(d.bahriaStudioPreferences))))")).semesterWeeks, 14);
  // 8. nothing Campuslit draws may show placeholder text such as "undefined" or "NaN" (catches a missing value that no other check looks at)
  for (const [tab, selector, what] of [[cms, '.bs-att', 'dashboard attendance'], [att, '.bs-plan', 'attendance planner'], [tt, '.bs-tt', 'time table'], [asg, '.bs-due', 'assignments card'], [lms, '.bs-remind', 'reminder popup']]) {
    const found = await tab.evaluate(`(() => { const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})]; return nodes.length ? nodes.map(n => n.textContent).join(' | ') : null; })()`);
    if (found === null && selector === '.bs-remind') continue;   // the popup only exists while something is due
    assert.notEqual(found, null, what + ' is on the page');
    assert.doesNotMatch(found, /\bundefined\b|\bNaN\b|\[object|\bnull\b/, what + ' shows placeholder text: ' + found.slice(0, 200));
  }
  assert.match(await cms.evaluate("document.querySelector('.bs-att-legend').textContent"), /85% and above.*Above 75%.*75% or below/, 'the attendance legend names all three bands');

  // switching the CMS off removes everything the planner added
  const popup2 = await openTab(`chrome-extension://${extId}/popup.html`);
  await popup2.evaluate("document.getElementById('cms').click(); 0");
  await cms.waitFor("!document.querySelector('.bs-att') && !document.documentElement.dataset.bahriaStudio", 'planner removed when the CMS is switched off');
  await att.waitFor("!document.querySelector('.bs-plan') && !document.querySelector('.bs-att-note')", 'planner card removed from the Attendance page');
  await popup2.evaluate("document.getElementById('cms').click(); 0");
  await att.waitFor("!!document.querySelector('.bs-plan .bs-att-row')", 'planner back when the CMS is switched on again');
  console.log('attendance planner: dashboard and Attendance page, corrupted record handled, removed when switched off');

  // 5c. next class: the time table page keeps a note, the dashboards say which class is next, and the setting forgets it
  const readKey = key => options.evaluate(`new Promise(r => chrome.storage.local.get(${JSON.stringify(key)}, d => r(JSON.stringify(d[${JSON.stringify(key)}] === undefined ? null : d[${JSON.stringify(key)}]))))`).then(JSON.parse);
  const putNote = note => options.evaluate(`chrome.storage.local.set({ bahriaStudioTimetable: ${JSON.stringify(note)} }).then(() => 0)`);
  const nextCard = tab => tab.evaluate("(() => { const c = document.querySelector('.bs-next'); return c && !c.hidden ? { state: c.dataset.state, text: c.textContent.replace(/\\s+/g, ' ').trim(), badge: (c.querySelector('.bs-next-badge') || {}).textContent } : null; })()");
  const snap = async (tab, name) => { await tab.call('Page.bringToFront'); await sleep(300); const r = await tab.call('Page.captureScreenshot', { format: 'png' }); await writeFile(path.join(artifacts, name), Buffer.from(r.data, 'base64')); };   // only the tab in front can be captured
  const pktNow = () => { const d = new Date(Date.now() + 5 * 3600000); return { day: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
  const ttNote = await readKey('bahriaStudioTimetable');
  assert.ok(ttNote && ttNote.events.length === classCount && ttNote.savedAt > 0, 'opening the time table page keeps a note of its classes: ' + JSON.stringify(ttNote).slice(0, 160));
  assert.deepEqual(Object.keys(ttNote.events[0]).sort(), ['building', 'day', 'end', 'lab', 'room', 'start', 'title'], 'only the day, times, title and room are kept');
  assert.ok(!/teacher|klass|secret/i.test(JSON.stringify(ttNote)), 'no teacher or class names in the note');
  await tt.waitFor("!!document.querySelector('.bs-tt .bs-tt-item')", 'the time table tab has finished redrawing (each visit refreshes the note, as it should)'); await sleep(1500);
  // a class that is on now, and one later today
  const ncT0 = pktNow(), liveStart = Math.max(0, ncT0.minutes - 35), liveEnd = Math.min(1440, ncT0.minutes + 25), laterStart = Math.min(1400, ncT0.minutes + 90);
  const ncEvents = [{ day: ncT0.day, start: liveStart, end: liveEnd, title: 'Probe Networks', room: 'B-12', building: 'Block B', lab: false }];
  if (ncT0.minutes <= 1300) ncEvents.push({ day: ncT0.day, start: laterStart, end: laterStart + 30, title: 'Probe Lab', room: 'L2', building: '', lab: true });
  await putNote({ v: 1, semester: 'Fall-2026', savedAt: Date.now(), events: ncEvents, hint: false });
  await cms.call('Page.reload'); await cms.waitFor("document.readyState === 'complete' && !!document.querySelector('.bs-next')", 'the CMS dashboard draws the card');
  await lms.call('Page.reload'); await lms.waitFor("document.readyState === 'complete' && !!document.querySelector('.bs-next')", 'and the LMS dashboard');
  for (const [name, tab] of [['CMS', cms], ['LMS', lms]]) {
    const card = await tab.waitFor("(() => { const c = document.querySelector('.bs-next'); return c && !c.hidden && c.dataset.state === 'live'; })()", name + ' card shows a live class').then(() => nextCard(tab));
    assert.equal(card.badge, 'Now'); assert.match(card.text, /Probe Networks/); assert.match(card.text, /Ends in \d+ min/); assert.match(card.text, /B-12, Block B/);
    if (ncEvents.length > 1) assert.match(card.text, /Then.*Probe Lab \(Lab\)/, name + ': what comes after it');
  }
  assert.equal(await cms.evaluate("document.querySelector('.bs-next').nextElementSibling.querySelector('.notification-container') !== null"), true, 'on the CMS the card sits right above Notifications');
  const cmsNew = await openTab('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx?portal=new');
  await cmsNew.waitFor("!!document.querySelector('.bs-next') && !!document.querySelector('.sd-hero')", 'the newer CMS dashboard draws the Next class card');
  assert.equal(await cmsNew.evaluate("(() => { const c = document.querySelector('.bs-next'); return c.previousElementSibling.classList.contains('sd-hero') && c.nextElementSibling.classList.contains('sd-row-top'); })()"), true, 'on the newer CMS dashboard the card sits between the welcome banner and the Notifications row');
  await closeTab(cmsNew);
  assert.equal(await lms.evaluate("document.querySelector('.bs-next').previousElementSibling.classList.contains('bs-hero')"), true, 'on the LMS it sits right under the greeting');
  assert.equal(await lms.evaluate("document.querySelectorAll('.bs-next').length + document.querySelectorAll('.bs-next-old').length >= 1"), true);
  await cms.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); await cms.evaluate("scrollTo(0, 0); 0"); await sleep(500);
  await snap(cms, 'next-class-cms.png');
  await snap(lms, 'next-class-lms.png');
  // another tab changes the note: the open dashboards follow without a reload
  await putNote({ v: 1, semester: 'Fall-2026', savedAt: Date.now(), events: [{ day: ncT0.day, start: liveStart, end: liveEnd, title: 'Changed Elsewhere', room: '', building: '', lab: false }], hint: false });
  await cms.waitFor("/Changed Elsewhere/.test(document.querySelector('.bs-next').textContent)", 'the CMS card follows a change made elsewhere');
  await lms.waitFor("/Changed Elsewhere/.test(document.querySelector('.bs-next').textContent)", 'and the LMS card');
  assert.equal(await lms.evaluate("document.querySelectorAll('.bs-next').length"), 1, 'still one card');
  // a note from last semester is not used
  await putNote({ v: 1, semester: 'Spring', savedAt: Date.now() - 200 * 86400000, events: ncEvents, hint: false });
  await lms.waitFor("!document.querySelector('.bs-next') || document.querySelector('.bs-next').hidden", 'a stale note shows nothing on the LMS');
  await cms.waitFor("(() => { const c = document.querySelector('.bs-next'); return c && !c.hidden && c.dataset.state === 'empty'; })()", 'and on the CMS it becomes the suggestion to open the time table');
  // the suggestion: a link to the time table, and a way to hide it for good
  const ncTip = await nextCard(cms); assert.match(ncTip.text, /See your next class here.*Open your Time Table once/);
  assert.equal(await cms.evaluate("document.querySelector('.bs-next a.bs-next-btn').href"), 'https://cms.bahria.edu.pk/Sys/Student/CourseRegistration/TimeTable.aspx');
  await snap(cms, 'next-class-tip.png');
  // a real mouse click (press, a pause, release) while the page keeps changing, as the real portal does: the buttons must not be swapped out under the mouse
  const realClick = async (tab, selector) => {
    const box = await tab.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await tab.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await tab.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await sleep(250);
    await tab.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  };
  await cms.call('Page.bringToFront'); await cms.call('Emulation.setFocusEmulationEnabled', { enabled: true }); await sleep(300);   // a background tab has its timers slowed down
  await cms.evaluate("window.__noise = setInterval(() => { const d = document.createElement('div'); d.className = 'noise'; document.body.append(d); d.remove(); }, 20); 0");
  await realClick(cms, '.bs-next .bs-next-hide');
  await cms.waitFor("document.querySelector('.bs-next').hidden", 'Hide removes the suggestion, even with the page busy changing');
  await cms.evaluate("clearInterval(window.__noise); 0");
  assert.equal((await readKey('bahriaStudioTimetable')).hint, true, 'and remembers that it was hidden');
  await cms.call('Page.reload'); await cms.waitFor("document.readyState === 'complete'", 'reloaded'); await sleep(900);
  assert.equal(await cms.evaluate("!document.querySelector('.bs-next') || document.querySelector('.bs-next').hidden"), true, 'it stays hidden after a reload');
  // a fresh time table visit keeps the hidden suggestion hidden but brings the card back once a class is known
  await putNote({ v: 1, semester: 'Fall-2026', savedAt: Date.now(), events: ncEvents, hint: true });
  await cms.waitFor("(() => { const c = document.querySelector('.bs-next'); return c && !c.hidden && c.dataset.state === 'live'; })()", 'a ttNote time table brings the card back even after the suggestion was hidden');
  // the setting: off forgets the note and removes the cards, on brings them back
  const ncPrefs = await readKey('bahriaStudioPreferences');
  await options.evaluate(`chrome.storage.local.set({ bahriaStudioPreferences: ${JSON.stringify({ ...ncPrefs, nextClass: false })} }).then(() => 0)`);
  await lms.waitFor("!document.querySelector('.bs-next')", 'switching it off removes the LMS card'); await cms.waitFor("!document.querySelector('.bs-next') || document.querySelector('.bs-next').hidden", 'and the CMS card');
  await cms.call('Page.reload'); await cms.waitFor("document.readyState === 'complete'", 'reloaded'); await sleep(900);
  assert.equal(await readKey('bahriaStudioTimetable'), null, 'switched off, the note is forgotten');
  await options.evaluate(`chrome.storage.local.set({ bahriaStudioPreferences: ${JSON.stringify({ ...ncPrefs, nextClass: true })} }).then(() => 0)`);
  await putNote({ v: 1, semester: 'Fall-2026', savedAt: Date.now(), events: ncEvents, hint: false });
  await lms.waitFor("!!document.querySelector('.bs-next') && !document.querySelector('.bs-next').hidden", 'switched on again, the card returns');
  // the settings page shows and forgets the note
  await options.evaluate("location.hash = '#portals'; 0");
  await options.waitFor("/Remembering \\d+ class/.test(document.getElementById('remembered-tt').textContent) && !document.getElementById('forget-timetable').disabled", 'the settings page says what is remembered');
  await options.evaluate("document.getElementById('forget-timetable').click(); 0");
  await options.waitFor("/Nothing remembered yet/.test(document.getElementById('remembered-tt').textContent) && document.getElementById('forget-timetable').disabled", 'and forgets it on request');
  assert.equal(await readKey('bahriaStudioTimetable'), null);
  await options.call('Page.bringToFront');   // the busy-page click above needed the portal tab in front; the settings tab goes back to the front for the screenshots that follow
  console.log('next class: note saved by the time table page (classes only), cards on both dashboards, live updates, stale note ignored, suggestion hideable, setting off forgets, settings page forgets');

  // 5a. theme sharing: a bar at the top of the Custom theme page, always visible, with the code to copy and a box to paste one
  const BAR = '#share-bar';
  const evalBar = body => options.evaluate(`(() => { const bar = document.querySelector('${BAR}'); ${body} })()`);
  const pasteCode = text => evalBar(`const i = bar.querySelector('input[name=theme-code-in]'); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true;`);
  const clickAdd = () => evalBar("bar.querySelector('.share-add').click(); return true;");
  const addMsg = () => evalBar("return bar.querySelectorAll('.share-msg')[1].textContent;");
  const savedCustom = () => options.evaluate("new Promise(r => chrome.storage.local.get('bahriaStudioPreferences', d => r(JSON.stringify((d.bahriaStudioPreferences || {}).custom || null))))").then(JSON.parse);
  const codeFor = obj => options.evaluate(`BahriaShare.encode(${JSON.stringify({ soft: '', line: '', muted: '', navInk: '', gold: '', ...obj })})`);
  await options.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await options.evaluate("location.hash = '#studio'; 0");
  await options.waitFor(`!document.querySelector('${BAR}').hidden && document.querySelector('${BAR} input[name=theme-code-out]').value.startsWith('CL1-')`, 'the sharing bar shows a code for the custom theme');
  const place = await options.evaluate(`(() => { const bar = document.querySelector('${BAR}').getBoundingClientRect(), head = document.querySelector('header.bar').getBoundingClientRect(), work = document.querySelector('.work').getBoundingClientRect(), save = document.getElementById('save').getBoundingClientRect(); return { belowHeader: bar.top >= head.bottom - 1, aboveEditor: bar.bottom <= work.top + 1, belowSave: bar.top >= save.bottom, full: bar.width > work.width * .9, halves: [...document.querySelectorAll('${BAR} .share-half')].map(h => Math.round(h.getBoundingClientRect().top)) }; })()`);
  assert.equal(place.belowHeader && place.aboveEditor && place.belowSave && place.full, true, 'the bar sits right under the title and Save row, above the editor: ' + JSON.stringify(place));
  assert.equal(place.halves[0], place.halves[1], 'copy and paste sit side by side on one row');
  assert.equal(await options.evaluate("document.querySelectorAll('#share-bar input[name=theme-code-in]').length + document.querySelectorAll('#studio-root input[name=theme-code-in]').length"), 1, 'one paste box only, not one per state');
  await options.evaluate("location.hash = '#themes'; 0"); await options.waitFor(`document.querySelector('${BAR}').hidden`, 'the bar is only on the Custom theme page');
  await options.evaluate("location.hash = '#studio'; 0"); await options.waitFor(`!document.querySelector('${BAR}').hidden`, 'and comes back with it');
  const mine = await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-out]').value`);
  assert.ok(mine.length < 90, 'a short code: ' + mine.length);
  assert.equal(await options.evaluate("document.querySelector('#studio-name').value"), 'Rose Night');
  assert.equal(await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-out]').readOnly`), true, 'the shown code cannot be typed over');

  const sage = await codeFor({ name: 'Sage Day', bg: '#f3f6f1', surface: '#ffffff', nav: '#2d4a3a', ink: '#1b2a21', accent: '#3c7a57' });
  const mono = await codeFor({ name: 'Mono Light', bg: '#f4f4f4', surface: '#ffffff', nav: '#222222', ink: '#111111', accent: '#0a7a5a' });
  // paste inside a message and press Enter: it goes into the preview, unsaved, with Undo
  await pasteCode('Try my theme! ' + sage + ' enjoy');
  await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-in]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); 0`);
  await options.waitFor("document.querySelector('#studio-name').value === 'Sage Day'", 'Enter adds a pasted code');
  assert.match(await options.evaluate("document.querySelector('#studio-root .toast').textContent"), /Sage Day.*replaced your custom theme.*Undo/s);
  assert.equal(await options.evaluate("document.getElementById('dirty').hidden"), false, 'nothing is saved until Save is pressed');
  assert.equal((await savedCustom()).name, 'Rose Night', 'storage still holds the old theme');
  assert.notEqual(await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-out]').value`), mine, 'the shown code follows the theme');
  assert.equal(await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-in]').value`), '', 'the paste box empties after an add');
  await options.evaluate("[...document.querySelectorAll('#studio-root .toast button')].find(b => /Undo/.test(b.textContent)).click(); 0");
  await options.waitFor("document.querySelector('#studio-name').value === 'Rose Night'", 'Undo brings the previous theme back');
  assert.equal(await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-out]').value`), mine, 'and its code');
  // a bad code: told why, nothing changes, and the message clears when the person starts typing again
  await pasteCode('hello there'); await clickAdd();
  assert.match(await addMsg(), /does not look like a Campuslit theme code/);
  assert.equal(await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-in]').getAttribute('aria-invalid')`), 'true');
  assert.equal(await options.evaluate("document.querySelector('#studio-name').value"), 'Rose Night', 'a bad code changes nothing');
  await pasteCode('hello there!'); assert.doesNotMatch(await addMsg(), /does not look like/, 'typing clears the complaint');

  // Save reaches the open portal tabs
  await pasteCode(sage); await clickAdd();
  await options.waitFor("document.querySelector('#studio-name').value === 'Sage Day'", 'the add button works too');
  await options.evaluate("document.getElementById('save').click(); 0"); await options.waitFor("document.getElementById('dirty').hidden", 'saved');
  assert.equal((await savedCustom()).name, 'Sage Day', 'Save stores the shared theme');
  await cms.waitFor("document.documentElement.style.getPropertyValue('--bs-accent') === '#3c7a57'", 'the CMS tab takes the shared theme right away');
  await lms.waitFor("document.documentElement.style.getPropertyValue('--bs-accent') === '#3c7a57'", 'and so does the LMS tab');

  // no custom theme yet: nothing to copy, but a friend's code still works from the same bar
  await options.evaluate("(() => { const b = document.querySelector('#studio-root .studio-foot .btn.danger'); b.click(); b.click(); })()");
  await options.waitFor("!document.querySelector('#studio-root .studio-empty').hidden && document.querySelector('#studio-root .studio-editor').hidden", 'the empty state shows after removing the theme');
  const noTheme = await options.evaluate(`({ bar: !document.querySelector('${BAR}').hidden, code: document.querySelector('${BAR} input[name=theme-code-out]').value, placeholder: document.querySelector('${BAR} input[name=theme-code-out]').placeholder, copyDisabled: document.querySelector('${BAR} .share-copy').disabled })`);
  assert.deepEqual(noTheme, { bar: true, code: '', placeholder: 'Create or add a theme to get its code', copyDisabled: true }, 'with nothing to share, Copy is off and says why');
  await pasteCode('junk'); await clickAdd();
  assert.match(await addMsg(), /does not look like a Campuslit theme code/); assert.equal(await options.evaluate("document.querySelector('#studio-root .studio-empty').hidden"), false, 'a bad code leaves the empty state as it was');
  await pasteCode(mono); await clickAdd();
  await options.waitFor("document.querySelector('#studio-root .studio-empty').hidden && document.querySelector('#studio-name').value === 'Mono Light'", 'a code works from the empty state');
  const toast = await options.evaluate("document.querySelector('#studio-root .toast').textContent"); assert.match(toast, /Mono Light.*added.*Save to keep it/s); assert.ok(!/replaced/.test(toast), 'nothing was replaced, so it does not say so');
  assert.equal(await options.evaluate(`document.querySelector('${BAR} .share-copy').disabled`), false, 'Copy is on again');
  await options.evaluate("document.getElementById('save').click(); 0"); await options.waitFor("document.getElementById('dirty').hidden", 'saved again');
  assert.equal((await savedCustom()).name, 'Mono Light'); await cms.waitFor("document.documentElement.style.getPropertyValue('--bs-accent') === '#0a7a5a'", 'the CMS follows');
  const popupSwatch = await openTab(`chrome-extension://${extId}/popup.html`);
  await popupSwatch.waitFor("document.querySelector('.pop-swatch.custom .pop-name')?.textContent === 'Mono Light' && document.querySelector('.pop-swatch.custom').getAttribute('aria-pressed') === 'true'", 'the popup shows the shared theme as selected');

  // a theme whose text cannot be read: added anyway, flagged, and fixed in one click
  const washed = await codeFor({ name: 'Washed', bg: '#cccccc', surface: '#cccccc', nav: '#bbbbbb', ink: '#c8c8c8', accent: '#cfcfcf' });
  await pasteCode(washed); await clickAdd();
  await options.waitFor("document.querySelector('#studio-name').value === 'Washed'", 'a hard-to-read theme is still added');
  assert.match(await options.evaluate("document.querySelector('.a11y-summary').textContent"), /need/, 'the readability check flags it');
  await options.evaluate("[...document.querySelectorAll('.a11y button')].find(b => /Fix automatically/.test(b.textContent)).click(); 0");
  await options.waitFor("/All checks pass/.test(document.querySelector('.a11y-summary').textContent)", 'Fix automatically repairs it');
  assert.equal(await options.evaluate("document.querySelector('#studio-name').value"), 'Washed', 'the name survives the fix');

  // hostile pastes: huge, markup, control characters, two codes in one message
  const t0 = Date.now(); await pasteCode('CL1-' + 'A'.repeat(1500000)); await clickAdd();
  assert.ok(Date.now() - t0 < 3000, 'a 1.5 MB paste is handled at once'); assert.match(await addMsg(), /damaged|does not look|cut short/);
  for (const hostile of ['<img src=x onerror="window.__pwned=9">', '"><script>window.__pwned=9</script>', 'CL1-\u0000\u0007‮', 'javascript:alert(1)']) { await pasteCode(hostile); await clickAdd(); }
  assert.equal(await options.evaluate("window.__pwned || 0"), 0, 'nothing pasted ever runs');
  assert.equal(await options.evaluate("document.querySelector('#studio-name').value"), 'Washed', 'bad pastes never change the theme');
  await pasteCode('two codes: ' + sage + ' and ' + mono); await clickAdd();
  await options.waitFor("document.querySelector('#studio-name').value === 'Sage Day'", 'with two codes in a message the first one is used');
  await options.evaluate("[...document.querySelectorAll('#studio-root .toast button')].find(b => /Undo/.test(b.textContent)).click(); 0");
  await options.waitFor("document.querySelector('#studio-name').value === 'Washed'", 'Undo after the second add');

  // the clipboard: copied for real when the browser allows it, otherwise the code is selected for Ctrl+C
  await evalBar("bar.querySelector('.share-copy').click(); return true;");
  await options.waitFor(`/Code copied|Press Ctrl\\+C/.test(document.querySelector('${BAR} .share-msg').textContent)`, 'Copy code answers either way');
  const copied = await options.evaluate(`document.querySelector('${BAR} .share-msg').textContent`);
  if (/Code copied/.test(copied)) { const clip = await options.evaluate("navigator.clipboard.readText().catch(() => null)"); if (clip !== null) assert.equal(clip, await options.evaluate(`document.querySelector('${BAR} input[name=theme-code-out]').value`), 'the clipboard holds the code'); }
  else assert.equal(await options.evaluate(`(() => { const i = document.querySelector('${BAR} input[name=theme-code-out]'); return i.selectionEnd - i.selectionStart === i.value.length; })()`), true, 'the whole code is selected');
  console.log('theme sharing: top bar, copy, paste, Enter, Undo, Save to both portals, empty state, popup, contrast fix, hostile pastes, clipboard (' + (/Code copied/.test(copied) ? 'copied' : 'selected') + ')');

  // pictures: a wide window, then a phone where the two halves stack and nothing overflows
  await options.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 760, deviceScaleFactor: 1, mobile: false }); await options.evaluate("scrollTo(0, 0); 0"); await sleep(500);
  await writeFile(path.join(artifacts, 'share-top.png'), Buffer.from((await options.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await options.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true }); await options.evaluate("scrollTo(0, 0); 0"); await sleep(500);
  const overflow = await options.evaluate(`({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth, bar: [...document.querySelectorAll('${BAR} input, ${BAR} button')].filter(n => n.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length, stacked: (() => { const h = [...document.querySelectorAll('${BAR} .share-half')].map(n => n.getBoundingClientRect().top); return h[1] > h[0]; })() })`);
  assert.deepEqual(overflow, { page: 0, bar: 0, stacked: true }, 'on a phone the sharing bar stacks and fits: ' + JSON.stringify(overflow));
  await writeFile(path.join(artifacts, 'share-phone.png'), Buffer.from((await options.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await options.call('Emulation.clearDeviceMetricsOverride');

  // 5b. updates: the one-time "what's new" card, the version in the popup, and the Updates page
  await options.evaluate("chrome.storage.local.set({bahriaStudioNews: {from: '1.1.3', to: '1.2.2'}}).then(() => 0)");
  const upPop = await openTab(`chrome-extension://${extId}/popup.html`);
  await upPop.waitFor("!document.getElementById('news').hidden", 'the what’s new card appears after an update');
  const news = await upPop.evaluate("({ ver: document.getElementById('news-ver').textContent, items: document.querySelectorAll('#news-list li').length, more: document.getElementById('news-more').textContent, foot: document.getElementById('ver').textContent })");
  assert.equal(news.ver, '1.2.2'); assert.equal(news.items, 4, 'four lines at most'); assert.match(news.more, /more in All changes/); assert.match(news.foot, /^v\d+\.\d+\.\d+$/, 'the popup footer shows the version');
  await upPop.call('Emulation.setDeviceMetricsOverride', { width: 420, height: 720, deviceScaleFactor: 2, mobile: false }); await sleep(500); await writeFile(path.join(artifacts, 'updates-popup.png'), Buffer.from((await upPop.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await upPop.evaluate("document.getElementById('news-ok').click(); 0");
  await upPop.waitFor("document.getElementById('news').hidden", 'Got it closes the card');
  assert.equal(await options.evaluate("new Promise(r => chrome.storage.local.get('bahriaStudioNews', d => r(d.bahriaStudioNews === undefined)))"), true, 'closing it removes the note, so it shows once');
  await options.evaluate("chrome.storage.local.set({bahriaStudioNews: {from: 'not a version', to: '1.2.2'}}).then(() => 0)");
  await sleep(400);
  assert.equal(await upPop.evaluate("document.getElementById('news').hidden"), true, 'a damaged note shows nothing');
  await options.evaluate("chrome.storage.local.remove('bahriaStudioNews').then(() => 0)");
  const upd = await openTab(`chrome-extension://${extId}/options.html`); await upd.evaluate("location.hash = '#updates'; 0");
  await upd.waitFor("!document.getElementById('section-updates').hidden", 'the Updates page opens from its link');
  const page = await upd.evaluate("({ ver: document.getElementById('upd-ver').textContent, releases: document.querySelectorAll('#upd-list > li').length, current: [...document.querySelectorAll('.upd-current')].map(n => n.closest('.upd-head').querySelector('strong').textContent), button: !document.getElementById('upd-check').hidden })");
  assert.match(page.ver, /^Campuslit \d+\.\d+\.\d+$/); assert.ok(page.releases >= 3, 'the changes are listed'); assert.equal(page.current.length, 1, 'one version is marked Current'); assert.equal(page.button, true, 'Chrome gets the check button');
  await upd.evaluate("document.getElementById('upd-check').click(); 0");
  await upd.waitFor("!/^Checking/.test(document.getElementById('upd-result').textContent) && document.getElementById('upd-result').textContent.length > 10 && !document.getElementById('upd-check').disabled", 'the check ends with a plain answer');
  await upd.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }); await sleep(400); await writeFile(path.join(artifacts, 'updates-page.png'), Buffer.from((await upd.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  console.log('updates: what’s new shown once and removed, damaged note ignored, Updates page lists the versions and checks for updates');

  // 6. reset in the settings page returns every portal to the default look
  await options.evaluate("document.getElementById('reset').click(); 0");
  await options.waitFor("document.getElementById('reset-dialog').open", 'reset dialog');
  await options.evaluate("document.getElementById('confirm-reset').click(); 0");
  await cms.waitFor("document.documentElement.style.getPropertyValue('--bs-accent') === '#2f5bea'", 'CMS back to the default theme after reset');
  await lms.waitFor("document.documentElement.style.getPropertyValue('--bs-accent') === '#2f5bea'", 'LMS back to the default theme after reset');
  assert.equal(await options.evaluate("new Promise(r => chrome.storage.local.get('bahriaStudioPreferences', d => r(d.bahriaStudioPreferences === undefined)))"), true, 'reset removed the stored preferences');
  assert.equal(await readKey('bahriaStudioTimetable'), null, 'and the remembered time table');

  // ============================================================ the university's new Time Table and Profile pages (December 2026)
  const setTheme = async theme => { await options.evaluate("chrome.storage.local.set({bahriaStudioPreferences: {theme: '" + theme + "'}}).then(() => 0)"); await sleep(600); };
  // contrast of an element's text against what it sits on (translucent layers blended from the page down)
  const pageTools = "const rgba = c => { const x = document.createElement('canvas').getContext('2d', {willReadFrequently: true}); x.clearRect(0, 0, 1, 1); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };"
    + "const under = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(e); let bg = [255, 255, 255]; for (const e of chain) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) bg = bg.map((v, i) => Math.round(c[i] * c[3] + v * (1 - c[3]))); } return bg; };"
    + "const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };"
    + "const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };"
    + "const contrast = (sel, against) => { const el = document.querySelector(sel); if (!el) return {sel, missing: true}; const fg = rgba(getComputedStyle(el).color), bg = against ? against : under(el); const blended = fg.slice(0, 3).map((v, i) => Math.round(v * fg[3] + bg[i] * (1 - fg[3]))); return {sel, ratio: Math.round(ratio(blended, bg) * 100) / 100}; };";
  const lowContrast = (tab, list, min) => tab.evaluate("(() => { " + pageTools + " return " + JSON.stringify(list) + ".map(s => contrast(s)).filter(r => r.missing || r.ratio < " + min + "); })()");
  const TT_TEXT = ['.tt-card-head h3', '.tt-sub', '.tt-today-item.now .tt-today-title', '.tt-today-item.now .tt-today-meta span', '.tt-today-item.now .tt-today-time', '.tt-pill-now', '.tt-pill-next', '.tt-legend-item span:nth-child(2)', '.tt-legend-hours'];
  const tt0 = await openTab('http://cms.bahria.edu.pk/Sys/Student/CourseRegistration/TimeTable.aspx?portal=new');
  const pr0 = await openTab('http://cms.bahria.edu.pk/Sys/Student/Profile.aspx');
  for (const [theme, label] of [['navy', 'Bahria'], ['midnight', 'Midnight'], ['rose', 'Bloom'], ['linen', 'Linen']]) {
    await setTheme(theme);
    await tt0.waitFor("!!document.querySelector('.bs-tt') && !!document.querySelector('.tt-card') && document.documentElement.dataset.bahriaStudio === 'cms'", 'time table drawn (' + label + ')');
    // the Today card follows the clock, so put it in all three states (done, in progress, up next) for the look and readability checks, whatever time it is
    await tt0.evaluate("(() => { const items = [...document.querySelectorAll('#ttToday > .tt-today-item')], states = ['done', 'now', 'next'], words = ['Done', 'In progress', 'Up next ' + String.fromCharCode(183) + ' in 1h 5m']; items.forEach((it, i) => { it.className = 'tt-today-item' + (states[i] === 'done' ? ' done' : states[i] === 'now' ? ' now' : ''); let p = it.querySelector(':scope > .tt-pill'); if (!p) { p = document.createElement('span'); it.prepend(p); } p.className = 'tt-pill tt-pill-' + states[i]; p.textContent = words[i]; }); })()");
    const seen = await tt0.evaluate("(() => { const shown = s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; }; return { own: shown('.bs-tt-bar'), hero: shown('.tt-hero'), week: shown('.tt-card:has(#ttWeekView)'), today: shown('.tt-card:has(#ttToday)'), legend: shown('.tt-card:has(#ttLegend)'), items: document.querySelectorAll('.bs-tt-item').length }; })()");
    assert.deepEqual([seen.own, seen.hero, seen.week, seen.today, seen.legend], [true, false, false, true, true], label + ': Campuslits time table, then the portals Today and Courses; its banner and My Week repeat what Campuslit shows: ' + JSON.stringify(seen));
    const cardLook = await tt0.evaluate("(() => { " + pageTools + " const card = document.querySelector('.tt-card'), cs = getComputedStyle(card), root = getComputedStyle(document.documentElement); return { bg: rgba(cs.backgroundColor).join(), surface: rgba(root.getPropertyValue('--bs-surface')).join(), border: rgba(cs.borderTopColor).join(), line: rgba(root.getPropertyValue('--bs-line')).join(), white: rgba(cs.backgroundColor).slice(0, 3).join() === '255,255,255' }; })()");
    assert.equal(cardLook.bg, cardLook.surface, label + ': the portals cards take the themes surface colour: ' + JSON.stringify(cardLook));
    assert.equal(cardLook.border, cardLook.line, label + ': and its line colour');
    assert.deepEqual(await lowContrast(tt0, TT_TEXT, 4.5), [], label + ': every text on the Today and Courses cards is readable');
    assert.deepEqual(await tt0.evaluate("[...document.querySelectorAll('.tt-today-item')].filter(i => i.querySelector('.tt-pill')).filter(i => { const p = i.querySelector('.tt-pill').getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(i.querySelector('.tt-today-time')); return [...range.getClientRects()].some(t => !(p.right <= t.left + 1 || p.left >= t.right - 1 || p.bottom <= t.top + 1 || p.top >= t.bottom - 1)); }).map(i => i.querySelector('.tt-today-title').textContent)"), [], label + ': a status pill never runs over the class time');
    // Today goes straight under the page heading, above Campuslit's own table; the Courses key comes last
    const order = await tt0.evaluate("(() => { const top = e => e ? Math.round(e.getBoundingClientRect().top) : null, bottom = e => e ? Math.round(e.getBoundingClientRect().bottom) : null; return { heading: bottom(document.querySelector('#pageHeading')), today: top(document.querySelector('.tt-card:has(#ttToday)')), own: top(document.querySelector('.bs-tt')), legend: top(document.querySelector('.tt-card:has(#ttLegend)')) }; })()");
    assert.ok(order.today >= order.heading - 1 && order.today < order.own && order.own < order.legend, label + ': Today is right under the heading, then the time table, then the Courses key: ' + JSON.stringify(order));
    // The portal draws the Today card once; Campuslit keeps it current. Make the card stale, as if the page had been open for hours, then let the portal "redraw" it.
    await tt0.call('Page.bringToFront'); await sleep(300);   // a tab in the background does not run animation frames, which is how the page notices a redraw
    await tt0.evaluate("(() => { const d = new Date(), names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']; document.getElementById('ttTodayTitle').textContent = 'Today ' + String.fromCharCode(183) + ' ' + names[d.getDay()]; document.getElementById('ttTodaySub').textContent = 'STALE'; const list = document.getElementById('ttToday'); list.innerHTML = list.innerHTML; list.querySelectorAll('[data-bs-live]').forEach(n => n.removeAttribute('data-bs-live')); list.querySelectorAll('.tt-pill').forEach(p => { p.className = 'tt-pill'; p.textContent = 'STALE'; }); })()");
    await tt0.waitFor("document.getElementById('ttTodaySub').textContent !== 'STALE'", 'the Today card is brought up to date (' + label + ')');
    const fresh = await tt0.evaluate("(() => { const d = new Date(), now = d.getHours() * 60 + d.getMinutes(), items = [...document.querySelectorAll('#ttToday > .tt-today-item')], rows = items.map(i => { const t = [...i.querySelector('.tt-today-time').textContent.matchAll(/(\\d{1,2}):(\\d{2}) (AM|PM)/g)].map(m => (Number(m[1]) % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + Number(m[2])); return { i, start: t[0], end: t[1] }; }), left = rows.filter(r => r.end > now).length, next = rows.find(r => r.start > now); return { sub: document.getElementById('ttTodaySub').textContent, wantSub: left ? left + ' of ' + rows.length + ' classes remaining' : 'All done for today', wrong: rows.filter(r => { const p = r.i.querySelector('.tt-pill'), want = r.end <= now ? 'done' : r.start <= now ? 'now' : r === next ? 'next' : ''; return want ? !p || p.className !== 'tt-pill tt-pill-' + want : !!p; }).map(r => r.i.querySelector('.tt-today-title').textContent), dup: items.some(i => i.querySelectorAll('.tt-pill').length > 1) }; })()");
    assert.equal(fresh.sub, fresh.wantSub, label + ': the classes-remaining line follows the clock: ' + JSON.stringify(fresh));
    assert.deepEqual(fresh.wrong, [], label + ': every class shows Done, In progress or Up next as the clock says: ' + JSON.stringify(fresh));
    assert.equal(fresh.dup, false, label + ': never two status labels on a class');
    assert.equal(await pr0.evaluate("getComputedStyle(document.querySelector('.sp-photo')).borderTopColor") || '', 'rgba(255, 255, 255, 0.92)', label + ': the profile photo keeps the portal\u2019s white frame');
    // the Profile page
    await pr0.waitFor("!!document.querySelector('.sp-hero') && document.documentElement.dataset.bahriaStudio === 'cms'", 'profile drawn (' + label + ')');
    await sleep(200);
    const sp = await pr0.evaluate("(() => { " + pageTools + " const hero = getComputedStyle(document.querySelector('.sp-hero')), h3 = getComputedStyle(document.querySelector('.sp-card h3')), card = getComputedStyle(document.querySelector('.sp-card')), root = getComputedStyle(document.documentElement); const mixed = rgba('color-mix(in srgb, ' + root.getPropertyValue('--bs-nav').trim() + ' 58%, ' + root.getPropertyValue('--bs-accent').trim() + ')'); const nav = rgba(root.getPropertyValue('--bs-nav')); return { heroImage: hero.backgroundImage, sage: [hero.backgroundImage, h3.backgroundColor].join(' ').includes('rgb(120, 141, 118)'), cardBg: rgba(card.backgroundColor).join(), surface: rgba(root.getPropertyValue('--bs-surface')).join(), stops: [nav, mixed], heroText: ['.sp-hero h2', '.sp-hero .sp-sub', '.sp-chip'].map(s => { const fg = rgba(getComputedStyle(document.querySelector(s)).color); return [s, Math.round(Math.min(ratio(fg, nav), ratio(fg, mixed)) * 100) / 100]; }) }; })()");
    assert.equal(sp.sage, false, label + ': none of the portals fixed sage green is left on the profile: ' + sp.heroImage);
    assert.equal(sp.cardBg, sp.surface, label + ': profile cards take the themes surface colour');
    assert.ok(sp.heroText.every(([, r]) => r >= 4.5), label + ': the heros lettering is readable on both ends of its gradient: ' + JSON.stringify(sp.heroText));
    assert.deepEqual(await lowContrast(pr0, ['.sp-card h3', '.sp-field dt', '.sp-field dd', '.sp-note', '.sp-action a', '#pageTitle_h1', '.sp-field dd .sp-status', '.sp-hero .sp-status'], 4.5), [], label + ': profile text is readable');
    if (theme === 'rose' && process.env.SHOT_DIR) { for (const tab of [tt0, pr0]) { await tab.call('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1500, deviceScaleFactor: 1, mobile: false}); } await sleep(700); await writeFile(process.env.SHOT_DIR + '/new-timetable-bloom.png', Buffer.from((await tt0.call('Page.captureScreenshot', {format: 'png'})).data, 'base64')); await writeFile(process.env.SHOT_DIR + '/new-profile-bloom.png', Buffer.from((await pr0.call('Page.captureScreenshot', {format: 'png'})).data, 'base64')); }
    if (theme === 'midnight' && process.env.SHOT_DIR) { for (const tab of [tt0, pr0]) { await tab.call('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1500, deviceScaleFactor: 1, mobile: false}); } await sleep(700); await writeFile(process.env.SHOT_DIR + '/new-timetable-midnight.png', Buffer.from((await tt0.call('Page.captureScreenshot', {format: 'png'})).data, 'base64')); await writeFile(process.env.SHOT_DIR + '/new-profile-midnight.png', Buffer.from((await pr0.call('Page.captureScreenshot', {format: 'png'})).data, 'base64')); }
  }
  // Campuslit could not read the schedule: everything the portal drew stays, themed
  const ttBad = await openTab('http://cms.bahria.edu.pk/Sys/Student/CourseRegistration/TimeTable.aspx?bad=1');
  for (const theme of ['navy', 'midnight']) {
    await setTheme(theme); await sleep(300);
    await ttBad.waitFor("!!document.querySelector('.tt-card') && document.documentElement.dataset.bahriaStudio === 'cms'", 'fallback page');
    const fb = await ttBad.evaluate("(() => { const shown = s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; }; return { own: !!document.querySelector('.bs-tt'), hero: shown('.tt-hero'), week: shown('.tt-card:has(#ttWeekView)'), today: shown('.tt-card:has(#ttToday)') }; })()");
    assert.deepEqual(fb, {own: false, hero: true, week: true, today: true}, theme + ': when Campuslit cannot read the schedule the portals own banner, Today and My Week all show: ' + JSON.stringify(fb));
    assert.deepEqual(await lowContrast(ttBad, TT_TEXT.concat(['.tt-day-name', '.tt-day-count', '.tt-class-title', '.tt-class-meta span', '.tt-class-time']), 4.5), [], theme + ': and all of it is readable');
    const banner = await ttBad.evaluate("(() => { " + pageTools + " const root = getComputedStyle(document.documentElement), a = rgba(root.getPropertyValue('--bs-accent')), b = rgba('color-mix(in srgb, ' + root.getPropertyValue('--bs-accent').trim() + ' 72%, ' + root.getPropertyValue('--bs-nav').trim() + ')'); return ['.tt-hero h2', '.tt-hero-eyebrow', '.tt-stat-label', '.tt-stat-value'].map(sel => { const fg = rgba(getComputedStyle(document.querySelector(sel)).color), eff = fg.slice(0, 3).map((v, i) => v * fg[3] + 0); return [sel, Math.round(Math.min(ratio(fg, a), ratio(fg, b)) * 100) / 100]; }); })()");
    assert.ok(banner.every(([, r]) => r >= 3), theme + ': the banner lettering is readable on both ends of its gradient: ' + JSON.stringify(banner));
  }
  // the schedule itself: Sunday is 7 on the portal, and only your registered sections count when sections are flagged
  await setTheme('navy');
  const ttSun = await openTab('http://cms.bahria.edu.pk/Sys/Student/CourseRegistration/TimeTable.aspx?sun=1');
  await ttSun.waitFor("document.querySelectorAll('.bs-tt-item').length >= 10", 'list drawn');
  assert.deepEqual(await ttSun.evaluate("[...document.querySelectorAll('.bs-tt-day > h3 > span')].map(s => s.textContent)"), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Sunday'], 'a Sunday class (numbered 7 by the portal) appears under Sunday');
  assert.equal(await ttSun.evaluate("document.querySelectorAll('.bs-tt-day:last-child .bs-tt-item').length"), 1);
  const ttReg = await openTab('http://cms.bahria.edu.pk/Sys/Student/CourseRegistration/TimeTable.aspx?reg=1');
  await ttReg.waitFor("document.querySelectorAll('.bs-tt-item').length > 0", 'list drawn (registered)');
  assert.equal(await ttReg.evaluate("document.querySelectorAll('.bs-tt-item').length"), 3, 'when sections are flagged, only the registered ones are shown, as the portal counts them');
  assert.match(await ttReg.evaluate("document.querySelector('.bs-tt-meta').textContent"), /3 classes/);
  // The newer Dashboard (December 2026): its own banner, Notifications, Attendance Summary, Quick Links and Important Deadlines, in the chosen theme
  const dn = await openTab('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx?portal=new');
  const DN_TEXT = ['.sd-card-head h3', '.sd-badge', '.sd-semester-tag', '.sd-panel-hint', '.sd-notice-heading', '.sd-notice-body', '.sd-att-side h4', '.sd-donut-label', '.sd-kv-label', '#sdPresentHours', '#sdAbsentHours', '.sd-tag', '.sd-link span:last-child', '.sd-deadline-title', '.sd-deadline-date', '.sd-deadline-desc', '.sd-due-bad .sd-deadline-pill', '.sd-due-warn .sd-deadline-pill', '.sd-due-ok .sd-deadline-pill', '.sd-due-info .sd-deadline-pill', '.bs-att-row b', '.bs-att-row small', '.bs-att-pct', '.bs-att-note', '.bs-att-summary', '.sd-hero .sd-status'];
  for (const [theme, label] of [['navy', 'Bahria'], ['midnight', 'Midnight'], ['rose', 'Bloom'], ['linen', 'Linen']]) {
    await setTheme(theme);
    await dn.waitFor("!!document.querySelector('.sd-hero') && !!document.querySelector('.sd-att-chart .bs-att') && document.documentElement.dataset.bahriaStudio === 'cms'", 'the newer dashboard is drawn (' + label + ')');
    await sleep(250);
    const look = await dn.evaluate("(() => { " + pageTools + " const hero = getComputedStyle(document.querySelector('.sd-hero')), head = getComputedStyle(document.querySelector('.sd-card-head-dark')), card = getComputedStyle(document.querySelector('.sd-card')), root = getComputedStyle(document.documentElement); const nav = rgba(root.getPropertyValue('--bs-nav')), mixed = rgba('color-mix(in srgb, ' + root.getPropertyValue('--bs-nav').trim() + ' 58%, ' + root.getPropertyValue('--bs-accent').trim() + ')'); const sc = document.querySelector('#scroll-text'); return { sage: [hero.backgroundImage, head.backgroundColor].join(' ').includes('rgb(120, 141, 118)'), cardBg: rgba(card.backgroundColor).join(), surface: rgba(root.getPropertyValue('--bs-surface')).join(), cardLine: rgba(card.borderTopColor).join(), line: rgba(root.getPropertyValue('--bs-line')).join(), heroText: ['.sd-hero h2', '.sd-greeting', '.sd-chip', '.sd-date-day', '.sd-date-date'].map(x => { const fg = rgba(getComputedStyle(document.querySelector(x)).color); return [x, Math.round(Math.min(ratio(fg, nav), ratio(fg, mixed)) * 100) / 100]; }), scroll: { name: getComputedStyle(sc).animationName, box: getComputedStyle(sc.parentNode).position, panel: Math.round(document.querySelector('.notification-container').getBoundingClientRect().height) }, planner: { rows: document.querySelectorAll('.sd-att-chart .bs-att-row').length, summary: !!document.querySelector('.sd-att-chart .bs-att-summary'), chart: getComputedStyle(document.querySelector('#sdChartWrap')).display, overall: document.querySelector('#sdOverall').textContent }, tiles: [...document.querySelectorAll('.sd-links a.sd-link')].map(a => rgba(getComputedStyle(a).backgroundColor).join()).filter((v, i, all) => all.indexOf(v) === i).length }; })()");
    assert.equal(look.sage, false, label + ': none of the portals fixed sage green is left on the dashboard: ' + JSON.stringify(look));
    assert.equal(look.cardBg, look.surface, label + ': dashboard cards take the themes surface colour');
    assert.equal(look.cardLine, look.line, label + ': and its line colour');
    assert.ok(look.heroText.every(([, r]) => r >= 4.5), label + ': the banner lettering is readable on both ends of its gradient: ' + JSON.stringify(look.heroText));
    assert.equal(look.scroll.name, 'my-animation', label + ': the notices scroll with the portals own animation, not the older panels');
    assert.equal(look.scroll.box, 'absolute', label + ': inside the notification box, as the portal lays it out');
    assert.ok(look.scroll.panel >= 200, label + ': and the notification card keeps its height: ' + look.scroll.panel);
    assert.deepEqual([look.planner.rows, look.planner.summary, look.planner.chart], [6, true, 'none'], label + ': the attendance planner replaces the chart, one row per course: ' + JSON.stringify(look.planner));
    assert.match(look.planner.overall, /%$/, label + ': the portals own Overall Attendance panel still works beside it');
    assert.ok(look.tiles >= 4, label + ': each quick link keeps its own hue: ' + look.tiles);
    assert.deepEqual(await lowContrast(dn, DN_TEXT, 4.5), [], label + ': every text on the dashboard is readable');
    if ((theme === 'rose' || theme === 'midnight') && process.env.SHOT_DIR) { await dn.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1500, deviceScaleFactor: 1, mobile: false }); await dn.evaluate("scrollTo(0, 0); 0"); await sleep(1200); await dn.call('Page.bringToFront'); const shot = await dn.call('Page.captureScreenshot', { format: 'png' }); await writeFile(path.join(process.env.SHOT_DIR, 'new-dashboard-' + (theme === 'rose' ? 'bloom' : theme) + '.png'), Buffer.from(shot.data, 'base64')); }
  }
  // a semester with nothing recorded yet: the planner has nothing to show, so the portal's own panel is left alone, themed
  await setTheme('navy');
  const dnEmpty = await openTab('http://cms.bahria.edu.pk/Sys/Student/Dashboard.aspx?portal=nodata');
  await dnEmpty.waitFor("!!document.querySelector('.sd-hero') && document.documentElement.dataset.bahriaStudio === 'cms'", 'the dashboard with no attendance is drawn'); await sleep(500);
  assert.deepEqual(await dnEmpty.evaluate("({ planner: !!document.querySelector('.bs-att'), message: getComputedStyle(document.querySelector('#sdChartEmpty')).display, hero: !getComputedStyle(document.querySelector('.sd-hero')).backgroundImage.includes('rgb(120, 141, 118)') })"), { planner: false, message: 'flex', hero: true }, 'no attendance recorded: no planner, the portals message shows, the banner is still themed');
  await closeTab(dnEmpty); await closeTab(dn);
  await setTheme('navy');
  for (const t of [tt0, pr0, ttBad, ttSun, ttReg]) await closeTab(t);
  await options.evaluate("chrome.storage.local.remove('bahriaStudioPreferences').then(() => 0)"); await sleep(300);
  console.log('new university pages: Time Table (portal sections themed, repeats hidden, fallback themed, Sunday and registered sections) and Profile (hero and cards themed), in Bahria, Midnight, Bloom and Linen');

  for (const tab of tabs) assert.deepEqual(tab.errors, [], 'runtime exceptions on ' + tab.url);
  console.log('Extension end-to-end checks passed: the built extension loads; the real content scripts restyle the CMS (incl. attendance and time table) and LMS; a custom theme made in the settings page is saved to extension storage and applied live to open portal tabs; the popup master and CMS/LMS switches work; a preset chosen in the popup keeps the custom theme; reset restores the default; no runtime exceptions.');
} finally {
  for (const tab of tabs) { try { tab.ws.close(); } catch {} }
  chrome.kill(); server.close();
}
