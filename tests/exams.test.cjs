const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const ext = f => path.join(__dirname, '..', 'extension', f), read = f => fs.readFileSync(ext(f), 'utf8');
const ctx = vm.createContext({ console, setInterval: () => 1, clearInterval() {} });
for (const f of ['nextclass.js', 'exams.js', 'calendar.js']) vm.runInContext(read(f), ctx);
const X = ctx.BahriaExams, CAL = ctx.BahriaCalendar, plain = v => JSON.parse(JSON.stringify(v));
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const pkt = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) - 5 * HOUR;
const paper = (title, date, start = 870, extra = {}) => ({ title, date, start, session: 'Session - III', room: 'Q - 202', row: '4', column: '1', ...extra });
const FINALS = { semester: 'Fall-2026', type: 'Final-Term', grace: 5, slip: true, papers: [paper('Networks', '2026-12-26', 870, { room: 'Q - 309', row: '3', column: '6' }), paper('Construction', '2026-12-28'), paper('AI', '2026-12-29', 870, { room: 'E-415' }), paper('Embedded', '2027-01-01')] };
const saved = (plan = FINALS, at = pkt(2026, 12, 27, 20)) => X.sanitize({ ...plan, savedAt: at });
const at = (record, now) => { const s = X.progress(record, now); return s && !s.over ? plain(X.describe(s, now)) : s; };

test('exams: dates are day first, times have am and pm, and nonsense is refused', () => {
  assert.equal(X.parseDate('28/12/2026'), '2026-12-28'); assert.equal(X.parseDate(' 01/01/2027 '), '2027-01-01'); assert.equal(X.parseDate('1-2-2027'), '2027-02-01');
  for (const bad of ['', '\u00a0', 'N/A', '31/02/2027', '12/28/2026', '2026-12-28', '28/12/26', null, undefined, 5]) assert.equal(X.parseDate(bad), '', String(bad));
  assert.equal(X.parseTime('02:30 PM'), 870); assert.equal(X.parseTime('12:00 AM'), 0); assert.equal(X.parseTime('12:15 pm'), 735); assert.equal(X.parseTime('09:00 a.m.'), 540); assert.equal(X.parseTime('14:30'), 870);
  for (const bad of ['', '\u00a0', 'N/A', '13:00 PM', '0:30 AM', '25:00', '10:75 AM', null]) assert.equal(X.parseTime(bad), null, String(bad));
});

test('exams: a final lasts 2.5 hours and a mid-term 1.5 hours', () => {
  assert.equal(X.lengthOf('Final-Term'), 150); assert.equal(X.lengthOf('Mid-Term'), 90); assert.equal(X.lengthOf('MID TERM'), 90); assert.equal(X.lengthOf(''), 150);
  const start = pkt(2026, 12, 28, 14, 30), mids = saved({ ...FINALS, type: 'Mid-Term' });
  assert.equal(X.progress(saved(), start + 149 * MIN).live, true); assert.equal(X.progress(saved(), start + 150 * MIN).paper.title, 'AI');
  assert.equal(X.progress(mids, start + 89 * MIN).live, true); assert.equal(X.progress(mids, start + 90 * MIN).paper.title, 'AI');
});

test('exams: the whole life of the card, from the day before to the day after the last paper', () => {
  const r = saved();
  let d = at(r, pkt(2026, 12, 27, 20));
  assert.deepEqual([d.badge, d.title, d.when, d.room, d.seat, d.left], ['Tomorrow', 'Construction', 'Monday 28 December · 2:30 pm · Session III', 'Q-202', 'Row 4, Column 1', '3 papers left']);
  assert.deepEqual(d.following, { title: 'AI', day: 'Tuesday', at: '2:30 pm' });
  assert.equal(d.tag, 'Final exam'); assert.equal(at(saved({ ...FINALS, type: 'Mid-Term' }), pkt(2026, 12, 27, 20)).tag, 'Mid-term exam'); assert.equal(at(saved({ ...FINALS, type: '' }), pkt(2026, 12, 27, 20)).tag, 'Exam');
  d = at(r, pkt(2026, 12, 28, 12, 20));
  assert.equal(d.badge, 'Today'); assert.match(d.when, /^Starts in 2 hrs 10 min · 2:30 pm/); assert.match(d.notes.join(' '), /Entry closes at 2:35 pm\. Bring your ID card and admit slip\./); assert.match(d.notes.join(' '), /Saved yesterday: check the room again/);
  d = at(r, pkt(2026, 12, 28, 14, 32)); assert.equal(d.badge, 'Now'); assert.match(d.notes.join(' '), /Entry closes at 2:35 pm/); assert.match(d.when, /until about 5:00 pm/);
  d = at(r, pkt(2026, 12, 28, 15)); assert.equal(d.badge, 'Now'); assert.deepEqual(d.notes, [], 'the door has closed: nothing left to warn about');
  d = at(r, pkt(2026, 12, 28, 17)); assert.equal(d.title, 'AI'); assert.equal(d.badge, 'Tomorrow'); assert.equal(d.room, 'E-415');
  d = at(r, pkt(2026, 12, 30, 9)); assert.equal(d.title, 'Embedded'); assert.equal(d.badge, 'Friday'); assert.equal(d.left, 'Last paper'); assert.equal(d.following, null);
  d = at(r, pkt(2027, 1, 1, 17)); assert.equal(d.title, 'Exams done'); assert.equal(d.badge, 'Done');
  d = at(r, pkt(2027, 1, 1, 23, 59)); assert.equal(d.title, 'Exams done');
  assert.deepEqual(plain(X.progress(r, pkt(2027, 1, 2))), { over: true }, 'at midnight the note has done its job');
});

test('exams: Next class is paused from the first exam day to the last, and returns the day after', () => {
  const r = saved(FINALS, pkt(2026, 12, 20, 10)), off = (now, cls) => X.pausesFor(r, now, cls);
  assert.equal(off(pkt(2026, 12, 23, 10), pkt(2026, 12, 23, 11)), false, 'days before the exams: classes as usual');
  assert.equal(off(pkt(2026, 12, 25, 13), pkt(2026, 12, 25, 14)), false, 'the day before: today’s remaining class still shows');
  assert.equal(off(pkt(2026, 12, 25, 18), pkt(2026, 12, 28, 8, 30)), true, 'the evening before: it would announce a class on an exam day');
  assert.equal(off(pkt(2026, 12, 25, 18)), false, 'nothing to announce, not an exam day');
  for (const now of [pkt(2026, 12, 26), pkt(2026, 12, 27, 12), pkt(2026, 12, 30, 9), pkt(2027, 1, 1, 23, 59)]) assert.equal(off(now, pkt(2027, 1, 4, 8, 30)), true, 'an exam day, or a free day between papers');
  assert.equal(off(pkt(2027, 1, 2), pkt(2027, 1, 4, 8, 30)), false, 'the day after the last paper Next class is back');
  assert.equal(X.pausesFor(null, pkt(2026, 12, 28)), false); assert.equal(X.pausesFor(X.empty(), pkt(2026, 12, 28)), false);
});

test('exams: papers far apart do not silence the classes between them, and a wrong year cannot hide classes for months', () => {
  const split = saved({ ...FINALS, papers: [paper('A', '2027-01-04'), paper('B', '2027-02-15')] }, pkt(2027, 1, 1));
  assert.equal(X.blocks(split).length, 2); assert.equal(X.pausesFor(split, pkt(2027, 1, 20), pkt(2027, 1, 21, 9)), false); assert.equal(X.pausesFor(split, pkt(2027, 2, 15, 9)), true);
  const typo = saved({ ...FINALS, papers: [paper('Good', '2026-12-28'), paper('Typo', '2062-12-28'), paper('Old', '2016-12-28')] });
  assert.deepEqual(plain(typo.papers.map(p => p.title)), ['Good']); assert.equal(X.pausesFor(typo, pkt(2026, 12, 30)), false);
});

test('exams: opening the seating plan again updates it; an old semester never replaces it; a withdrawn plan is forgotten', () => {
  const now = pkt(2026, 12, 27, 20), r = saved();
  const moved = { ...FINALS, papers: [paper('Construction', '2026-12-28', 540, { room: 'E-101' })] };
  assert.equal(X.merge(r, moved, now).papers[0].room, 'E-101'); assert.equal(X.merge(r, moved, now).papers.length, 1);
  const old = { semester: 'Spring-2026', type: 'Final-Term', papers: [paper('Old', '2026-06-10')] };
  assert.deepEqual(plain(X.merge(r, old, now)), plain(r)); assert.equal(X.merge(null, old, now), null, 'finished exams are never saved');
  assert.deepEqual(plain(X.merge(r, { semester: 'Fall-2026', type: 'Mid-Term', papers: [] }, now)), plain(r), 'another type with no dates changes nothing');
  assert.equal(X.merge(r, { ...FINALS, papers: [] }, now), null, 'the same plan, now without dates');
  assert.equal(X.merge(X.empty(), { ...FINALS, papers: [] }, now), null, 'only labs without dates: nothing to keep');
  assert.equal(X.merge(r, FINALS, pkt(2027, 1, 1, 18)).papers.length, 4, 'on the last evening it is still kept, for the closing line'); assert.equal(X.merge(r, FINALS, pkt(2027, 1, 2, 9)), null);
});

test('exams: missing time, room or seat is said plainly, never guessed', () => {
  const r = saved({ ...FINALS, grace: 0, slip: false, papers: [paper('No time', '2026-12-28', null, { room: 'N/A', row: 'N/A', column: '', session: '' }), paper('Next', '2026-12-29')] });
  let d = at(r, pkt(2026, 12, 27, 20)); assert.equal(d.when, 'Monday 28 December · time not given yet'); assert.equal(d.room, 'Room not given yet'); assert.equal(d.seat, ''); assert.deepEqual(d.notes, []);
  d = at(r, pkt(2026, 12, 28, 23, 59)); assert.equal(d.title, 'No time', 'without a time it counts until the end of its day'); assert.equal(d.badge, 'Today');
  assert.equal(at(r, pkt(2026, 12, 29)).title, 'Next');
  assert.ok(!/Entry closes|admit slip/.test(JSON.stringify(at(saved({ ...FINALS, grace: 0, slip: false }), pkt(2026, 12, 28, 12)))), 'the hall rules are repeated only when the portal’s page gave them');
});

test('exams: two papers in a day, a clash, and a paper that starts at midnight or ends after it', () => {
  const two = saved({ ...FINALS, papers: [paper('Evening', '2026-12-28', 1080), paper('Morning', '2026-12-28', 540)] });
  let d = at(two, pkt(2026, 12, 28, 8)); assert.equal(d.title, 'Morning'); assert.deepEqual(d.following, { title: 'Evening', day: 'Today', at: '6:00 pm' });
  assert.equal(at(two, pkt(2026, 12, 28, 11, 30)).title, 'Evening');
  d = at(saved({ ...FINALS, papers: [paper('One', '2026-12-28'), paper('Two', '2026-12-28')] }), pkt(2026, 12, 28, 9)); assert.deepEqual([d.title, d.following.title, d.following.at], ['One', 'Two', '2:30 pm'], 'both papers of a clash are visible');
  const late = saved({ ...FINALS, papers: [paper('Late', '2026-12-28', 1380)] }); assert.deepEqual(plain(X.progress(late, pkt(2026, 12, 29))), { over: true });
});

test('exams: the seating plan is looked at when it is time, not on every page', () => {
  const now = 1800000000000, due = (state, age, site = 'cms', fresh = false) => X.lookDue({ at: now - age, state }, now, site, fresh);
  assert.equal(X.lookDue(null, now, 'cms'), true, 'the first page after installing or updating'); assert.equal(X.lookDue({ at: now + HOUR, state: 'ok' }, now, 'lms'), true, 'a clock that was moved back does not stop it'); assert.equal(X.lookDue({ at: 'x', state: 'junk' }, now, 'cms'), true);
  assert.equal(due('ok', HOUR), false); assert.equal(due('ok', 2 * HOUR), true, 'room changes are picked up'); assert.equal(due('none', 5 * HOUR), false); assert.equal(due('none', 6 * HOUR), true);
  assert.equal(due('out', 3 * MIN, 'cms'), true, 'signed out on the LMS a moment ago, now on the CMS: look at once'); assert.equal(due('out', 30 * MIN, 'lms'), false); assert.equal(due('fail', 10 * MIN, 'lms'), true); assert.equal(due('fail', MIN), false);
  assert.equal(due('ok', MIN, 'cms', true), true, 'a new sign-in: it may be another student'); assert.equal(due('ok', 5000, 'cms', true), false, 'but not twice in a row');
  assert.equal(X.examWeeks(pkt(2026, 12, 28)), true); assert.equal(X.examWeeks(pkt(2027, 1, 15, 23)), true); assert.equal(X.examWeeks(pkt(2027, 1, 16)), false); assert.equal(X.examWeeks(pkt(2026, 11, 5)), false);
});

test('exams: anything in storage is checked again', () => {
  for (const bad of [null, undefined, 5, 'x', [], { papers: 'x' }, { savedAt: 'x', papers: [paper('A', '2026-12-28')] }]) assert.equal(X.sanitize(bad).papers.length, 0);
  const now = pkt(2026, 12, 27), r = X.sanitize({ savedAt: now, grace: 9999, slip: 'yes', enrollment: 'secret', papers: [{ ...paper('A\u0000\n<b>', '2026-12-28', 99999), name: 'secret', fee: 'Yes' }, { title: '', date: '2026-12-28' }, { title: 'x', date: '2026-02-31' }, null, paper('Dup', '2026-12-29'), paper('Dup', '2026-12-29')] });
  assert.deepEqual(plain(r.papers.map(p => p.title)), ['A <b>', 'Dup']); assert.equal(r.papers[0].start, null); assert.equal(r.grace, 0); assert.equal(r.slip, false);
  assert.ok(!/secret|fee/.test(JSON.stringify(r)), 'nothing beyond the known fields survives'); assert.deepEqual(Object.keys(r.papers[0]).sort(), ['column', 'date', 'room', 'row', 'session', 'start', 'title']);
  assert.equal(X.sanitize({ savedAt: now, papers: Array.from({ length: 500 }, (_, i) => paper('P' + i, '2026-12-28')) }).papers.length, 40);
});

test('exams: the answer does not depend on the time zone of the computer', () => {
  const code = "const vm=require('vm'),fs=require('fs');const c=vm.createContext({});for(const f of process.argv.slice(1))vm.runInContext(fs.readFileSync(f,'utf8'),c);const X=c.BahriaExams,N=c.BahriaNextClass;const r=X.sanitize({savedAt:" + pkt(2026, 12, 27) + ",type:'Final-Term',papers:[{title:'A',date:'2026-12-28',start:870}]});console.log(X.progress(r,N.clockNow(new Date(2026,11,28,14,45))).live)";
  for (const TZ of ['UTC', 'Asia/Karachi', 'America/Los_Angeles', 'Pacific/Kiritimati']) assert.equal(require('node:child_process').execFileSync(process.execPath, ['-e', code, ext('nextclass.js'), ext('exams.js')], { env: { ...process.env, TZ } }).toString().trim(), 'true', TZ);
});

test('exams: the calendar file has the right times, two reminders each, and updates instead of copying', () => {
  const opts = { semester: 'Fall-2026', type: 'Final-Term', length: 150, now: pkt(2026, 12, 27, 20) }, built = CAL.buildExams(FINALS.papers, opts);
  const text = built.text.replace(/\r\n /g, ''), rows = text.split('\r\n');
  assert.equal(built.count, 3, 'the paper that is over is left out'); assert.ok(rows.includes('DTSTART;TZID=Asia/Karachi:20261228T143000') && rows.includes('DTEND;TZID=Asia/Karachi:20261228T170000'));
  assert.ok(rows.includes('SUMMARY:Exam: Construction') && rows.includes('LOCATION:Q-202\\, Row 4\\, Column 1')); assert.ok(rows.find(l => l.startsWith('DESCRIPTION:Row 4')).includes('Column 1\\nSession - III\\nAdded by Campuslit'));
  assert.deepEqual(rows.filter(l => l.startsWith('TRIGGER')).slice(0, 2), ['TRIGGER:-PT1110M', 'TRIGGER:-PT120M'], '8 pm the evening before is 18.5 hours before 2:30 pm');
  const uid = t => t.split('\r\n').filter(l => l.startsWith('UID:')), moved = CAL.buildExams(FINALS.papers.map(p => ({ ...p, date: p.date === '2026-12-28' ? '2026-12-30' : p.date, room: 'X-1' })), opts);
  assert.deepEqual(uid(moved.text), uid(built.text), 'a new date or room keeps the same event');
  assert.equal(CAL.buildExams([paper('Lab', '2026-12-29', null)], opts).ok, false); assert.equal(CAL.buildExams([], opts).ok, false); assert.equal(CAL.buildExams(null).ok, false);
  assert.equal(CAL.examFileName('Fall-2026', 'Final-Term'), 'campuslit-exams-Fall-2026-Final-Term.ics'); assert.equal(CAL.examFileName('../..\\x', ''), 'campuslit-exams-x.ics');
});

test('exams: wired everywhere it is needed, with an off switch, no requests, and no private details', () => {
  const manifest = JSON.parse(read('manifest.json')).content_scripts[0].js, code = read('exams.js');
  assert.ok(manifest.indexOf('nextclass.js') < manifest.indexOf('exams.js') && manifest.indexOf('exams.js') < manifest.indexOf('lms.js') && manifest.indexOf('exams.js') < manifest.indexOf('cms.js'));
  assert.ok(!/XMLHttpRequest|innerHTML|sendBeacon/.test(code)); assert.equal(code.match(/fetch\(/g).length, 1, 'one request, for one page'); assert.match(code, /hostname === 'cms\.bahria\.edu\.pk' \? l\.origin \+ new URL\(PAGE\)\.pathname : ''/);
  assert.match(read('background.js'), /get\(CMS_SEATS, true\)/, 'the worker asks for that page only, whatever the message says'); assert.ok(!/lbEnrollment|lblName|RegistrationNo/.test(code), 'the student table is never read');
  const options = read('options.html'); for (const id of ['id="exams"', 'id="forget-exams"', 'id="remembered-exams"']) assert.ok(options.includes(id), id);
  assert.match(read('storage.js'), /remove\(\[[^\]]*examsKey/); assert.match(read('themes.js'), /exams: true/);
  for (const f of ['cms.js', 'lms.js']) assert.match(read(f), /examsOn = !\(settings && settings\.exams === false\)/, f + ' follows the switch');
});
