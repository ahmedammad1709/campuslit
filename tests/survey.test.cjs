'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ctx = vm.createContext({});
vm.runInContext(read('extension/survey.js'), ctx);
const S = ctx.BahriaSurvey;
const SCALE = ['Strongly Agree', 'Agree', 'Uncertain', 'Disagree', 'Strongly Disagree'];
const plain = v => JSON.parse(JSON.stringify(v));

test('evaluation forms: only the five-point agreement scale counts as a rating question', () => {
  assert.ok(S.isScale(SCALE));
  assert.ok(!S.isScale(['Yes', 'No']));
  assert.ok(!S.isScale(['>80%', '61-80%', '41-60%', '21-40%', '<21%']));
});

test('evaluation forms: the Islamabad spelling "Dis Agree" is the same scale', () => {
  assert.ok(S.isScale(['Strongly Agree', 'Agree', 'Uncertain', 'Dis Agree', 'Strongly Disagree']));
  assert.ok(S.isScale(['Strongly Agree', 'Agree', 'Uncertain', 'Dis-Agree', 'Strongly Dis Agree']));
  assert.ok(!S.isScale(['Agree', 'Agree', 'Uncertain', 'Dis Agree', 'Strongly Disagree']));   // still all five, each once
});

test('evaluation forms: the diagonals run opposite ways and random stays on the scale', () => {
  const low = SCALE.map(s => s.toLowerCase());
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => S.PATTERNS.left(i)), [...low, low[0]]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => S.PATTERNS.right(i)), [...low].reverse().concat(low[4]));
  for (const r of [0, 0.2, 0.5, 0.999999, 1]) assert.ok(low.includes(S.PATTERNS.random(0, () => r)));
});

test('evaluation forms: nothing is remembered unless asked for, and stored data is checked', () => {
  assert.deepEqual(plain(S.sanitize(null)), { v: 1, remember: false, answers: {} });
  assert.deepEqual(plain(S.sanitize({ remember: false, answers: { gender: 'male' } })).answers, {});
  const kept = plain(S.sanitize({ remember: true, answers: { '42. Gender': ' Female ', bad: 5 } }));
  assert.deepEqual(kept.answers, { gender: 'female' });
});

test('evaluation forms: the script never presses Submit, never posts back and never touches comment boxes', () => {
  const source = read('extension/survey.js');
  assert.doesNotMatch(source, /submit\.click|requestSubmit|\.submit\(|__doPostBack\(|WebForm_DoPostBack|textarea|\bfetch\(/);
  assert.match(source, /node\.type = 'button'/, 'buttons inside the portal form must not submit it');
});

test('evaluation forms: loaded before the CMS script that mounts it, and a reset forgets the answers', () => {
  const js = JSON.parse(read('extension/manifest.json')).content_scripts[0].js;
  assert.ok(js.indexOf('survey.js') >= 0 && js.indexOf('survey.js') < js.indexOf('cms.js'));
  assert.match(read('extension/storage.js'), /surveyKey = 'bahriaStudioSurvey'/);
  assert.equal(S.KEY, 'bahriaStudioSurvey');
});
