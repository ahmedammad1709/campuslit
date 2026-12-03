const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const T = (() => { const ctx = vm.createContext({ TextEncoder, Uint8Array, Math, Number, String, Object, Array, RegExp, Error }); vm.runInContext(fs.readFileSync('extension/ttexport.js', 'utf8'), ctx); return ctx.BahriaTtExport; })();

// a canvas that only records what is drawn
function fakeCanvas() {
  const calls = [], texts = [];
  const ctx = new Proxy({ measureText: s => ({ width: String(s).length * 12 }), save() {}, restore() {}, getContext() { return ctx; } }, {
    get(t, k) { if (k in t) return t[k]; return (...args) => { calls.push([k, args]); if (k === 'fillText') texts.push({ text: args[0], x: args[1], y: args[2], font: t.font }); }; },
    set(t, k, v) { t[k] = v; return true; }
  });
  return { width: 0, height: 0, getContext: () => ctx, calls, texts };
}
const model = over => Object.assign({ title: 'Time Table', meta: 'Fall-2026', days: ['Mon', 'Tue'], from: 480, to: 780, hours: ['8 AM', '9 AM', '10 AM', '11 AM', '12 PM'], events: [{ row: 0, start: 510, end: 630, title: 'Data Structures', room: 'E-202', time: '8:30a–10:30a', teacher: 'DSMKURR-I', lab: false }] }, over);

test('colours: plain colours are read, anything else falls back, and tints are mixed in the right proportion', () => {
  assert.deepEqual(Array.from(T.parseColor('#2f5bea')), [47, 91, 234]); assert.deepEqual(Array.from(T.parseColor('#fff')), [255, 255, 255]); assert.deepEqual(Array.from(T.parseColor('rgb(1, 2, 3)')), [1, 2, 3]);
  for (const bad of [null, undefined, 42, '', 'red', 'var(--x)', 'color-mix(in srgb, red, blue)', '#12', '#gggggg', {}]) assert.equal(T.parseColor(bad), null, String(bad));
  assert.equal(T.mix('#000000', '#ffffff', .25), '#bfbfbf'); assert.equal(T.mix('#ff0000', '#0000ff', 1), '#ff0000'); assert.equal(T.mix('#ff0000', '#0000ff', 0), '#0000ff');
  assert.equal(T.mix('nonsense', '#123456', .5), '#123456', 'a colour that cannot be read leaves the other one');
  const style = { getPropertyValue: n => ({ '--bs-accent': '#e0457b', '--bs-ink': 'color-mix(in srgb, red, blue)', '--bs-surface': ' #fff ' })[n] || '' };
  const th = T.themeOf(style); assert.equal(th.accent, '#e0457b'); assert.equal(th.surface, '#fff'); assert.equal(th.ink, '#0e1a33', 'an unreadable value falls back'); assert.equal(th.line, '#dbe3f1');
  assert.ok(T.themeOf(null).accent && T.themeOf({}).accent, 'no style at all still gives a theme');
});

test('file names: the semester, nothing a file system dislikes, and only png or pdf', () => {
  assert.equal(T.fileName('Fall-2026', 'png'), 'Time Table - Fall-2026.png'); assert.equal(T.fileName('Fall-2026', 'pdf'), 'Time Table - Fall-2026.pdf');
  assert.equal(T.fileName('', 'png'), 'Time Table.png'); assert.equal(T.fileName(undefined, 'pdf'), 'Time Table.pdf'); assert.equal(T.fileName('Fall-2026', 'exe'), 'Time Table - Fall-2026.png', 'only png or pdf');
  const name = T.fileName('a/b\\c:d*e?f"g<h>i|j', 'png'); assert.ok(!/[\\/:*?"<>|]/.test(name), name);
  assert.ok(!/[\u0000-\u001f]/.test(T.fileName('a\u0000b\nc' + String.fromCharCode(0x2028) + 'd', 'png')) && T.fileName('x'.repeat(500), 'png').length <= 84, 'control characters and very long names');
  assert.equal(T.fileName('...', 'png'), 'Time Table.png');
});

test('text is cut with an ellipsis so it never leaves its box', () => {
  const ctx = { measureText: s => ({ width: s.length * 10 }) };
  assert.equal(T.fitText(ctx, 'Short', 100), 'Short'); assert.equal(T.fitText(ctx, 'Embedded System Design', 100), 'Embedded' + String.fromCharCode(0x2026), 'cut at the last word that fits, trailing space dropped');
  for (const w of [0, 5, 30, 100, 1000]) { const out = T.fitText(ctx, 'Embedded System Design Laboratory', w); assert.ok(ctx.measureText(out).width <= w || out === '', 'width ' + w + ': ' + out); }
  assert.equal(T.fitText(ctx, '', 50), ''); assert.equal(T.fitText(ctx, null, 50), ''); assert.equal(T.fitText(ctx, 'abc', 5), '');
});

test('drawing: the title, days, hours and every class are drawn; odd input never throws', () => {
  const c = fakeCanvas(); T.draw(c, model(), {}, 'sans-serif');
  assert.deepEqual([c.width, c.height], [2339, 1654]);
  const said = c.texts.map(t => t.text); for (const s of ['Time Table', 'Fall-2026', 'MON', 'TUE', '8 AM', '12 PM', 'Data Structures', 'E-202', '8:30a–10:30a', 'DSMKURR-I', 'Made with Campuslit']) assert.ok(said.includes(s), 'drawn: ' + s);
  assert.ok(!said.some(s => /\d{2}-\d{6}-\d{3}|@/.test(String(s))), 'no enrolment number or e-mail anywhere');
  // rows outside the grid, empty and broken models, seven days, many classes
  assert.doesNotThrow(() => T.draw(fakeCanvas(), model({ events: [{ row: 5, start: 500, end: 600, title: 'x' }, { row: -1, start: 500, end: 600, title: 'y' }, { row: 0.5, start: 500, end: 600, title: 'z' }, { row: 0, start: 600, end: 600, title: 'zero width' }, { row: 0, start: NaN, end: NaN, title: 'nan' }] }), {}, 'serif'));
  const off = fakeCanvas(); T.draw(off, model({ events: [{ row: 5, start: 500, end: 600, title: 'OUTSIDE' }] }), {}); assert.ok(!off.texts.some(t => t.text === 'OUTSIDE'), 'a class on a row that does not exist is skipped');
  assert.doesNotThrow(() => T.draw(fakeCanvas(), {}, null, null)); assert.doesNotThrow(() => T.draw(fakeCanvas(), model({ days: [], hours: [], events: [] }), {}));
  assert.doesNotThrow(() => T.draw(fakeCanvas(), model({ days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], events: Array.from({ length: 60 }, (_, i) => ({ row: i % 7, start: 480 + (i % 5) * 30, end: 570 + (i % 5) * 30, title: 'Class ' + i, room: 'R', time: 't', teacher: 'x', lab: i % 3 === 0 })) }), {}));
  const long = fakeCanvas(); T.draw(long, model({ events: [{ row: 0, start: 480, end: 540, title: 'A very very long course title that cannot possibly fit in one hour', room: 'A very long room name too', time: 't', teacher: 'x'.repeat(200) }] }), {});
  assert.ok(long.texts.filter(t => /…$/.test(String(t.text))).length >= 1, 'long text is cut with an ellipsis');
  const dark = fakeCanvas(); T.draw(dark, model(), { surface: '#1a1b22', ink: '#efeff5', accent: '#a5b5ff' }, 'x');
  assert.ok(dark.calls.some(([k]) => k === 'fillRect'), 'a dark theme draws too');
});

// ---- the PDF ----
function parsePdf(bytes) {
  const text = Buffer.from(bytes).toString('latin1'), xrefAt = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1]);
  assert.equal(text.slice(xrefAt, xrefAt + 5), 'xref\n', 'startxref points at the table');
  const lines = text.slice(xrefAt).split('\n'); assert.equal(lines[1], '0 6'); assert.equal(lines[2], '0000000000 65535 f ');
  const offsets = [1, 2, 3, 4, 5].map(n => { const m = /^(\d{10}) 00000 n $/.exec(lines[2 + n]); assert.ok(m, 'entry ' + n); return Number(m[1]); });
  offsets.forEach((o, i) => assert.ok(text.slice(o).startsWith((i + 1) + ' 0 obj\n'), 'object ' + (i + 1) + ' is where the table says (' + o + ')'));
  return { text, offsets };
}
test('PDF: one A4 landscape page around the JPEG, with a correct index', () => {
  const jpeg = new Uint8Array(5000); jpeg[0] = 0xff; jpeg[1] = 0xd8; for (let i = 2; i < 4998; i++) jpeg[i] = (i * 31) & 255; jpeg[4998] = 0xff; jpeg[4999] = 0xd9;
  const pdf = T.pdfFromJpeg(jpeg, 2339, 1654), { text, offsets } = parsePdf(pdf);
  assert.ok(text.startsWith('%PDF-1.4\n') && text.endsWith('%%EOF\n'));
  for (const piece of ['/Type /Catalog', '/Type /Pages /Kids [3 0 R] /Count 1', '/MediaBox [0 0 842 595]', '/Width 2339 /Height 1654', '/ColorSpace /DeviceRGB', '/BitsPerComponent 8', '/Filter /DCTDecode /Length 5000', 'q 842 0 0 595 0 0 cm /Im0 Do Q', '/Size 6 /Root 1 0 R']) assert.ok(text.includes(piece), piece);
  const at = Buffer.from(pdf).indexOf(Buffer.from('stream\n', 'latin1'), offsets[3]) + 7;
  assert.deepEqual(Array.from(pdf.subarray(at, at + 5000)), Array.from(jpeg), 'the picture is inside untouched');
  assert.equal(Buffer.from(pdf).subarray(at + 5000, at + 5000 + 18).toString('latin1'), '\nendstream\nendobj\n');
  assert.ok(!/\/(?:JS|JavaScript|OpenAction|Launch|URI|AA|EmbeddedFile)\b/.test(text.replace(/stream[\s\S]*?endstream/g, '')), 'nothing active in the PDF');
  const contentLen = /5 0 obj\n<< \/Length (\d+) >>\nstream\n([^\n]*)\nendstream/.exec(text); assert.equal(Number(contentLen[1]), contentLen[2].length, 'the page content length is right');
  for (const size of [1, 1000, 123456]) { const j = new Uint8Array(size).fill(7); parsePdf(T.pdfFromJpeg(j, 10, 10)); }
});
test('PDF: bad input is refused', () => {
  const ok = new Uint8Array([1, 2, 3]);
  for (const [j, w, h] of [[null, 10, 10], [[1, 2, 3], 10, 10], [new Uint8Array(0), 10, 10], [ok, 0, 10], [ok, 10, 0], [ok, 1.5, 10], [ok, NaN, 10], [ok, 10, -3], [ok, 20001, 10], [ok, '10', 10]]) assert.throws(() => T.pdfFromJpeg(j, w, h), /JPEG/, JSON.stringify([w, h]));
});
