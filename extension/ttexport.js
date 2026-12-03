(function (root) {
  'use strict';
  // "Download time table": the week grid drawn on a canvas in the colours of the chosen theme, saved as a PNG or wrapped in a one-page PDF.
  // Everything happens in this page: nothing is sent anywhere, and nothing is stored. The picture holds only what the Time Table page already shows (no name, no enrolment number).
  const W = 2339, H = 1654;              // an A4 page, landscape, at 200 dpi: the same picture is the PNG and the page of the PDF
  const PAD = 74, DAY_W = 150, HEAD_H = 76, TOP = 232, FOOT = 92;
  const FALLBACK = { surface: '#ffffff', ink: '#0e1a33', muted: '#58698a', line: '#dbe3f1', soft: '#eef3fb', accent: '#2f5bea', onAccent: '#ffffff', warn: '#d97706' };

  // ---- colours ----
  function parseColor(text) {
    if (typeof text !== 'string') return null;
    const t = text.trim().toLowerCase();
    let m = /^#([0-9a-f]{3})$/.exec(t); if (m) return m[1].split('').map(c => parseInt(c + c, 16));
    m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(t); if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
    m = /^rgba?\(\s*(\d{1,3})[ ,]+(\d{1,3})[ ,]+(\d{1,3})/.exec(t); if (m) return [m[1], m[2], m[3]].map(n => Math.min(255, Number(n)));
    return null;
  }
  const hex = rgb => '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  // `share` of the first colour in the second ("mix(accent, surface, .12)" is a soft tint of the accent)
  function mix(a, b, share) {
    const x = parseColor(a), y = parseColor(b); if (!x || !y) return b || a;
    return hex(x.map((v, i) => v * share + y[i] * (1 - share)));
  }
  // The theme as the page has it now: the --bs-* colours on the root element, with a fallback for anything missing or not a plain colour.
  function themeOf(style) {
    const get = name => { const v = style && style.getPropertyValue ? style.getPropertyValue('--bs-' + name).trim() : ''; return parseColor(v) ? v : FALLBACK[name]; };
    const out = {}; for (const k of Object.keys(FALLBACK)) out[k] = get(k);
    return out;
  }

  // ---- names ----
  const UNSAFE = new RegExp('[' + String.fromCharCode(0) + '-' + String.fromCharCode(31) + String.fromCharCode(127) + String.fromCharCode(0x2028) + String.fromCharCode(0x2029) + '\\\\/:*?"<>|]+', 'g');   // control characters, line separators and what a file name cannot hold
  function fileName(semester, ext) {
    const base = ('Time Table' + (semester ? ' - ' + semester : '')).replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().replace(/[\s.\-]+$/, '').slice(0, 80);
    return (base || 'Time Table') + '.' + (ext === 'pdf' ? 'pdf' : 'png');
  }

  // ---- drawing ----
  function round(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r); ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
  }
  function fitText(ctx, text, maxW) {   // the text, cut with an ellipsis so it never runs out of its box
    text = String(text || ''); if (!text || ctx.measureText(text).width <= maxW) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid).trimEnd() + '…').width <= maxW) lo = mid; else hi = mid - 1; }
    return lo ? text.slice(0, lo).trimEnd() + '…' : '';
  }
  // model: { title, semester, meta, days: ['Mon', ...], from, to (minutes, on the hour), hours: ['8 AM', ...], events: [{ row, start, end, title, room, time, teacher, lab }] }
  function draw(canvas, model, theme, fontFamily) {
    const t = Object.assign({}, FALLBACK, theme || {}), family = fontFamily || 'system-ui, "Segoe UI", sans-serif';
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = t.surface; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';
    const font = (size, weight) => (weight || 600) + ' ' + size + 'px ' + family;
    // header
    ctx.fillStyle = t.accent; round(ctx, PAD, 78, 14, 92, 7); ctx.fill();
    ctx.fillStyle = t.ink; ctx.font = font(66, 800); ctx.fillText(model.title || 'Time Table', PAD + 38, 138);
    ctx.fillStyle = t.muted; ctx.font = font(30, 600); ctx.fillText(model.meta || '', PAD + 38, 182);
    const days = model.days || [], hours = model.hours || [], cols = Math.max(1, hours.length);
    const gx = PAD, gy = TOP, gw = W - PAD * 2, gh = H - TOP - FOOT, rowH = (gh - HEAD_H) / Math.max(1, days.length), colW = (gw - DAY_W) / cols;
    // the frame, header row and day column
    ctx.fillStyle = t.soft; round(ctx, gx, gy, gw, gh, 26); ctx.fill();
    ctx.save(); round(ctx, gx, gy, gw, gh, 26); ctx.clip();
    ctx.fillStyle = mix(t.accent, t.surface, .07); ctx.fillRect(gx, gy, gw, HEAD_H); ctx.fillRect(gx, gy, DAY_W, gh);
    ctx.fillStyle = t.surface; ctx.fillRect(gx + DAY_W, gy + HEAD_H, gw - DAY_W, gh - HEAD_H);
    ctx.strokeStyle = t.line; ctx.lineWidth = 2;
    for (let i = 0; i <= cols; i++) { const x = gx + DAY_W + i * colW; ctx.beginPath(); ctx.moveTo(x, gy + (i === 0 ? 0 : HEAD_H * .35)); ctx.lineTo(x, gy + gh); ctx.stroke(); }
    for (let r = 0; r <= days.length; r++) { const y = gy + HEAD_H + r * rowH; ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx + gw, y); ctx.stroke(); }
    ctx.fillStyle = t.muted; ctx.font = font(27, 700); ctx.textAlign = 'center';
    hours.forEach((h, i) => ctx.fillText(h, gx + DAY_W + (i + .5) * colW, gy + HEAD_H / 2 + 10));
    ctx.fillStyle = t.ink; ctx.font = font(34, 800);
    days.forEach((d, i) => ctx.fillText(String(d).toUpperCase(), gx + DAY_W / 2, gy + HEAD_H + (i + .5) * rowH + 12));
    ctx.restore();
    ctx.strokeStyle = t.line; ctx.lineWidth = 3; round(ctx, gx, gy, gw, gh, 26); ctx.stroke();
    // the classes
    const span = Math.max(1, (model.to - model.from) / 60), titleSize = Math.max(22, Math.min(42, rowH * .17)), lineSize = Math.max(18, Math.min(29, rowH * .115));
    (model.events || []).forEach(e => {
      if (!Number.isInteger(e.row) || e.row < 0 || e.row >= days.length) return;
      const x = gx + DAY_W + ((e.start - model.from) / 60) / span * (colW * cols) + 7, w = ((e.end - e.start) / 60) / span * (colW * cols) - 14, y = gy + HEAD_H + e.row * rowH + 9, h = rowH - 18;
      if (!(w > 20) || !(h > 20)) return;
      const tone = e.lab ? t.warn : t.accent;
      ctx.fillStyle = mix(tone, t.surface, .16); round(ctx, x, y, w, h, 18); ctx.fill();
      ctx.strokeStyle = mix(tone, t.surface, .5); ctx.lineWidth = 2.5; round(ctx, x, y, w, h, 18); ctx.stroke();
      ctx.save(); round(ctx, x, y, w, h, 18); ctx.clip(); ctx.fillStyle = tone; ctx.fillRect(x, y, 9, h); ctx.restore();
      const inner = w - 40; let ty = y + 14 + titleSize;
      ctx.textAlign = 'left'; ctx.fillStyle = t.ink; ctx.font = font(titleSize, 800); ctx.fillText(fitText(ctx, e.title, inner), x + 26, ty);
      [[e.room, 700], [e.time, 600], [e.teacher, 600]].forEach(([line, weight], i) => {
        if (!line) return; ty += lineSize * 1.38; if (ty > y + h - 8) return;
        ctx.font = font(lineSize, weight); ctx.fillStyle = i === 0 ? mix(t.ink, t.surface, .9) : t.muted; ctx.fillText(fitText(ctx, line, inner), x + 26, ty);
      });
    });
    ctx.textAlign = 'right'; ctx.fillStyle = t.muted; ctx.font = font(24, 700); ctx.fillText('Made with Campuslit', W - PAD, H - 40);
    ctx.textAlign = 'left'; ctx.fillStyle = mix(t.muted, t.surface, .75); ctx.font = font(22, 600); ctx.fillText('Unofficial: from the university’s own Time Table page.', PAD, H - 40);
    return canvas;
  }

  // ---- a one-page PDF around a JPEG ----
  // Five objects: catalog, page tree, page (A4 landscape, 842 x 595 points), the picture (DCT = JPEG passed through as is), and the content that paints it over the whole page.
  function pdfFromJpeg(jpeg, width, height) {
    if (!(jpeg instanceof Uint8Array) || !jpeg.length || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 20000 || height > 20000) throw new Error('A JPEG and its size are needed.');
    const enc = new TextEncoder(), parts = [], offsets = []; let length = 0;
    const push = bytes => { parts.push(bytes); length += bytes.length; };
    const text = s => push(enc.encode(s));
    const object = (n, body) => { offsets[n] = length; text(n + ' 0 obj\n' + body + '\nendobj\n'); };
    text('%PDF-1.4\n'); push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const PW = 842, PH = 595, content = 'q ' + PW + ' 0 0 ' + PH + ' 0 0 cm /Im0 Do Q';
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4] = length; text('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n'); push(jpeg); text('\nendstream\nendobj\n');
    object(5, '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
    const xref = length; text('xref\n0 6\n0000000000 65535 f \n');
    for (let n = 1; n <= 5; n++) text(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
    text('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    const out = new Uint8Array(length); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  root.BahriaTtExport = { W, H, parseColor, mix, themeOf, fileName, fitText, draw, pdfFromJpeg };
})(globalThis);
