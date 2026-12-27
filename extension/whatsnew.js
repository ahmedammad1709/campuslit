(function (root) {
  'use strict';
  // What changed in each version, written for students. It ships inside the extension, so showing it needs no network request.
  // One small record is kept in this browser when an update arrives ({ from, to }); the popup shows the news once, and closing it removes the record.
  const KEY = 'bahriaStudioNews';
  const RELEASES = Object.freeze([
    Object.freeze({ version: '1.6.0', date: '27 December 2026', items: Object.freeze([
      'Exam mode: during exams, both dashboards show your next paper with its time, room, row and column. Just sign in to the CMS; there is nothing to set up.',
      'Next class pauses on exam days and comes back by itself the day after your last paper.',
      'The seating plan highlights your next paper, warns about surveys you have not completed, and can add your papers to your calendar with reminders.'
    ]) }),
    Object.freeze({ version: '1.5.1', date: '22 December 2026', items: Object.freeze([
      'Quick fill now works on the Islamabad campus evaluation forms, which spell the answer “Dis Agree”.'
    ]) }),
    Object.freeze({ version: '1.5.0', date: '21 December 2026', items: Object.freeze([
      'Quick fill on the course and teacher evaluation forms: the same rating for every question, a left or right diagonal, or random.',
      'After you press Submit, your next form opens and is filled the same way, and the list shows how many are left. You can untick this.',
      'Campuslit never presses Submit or writes in comment boxes. Attendance, gender and the other questions are remembered only if you tick Remember.'
    ]) }),
    Object.freeze({ version: '1.4.3', date: '12 December 2026', items: Object.freeze([
      'When an assignment’s deadline time has passed but the Submit button is still there, its label now says “Time passed · Submit still open”.'
    ]) }),
    Object.freeze({ version: '1.4.2', date: '11 December 2026', items: Object.freeze([
      'The university redesigned the CMS home page and the student sign-in page. Both follow your theme again.',
      'One crest in the top bar instead of two, and the new “Welcome to Bahria University” heading is easy to read in white on the photo.',
      'The footer on the sign-in page is brighter and easier to read.'
    ]) }),
    Object.freeze({ version: '1.4.1', date: '6 December 2026', items: Object.freeze([
      'The university redesigned the Dashboard too. It is now in your theme’s colours: the welcome banner, Notifications, Attendance Summary, Quick Links and Important Deadlines.',
      'The attendance planner and Next class are back on the Dashboard.',
      'Thesis Dashboard and Convocation open the Dashboard with a message from the university; they now follow your theme as well. Red attendance percentages are easier to read in dark themes.'
    ]) }),
    Object.freeze({ version: '1.4.0', date: '4 December 2026', items: Object.freeze([
      'The university redesigned the Time Table and Profile pages. Both are now in your theme’s colours again, with every text readable.',
      'Today’s classes now sit right under the Time Table heading, and keep themselves up to date: Done, In progress, Up next and the classes-remaining count follow the clock.',
      'Sunday classes now show on your time table, and when the portal lists sections you did not register for, only yours are shown.'
    ]) }),
    Object.freeze({ version: '1.3.4', date: '29 November 2026', items: Object.freeze([
      'Download your time table as a PNG picture or a PDF: a button at the top of the Time Table page, in your theme\u2019s colour.',
      'The university\u2019s sign-in page header is readable again in light themes. It had turned into a white bar with white lettering.'
    ]) }),
    Object.freeze({ version: '1.3.3', date: '28 November 2026', items: Object.freeze([
      'Download part of a course: two dropdowns above the Lecture Notes table let you choose the first and last lecture, and the button counts the files.',
      'The CMS sidebar now folds to a slim icon rail, like the LMS, instead of disappearing. Pointing at an icon (on the CMS and the LMS) shows its name.'
    ]) }),
    Object.freeze({ version: '1.3.2', date: '23 November 2026', items: Object.freeze([
      'The Due soon card on the Assignments page can be folded away with the arrow in its corner, and opened again. It stays open by default.',
      'The Open Assignments button in the reminder now opens the course the reminder is about, not an empty page.',
      'Next class on the dashboards now follows the clock on your computer, like the one above the Time Table, so it no longer shows tomorrow’s class as on now when the computer’s time zone setting is wrong.'
    ]) }),
    Object.freeze({ version: '1.3.1', date: '20 November 2026', items: Object.freeze([
      'The Submit Assignment window and other pop-ups are readable in dark themes: the title, labels and file chooser no longer turn white on white.'
    ]) }),
    Object.freeze({ version: '1.3.0', date: '19 November 2026', items: Object.freeze([
      'Marks overview on the Quizzes page: one window with your quiz and assignment marks for every course.',
      'Download all lecture notes as one zip, with a progress ring.',
      'Add the open deadlines of a course to your calendar, with reminders.',
      'Your next class on the CMS and LMS dashboards, from the time table you have opened.',
      'Share your custom theme as a short code, or add one from a friend.',
      'The faculty sign-in page title is readable, and the Caps Lock warning is clearer.'
    ]) }),
    Object.freeze({ version: '1.2.2', date: '18 November 2026', items: Object.freeze([
      'Preview works again on the LMS. The university scrambled its download links, so Preview now finds out what a file is when it opens.',
      'Preview for Excel (.xlsx), PowerPoint (.pptx) and zip files, and for old .doc, .xls and .ppt files.',
      'New Updates page in Settings, with what changed in each version and a button to check for updates (Chrome).'
    ]) }),
    Object.freeze({ version: '1.2.1', date: '17 November 2026', items: Object.freeze([
      'A progress ring while a file loads, with the percentage.',
      'Teachers’ comments shown right in the Assignments and Quizzes pages.',
      'CMS menu fixes: no white pill on hover or on the page you are on, and no box behind icons.'
    ]) }),
    Object.freeze({ version: '1.2.0', date: '17 November 2026', items: Object.freeze([
      'File preview on the LMS for PDF, Word, image and text files.',
      'Support for the university’s updated CMS menus and icons.'
    ]) }),
    Object.freeze({ version: '1.1.3', date: '10 November 2026', items: Object.freeze([
      'Dragging the sidebar scrollbar no longer resizes the menu.'
    ]) })
  ]);

  const parse = v => { const m = /^(\d{1,4})\.(\d{1,4})\.(\d{1,5})$/.exec(typeof v === 'string' ? v : ''); return m ? [+m[1], +m[2], +m[3]] : null; };
  // -1, 0 or 1; null when either is not a plain x.y.z version
  function compare(a, b) {
    const p = parse(a), q = parse(b); if (!p || !q) return null;
    for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
    return 0;
  }
  // Anything read from storage is untrusted: only two plain version strings, going upwards, are kept.
  function sanitizeNews(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return compare(raw.from, raw.to) === -1 ? { from: raw.from, to: raw.to } : null;
  }
  // The record to keep when the extension has just been updated; null when there is nothing to tell (a reload, a downgrade, an unreadable version).
  const recordFor = (previous, current) => sanitizeNews({ from: previous, to: current });
  // The releases after `from`, up to and including `to`, newest first.
  const since = (from, to) => RELEASES.filter(r => compare(r.version, from) === 1 && compare(r.version, to) <= 0);
  // The few lines for the popup card: newest version's items first, at most `max` of them, and how many were left out.
  function summary(releases, max) {
    const all = []; for (const r of releases) for (const item of r.items) all.push(item);
    return { items: all.slice(0, max), more: Math.max(0, all.length - max) };
  }

  root.BahriaWhatsNew = { KEY, RELEASES, compare, sanitizeNews, recordFor, since, summary };
})(globalThis);
