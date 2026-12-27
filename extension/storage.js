(function () {
  'use strict';
  const api = globalThis.browser || globalThis.chrome;
  const key = 'bahriaStudioPreferences';
  const guideKey = BahriaGuide.KEY;   // which tips have been shown (a few yes/no facts)
  const newsKey = BahriaWhatsNew.KEY;   // the one-time "what's new" after an update
  const timetableKey = 'bahriaStudioTimetable';   // the classes behind the dashboards' next-class card (day, time, title, room)
  const examsKey = 'bahriaStudioExams';   // the papers behind the exam card (course, date, time, room, seat)
  const examLookKey = 'bahriaStudioExamLook';   // when the seating plan was last looked at
  const remindersKey = 'bahriaStudioReminders';   // the short note behind the assignment reminder (course, title, deadline)
  const surveyKey = 'bahriaStudioSurvey';   // what the student asked to have remembered on evaluation forms
  const isExtension = Boolean(api?.runtime?.id);
  globalThis.StudioStorage = {
    isExtension,
    async read() {
      if (isExtension) return BahriaStudio.normalize((await api.storage.local.get(key))[key]);
      return BahriaStudio.normalize(JSON.parse(localStorage.getItem(key) || 'null'));
    },
    async write(value) {
      const settings = BahriaStudio.normalize(value);
      if (isExtension) await api.storage.local.set({ [key]: settings });
      else localStorage.setItem(key, JSON.stringify(settings));
      return settings;
    },
    async clear() {
      if (isExtension) await api.storage.local.remove([key, remindersKey, guideKey, newsKey, timetableKey, examsKey, examLookKey, surveyKey]);
      else { localStorage.removeItem(key); localStorage.removeItem(remindersKey); localStorage.removeItem(guideKey); localStorage.removeItem(newsKey); localStorage.removeItem(timetableKey); localStorage.removeItem(examsKey); localStorage.removeItem(examLookKey); }
    },
    async remembered() {
      const raw = isExtension ? (await api.storage.local.get(remindersKey))[remindersKey] : JSON.parse(localStorage.getItem(remindersKey) || 'null');
      return globalThis.BahriaDeadlines ? BahriaDeadlines.count(raw) : { courses: 0, items: 0 };
    },
    async timetable() {
      const raw = isExtension ? (await api.storage.local.get(timetableKey))[timetableKey] : JSON.parse(localStorage.getItem(timetableKey) || 'null');
      return globalThis.BahriaNextClass ? BahriaNextClass.sanitize(raw) : { events: [] };
    },
    async forgetTimetable() {
      if (isExtension) await api.storage.local.remove(timetableKey);
      else localStorage.removeItem(timetableKey);
    },
    async exams() {
      const raw = isExtension ? (await api.storage.local.get(examsKey))[examsKey] : JSON.parse(localStorage.getItem(examsKey) || 'null');
      return globalThis.BahriaExams ? BahriaExams.sanitize(raw) : { papers: [] };
    },
    async forgetExams(all) {      // all: exam mode was switched off, so switching it on later looks again at once
      if (isExtension) await api.storage.local.remove(all ? [examsKey, examLookKey] : examsKey);
      else localStorage.removeItem(examsKey);
    },
    async forgetReminders() {
      if (isExtension) await api.storage.local.remove(remindersKey);
      else localStorage.removeItem(remindersKey);
    },
    async guide() {
      const raw = isExtension ? (await api.storage.local.get(guideKey))[guideKey] : JSON.parse(localStorage.getItem(guideKey) || 'null');
      return BahriaGuide.sanitize(raw);
    },
    // change: a function from the current record to the next one (BahriaGuide.mark, BahriaGuide.markWelcome, ...)
    async updateGuide(change) {
      const next = BahriaGuide.sanitize(change(await this.guide()));
      if (isExtension) await api.storage.local.set({ [guideKey]: next }); else localStorage.setItem(guideKey, JSON.stringify(next));
      return next;
    },
    // What's new: the record kept after an update ({ from, to }), or null; closing the card removes it.
    async news() {
      const raw = isExtension ? (await api.storage.local.get(newsKey))[newsKey] : JSON.parse(localStorage.getItem(newsKey) || 'null');
      return BahriaWhatsNew.sanitizeNews(raw);
    },
    async clearNews() { if (isExtension) await api.storage.local.remove(newsKey); else localStorage.removeItem(newsKey); },
    subscribeNews(callback) {
      if (isExtension) api.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[newsKey]) callback(BahriaWhatsNew.sanitizeNews(changes[newsKey].newValue)); });
      else addEventListener('storage', e => { if (e.key === newsKey) callback(BahriaWhatsNew.sanitizeNews(JSON.parse(e.newValue || 'null'))); });
    },
    async resetGuide() {
      if (isExtension) await api.storage.local.remove(guideKey); else localStorage.removeItem(guideKey);
    },
    subscribeGuide(callback) {
      if (isExtension) api.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[guideKey]) callback(BahriaGuide.sanitize(changes[guideKey].newValue)); });
      else addEventListener('storage', e => { if (e.key === guideKey) callback(BahriaGuide.sanitize(JSON.parse(e.newValue || 'null'))); });
    },
    subscribe(callback) {
      if (isExtension) api.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[key]) callback(BahriaStudio.normalize(changes[key].newValue));
      });
      else addEventListener('storage', e => { if (e.key === key) callback(BahriaStudio.normalize(JSON.parse(e.newValue || 'null'))); });
    },
    openOptions() { if (isExtension) api.runtime.openOptionsPage(); else location.href = 'options.html'; }
  };
})();
