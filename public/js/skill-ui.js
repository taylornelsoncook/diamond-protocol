// Sport skills on Mobile Coach (owner's ask, December 14, from a "7 prompts" post: a session table, a comparison
// with youth and pro numbers, two strong points and one fix, a one-page player report and a coach video).
// Everything here runs on the device: the report is printed from the browser, the coach video is recorded from a
// canvas with MediaRecorder, nothing is uploaded by this file.
import { h, fill, btn, toast } from './ui.js';
import { BONES } from './marker-track.js';
import { sessionOf, compareRows, strengthsAndFix } from './skill-analyze.js';

const DOT = { green: '#7DBA70', yellow: '#F0B458', red: '#E06A5A' };
const toneOfScore = (s) => (s == null ? '#9aa' : s >= 80 ? DOT.green : s >= 60 ? DOT.yellow : DOT.red);
const NOT_MEDICAL = 'Coaching feedback from a phone video, not medical advice. If something hurts, stop and tell a parent or coach.';
const cap = (w) => `${w[0].toUpperCase()}${w.slice(1)}`;

// A tiny bar chart of each rep's score, as SVG text (no script, nothing inline that the CSP refuses).
export function scoreChart(reps, { w = 320, hgt = 90 } = {}) {
  const n = reps.length || 1, bw = Math.max(4, Math.min(28, (w - 20) / n - 4));
  const bars = reps.map((r, i) => {
    const bh = Math.max(2, ((r.score ?? 0) / 100) * (hgt - 22));
    const x = 10 + i * ((w - 20) / n) + ((w - 20) / n - bw) / 2;
    return `<rect x="${x.toFixed(1)}" y="${(hgt - 14 - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${toneOfScore(r.score)}"/>`
      + `<text x="${(x + bw / 2).toFixed(1)}" y="${hgt - 2}" font-size="9" text-anchor="middle" fill="currentColor">${r.n}</text>`;
  }).join('');
  const line80 = hgt - 14 - 0.8 * (hgt - 22);
  const el = h('div', { class: 'sk-chart', role: 'img', 'aria-label': `Score of each one: ${reps.map((r) => `${r.n}: ${r.score}`).join(', ')}` });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${hgt}" width="100%" height="${hgt}" xmlns="http://www.w3.org/2000/svg"><line x1="6" x2="${w - 6}" y1="${line80.toFixed(1)}" y2="${line80.toFixed(1)}" stroke="currentColor" stroke-opacity=".25" stroke-dasharray="3 3"/>${bars}</svg>`;
  return el;
}

function compareTable(rows) {
  if (!rows.length) return null;
  return h('table', { class: 'table sk-compare' },
    h('thead', null, h('tr', null, h('th', null, 'Measure'), h('th', null, 'You'), h('th', null, 'Youth or amateur'), h('th', null, 'Skilled or pro'), h('th', null, ''))),
    h('tbody', null, rows.map((r) => h('tr', { 'data-color': r.color ?? 'none' },
      h('td', null, r.label, r.basis === 'coaching' ? h('span', { class: 'small muted' }, ' (coaching estimate)') : null),
      h('td', { class: 'num strong' }, r.mine_text), h('td', { class: 'small' }, r.youth), h('td', { class: 'small' }, r.pro),
      h('td', { class: 'small' }, r.color ? h('span', { class: 'lf-dot', style: `background:${DOT[r.color]}` }) : null, ` ${r.rating_label}`)))));
}

// The panel under a sport skill's pictures: the session, made or missed, the comparison, strong points and the fix,
// the drills, and the buttons for the player report and the coach video.
// measured.reps[i].result is set here ('made' | 'missed'), so the save carries it.
export function skillPanel({ spec, rep, measured, pics = [], athlete = null, title = '', url = null, frames = null, factor = 1 }) {
  const box = h('div', { class: 'stack sk-panel' });
  const [good, bad] = spec.results ?? ['Made', 'Missed'];
  const draw = () => {
    const ses = sessionOf(spec, rep, measured);
    if (!ses) { fill(box); return; }
    const cmp = compareRows(spec, rep);
    const sf = strengthsAndFix(rep);
    const word = ses.word;
    const resultBtns = (i) => {
      const r = measured.reps[i];
      const set = (v) => { r.result = r.result === v ? undefined : v; if (!r.result) delete r.result; draw(); };
      return h('div', { class: 'row', style: 'gap:4px' },
        h('button', { type: 'button', class: 'mc-chip sk-res', 'aria-pressed': r.result === 'made' ? 'true' : 'false', onClick: () => set('made') }, good),
        h('button', { type: 'button', class: 'mc-chip sk-res', 'aria-pressed': r.result === 'missed' ? 'true' : 'false', 'data-bad': '1', onClick: () => set('missed') }, bad));
    };
    fill(box,
      h('h3', { class: 'lf-h lf-h--green' }, `The session: every ${word}`),
      h('p', { class: 'small', style: 'margin:0' }, ses.text),
      ses.difference ? h('p', { class: 'small', style: 'margin:0' }, h('strong', null, `Best against worst ${word}: `), ses.difference.text) : null,
      h('div', { class: 'sk-scroll' }, h('table', { class: 'table sk-session' },
        h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Score'), ses.reps[0].numbers.map((x) => h('th', null, x.label)), h('th', null, 'Result'))),
        h('tbody', null, ses.reps.map((r, i) => h('tr', { 'data-best': r.n === ses.best.n && ses.count > 1 ? '1' : null, 'data-worst': r.n === ses.worst.n && ses.count > 1 ? '1' : null },
          h('td', { class: 'num strong' }, r.n, r.n === ses.best.n && ses.count > 1 ? ' ★' : ''),
          h('td', { class: 'num' }, h('span', { class: 'lf-dot', style: `background:${toneOfScore(r.score)}` }), ` ${r.score}`),
          r.numbers.map((x) => h('td', { class: 'num' }, x.text)),
          h('td', null, resultBtns(i))))))),
      h('div', { class: 'row wrap small', style: 'gap:14px' },
        h('span', null, h('strong', null, 'Running score: '), String(ses.average ?? '—')),
        h('span', null, h('strong', null, 'Best streak: '), `${ses.streak} in a row`, h('span', { class: 'muted' }, ` (${ses.streak_basis})`)),
        ses.made ? h('span', null, h('strong', null, `${good}: `), `${ses.made.made} of ${ses.made.marked}`) : h('span', { class: 'muted' }, `Tap ${good} or ${bad} on each ${word} to count them.`),
        ses.halves ? h('span', null, h('strong', null, `First ${ses.halves.size} against last ${ses.halves.size}: `), `${ses.halves.first} → ${ses.halves.last}`) : null),
      scoreChart(ses.reps),
      cmp.length ? h('h3', { class: 'lf-h' }, 'Compared with youth and skilled players') : null,
      compareTable(cmp),
      cmp.length ? h('p', { class: 'small muted', style: 'margin:0' }, 'Green is on target, yellow close, red to work on. "You" is the middle value across the session. The numbers come from published studies unless marked as a coaching estimate; a phone video is accurate to a few degrees at best. We don\'t say which famous player someone is like: one video isn\'t enough to say it fairly.') : null,
      h('div', { class: 'mc-cols' },
        h('div', null, h('div', { class: 'small strong' }, 'Doing well'), sf.strong.length ? h('ul', { class: 'small mc-list' }, sf.strong.map((s) => h('li', null, h('strong', null, s.label), `: ${s.text}`))) : h('p', { class: 'small muted' }, 'Nothing on target yet: start with the fix.')),
        h('div', null, h('div', { class: 'small strong' }, 'One thing to fix'), sf.fix ? h('p', { class: 'small', style: 'margin:0' }, h('strong', null, sf.fix.title ?? sf.fix.label), sf.fix.text ? `: ${sf.fix.text}` : '') : h('p', { class: 'small muted' }, 'Nothing to fix in what was measured.'))),
      spec.drills?.length ? h('div', null, h('div', { class: 'small strong' }, 'Drills for next week'),
        h('ul', { class: 'small mc-list' }, spec.drills.map((d) => h('li', null, h('strong', null, d.name), ` (${d.reps}): ${d.why}`)))) : null,
      h('p', { class: 'small muted', style: 'margin:0' }, NOT_MEDICAL),
      h('div', { class: 'row wrap', style: 'gap:8px' },
        btn('Player report', () => playerReport({ spec, rep, measured, pics, athlete, title }), 'secondary'),
        url && frames && canRecord() ? btn('Make the coach video', (e) => coachVideo({ button: e.currentTarget, spec, rep, measured, url, frames, factor, title }), 'ghost') : null));
  };
  draw();
  return box;
}

// ---------- The player report (prompt 6) ----------
// One page: name, sport, date, score, the comparison, the chart, 3 pictures, 2 strong points, 1 fix, 3 drills, the
// footer. Printed (or saved as a PDF) from the browser: the sheet is copied to the page and everything else is hidden
// while printing (styles.css, body.sk-printing).
export function reportSheet({ spec, rep, measured, pics = [], athlete = null, title = '', date = new Date() }) {
  const ses = sessionOf(spec, rep, measured);
  const cmp = compareRows(spec, rep);
  const sf = strengthsAndFix(rep);
  const best = ses ? ses.best.n : 1;
  const three = [...pics.filter((p) => p.km.rep === best), ...pics.filter((p) => p.km.rep !== best)].slice(0, 3);
  return h('div', { class: 'sk-sheet' },
    h('div', { class: 'sk-sheet-head' },
      h('div', null, h('div', { class: 'sk-sheet-title' }, athlete || 'Player report'), h('div', { class: 'small' }, `${spec.name} · ${date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}${title ? ` · ${title}` : ''}`)),
      h('div', { class: 'sk-score', style: `border-color:${toneOfScore(rep.average)}` }, h('div', { class: 'sk-score-n' }, String(rep.average ?? '—')), h('div', { class: 'small' }, 'session score'))),
    ses ? h('p', { class: 'small', style: 'margin:0' }, ses.text) : null,
    ses ? scoreChart(ses.reps, { w: 480, hgt: 80 }) : null,
    compareTable(cmp),
    three.length ? h('div', { class: 'sk-frames' }, three.map((p) => h('figure', null, h('img', { src: p.src, alt: `${cap(spec.unit_word ?? 'rep')} ${p.km.rep}, ${p.km.label}` }), h('figcaption', { class: 'small' }, `${cap(spec.unit_word ?? 'rep')} ${p.km.rep} · ${p.km.label}`)))) : null,
    h('div', { class: 'sk-two' },
      h('div', null, h('h4', null, 'What you do well'), sf.strong.length ? h('ul', null, sf.strong.map((s) => h('li', null, h('strong', null, s.label), `: ${s.text}`))) : h('p', null, 'Keep filming: we\'ll find them.')),
      h('div', null, h('h4', null, 'The one thing to work on'), sf.fix ? h('p', null, h('strong', null, sf.fix.title ?? sf.fix.label), sf.fix.text ? `: ${sf.fix.text}` : '') : h('p', null, 'Nothing stood out. Keep it up.'))),
    spec.drills?.length ? h('div', null, h('h4', null, 'Your drills for next week'), h('ol', null, spec.drills.map((d) => h('li', null, h('strong', null, d.name), ` · ${d.reps}. ${d.why}`)))) : null,
    h('div', { class: 'sk-foot small' }, h('span', null, 'Diamond Protocol · Built Under Pressure'), h('span', null, NOT_MEDICAL)));
}
export function playerReport(args) {
  const sheet = reportSheet(args);
  const d = h('dialog', { class: 'mc-dlg sk-dlg', 'aria-label': 'Player report' });
  const print = () => {
    const copy = sheet.cloneNode(true);
    copy.classList.add('sk-print');
    document.body.append(copy);
    document.body.classList.add('sk-printing');
    const done = () => { document.body.classList.remove('sk-printing'); copy.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    d.close();
    setTimeout(() => { window.print(); setTimeout(done, 1500); }, 50);
  };
  const native = !!window.webkit?.messageHandlers?.dp || /DPApp/i.test(navigator.userAgent);
  const name = h('input', { class: 'dp-input', maxlength: '60', value: args.athlete ?? '', placeholder: 'The player\'s name', 'aria-label': 'Name on the report' });
  name.addEventListener('input', () => { sheet.querySelector('.sk-sheet-title').textContent = name.value.trim() || 'Player report'; });
  fill(d, h('div', { class: 'row', style: 'align-items:center;gap:8px' }, h('h2', { class: 'mc-h grow', style: 'margin:0' }, 'Player report'), btn('Close', () => d.close(), 'ghost')),
    h('label', { class: 'small' }, 'Name on the report ', name),
    sheet,
    h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' },
      native ? h('span', { class: 'small muted' }, 'To print or save it as a PDF, open Mobile Coach in Safari or on a computer.') : btn('Print or save as PDF', print, 'primary')));
  document.body.append(d);
  d.addEventListener('close', () => d.remove(), { once: true });
  d.showModal();
  return d;
}

// ---------- The coach video (prompt 4) ----------
// The clip replayed on a 1080 × 1350 canvas: limbs and joints, the equipment's path, a side panel with the numbers,
// and each rep's score flashing at its moment; recorded with MediaRecorder (MP4 where the browser makes it, else
// WebM) and offered as a download. Plays in real time, so it takes as long as the clip.
export const canRecord = () => typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
const W = 1080, H = 1350, VH = 1010;
export function nearestFrame(frames, t) {
  let lo = 0, hi = frames.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (frames[m].t < t) lo = m + 1; else hi = m; }
  if (lo > 0 && Math.abs(frames[lo - 1].t - t) < Math.abs(frames[lo].t - t)) lo -= 1;
  return frames[lo] ?? null;
}
async function coachVideo({ button, spec, rep, measured, url, frames, factor, title }) {
  const ses = sessionOf(spec, rep, measured);
  const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) ?? '';
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.src = url;
  await new Promise((res, rej) => { v.addEventListener('loadeddata', res, { once: true }); v.addEventListener('error', () => rej(new Error('The video couldn\'t be read again.')), { once: true }); });
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const s = Math.min(W / v.videoWidth, VH / v.videoHeight), ox = (W - v.videoWidth * s) / 2, oy = (VH - v.videoHeight * s) / 2;
  const X = (q) => [ox + q[0] * s, oy + q[1] * s];
  const reps = measured.reps ?? [];
  const word = cap(spec.unit_word ?? 'rep');
  const draw = () => {
    const t = v.currentTime / factor;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.drawImage(v, ox, oy, v.videoWidth * s, v.videoHeight * s);
    const f = nearestFrame(frames, t);
    if (f && Math.abs(f.t - t) < 0.1) {
      g.lineCap = 'round';
      for (const [a, b] of BONES) { const A = f.p[a], B = f.p[b]; if (!A || !B) continue; g.strokeStyle = a.endsWith('L') || b.endsWith('L') ? '#7DBA70' : a.endsWith('R') || b.endsWith('R') ? '#F0B458' : '#E4E7E5'; g.lineWidth = 7; g.beginPath(); g.moveTo(...X(A)); g.lineTo(...X(B)); g.stroke(); }
      for (const [k, q] of Object.entries(f.p)) { if (!q || k === 'implement') continue; g.fillStyle = '#fff'; g.beginPath(); g.arc(...X(q), 8, 0, Math.PI * 2); g.fill(); }
    }
    // the equipment's path over the last half second
    const trail = frames.filter((x) => x.p.implement && x.t <= t && x.t > t - 0.5);
    if (trail.length > 1) { g.strokeStyle = '#F26B3A'; g.lineWidth = 6; g.beginPath(); trail.forEach((x, i) => (i ? g.lineTo(...X(x.p.implement)) : g.moveTo(...X(x.p.implement)))); g.stroke(); }
    // the panel at the foot
    const i = reps.findIndex((x) => x.moments && t >= x.moments.start - 0.2 && t <= x.moments.end + 0.4);
    const r = i >= 0 ? ses?.reps[i] : null;
    g.fillStyle = '#111'; g.fillRect(0, VH, W, H - VH);
    g.fillStyle = '#E4E7E5'; g.font = '600 40px "Chakra Petch", sans-serif';
    g.fillText(`${spec.name}${title ? ` · ${title}` : ''}`, 40, VH + 60);
    g.font = '32px "IBM Plex Sans", sans-serif';
    if (r) {
      g.fillText(`${word} ${r.n} of ${reps.length}`, 40, VH + 115);
      r.numbers.forEach((x, j) => { g.fillStyle = x.rating === 'on_target' ? DOT.green : x.rating === 'borderline' ? DOT.yellow : x.rating === 'fix' ? DOT.red : '#E4E7E5'; g.fillText(`${x.rating === 'on_target' ? '✓' : x.rating === 'fix' ? '✗' : '•'} ${x.label}: ${x.text}`, 40, VH + 175 + j * 48); });
      // the result flash just after the action
      const at = reps[i].moments.contact ?? reps[i].moments.far;
      if (t >= at && t <= at + 0.8) {
        const res = measured.reps[i].result;
        const txt = res ? (res === 'made' ? (spec.results?.[0] ?? 'Made') : (spec.results?.[1] ?? 'Missed')) : String(r.score);
        g.globalAlpha = 1 - (t - at) / 0.8;
        g.fillStyle = res === 'missed' ? DOT.red : toneOfScore(res === 'made' ? 100 : r.score);
        g.font = '700 120px "Chakra Petch", sans-serif'; g.textAlign = 'center'; g.fillText(txt, W / 2, VH / 2); g.textAlign = 'left';
        g.globalAlpha = 1;
      }
    } else g.fillText(ses ? `Session score ${ses.average}` : '', 40, VH + 115);
    g.fillStyle = '#E4E7E5'; g.font = '24px "IBM Plex Sans", sans-serif'; g.globalAlpha = 0.6; g.fillText('Diamond Protocol · Mobile Coach', 40, H - 30); g.globalAlpha = 1;
  };
  const stream = c.captureStream(30);
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const label = button.textContent;
  button.disabled = true;
  let raf = 0;
  const loop = () => { draw(); raf = requestAnimationFrame(loop); };
  const stopped = new Promise((res) => { rec.onstop = res; });
  rec.start(500);
  loop();
  v.addEventListener('timeupdate', () => { button.textContent = `Recording… ${Math.round((v.currentTime / (v.duration || 1)) * 100)}%`; });
  try { await v.play(); } catch { cancelAnimationFrame(raf); rec.stop(); button.disabled = false; button.textContent = label; toast('The video couldn\'t play here to be recorded.', 'bad'); return; }
  await new Promise((res) => v.addEventListener('ended', res, { once: true }));
  draw(); cancelAnimationFrame(raf);
  rec.stop(); await stopped;
  const type = rec.mimeType || mime || 'video/webm';
  const blob = new Blob(chunks, { type });
  const a = h('a', { class: 'dp-btn dp-btn--primary', href: URL.createObjectURL(blob), download: `${spec.key}-coach-video.${type.includes('mp4') ? 'mp4' : 'webm'}` }, 'Download the coach video');
  button.replaceWith(a);
  toast('The coach video is ready.');
}
