const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const C = (() => { const ctx = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Set, Map, WeakSet, JSON, Number, String, Object, Array, RegExp, Promise, Error, URL }); ctx.globalThis = ctx; vm.runInContext(fs.readFileSync('extension/cms.js', 'utf8'), ctx); return ctx.BahriaCms; })();
const at = (h, m = 0) => h * 60 + m;
const rows = [{ start: at(11, 30), end: at(13) }, { start: at(13), end: at(15) }, { start: at(15, 30), end: at(17, 30) }];

test('times on the Today cards are read in 12-hour form, with the odd cases left alone', () => {
  assert.deepEqual(Array.from(C.timesIn('11:30 AM – 1:00 PM')), [at(11, 30), at(13)]);
  assert.deepEqual(Array.from(C.timesIn('12:00 AM – 12:30 PM')), [0, at(12, 30)], 'midnight is 0 and noon is 12');
  assert.deepEqual(Array.from(C.timesIn('8:30am - 10:30am')), [at(8, 30), at(10, 30)]);
  for (const bad of ['', null, undefined, 'no times here', '13:00 PM', '9:75 AM']) assert.deepEqual(Array.from(C.timesIn(bad)), [], String(bad));
});

test('Today card: the same states and wording as the portal, at any time of the day', () => {
  const s = m => C.todayStates(rows, m), says = m => s(m).states.map(x => x.text);
  assert.deepEqual(Array.from(says(at(0, 35))), ['Up next · in 10h 55m', '', ''], 'the early hours: first class is next, 3 of 3 left');
  assert.equal(s(at(0, 35)).subtitle, '3 of 3 classes remaining');
  assert.deepEqual(Array.from(says(at(12))), ['In progress', 'Up next · in 1h', ''], 'a class under way; the next one is counted down (no stray space after a whole hour)');
  assert.equal(s(at(12)).subtitle, '3 of 3 classes remaining');
  assert.deepEqual(Array.from(says(at(13))), ['Done', 'In progress', 'Up next · in 2h 30m'], 'the moment a class ends it is done, and the next starts');
  assert.equal(s(at(13)).subtitle, '2 of 3 classes remaining', 'one finished: 2 of 3 remaining');
  assert.equal(s(at(15, 10)).subtitle, '1 of 3 classes remaining', 'the second finished at 3:00 PM');
  assert.deepEqual(Array.from(says(at(15, 10))), ['Done', 'Done', 'Up next · in 20m']);
  assert.deepEqual(Array.from(says(at(18))), ['Done', 'Done', 'Done']);
  assert.equal(s(at(18)).subtitle, 'All done for today'); assert.equal(s(at(18)).remaining, 0);
  assert.equal(C.todayStates([{ start: at(9), end: at(10) }], at(8)).subtitle, '1 of 1 class remaining', 'a single class is not plural');
});

test('Today card: unusable input gives nothing instead of guessing', () => {
  for (const [r, m] of [[[], at(9)], [null, at(9)], [undefined, at(9)], [rows, NaN], [rows, undefined]]) assert.equal(C.todayStates(r, m), null);
});
