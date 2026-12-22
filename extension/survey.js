(function (root) {
  'use strict';
  // Evaluation forms helper (CMS, QA surveys).
  //
  // On a form: a "Quick fill" card that ticks the agree/disagree questions when the student presses one of its buttons: the same answer
  // for all, a left or right diagonal, or random. The other questions (attendance, full or part time, gender and so on) are never
  // patterned or guessed. If the student asks for it, their own ticks on those are remembered on this device and put back on the next
  // form. It never presses Submit or Cancel and never writes in a comment box. It opens a form by itself only on the list, when
  // the portal says a survey has just been submitted: the next one is opened and filled the way the last one was (can be unticked).
  // On the list of surveys: how many are left, and a link to the next one.
  const KEY = 'bahriaStudioSurvey';
  const SCALE = ['strongly agree', 'agree', 'uncertain', 'disagree', 'strongly disagree'];
  const MAX = 30, TEXT = 160;
  const RUN = 'bahriaStudioSurveyRun';   // this tab only: the last fill button pressed, and whether to carry on
  const clean = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  const norm = v => clean(v).toLowerCase();
  // Campuses spell the answers a little differently ("Dis Agree" on the Islamabad form): spaces and marks do not matter. Any other
  // answer ("Male", "Full time") stays exactly as it was.
  const canon = v => { const bare = norm(v).replace(/[^a-z]/g, ''); return SCALE.find(s => s.replace(/ /g, '') === bare) || norm(v); };
  const questionKey = text => norm(text).replace(/^\d+\s*[.)]\s*/, '').slice(0, TEXT);
  const isScale = options => options.length === SCALE.length && SCALE.every(s => options.some(o => canon(o) === s));
  // Which answer the question at this place gets. Left diagonal runs from Strongly Agree down to Strongly Disagree and starts again;
  // right diagonal runs the other way.
  const PATTERNS = {
    left: i => SCALE[i % SCALE.length],
    right: i => SCALE[SCALE.length - 1 - (i % SCALE.length)],
    random: (i, random = Math.random) => SCALE[Math.min(SCALE.length - 1, Math.floor(random() * SCALE.length))]
  };

  // Anything read from storage is checked again.
  function sanitize(raw) {
    const out = { v: 1, remember: false, answers: {} };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.remember !== true) return out;
    out.remember = true;
    const answers = raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers) ? raw.answers : {};
    for (const [k, v] of Object.entries(answers).slice(0, MAX)) {
      const key = questionKey(k), value = norm(v).slice(0, TEXT);
      if (key && value && key !== '__proto__') out.answers[key] = value;
    }
    return out;
  }

  // ---- the page --------------------------------------------------------------------------------------------------------------------------
  const store = () => (root.browser || root.chrome || {}).storage?.local;
  let card = null, tail = null, pill = null, watcher = null, saved = sanitize(null), listening = null;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    if (tag === 'button') node.type = 'button';   // the card sits inside the portal's form: a plain button would submit it
    return node;
  }
  // one entry per question that has a set of radio buttons
  function questions() {
    return [...document.querySelectorAll('#pageContent .AspireRadioButtonList[id^="BodyPH_surveyUserControl_"]')].map(list => {
      // the answer's words: around the button, or beside it (label for=) until the portal's own script has wrapped it
      const radios = [...list.querySelectorAll('input[type="radio"]')].map(input => {
        const label = clean((input.closest('label') || input.labels?.[0])?.textContent || '');
        return { input, text: canon(label), label };
      });
      const box = list.closest('.form-group');
      const key = questionKey(box?.querySelector('label.control-label')?.textContent || '');
      return { list, box, key, radios, scale: isScale(radios.map(r => r.text)) };
    }).filter(q => q.radios.length > 1);
  }
  const answered = q => q.radios.some(r => r.input.checked);
  function tick(q, value) {
    const found = q.radios.find(r => r.text === value);
    if (found && !found.input.disabled && !found.input.checked) found.input.click();   // a real click, so the portal's own checks see the answer
  }
  function readRun() {
    try {
      const run = JSON.parse(root.sessionStorage.getItem(RUN));
      if (run && typeof run.fill === 'string') return { fill: run.fill.slice(0, 40), off: run.off === true };
    } catch (e) { /* nothing chosen yet */ }
    return { fill: '', off: false };
  }
  function writeRun(run) {
    try { root.sessionStorage.setItem(RUN, JSON.stringify(run)); } catch (e) { /* it just will not carry on */ }
  }
  // after the portal's own scripts, and never at once: the card asking is not on the page yet while it is being built
  const whenLoaded = fn => { const later = () => root.setTimeout(fn, 0); if (document.readyState === 'complete') later(); else root.addEventListener('load', later, { once: true }); };
  function keep() {
    const area = store();
    if (!area) return;
    const done = saved.remember ? area.set({ [KEY]: saved }) : area.remove(KEY);
    Promise.resolve(done).catch(() => { /* the answers just will not be there next time */ });
  }
  function noteOthers() {
    if (!saved.remember) return;
    for (const q of questions()) {
      const on = !q.scale && q.key && q.radios.find(r => r.input.checked);
      if (on) saved.answers[q.key] = on.text;
    }
    keep();
  }

  function formCard(all, submit) {
    const scale = all.filter(q => q.scale);
    const box = el('div', 'bs-sv');
    box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Evaluation form helper');
    const head = el('div', 'bs-sv-head');
    const count = el('span', 'bs-sv-count');
    head.append(el('p', 'bs-sv-title', 'Quick fill'), count);
    box.append(head);
    if (!scale.length) {
      box.setAttribute('data-bs-unknown', '');
      box.append(el('p', 'bs-sv-note', 'Campuslit does not recognise the answers on this form, so it has not changed anything. Please fill it in yourself.'));
      return box;
    }
    const bar = el('div', 'bs-sv-bar'), done = el('i');
    bar.setAttribute('aria-hidden', 'true'); bar.append(done);
    box.append(bar);

    const status = el('span', 'bs-sv-status'); status.setAttribute('role', 'status');
    const next = el('button', 'bs-sv-link', 'Next unanswered');
    const clear = el('button', 'bs-sv-link', 'Clear ratings');
    // just above Submit, after a fill: what is still to answer
    tail = el('div', 'bs-sv-tail'); tail.hidden = true;
    const tailText = el('span'), tailNext = el('button', 'bs-sv-link', 'Show the first');
    tail.append(tailText, tailNext);
    pill = el('button', 'bs-sv-pill'); pill.hidden = true;
    pill.addEventListener('click', () => submit.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    const report = () => {
      const now = questions(), left = now.filter(q => !answered(q)).length;
      count.textContent = `${now.length - left} of ${now.length} answered`;
      done.style.width = now.length ? `${Math.round((now.length - left) / now.length * 100)}%` : '0';
      pill.textContent = `${now.length - left} of ${now.length} answered · Go to Submit`;
      status.textContent = left ? '' : 'All answered. Check them, then press Submit at the bottom.';
      next.hidden = !left;
      tailText.textContent = left ? `${left} question${left === 1 ? '' : 's'} still need${left === 1 ? 's' : ''} your answer.` : 'All answered. Check them, then press Submit.';
      tailNext.hidden = !left;
      clear.hidden = !now.some(q => q.scale && answered(q));
    };

    const buttons = [], fills = new Map();
    let chosen = readRun().fill;
    const through = el('input'); through.type = 'checkbox'; through.checked = !readRun().off;
    const press = (button, answerFor) => {
      chosen = button.dataset.fill;
      writeRun({ fill: chosen, off: !through.checked });
      questions().filter(q => q.scale).forEach((q, i) => tick(q, answerFor(i)));
      if (saved.remember) for (const q of questions()) if (!q.scale && !answered(q) && saved.answers[q.key]) tick(q, saved.answers[q.key]);
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
      report();
      tail.hidden = false;
      submit.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    const pick = (row, id, text, answerFor) => {
      const button = el('button', 'bs-sv-pick', text);
      button.dataset.fill = id; fills.set(id, [button, answerFor]);
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => press(button, answerFor));
      buttons.push(button); row.append(button);
    };

    const same = el('div', 'bs-sv-row'); same.setAttribute('role', 'group'); same.setAttribute('aria-label', 'Same answer for every rating question');
    for (const r of scale[0].radios) pick(same, `same:${r.text}`, r.label, () => r.text);   // in the order the form itself shows them
    const patterns = el('div', 'bs-sv-row'); patterns.setAttribute('role', 'group'); patterns.setAttribute('aria-label', 'Patterns');
    pick(patterns, 'left', '↘ Left diagonal', PATTERNS.left);
    pick(patterns, 'right', '↙ Right diagonal', PATTERNS.right);
    pick(patterns, 'random', '⇄ Random', i => PATTERNS.random(i));
    box.append(el('p', 'bs-sv-label', `Same answer for all ${scale.length} rating questions`), same, el('p', 'bs-sv-label', 'Patterns'), patterns);

    if (all.length > scale.length) {
      const label = el('label', 'bs-sv-remember');
      const check = el('input'); check.type = 'checkbox'; check.checked = saved.remember;
      label.append(check, el('span', '', 'Remember what I tick on the other questions (attendance, gender, age and so on) on this computer, and put it back on my next form.'));
      check.addEventListener('change', () => {
        saved = { v: 1, remember: check.checked, answers: {} };
        if (check.checked) noteOthers(); else keep();
      });
      box.append(label);
    }

    const throughLabel = el('label', 'bs-sv-remember');
    throughLabel.append(through, el('span', '', 'After I press Submit, open my next form and fill it the same way.'));
    through.addEventListener('change', () => writeRun({ fill: chosen, off: !through.checked }));
    box.append(throughLabel);
    // a form reached that way is filled once the portal's own scripts have finished
    if (through.checked && fills.has(chosen)) whenLoaded(() => { if (box.isConnected) press(...fills.get(chosen)); });

    const showNext = () => {
      const q = questions().find(item => !answered(item));
      if (!q) return;
      q.box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      q.radios[0].input.focus({ preventScroll: true });
    };
    next.addEventListener('click', showNext);
    tailNext.addEventListener('click', showNext);
    clear.addEventListener('click', () => {
      for (const q of questions()) if (q.scale) q.radios.forEach(r => { r.input.checked = false; });
      buttons.forEach(b => b.setAttribute('aria-pressed', 'false'));
      report();
    });
    const foot = el('div', 'bs-sv-foot');
    foot.append(next, clear, status);
    box.append(foot, el('p', 'bs-sv-note', 'Comments are left to you, and nothing is sent until you press Submit yourself.'));

    listening = event => {
      const list = event.target.closest?.('.AspireRadioButtonList');
      if (!list) return;
      if (questions().some(q => q.list === list && !q.scale)) noteOthers();
      report();
    };
    document.addEventListener('change', listening);
    report();
    return box;
  }

  const evaluateLinks = table => [...table.querySelectorAll('tbody a[href]')].filter(a => norm(a.textContent) === 'evaluate');
  function listCard(table) {
    const links = evaluateLinks(table);
    if (!links.length) return null;
    const column = [...table.querySelectorAll('thead th')].findIndex(th => norm(th.textContent) === 'name');
    const kinds = new Map();
    for (const link of links) {
      const name = column < 0 ? '' : clean(link.closest('tr')?.children[column]?.textContent).replace(/\s*\(.*\)$/, '');
      if (name) kinds.set(name, (kinds.get(name) || 0) + 1);
    }
    const box = el('div', 'bs-sv bs-sv-list');
    box.dataset.left = String(links.length);
    const words = el('div');
    words.append(el('p', 'bs-sv-title', `${links.length} evaluation form${links.length === 1 ? '' : 's'} left`));
    if (kinds.size) words.append(el('p', 'bs-sv-note', [...kinds].map(([name, n]) => `${n} × ${name}`).join(' · ')));
    const go = el('a', 'bs-sv-go', 'Open next form');
    go.href = links[0].getAttribute('href');       // the portal's own Evaluate link
    box.append(words, go);
    // back from a Submit (the portal says so): carry on to the next one
    const sent = [...document.querySelectorAll('#pageAlerts_up .alert')].some(a => /survey has been submitted/i.test(a.textContent));
    if (sent && !readRun().off) {
      go.textContent = 'Opening next form…';
      whenLoaded(() => { const first = evaluateLinks(table)[0]; if (first && box.isConnected) first.click(); });
    }
    return box;
  }

  function mount() {
    // built once; built again only if it could not read the answers, or more of the list has arrived since
    const table = document.querySelector('#pageContent table#BodyPH_gvSurveyConducts');
    const stale = card && (card.hasAttribute('data-bs-unknown') ? questions().some(q => q.scale) : !!table && card.dataset.left !== String(evaluateLinks(table).length));
    if (card && card.isConnected && !stale) return;
    unmount();
    if (table) {
      const made = listCard(table);
      if (made) { card = made; (table.closest('.table-responsive') || table).before(card); }
      return;
    }
    const submit = document.getElementById('BodyPH_surveyUserControl_btnSubmit');
    if (!submit) return;
    const all = questions();
    const anchor = all[0]?.list.closest('.panel') || submit.parentElement;
    card = formCard(all, submit);
    anchor.before(card);
    if (tail) (submit.parentElement || submit).before(tail);
    if (pill && root.IntersectionObserver) {
      // the small floating count shows only while neither the card nor the Submit button is on screen
      document.body.append(pill);
      const seen = new Map();
      watcher = new root.IntersectionObserver(entries => {
        entries.forEach(e => seen.set(e.target, e.isIntersecting));
        if (pill) pill.hidden = [...seen.values()].some(Boolean);
      });
      watcher.observe(card); watcher.observe(submit);
    }
    const area = store();
    if (area) Promise.resolve(area.get(KEY)).then(data => {
      saved = sanitize(data && data[KEY]);
      const check = card?.querySelector('.bs-sv-remember input');
      if (check) check.checked = saved.remember;
    }).catch(() => { /* nothing remembered */ });
  }
  function unmount() {
    if (listening) { document.removeEventListener('change', listening); listening = null; }
    if (watcher) { watcher.disconnect(); watcher = null; }
    if (pill) { pill.remove(); pill = null; }
    if (tail) { tail.remove(); tail = null; }
    if (card) { card.remove(); card = null; }
  }

  root.BahriaSurvey = { KEY, mount, unmount, sanitize, questionKey, isScale, PATTERNS };
})(globalThis);
