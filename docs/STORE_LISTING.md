# Store listing copy

Everything to paste into the Chrome Web Store, Edge Add-ons and Firefox Add-ons (AMO) forms. Images come from `npm run store-assets`
(`dist/release/store/`), the zips from `npm run package` (`dist/release/`). Keep this file in step with the extension: if a feature
changes, change the text here in the same commit.

## Basics

| Field | Value |
| --- | --- |
| Name | Campuslit: Bahria University LMS & CMS Redesign |
| Name inside the Firefox package | Campuslit: Bahria LMS & CMS Redesign (Firefox allows 45 characters in the manifest name; `scripts/build.mjs` sets it). On the AMO form you may type the full name above (limit 50). |
| Summary (manifest description, 126 of 132 characters) | Redesign the Bahria University LMS and CMS: themes, attendance planner, due-date reminders, quick search. Unofficial; private. |
| Category | Education (Chrome, Edge) / Other (Firefox) |
| Language | English |
| Support URL | https://github.com/ahmedammad1709/campuslit/issues |
| Homepage URL | https://campuslit-bu.vercel.app/ |
| Source code | https://github.com/ahmedammad1709/campuslit (make the repository public before submitting: the listing, the privacy policy and the licence page all point to it) |
| Privacy policy URL | https://campuslit-bu.vercel.app/privacy |
| Licence | MIT |

## Detailed description

Use this as plain text (the stores do not render Markdown).

```
Campuslit (also written Campus Lit) redesigns the Bahria University student LMS and CMS: a calmer, cleaner look for the portals you already use, plus a few helpers that use what the pages already show. Same logins, same data, for every Bahria campus.

IT IS UNOFFICIAL. Campuslit is made by a student. It is not made, endorsed or supported by Bahria University. It only runs on cms.bahria.edu.pk and lms.bahria.edu.pk, and you can switch it off for either portal (or both) from the toolbar button.

WHAT YOU GET
• Six themes (Bahria, Crystal, Midnight, Linen, Grove, Bloom) and a custom-theme maker. Text size, spacing, corner roundness and fonts are yours to set, with a live preview of invented sample pages.
• Assignments: a "Due soon" card on the LMS Assignments page, and a status under every deadline (open, due in 3 hrs, submitted, closed). Deadlines are read in Pakistan time.
• Assignment reminder: a small popup on other LMS pages names the next assignment you have not submitted. Cross it away and it stays hidden for a few hours.
• Attendance planner: for each course, how many hours you can still miss and finish above 75%, worked out from your credit hours and the semester length you choose.
• Time table: a compact day board or a one-page week calendar, and an "Add to calendar" button that downloads your classes as a calendar file you can open in Google, Apple or Outlook calendar.
• Notifications (optional; Campuslit asks once and does nothing until you say yes): desktop alerts when attendance is marked present or absent, quiz marks are uploaded, a new assignment or lecture note appears, and 2 days, 24 hours and 7 hours before a deadline. You choose each one in settings. The CMS signs you out quickly, so attendance alerts usually arrive when you next sign in to it; the rest is checked in the background.
• Evaluation forms: one press fills the ratings on the course and teacher evaluation forms (same answer, diagonal or random), shows how many are left, and opens the next one after you press Submit. Campuslit never presses Submit for you.
• Quick search: press Ctrl+K (Cmd+K on a Mac) or / to jump to any page in the portal's menu.
• A short welcome and tour the first time you open it (skip it any time), and one small hint beside each new feature the first time it appears. Tips, the tour and the opening animation can all be switched off in settings.
• A calmer sign-in page and portal chooser.

PRIVATE BY DESIGN
• There is no server, no account, no analytics and no remote code. Campuslit sends nothing to us or to anyone else. For Exam mode it reads your own Exam Seating Plan from the CMS every few hours while you are on a portal page (you can switch this off); if you turn notifications on, it also opens pages on lms.bahria.edu.pk and cms.bahria.edu.pk with your own sign-in, and nowhere else.
• It never reads your password or anything you type into the portal. On evaluation forms it reads which choices are ticked, and remembers your answers to the non-rating questions only if you ask.
• To draw the extra screens it reads text the page already shows (course names, attendance hours, deadlines), in your browser's memory only.
• What it stores, on your device only: your appearance choices, and (only if you leave assignment reminders on) a short note of your open assignments (course, title, deadline), a few yes/no flags for the tips you have seen, and (only if you tick Remember on an evaluation form) your answers to its non-rating questions. Settings has buttons to forget the note and to show the tips again, and turning reminders off deletes the note.
• The code is open source (MIT): https://github.com/ahmedammad1709/campuslit

GOOD TO KNOW
• Portal pages Campuslit has not been tested on keep working as before and just get the new colours.
• If the university changes its pages, some screens may look plain until Campuslit is updated. Please report anything odd on the issues page.
• Works on a computer, in Chrome, Edge, Brave and Firefox (Firefox 140 or newer).
```

## Single purpose (Chrome Web Store)

Restyle the Bahria University student CMS and LMS in the browser, with a few helpers built from information those pages already show
(attendance planner, assignment due dates and reminders, time-table export, page search), fill the rating choices on the university's evaluation forms when the student presses a button and, if the user turns it on, tell the user about new work, marks, attendance and deadlines with desktop notifications.

## Permission justifications

| Permission | Why it is needed |
| --- | --- |
| `storage` | Remembers the chosen theme and layout options, the semester length for the attendance planner, the time-table view, the optional assignment-reminder note, a short note of the next exam papers (deleted after the last one) and, only if the student asks, their answers to the non-rating questions of evaluation forms. Everything stays in the browser's extension storage on this device. |
| `notifications` | Shows the optional alerts the user chooses in settings (new assignments, marks, attendance, lecture notes, deadlines). Nothing is shown unless the user turns notifications on. |
| `alarms` | Wakes the background worker every 15 minutes to work out deadline reminders and, at the interval the user chose (1 to 8 hours), look at the portals. |
| Access to `lms.bahria.edu.pk` and `cms.bahria.edu.pk` (host permissions) | The background worker reads the same pages the student would open (assignments, quizzes, lecture notes, the CMS dashboard) with the browser's own signed-in session, to notice changes. It never signs in, never handles a password and contacts no other site. |
| Access to `cms.bahria.edu.pk` and `lms.bahria.edu.pk` (content scripts) | The extension restyles these two sites and adds the helpers to them. It runs on no other site. |

There are no other permissions, no host permissions beyond those two sites, no remote code
(`script-src 'self'`, `connect-src` limited to `lms.bahria.edu.pk` and `cms.bahria.edu.pk`). The background worker is idle unless the user turns notifications on.

## Data-use answers

- Does the extension collect or transmit user data? **No.** Nothing is sent to the developer or any third party. The only network access is to `lms.bahria.edu.pk` and `cms.bahria.edu.pk` with the user's own session: the exam seating plan for Exam mode (`exams.js` on the CMS, `background.js` for the LMS; on by default, can be switched off), the optional notifications worker (`background.js`), and file previews, lecture-note downloads and Marks overview when the student presses their buttons (`previewer.js`, `bulkdl.js`, `marks.js`) (`connect-src` is limited to those two hosts; no remote scripts or fonts).
- Data types to tick (Chrome "Privacy practices"): **Website content** and **Personally identifiable information**. Chrome's user-data FAQ counts any handling of user data, including data that is only processed or stored on the device and never sent anywhere, so the form must say what the extension touches: it reads text the portal already shows (course names, attendance hours, assignment titles and deadlines, the class schedule, menu links: *website content*, with a short note of open assignments kept locally) and the student's first name for the greeting (*personally identifiable information*, held in memory only). Also tick **Health information**: if the student ticks Remember on an evaluation form, the answer to its disability question is kept on the device. Leave authentication, financial, location, web history, personal communications and user activity **unticked**: it never reads passwords or typed text (from forms, only which choices are ticked on evaluation forms), and it logs no keystrokes or clicks. The privacy policy (sections 2 and 3) describes exactly this.
- Certify: not sold to third parties, not used for purposes unrelated to the single purpose, not used for creditworthiness or lending.
- Firefox: `data_collection_permissions` is `required: ["none"]` (already in the Firefox build).
- Remote code: **No.**

## Notes for the store reviewer

Version 1.6.0 (under 500 characters, for the Chrome "test instructions" box):

```
Version 1.6.0 adds Exam mode (exams.js). While a signed-in portal page is open, it reads the student's own Exam Seating Plan page on cms.bahria.edu.pk every few hours, keeps the papers (course, date, time, room, seat) on the device and shows the next one on the dashboards. Deleted after the last paper; can be switched off in Settings. No new permissions; nothing is sent to anyone else. Plain, unminified code.
```

Version 1.5.1 (one line, only if the store asks what changed): the evaluation helper now also accepts the spelling "Dis Agree" used on the Islamabad campus form. No other change, no new permissions.

Short version for 1.5.0 (under 500 characters, for the Chrome "test instructions" box):

```
Version 1.5.0 adds a helper for the course and teacher evaluation forms on cms.bahria.edu.pk (survey.js). Nothing is filled until the student presses a button. It never presses Submit. After the portal confirms a submission it opens the next form and repeats the chosen fill (can be unticked). Answers to non-rating questions are stored on the device only if the student ticks Remember. No new permissions and no network requests. Plain, unminified JavaScript.
```

Paste into the "notes to reviewer" field (Firefox), with the short version above it:

```
The extension only does something on cms.bahria.edu.pk and lms.bahria.edu.pk, which need a university student login that I cannot hand to a reviewer.
You can still see everything it does without one:
1. Install it and click the toolbar button, then "Open settings".
2. The Themes page shows a live preview built from invented sample pages (sample page files are inside the package under preview/). Switch the Campus portal (CMS) / Learning portal (LMS) tabs, try the sidebar links, change themes, and for quick search click inside the preview and press Ctrl+K (or use the magnifier in the preview's header).
3. The code is plain, unminified JavaScript (nothing is built, bundled or obfuscated; the build only copies the folder and adds the Firefox add-on ID). Source: https://github.com/ahmedammad1709/campuslit
4. Network code exists in five files only. exams.js reads one page, the student's own exam seating plan on cms.bahria.edu.pk (on an LMS page background.js reads it instead). background.js is otherwise for the optional notifications (off by default): it requests pages from lms.bahria.edu.pk and cms.bahria.edu.pk with the browser's own session. previewer.js, bulkdl.js and marks.js request files or marks pages from lms.bahria.edu.pk only when the student presses Preview, Download all or Marks overview. No other site is ever contacted. The manifest's connect-src is limited to those two hosts, and a release check (npm run package) fails if any other script uses fetch, XMLHttpRequest, WebSocket or eval, if background.js names any other web address, or if a permission beyond storage, alarms and notifications is requested. To see the notifications without a student login, open Settings, Notifications, and press "Send a test notification".
```

## Images

| File | Size | Used for |
| --- | --- | --- |
| `screenshot-1.jpg` … `screenshot-6.jpg` | 1280×800 | All stores (the first one is shown most prominently). Made from invented sample pages: LMS dashboard with reminder, Assignments, CMS attendance planner, time-table week view, quick search, settings page. |
| `promo-small.png` | 440×280 | Chrome Web Store small promo tile |
| `extension/icons/icon-128.png` | 128×128 | Store icon (already in the package) |

Suggested captions (the stores let you add one per screenshot): 1 "Reminders for what you have not submitted"; 2 "See what is due, at a glance"; 3 "How many hours you can still miss"; 4 "Your week on one page, or in your calendar"; 5 "Press Ctrl+K to jump anywhere"; 6 "Six themes, or make your own".

## Decisions only the publisher can make

1. **Firefox add-on ID.** The build uses `campuslit@campuslit-bu.vercel.app`, chosen before the first Firefox upload. The ID is permanent once published (it ties updates and saved settings together). Choose it once, in `scripts/build.mjs`, e.g. `campuslit@<a domain or name you control>`.
2. **Public contact.** Chrome shows the developer's contact e-mail on the listing and requires it to be verified. Decide which address to use. The support URL above can be the GitHub issues page.
3. **Version number.** The first public release was `1.0.0`; `1.0.1` renames the listing (title and summary) and refreshes the screenshots (set in `package.json` and `extension/manifest.json`; the release check refuses a mismatch). Every later store update must use a higher number.
4. **Developer accounts.** Chrome Web Store (one-time registration fee), Edge Add-ons (free), Firefox Add-ons (free). Chrome also asks whether you are a trader (a hobby project that is free and unmonetised is normally a non-trader).
5. **Trademark.** The name contains no university name or logo and the listing says "Unofficial". Keep it that way: do not add the university emblem to store images.
