// Lift analysis screens (services/lifts.js, lift-analyze.js; owner's ask, December 9, from the Instagram post of a
// "personal trainer that evaluates every rep"): pick the lift (or let the app tell), pick a video, and the page reads
// the body in every frame with Google's MediaPipe pose model here on the device (as the Sprint tab already does), then
// plays the video back with the skeleton drawn over it, the midfoot line, numbered live readouts, the phase of the
// lift, the bar's height over time and its speed, and below it the report: a 0-100 score per rep, what each rep showed
// against the norm, what works, how it was measured and three things for next session. Saving sends only the numbers.
// Used by the coach's Sprint section (#/sprint/lifts), the client page's Sprint tab and the athlete app's Sprint tab.
import { h, fill, btn, busy, toast, field, input, select, ago } from './ui.js';
import { readPoses, canSuggest } from './sprint-auto.js';
import { fromLandmarks, measureLift, report, guessLift, variantOf, liveAt, phaseAt, toSave, RATINGS } from './lift-analyze.js';

const SVG = 'http://www.w3.org/2000/svg';
const TONE = { good: '#3FA34D', ok: '#D9A43A', bad: '#C0392B', variant: '#7B5BD6', note: '#8A9590', none: '#5A625E' };
const toneOf = (rating) => TONE[RATINGS[rating]?.tone ?? 'none'];
const fmt = (x, unit) => (x == null ? '—' : unit === '°' ? `${Math.round(x)}°` : unit === '%' ? `${Math.round(x)}%` : unit === 'cm' ? `${Math.round(x * 10) / 10} cm` : `${Math.round(x * 100) / 100} ${unit}`);
const unitOf = (lib, ch) => ch.unit ?? lib.measures[ch.measure]?.unit ?? lib.rep_measures[ch.measure]?.unit ?? '';
// Where each live readout's number sits on the body.
const ANCHOR = { knee: 'knee', hip: 'hip', elbow: 'elbow', torso: 'shoulder', shin: 'ankle', forearm: 'wrist', arm: 'wrist', thigh: 'hip', bar_midfoot: 'wrist', bar_shoulder: 'wrist', heel: 'heel',
  bar_tilt: 'wrist', shoulder_tilt: 'shoulder', hip_shift: 'hip', knees_vs_feet: 'knee', elbow_diff: 'elbow' };

// ---------- The score dial ----------
function dial(score, label) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 64 64'); s.setAttribute('class', 'lf-dial'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', `${label}: ${score} out of 100`);
  const tone = score >= 85 ? TONE.good : score >= 65 ? TONE.ok : TONE.bad;
  const c = 2 * Math.PI * 26;
  s.innerHTML = `<circle cx="32" cy="32" r="26" fill="none" stroke="#2A302D" stroke-width="6"/><circle cx="32" cy="32" r="26" fill="none" stroke="${tone}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(c * score) / 100} ${c}" transform="rotate(-90 32 32)"/><text x="32" y="35" text-anchor="middle" font-size="17" font-weight="700" fill="currentColor">${score}</text><text x="32" y="47" text-anchor="middle" font-size="7" fill="currentColor" opacity=".7">${label}</text>`;
  return s;
}
// The bar's height through the clip, with the reps' starts marked and a playhead.
function heightGraph(points, { reps = [], now = null, w = 320, ht = 90 } = {}) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', `0 0 ${w} ${ht}`); s.setAttribute('class', 'lf-graph'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Bar height over time');
  const pts = points.filter((p) => p[1] != null);
  if (pts.length < 2) return s;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0], lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  const X = (t) => ((t - t0) / Math.max(1e-6, t1 - t0)) * (w - 8) + 4, Y = (y) => ht - 6 - ((y - lo) / Math.max(1e-6, hi - lo)) * (ht - 16);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  s.innerHTML = `<path d="${d}" fill="none" stroke="#7DBA70" stroke-width="2"/>${reps.map((r) => `<line x1="${X(r.moments.start)}" x2="${X(r.moments.start)}" y1="4" y2="${ht - 4}" stroke="#E4E7E5" stroke-opacity=".25"/><text x="${X(r.moments.start) + 3}" y="12" font-size="9" fill="#E4E7E5" opacity=".7">${r.n}</text>`).join('')}${now != null ? `<line x1="${X(now)}" x2="${X(now)}" y1="0" y2="${ht}" stroke="#F0B458" stroke-width="1.5"/>` : ''}`;
  return s;
}

// ---------- The report (shared by a fresh analysis and a saved one) ----------
export function reportView(rep, { lib, graph = null } = {}) {
  if (!rep) return h('div', { class: 'empty' }, 'Nothing to report.');
  if (!rep.reps.length) return h('div', { class: 'empty' }, rep.verdict);
  const n = rep.reps.length;
  const tiles = h('div', { class: 'lf-tiles' },
    h('div', { class: 'lf-tile' }, h('div', { class: 'lf-big' }, String(n)), h('div', { class: 'small muted' }, `${n === 1 ? 'rep' : 'reps'} analysed, every frame`)),
    h('div', { class: 'lf-tile' }, h('div', { class: 'lf-big' }, String(rep.tiles.average)), h('div', { class: 'small muted' }, `average out of 100 (${rep.tiles.scores.join(', ')})`)),
    h('div', { class: 'lf-tile' }, h('div', { class: 'lf-big lf-big--name' }, rep.label), h('div', { class: 'small muted' }, `filmed from the ${rep.view}`)),
    h('div', { class: 'lf-tile' }, h('div', { class: 'lf-big' }, `${rep.tiles.fix} + ${rep.tiles.borderline}`), h('div', { class: 'small muted' }, `to fix: ${rep.tiles.fix}, borderline: ${rep.tiles.borderline}`)),
    rep.tiles.mean_v != null ? h('div', { class: 'lf-tile' }, h('div', { class: 'lf-big' }, `${rep.tiles.mean_v} m/s`), h('div', { class: 'small muted' }, `average speed up${rep.tiles.peak_drop_pct != null ? `; peak drops ${rep.tiles.peak_drop_pct}% by rep ${n}` : ''}`)) : null);
  const cell = (r, i) => { const v = r.values[i], rt = r.ratings[i]; return h('td', { class: 'num' }, v == null ? '—' : h('span', { class: 'lf-val', style: `border-color:${toneOf(rt)}`, title: RATINGS[rt]?.label }, fmt(v, r.unit))); };
  const showed = h('div', { class: 'table-wrap' }, h('table', { class: 'table lf-table' },
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Check'), ...rep.reps.map((r) => h('th', { scope: 'col' }, `Rep ${r.n}`)), h('th', { scope: 'col' }, 'Conclusion'))),
    h('tbody', null, rep.rows.map((r) => h('tr', null, h('td', null, h('div', { class: 'strong' }, r.label, r.safety ? h('span', { class: 'lf-safety', title: 'A safety check: it counts double' }, ' ⚑') : null), h('div', { class: 'small muted' }, `norm: ${r.norm}`)),
      ...rep.reps.map((_, i) => cell(r, i)),
      h('td', null, h('span', { class: 'lf-dot', style: `background:${toneOf(r.rating)}` }), h('strong', null, ` ${RATINGS[r.rating]?.label ?? ''}`), r.within_error ? h('span', { class: 'small muted' }, ' (within the measuring error)') : null, h('div', { class: 'small' }, r.conclusion)))))));
  const works = rep.works.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table lf-table' }, h('thead', null, h('tr', null, ['Element', 'Result', 'Norm', ''].map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rep.works.map((w) => h('tr', null, h('td', null, w.label), h('td', null, w.result), h('td', { class: 'small muted' }, w.norm), h('td', null, h('span', { class: 'lf-dot', style: `background:${w.variant ? TONE.variant : TONE.good}` }))))))) : h('p', { class: 'small muted' }, 'Nothing on target in every rep yet.');
  const next = rep.next.length ? h('ol', { class: 'lf-next' }, rep.next.map((x) => h('li', null, h('strong', null, `${x.title}. `), x.text, x.now ? h('span', { class: 'small muted' }, ` ${x.now}`) : null))) : h('p', { class: 'small' }, 'Nothing to fix from this view: keep the same setup and film from the other side next time.');
  return h('div', { class: 'stack lf-report' },
    h('div', { class: 'row wrap', style: 'gap:10px;align-items:center' }, rep.reps.map((r) => dial(r.score, `rep ${r.n}`)), graph ? h('div', { class: 'grow' }, heightGraph(graph, { reps: rep.reps })) : null),
    tiles,
    h('p', { class: 'lf-verdict' }, h('strong', null, 'Verdict: '), rep.verdict),
    h('div', { class: 'lf-two' },
      h('div', { class: 'stack-tight' }, h('h3', { class: 'lf-h lf-h--green' }, 'What works'), works),
      h('div', { class: 'stack-tight' }, h('h3', { class: 'lf-h' }, 'How it was measured'), rep.how.map((x) => h('p', { class: 'small', style: 'margin:0' }, x)))),
    h('div', { class: 'stack-tight' }, h('h3', { class: 'lf-h lf-h--amber' }, 'Next session: 3 things'), next),
    h('details', null, h('summary', { class: 'strong' }, 'What each rep showed'), showed),
    rep.sources?.length ? h('details', null, h('summary', { class: 'small' }, 'Where the norms come from'), h('ul', { class: 'small' }, rep.sources.map((s) => h('li', null, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.cite) : s.cite)))) : null);
}

// ---------- Analysing a video ----------
// opts: { api, prefix ('/v1' or '/app/api'), pickAthlete (staff: returns a client id) or none, onSaved(analysis) }.
export function liftAnalyser(opts) {
  const { api, prefix } = opts;
  const box = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading the lift library…'));
  let lib = null, raw = null, objectUrl = null;
  const state = { lift: '', view: '', measured: null, spec: null, rep: null, guess: null, variant: null };
  const liftSel = h('select', { class: 'select', 'aria-label': 'Lift' });
  const feet = input({ type: 'number', min: 3, max: 7, step: 1, placeholder: 'ft', style: 'width:70px', 'aria-label': 'Height, feet' });
  const inches = input({ type: 'number', min: 0, max: 11.5, step: 0.5, placeholder: 'in', style: 'width:70px', 'aria-label': 'Height, inches' });
  const slow = select([['1', 'Normal speed'], ['4', 'Slow motion, 120 fps (4×)'], ['8', 'Slow motion, 240 fps (8×)']], { value: '1', 'aria-label': 'Speed the video plays at' });
  const file = h('input', { type: 'file', accept: 'video/*', class: 'dp-input' });
  const tips = h('div', { class: 'small muted' });
  const progress = h('div', { class: 'small', 'aria-live': 'polite' });
  const result = h('div', { class: 'stack' });
  const specOf = (key) => lib.lifts.find((l) => l.key === key);
  const heightM = () => { const f = Number(feet.value), i = Number(inches.value || 0); return f ? Math.round((f * 12 + i) * 2.54) / 100 : null; };
  const showTips = () => { const s = specOf(liftSel.value); fill(tips, s ? `${s.film} Best from the ${s.best_view}.` : 'The app works out the lift from the movement (snatch, clean, deadlift, press or squat): pick it yourself for the rest.'); };
  liftSel.addEventListener('change', showTips);
  const run = (e) => busy(e.currentTarget, async () => {
    if (!canSuggest()) throw new Error('This browser can\'t run the body tracker. Try Chrome or Safari on a recent phone or computer.');
    const f = file.files?.[0];
    if (!f) throw new Error('Pick the video first.');
    if (f.size > 400 * 1024 * 1024) throw new Error('That video is very large: trim it to the set first.');
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(f);
    fill(result);
    const factor = Number(slow.value) || 1;
    const read = await readPoses({ src: objectUrl, fileFps: 30, maxFps: 30, maxFrames: 1200, onProgress: (t) => fill(progress, t) });
    raw = read.frames.map((x) => ({ t: x.t / factor, p: fromLandmarks(x.lm, read.w, read.h) }));
    raw.size = { w: read.w, h: read.h, factor };
    state.guess = guessLift(raw);
    state.lift = liftSel.value || state.guess?.lift || '';
    if (!state.lift) { fill(progress); fill(result, h('div', { class: 'test-banner' }, 'The app couldn\'t tell which lift this is. Pick it above and press Analyse again.')); return; }
    analyse();
  });
  // Measure and grade for the chosen lift (cheap: the body points are kept, so switching the lift doesn't re-read).
  function analyse() {
    const spec = specOf(state.lift);
    state.spec = spec;
    state.measured = measureLift(raw, spec, { heightM: heightM() });
    fill(progress, state.measured.ok ? `Read ${state.measured.seen} of ${state.measured.frames} frames: ${state.measured.reps.length} ${state.measured.reps.length === 1 ? 'rep' : 'reps'} found, filmed from the ${state.measured.view}.` : state.measured.note);
    if (!state.measured.ok) { fill(result); return; }
    state.measured.model = 'Google\'s MediaPipe Pose Landmarker (full)';
    state.rep = report(spec, { ...state.measured, model: state.measured.model }, { sources: lib.sources });
    state.variant = variantOf(spec, state.measured);
    drawResult();
  }
  function drawResult() {
    const { spec, measured, rep } = state;
    const notices = [];
    if (state.guess && !liftSel.value) notices.push(h('div', { class: 'test-banner' }, `It looks like a ${specOf(state.guess.lift)?.name.toLowerCase()}: ${state.guess.why} Pick the exact lift above if it's something else.`));
    if (state.variant && state.variant.lift !== spec.key && specOf(state.variant.lift)) notices.push(h('div', { class: 'test-banner row wrap', style: 'gap:8px;align-items:center' }, h('span', { class: 'grow' }, `Recognised variant: ${specOf(state.variant.lift).name.toLowerCase()}. ${state.variant.why}`), btn(`Grade it as a ${specOf(state.variant.lift).name.toLowerCase()}`, () => { state.lift = state.variant.lift; liftSel.value = state.lift; showTips(); analyse(); }, 'secondary')));
    if (measured.height_assumed) notices.push(h('p', { class: 'small muted', style: 'margin:0' }, 'No height entered: distances and speeds assume 1.70 m (about ±12%). Enter the athlete\'s height and press Analyse again for better numbers.'));
    if (measured.camera?.angled) notices.push(h('p', { class: 'small muted', style: 'margin:0' }, 'The camera looks to be at an angle: angles are less reliable than straight side-on or face-on.'));
    fill(result, ...notices, player(), reportView(rep, { lib }), saver());
  }
  // The video with the skeleton, numbered readouts, the midfoot line, the phase strip, the graph and the bar speed.
  function player() {
    const { spec, measured } = state;
    const video = h('video', { class: 'sp-video', src: objectUrl, playsinline: true, muted: true, controls: true, preload: 'auto' });
    const canvas = h('canvas', { class: 'sp-overlay' });
    const stage = h('div', { class: 'sp-stage' }, video, canvas);
    const phases = spec.phases.filter((p) => !p.hidden);
    const strip = h('div', { class: 'lf-phases' }, phases.map((p) => h('span', { class: 'lf-phase', 'data-k': p.key, title: p.about }, p.label)));
    const repChips = h('div', { class: 'lf-repchips' }, state.rep.reps.map((r) => h('button', { type: 'button', class: 'lf-repchip', onClick: () => { video.currentTime = r.moments.start * raw.size.factor; } }, h('span', { class: 'small muted' }, `rep ${r.n}`), h('strong', null, String(r.score)))));
    const speed = h('div', { class: 'lf-speed' });
    const live = h('div', { class: 'stack-tight' });
    const checks = h('div', { class: 'stack-tight' });
    const graphHolder = h('div');
    const tAt = () => video.currentTime / raw.size.factor;
    const indexAt = (t) => { const ts = measured.series.t; let lo = 0, hi = ts.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < t) lo = m + 1; else hi = m; } return lo; };
    const graphPts = measured.series.t.map((t, i) => [t, measured.series.bar[i]]);
    const draw = () => {
      const t = tAt(), i = indexAt(t);
      const ph = phaseAt(spec, measured, i);
      for (const el of strip.children) el.classList.toggle('is-on', ph?.phase === el.dataset.k);
      for (const [k, el] of [...repChips.children].entries()) el.classList.toggle('is-on', ph?.rep === k + 1);
      const v = measured.series.vel[i];
      fill(speed, h('div', { class: 'lf-speed-n' }, v == null ? '—' : Math.abs(v).toFixed(2)), h('div', { class: 'small' }, h('div', null, 'm/s'), h('div', { class: 'muted' }, v == null ? '' : Math.abs(v) < 0.05 ? 'bar still' : v > 0 ? 'bar going up' : 'bar going down')));
      const readouts = liveAt(spec, measured, i);
      fill(live, h('div', { class: 'small strong' }, 'Live'), readouts.map((x) => h('div', { class: 'lf-live' }, h('span', { class: 'lf-num' }, String(x.n)), h('span', { class: 'grow small' }, x.label), h('span', { class: 'num' }, fmt(x.value, x.unit)))));
      const r = ph ? state.rep.reps[ph.rep - 1] : null;
      fill(checks, r ? [h('div', { class: 'small strong' }, `Rep ${r.n} checks · ${r.score}/100`), ...state.rep.rows.map((row) => h('div', { class: 'lf-live' }, h('span', { class: 'lf-dot', style: `background:${toneOf(row.ratings[r.n - 1])}` }), h('span', { class: 'grow small' }, row.label), h('span', { class: 'num small' }, fmt(row.values[r.n - 1], row.unit))))] : h('div', { class: 'small muted' }, 'Play or step to a rep to see its checks.'));
      fill(graphHolder, heightGraph(graphPts, { reps: state.rep.reps, now: t }));
      overlay(canvas, video, measured.series.m && raw[i]?.p, readouts, measured.view);
    };
    const tick = () => { draw(); if (!video.paused && !video.ended) requestAnimationFrame(tick); };
    video.addEventListener('play', tick); video.addEventListener('seeked', draw); video.addEventListener('loadeddata', draw);
    new ResizeObserver(draw).observe(stage);
    const side = h('div', { class: 'stack-tight lf-side' }, h('div', { class: 'row', style: 'gap:8px;align-items:baseline' }, h('div', { class: 'lf-name grow' }, spec.name), h('div', { class: 'lf-score' }, String(state.rep.average), h('span', { class: 'small muted' }, '/100'))),
      h('div', { class: 'small muted' }, `${measured.view} view, ${state.rep.reps.length} ${state.rep.reps.length === 1 ? 'rep' : 'reps'}`), strip, repChips, h('div', { class: 'small strong' }, 'Bar height'), graphHolder, speed, live, checks);
    return h('div', { class: 'lf-main' }, h('div', { class: 'lf-left' }, stage), side);
  }
  function saver() {
    if (opts.noSave) return null;
    const title = input({ placeholder: 'Optional: what it was (e.g. 3 × 60 kg)', maxlength: 80 });
    const note = h('textarea', { class: 'dp-input', rows: 2, maxlength: 500, placeholder: 'Optional note' });
    return h('div', { class: 'dp-panel stack-tight' }, h('h3', { class: 'dp-panel-title' }, 'Save to the profile'), h('p', { class: 'small muted', style: 'margin:0' }, 'Only the numbers are saved: the video stays on this device.'),
      field('Title', title), field('Note', note),
      h('div', { class: 'row' }, btn('Save', (e) => busy(e.currentTarget, async () => {
        const path = opts.pickAthlete ? `${prefix}/clients/${opts.pickAthlete()}/lift-analyses` : `${prefix}/lift-analyses`;
        const saved = await api('POST', path, { lift: state.spec.key, guessed: state.guess?.lift ?? null, measured: toSave(state.measured), title: title.value || null, note: note.value || null });
        toast('Saved to the profile.'); opts.onSaved?.(saved);
      }), 'primary')));
  }
  (async () => {
    try {
      lib = await api('GET', `${prefix}/lifts`);
      fill(liftSel, h('option', { value: '' }, 'Not sure: let the app tell'), lib.groups.map((g) => h('optgroup', { label: g }, lib.lifts.filter((l) => l.group === g).map((l) => h('option', { value: l.key }, l.name)))));
      if (opts.lift) liftSel.value = opts.lift;
      showTips();
      fill(box, opts.athleteField ?? null,
        h('div', { class: 'lf-form' }, field('Lift', liftSel), field('Athlete\'s height', h('div', { class: 'row', style: 'gap:6px' }, feet, inches)), field('The video plays at', slow), field('Video of the set', file)),
        tips,
        h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, btn('Analyse', run, 'primary'), progress),
        h('p', { class: 'small muted', style: 'margin:0' }, 'The video is read here on this device and never uploaded.', opts.libraryHref === null ? null : [' ', h('a', { href: opts.libraryHref ?? '#/sprint/lift-library' }, 'How each lift is judged')]),
        result);
    } catch (e) { fill(box, h('div', { class: 'empty' }, e.message)); }
  })();
  return box;
}
// The skeleton on the frame: the near side's (or both sides') bones, the joints, numbered badges where the live
// readouts are taken, and the midfoot line (side) or the centre of the feet (front).
function overlay(canvas, video, p, readouts, view) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (!p || !video.videoWidth) return;
  // the video is letterboxed inside the stage (object-fit: contain)
  const s = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
  const ox = (canvas.width - video.videoWidth * s) / 2, oy = (canvas.height - video.videoHeight * s) / 2;
  const X = (q) => [ox + q[0] * s, oy + q[1] * s];
  const near = view === 'side' ? ((p.shoulderL?.[2] ?? 0) + (p.hipL?.[2] ?? 0) >= (p.shoulderR?.[2] ?? 0) + (p.hipR?.[2] ?? 0) ? ['L'] : ['R']) : ['L', 'R'];
  const line = (a, b, col, w = 3) => { if (!a || !b) return; const A = X(a), B = X(b); g.strokeStyle = col; g.lineWidth = w * dpr; g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.stroke(); };
  g.lineCap = 'round';
  for (const sd of near) {
    const P = (k) => p[`${k}${sd}`];
    const col = '#E8F04A';
    line(P('shoulder'), P('elbow'), col); line(P('elbow'), P('wrist'), col); line(P('shoulder'), P('hip'), col); line(P('hip'), P('knee'), col); line(P('knee'), P('ankle'), col); line(P('heel'), P('toe'), col, 2);
    for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) { const q = P(k); if (!q) continue; const [x, y] = X(q); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 3.5 * dpr, 0, Math.PI * 2); g.fill(); }
  }
  if (view === 'front') { line(p.shoulderL, p.shoulderR, '#E8F04A', 2); line(p.hipL, p.hipR, '#E8F04A', 2); line(p.wristL, p.wristR, '#7DBA70', 2); }
  // the midfoot line
  const sd = near[0];
  const footX = view === 'side' ? (p[`heel${sd}`] && p[`toe${sd}`] ? (p[`heel${sd}`][0] + p[`toe${sd}`][0]) / 2 : null) : (p.ankleL && p.ankleR ? (p.ankleL[0] + p.ankleR[0]) / 2 : null);
  if (footX != null) {
    const [x] = X([footX, 0]);
    g.setLineDash([4 * dpr, 5 * dpr]); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.5 * dpr;
    g.beginPath(); g.moveTo(x, oy); g.lineTo(x, oy + video.videoHeight * s); g.stroke(); g.setLineDash([]);
    g.font = `${11 * dpr}px "IBM Plex Sans", sans-serif`; g.fillStyle = '#fff'; g.fillText(view === 'side' ? 'midfoot' : 'centre of the feet', x + 4 * dpr, oy + video.videoHeight * s - 8 * dpr);
  }
  // numbered badges
  for (const x of readouts) {
    const k = ANCHOR[x.key];
    const q = view === 'side' ? p[`${k}${sd}`] : (p[`${k}L`] && p[`${k}R`] ? [(p[`${k}L`][0] + p[`${k}R`][0]) / 2, (p[`${k}L`][1] + p[`${k}R`][1]) / 2] : null);
    if (!q) continue;
    const [bx, by] = X(q);
    const off = (x.n % 2 ? 1 : -1) * 16 * dpr;
    g.fillStyle = '#1F3A8A'; g.strokeStyle = '#fff'; g.lineWidth = 1.5 * dpr;
    g.beginPath(); g.arc(bx + off, by - 10 * dpr, 9 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.font = `bold ${11 * dpr}px "IBM Plex Sans", sans-serif`; g.textAlign = 'center'; g.fillText(String(x.n), bx + off, by - 6 * dpr); g.textAlign = 'start';
  }
}

// ---------- Saved analyses ----------
export function liftList(rows, { onOpen, showName = false, athlete = false }) {
  if (!rows.length) return h('div', { class: 'empty' }, athlete ? 'No lift checks yet.' : 'No lift analyses yet.');
  return h('div', { class: 'list' }, rows.map((a) => h('div', { class: 'list-item', style: 'gap:10px;align-items:center' },
    h('span', { class: 'lf-mini', style: `border-color:${a.average >= 85 ? TONE.good : a.average >= 65 ? TONE.ok : TONE.bad}` }, a.average ?? '–'),
    h('button', { type: 'button', class: 'linkish grow', style: 'text-align:left', onClick: () => onOpen(a.id) },
      h('div', { class: 'strong' }, `${showName ? `${a.client_name} · ` : ''}${a.title || a.lift_name}`),
      h('div', { class: 'small muted' }, [a.lift_name, `${a.reps} ${a.reps === 1 ? 'rep' : 'reps'}`, a.scores.length ? `scores ${a.scores.join(', ')}` : null, a.fix ? `${a.fix} to fix` : null, a.mean_v ? `${a.mean_v} m/s` : null, ago(a.created_at), a.by_kind !== 'staff' && a.by_name ? `by ${a.by_name}` : null].filter(Boolean).join(' · '))),
    a.reviewed_at ? (athlete && !a.seen_at ? h('span', { class: 'dp-badge dp-badge--good' }, 'New note') : h('span', { class: 'small muted' }, 'Coach\'s note')) : null)));
}
export async function liftAnalysisView({ api, prefix, id, staff = false, onBack, onRemoved }) {
  const box = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  const draw = async () => {
    const a = await api('GET', `${prefix}/lift-analyses/${id}`);
    if (!staff && a.reviewed_at && !a.seen_at) api('POST', `${prefix}/lift-analyses/${id}/seen`).catch(() => {});
    const note = h('textarea', { class: 'dp-input', rows: 3, maxlength: 1500, placeholder: 'What to work on, in your words' });
    fill(box,
      h('div', { class: 'row wrap', style: 'gap:10px;align-items:center' }, h('div', { class: 'grow' }, h('div', { class: 'sp-kicker' }, `${a.lift_name}${staff ? ` · ${a.client_name}` : ''}`), h('h2', { class: 'sp-title' }, a.title || `${a.lift_name}, ${a.reps} ${a.reps === 1 ? 'rep' : 'reps'}`),
        h('div', { class: 'small muted' }, [ago(a.created_at), a.by_name ? `by ${a.by_name}` : null, a.note].filter(Boolean).join(' · '))), onBack ? btn('Back', onBack, 'secondary') : null),
      a.review_note ? h('div', { class: 'dp-panel' }, h('div', { class: 'small strong' }, `From ${a.reviewed_by_name ?? 'your coach'}`), h('p', { style: 'margin:4px 0 0' }, a.review_note)) : null,
      reportView(a.report, { graph: a.measured.graph }),
      staff ? h('div', { class: 'dp-panel stack-tight' }, h('h3', { class: 'dp-panel-title' }, a.reviewed_at ? 'Send another note' : 'Send a note to the athlete'), note,
        h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Send', (e) => busy(e.currentTarget, async () => { await api('POST', `${prefix}/lift-analyses/${id}/review`, { note: note.value }); toast('Sent.'); draw(); }), 'primary'),
          btn('Remove this analysis', (e) => { if (confirm('Remove this analysis?')) busy(e.currentTarget, async () => { await api('DELETE', `${prefix}/lift-analyses/${id}`); toast('Removed.'); onRemoved?.(); }); }, 'ghost'))) : null);
  };
  draw().catch((e) => fill(box, h('div', { class: 'empty' }, e.message), onBack ? btn('Back', onBack, 'secondary') : null));
  return box;
}

// ---------- The lift library (owners change the bands; coaches read) ----------
export async function liftLibraryView(main, { api, header, role }) {
  const lib = await api('GET', '/v1/lifts');
  const owner = role === 'owner';
  const inputs = [];
  const band = (lift, ch, which) => {
    const b = ch[which];
    if (!owner || ch.kind === 'info') return b ? `${b[0] ?? '…'} to ${b[1] ?? '…'}` : '—';
    const mk = (i) => { const el = input({ type: 'number', step: 'any', value: b?.[i] ?? '', placeholder: 'open', style: 'width:72px', 'aria-label': `${lift.name}, ${ch.label}, ${which} ${i ? 'high' : 'low'}` }); inputs.push({ lift: lift.key, key: ch.key, which, i, el }); return el; };
    return h('span', { class: 'row', style: 'gap:4px' }, mk(0), mk(1));
  };
  const card = (l) => h('details', { class: 'dp-panel lf-lib' }, h('summary', null, h('span', { class: 'strong' }, l.name), h('span', { class: 'small muted' }, ` · ${l.phases.filter((p) => !p.hidden).map((p) => p.label).join(' → ')} · ${l.checks.length} checks`), l.exercise_id ? h('span', { class: 'dp-badge dp-badge--muted', style: 'margin-left:6px' }, 'In your exercise library') : null),
    h('div', { class: 'stack-tight' },
      h('p', { style: 'margin:0' }, l.about),
      h('p', { class: 'small', style: 'margin:0' }, h('strong', null, 'How to film it: '), l.film),
      h('p', { class: 'small', style: 'margin:0' }, h('strong', null, 'Setup: '), l.setup),
      h('div', { class: 'lf-two' },
        h('div', null, h('div', { class: 'small strong' }, 'Look for'), h('ul', { class: 'small' }, l.look.map((x) => h('li', null, x)))),
        h('div', null, h('div', { class: 'small strong' }, 'Common faults'), h('ul', { class: 'small' }, l.faults.map((x) => h('li', null, x)))),
        h('div', null, h('div', { class: 'small strong' }, 'Cues'), h('ul', { class: 'small' }, l.cues.map((x) => h('li', null, x))))),
      h('div', { class: 'small strong' }, 'Phases'), h('ol', { class: 'small' }, l.phases.filter((p) => !p.hidden).map((p) => h('li', null, h('strong', null, p.label), ` · ${p.about}`))),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, ['Check', 'View', 'Target', 'Borderline', 'Basis'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', null, l.checks.map((ch) => h('tr', null,
          h('td', null, h('div', { class: 'strong' }, ch.label, (ch.weight ?? 1) > 1 ? ' ⚑' : ''), h('div', { class: 'small muted' }, `${ch.measure_label} (${unitOf(lib, ch) || '—'})${ch.at ? ` at ${ch.at.replace(/_/g, ' ')}` : ch.over ? ` over ${ch.over.replace(/_/g, ' ')} (${ch.agg})` : ''}${ch.kind !== 'check' ? ` · ${ch.kind === 'info' ? 'measured only' : ch.kind}` : ''}`), ch.cue ? h('div', { class: 'small' }, `Cue: ${ch.cue.text}`) : null),
          h('td', { class: 'small' }, ch.view), h('td', null, band(l, ch, 'target')), h('td', null, ch.borderline ? band(l, ch, 'borderline') : '—'),
          h('td', { class: 'small' }, h('span', { class: `dp-badge dp-badge--${ch.basis === 'published' ? 'good' : 'neutral'}` }, ch.basis), ' ', lib.sources[ch.source]?.url ? h('a', { href: lib.sources[ch.source].url, target: '_blank', rel: 'noopener', title: lib.sources[ch.source].cite }, ch.source) : h('span', { title: lib.sources[ch.source]?.cite ?? '' }, ch.source), ch.customized ? h('div', { class: 'small muted' }, 'your numbers') : null))))))));
  const save = (e) => busy(e.currentTarget, async () => {
    const refs = {};
    for (const x of inputs) { refs[x.lift] ??= {}; refs[x.lift][x.key] ??= {}; refs[x.lift][x.key][x.which] ??= [null, null]; refs[x.lift][x.key][x.which][x.i] = x.el.value === '' ? null : Number(x.el.value); }
    await api('PATCH', '/v1/lifts/references', { references: refs }); toast('Saved. Every saved analysis is graded against these now.');
  });
  fill(main, header('Lift library', 'Every Olympic lift and gym movement the video analysis knows: how to film it, the phases, what to look for, and each check with its source.',
    h('div', { class: 'row wrap', style: 'gap:8px' }, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sprint/lifts' }, 'Analyse a lift'), h('a', { class: 'dp-btn dp-btn--ghost', href: '#/sprint' }, 'Mobile Coach'))),
    h('div', { class: 'test-banner' }, h('strong', null, 'How accurate it is. '), lib.accuracy, ' Checks within that error of a line are never called a fault. "Published" numbers come from a study; "coaching" numbers are the coaching standard or our starting estimate: change them to your own.'),
    owner ? h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Add these lifts to the exercise library', (e) => busy(e.currentTarget, async () => { const r = await api('POST', '/v1/lifts/add-to-library'); toast(r.count ? `Added ${r.count} to the exercise library.` : 'They\'re all in the exercise library already.'); liftLibraryView(main, { api, header, role }); }), 'secondary')) : null,
    lib.groups.map((g) => h('div', { class: 'stack-tight' }, h('h2', { class: 'eg-h' }, g), lib.lifts.filter((l) => l.group === g).map(card))),
    owner ? h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Save my numbers', save, 'primary'), btn('Back to the starting values', (e) => { if (confirm('Put every lift back to the starting values?')) busy(e.currentTarget, async () => { await api('PATCH', '/v1/lifts/references', { reset: true }); toast('Back to the starting values.'); liftLibraryView(main, { api, header, role }); }); }, 'ghost'))
      : h('p', { class: 'small muted' }, 'The owner changes these numbers.'),
    h('details', { class: 'dp-panel' }, h('summary', { class: 'strong' }, 'Sources'), h('ul', { class: 'small' }, Object.entries(lib.sources).map(([k, s]) => h('li', null, h('strong', null, `${k}: `), s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.cite) : s.cite)))));
}

// ---------- The coach's Lift analysis page (#/sprint/lifts and #/sprint/lifts/<id>) ----------
export async function viewLiftsCoach(main, { api, header, role, id = null }) {
  if (id) { fill(main, header('Lift analysis', null, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sprint/lifts' }, 'All lift analyses')), await liftAnalysisView({ api, prefix: '/v1', id, staff: true, onRemoved: () => { location.hash = '#/sprint/lifts'; } })); return; }
  const [d, athletes] = await Promise.all([api('GET', '/v1/lift-analyses?limit=60'), api('GET', '/v1/athletes')]);
  const who = h('input', { class: 'dp-input', list: 'lf-athletes', placeholder: 'Start typing a name', autocomplete: 'off' });
  const dl = h('datalist', { id: 'lf-athletes' }, athletes.data.map((a) => h('option', { value: `${a.name}${a.athlete_id ? ` (${a.athlete_id})` : ''}` })));
  const pick = () => { const a = athletes.data.find((x) => `${x.name}${x.athlete_id ? ` (${x.athlete_id})` : ''}` === who.value.trim()); if (!a) throw new Error('Pick the athlete from the list first.'); return a.client_id; };
  fill(main, header('Lift analysis', 'Film a set, and the app reads every rep: the skeleton, the phases, bar speed, each check against the norm, a score per rep and three things for next session.',
    h('div', { class: 'row wrap', style: 'gap:8px' }, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sprint/lift-library' }, 'Lift library'), h('a', { class: 'dp-btn dp-btn--ghost', href: '#/sprint' }, 'Mobile Coach'))),
    h('details', { class: 'dp-panel', open: true }, h('summary', { class: 'strong' }, 'Analyse a lift'), liftAnalyser({ api, prefix: '/v1', pickAthlete: pick, athleteField: field('Athlete (to save it to)', h('div', null, who, dl)), onSaved: (a) => { location.hash = `#/sprint/lifts/${a.id}`; } })),
    h('div', { class: 'dp-panel stack-tight' }, h('h3', { class: 'dp-panel-title' }, 'Saved analyses'), liftList(d.data, { showName: true, onOpen: (aid) => { location.hash = `#/sprint/lifts/${aid}`; } })));
}
// The client page's Sprint tab: this athlete's lift analyses and a way to add one.
export function clientLiftsPanel(clientId, { api }) {
  const box = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  const draw = async () => {
    const d = await api('GET', `/v1/clients/${clientId}/lift-analyses`);
    fill(box, h('details', { class: 'dp-panel' }, h('summary', { class: 'strong' }, 'Analyse a lift'), liftAnalyser({ api, prefix: '/v1', pickAthlete: () => clientId, onSaved: (a) => { location.hash = `#/sprint/lifts/${a.id}`; } })),
      liftList(d.data, { onOpen: (aid) => { location.hash = `#/sprint/lifts/${aid}`; } }));
  };
  draw().catch((e) => fill(box, h('div', { class: 'empty' }, e.message)));
  return box;
}
// The athlete app's Sprint tab: check a lift on the phone, save it, read the coach's notes.
export function athleteLifts(where, { api }) {
  const state = { open: null };
  const draw = async () => {
    if (state.open) { fill(where, await liftAnalysisView({ api, prefix: '/app/api', id: state.open, onBack: () => { state.open = null; draw(); } })); return; }
    let d;
    try { d = await api('GET', '/app/api/lift-analyses'); } catch (e) { fill(where, h('div', { class: 'empty' }, e.message)); return; }
    fill(where, h('div', { class: 'stack' },
      h('div', { class: 'sp-card stack' }, h('h2', { class: 'eg-h' }, 'Check a lift'), h('p', { class: 'small muted', style: 'margin:0' }, 'Film your set side-on with the whole body in frame. Your phone reads every rep, here on the phone: the video isn\'t sent anywhere.'),
        liftAnalyser({ api, prefix: '/app/api', libraryHref: null, onSaved: (a) => { state.open = a.id; draw(); } })),
      h('div', { class: 'sp-card stack' }, h('h2', { class: 'eg-h' }, 'Your lift checks'), liftList(d.data, { athlete: true, onOpen: (id) => { state.open = id; draw(); } }))));
  };
  draw();
}
