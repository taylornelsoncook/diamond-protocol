// Mobile Coach (owner's asks, December 13): one flow for coaches, athletes and families instead of the Lift analysis,
// Lift library and References tabs. "Pull down the exercise from a drop-down menu (every exercise in the library,
// including the sprint analysis), when they click that exercise it gives them all the cues, then they upload the video,
// label it, select the key markers at each joint (ankles, knees, hips, shoulders, elbows, wrists, head) and it tracks
// those through the whole movement the same way as the sprint evaluator", then "screenshot key moments of each exercise
// and have those pop up after it gets analysed (the bottom of a back squat: how low, hip shift and the other markers)".
//
// 1. The exercise: a drop-down with a search box over the sprint tests, the exercise library and the lift library.
// 2. Its cues: the coach's words and demo from the exercise library, and from the lift library how to film it, the set-up,
//    what to look for, faults, cues and the key moments with the view each one needs.
// 3. Label it and choose the video. A sprint goes to the coach the usual way (the sprint evaluator in sprint-ui.js);
//    any other exercise is read on this device first.
// 4. The markers: on one clear frame the app places the 13 markers (Google's pose model, as the sprint evaluator does) and
//    the person drags any that are off, or taps them all by hand. Track through the video follows each marker with the
//    optical flow from Track my taps (sprint-auto.js trackMarkers).
// 5. The analysis (lift-analyze.js) and the key moments, drawn on the video's own frames (moment-pics.js), pop up.
// 6. Save: the numbers and the joints at each key moment go to the profile, and (owner's ask, December 13: "store it to the
//    same account as the lifts from inside the workout programs") the video goes with the athlete's form checks in the
//    private clips bucket, the same way a form check from a workout does, once that bucket is set up.
// Works the same inside the iPhone app (WKWebView): in-page dialogs only, video/quicktime accepted, no new tabs.
import { h, fill, btn, busy, toast, field, input, select, videoEmbed } from './ui.js';
import { poseNow, canRunTracker, trackMarkers, timeOneFrame } from './sprint-auto.js';
import { MARKERS, MARKER_KEYS, MARKER_LABEL, BONES, seedFrom, missing, trackingNote, deviceVerdict, NOTICE } from './marker-track.js';
import { measureLift, report, keyMomentsOf, toSave, RATINGS } from './lift-analyze.js';
import { measureSkill } from './skill-analyze.js';
import { skillPanel } from './skill-ui.js';
import { momentCanvas, toneOf } from './moment-pics.js';
import { reportView } from './lift-ui.js';
import { uploadForm } from './sprint-ui.js';
import { sendClip } from './formchecks-ui.js';

const VIDEO_TYPES = 'video/*,video/mp4,video/quicktime,.mov,.mp4,.m4v';
const native = () => document.documentElement.classList.contains('dp-native') || /DiamondProtocolApp\//.test(navigator.userAgent);

// ---------- The line at the top (owner: "iPhone 13 and under") ----------
// Everyone sees the small line; a phone that can't run the tracker at all (no WebAssembly SIMD: iOS before 16.4) gets a
// banner it can't miss, and a slow one gets one the first time it's timed.
let verdict = null;
export function deviceNotice() {
  const el = h('div', { class: 'mc-notice', role: 'note' });
  const { wasm, simd, ua } = canRunTracker();
  verdict ??= deviceVerdict({ ua, simd, wasm });
  const show = (v) => { el.className = v.level === 'ok' ? 'mc-notice' : 'mc-notice mc-notice--bad'; fill(el, h('span', { 'aria-hidden': 'true' }, v.level === 'ok' ? 'ⓘ ' : '⚠ '), v.text); };
  show(verdict);
  el.update = show;
  return el;
}
// Before the first analysis: how fast this device reads a frame (once per page).
let timed = null;
async function checkSpeed(notice) {
  if (verdict?.level === 'unsupported') throw new Error(verdict.text);
  timed ??= timeOneFrame().catch(() => null);
  const ms = await timed;
  const { wasm, simd, ua } = canRunTracker();
  const v = deviceVerdict({ ua, simd, wasm, frameMs: ms });
  if (v.level !== 'ok') { verdict = v; notice?.update?.(v); }
  return v;
}

// ---------- The exercise drop-down ----------
// lib: GET …/lifts. Values: sprint:<kind>, ex:<exercise id>, lift:<lift key> (lift library entries not in the exercise library).
function options(lib) {
  const groups = [['Sprint analysis', lib.sprints.map((s) => [`sprint:${s.key}`, `${s.label} (sprint)`])]];
  const skills = lib.lifts.filter((l) => l.family === 'skill');
  if (skills.length) groups.push(['Sport skills', skills.map((l) => [`lift:${l.key}`, l.name])]);
  const byCat = new Map();
  for (const e of lib.exercises) { const c = e.category || 'Other exercises'; if (!byCat.has(c)) byCat.set(c, []); byCat.get(c).push([`ex:${e.id}`, e.name]); }
  for (const [c, list] of [...byCat].sort((a, b) => a[0].localeCompare(b[0]))) groups.push([c, list]);
  const inLib = new Set(lib.lifts.map((l) => l.exercise_id).filter(Boolean));
  const extra = lib.lifts.filter((l) => l.family !== 'skill' && !l.exercise_id && !inLib.has(l.key)).map((l) => [`lift:${l.key}`, l.name]);
  if (extra.length) groups.push(['Lift library', extra]);
  return groups;
}
function picker(lib, onPick) {
  const all = options(lib);
  const search = input({ type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises', autocomplete: 'off' });
  const sel = h('select', { class: 'select', 'aria-label': 'Exercise' });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const keep = all.map(([g, list]) => [g, list.filter(([, name]) => !q || name.toLowerCase().includes(q) || g.toLowerCase().includes(q))]).filter(([, list]) => list.length);
    const was = sel.value;
    fill(sel, h('option', { value: '' }, keep.length ? 'Choose the exercise' : 'Nothing matches'), keep.map(([g, list]) => h('optgroup', { label: g }, list.map(([v, name]) => h('option', { value: v }, name)))));
    if ([...sel.options].some((o) => o.value === was)) sel.value = was;
    else if (q && keep.length === 1 && keep[0][1].length === 1) { sel.value = keep[0][1][0][0]; onPick(sel.value); }
  };
  search.addEventListener('input', draw);
  sel.addEventListener('change', () => onPick(sel.value));
  draw();
  return { el: h('div', { class: 'mc-pick' }, search, sel), set: (v) => { search.value = ''; draw(); sel.value = v; } };
}
// What a choice means: { kind: 'sprint', sprint } or { kind: 'lift', spec, exercise, match }.
function resolve(lib, value) {
  if (!value) return null;
  const [type, id] = [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)];
  const specOf = (key) => lib.lifts.find((l) => l.key === key) ?? lib.general.find((l) => l.key === key) ?? null;
  if (type === 'sprint') return { kind: 'sprint', sprint: lib.sprints.find((s) => s.key === id) };
  if (type === 'lift') return { kind: 'lift', spec: specOf(id), exercise: null, match: 'same' };
  const e = lib.exercises.find((x) => x.id === id);
  if (!e) return null;
  return { kind: 'lift', spec: specOf(e.analysis?.lift) ?? specOf('move_other'), exercise: e, match: e.analysis?.match ?? 'general' };
}

// ---------- The cues ----------
const list = (title, xs) => (xs?.length ? h('div', null, h('div', { class: 'small strong' }, title), h('ul', { class: 'small mc-list' }, xs.map((x) => h('li', null, x)))) : null);
function cuesCard(choice, lib) {
  if (choice.kind === 'sprint') {
    const s = choice.sprint;
    return h('div', { class: 'mc-card stack-tight' }, h('h3', { class: 'mc-h' }, s.label), h('p', { class: 'small', style: 'margin:0' }, s.tip),
      h('p', { class: 'small', style: 'margin:0' }, h('strong', null, 'How to film it: '), 'side-on, the camera still at hip height, the whole body in frame for the full step; slow motion (240 fps) if the phone has it.'),
      h('div', { class: 'stack-tight' }, s.positions.map((p) => h('details', { class: 'mc-pos' }, h('summary', null, h('strong', null, p.label), p.hint ? h('span', { class: 'small muted' }, ` · ${p.hint}`) : null),
        h('div', { class: 'small' }, p.look ? h('p', { style: 'margin:4px 0' }, h('strong', null, 'Look for: '), p.look) : null, p.fault ? h('p', { style: 'margin:4px 0' }, h('strong', null, 'Common fault: '), p.fault) : null, p.cue ? h('p', { style: 'margin:4px 0' }, h('strong', null, 'Cue: '), p.cue) : null)))));
  }
  const { spec, exercise: e } = choice;
  const view = (v) => (v === 'side' ? 'side-on' : 'from the front or back');
  const demo = e?.video_url ? h('div', { class: 'mc-demo' }, videoEmbed(e.video_url, e.name, '', e.poster_url)) : e?.poster_url ? h('img', { class: 'mc-demo', src: e.poster_url, alt: `${e.name} demo` }) : null;
  return h('div', { class: 'mc-card stack-tight' },
    h('h3', { class: 'mc-h' }, e?.name ?? spec.name),
    e && choice.match !== 'same' && !spec.generic ? h('p', { class: 'small muted', style: 'margin:0' }, `Analysed as a ${spec.name.toLowerCase()}.`) : null,
    demo,
    e?.cue_words ? h('p', { class: 'mc-cue' }, h('strong', null, 'Coach\'s cue: '), e.cue_words) : null,
    e?.instructions ? h('p', { class: 'small', style: 'margin:0;white-space:pre-line' }, e.instructions) : null,
    spec.generic ? h('p', { class: 'small muted', style: 'margin:0' }, spec.about) : h('p', { class: 'small', style: 'margin:0' }, spec.about),
    h('p', { class: 'small', style: 'margin:0' }, h('strong', null, 'How to film it: '), spec.film, ` Best ${view(spec.best_view)}.`),
    spec.setup && !spec.generic ? h('p', { class: 'small', style: 'margin:0' }, h('strong', null, 'Set-up: '), spec.setup) : null,
    h('div', { class: 'mc-cols' }, list('Look for', spec.look), list('Common faults', spec.faults), list('Cues', spec.cues)),
    spec.moments?.length ? h('div', null, h('div', { class: 'small strong' }, 'Key moments the app pictures'),
      h('ul', { class: 'small mc-list' }, spec.moments.map((m) => h('li', null, h('strong', null, m.label), m.about ? `: ${m.about}` : '',
        h('span', { class: 'muted' }, ` Side-on: ${m.side.map((k) => lib.measures[k]?.label.toLowerCase() ?? k).join(', ') || 'nothing'}.${m.front.length ? ` From the front: ${m.front.map((k) => lib.measures[k]?.label.toLowerCase() ?? k).join(', ')}.` : ''}`))))) : null,
    spec.moments?.some((m) => m.front.includes('hip_shift')) ? h('p', { class: 'small muted', style: 'margin:0' }, 'Hip shift and knees caving in can only be seen from the front or back. Film a second set from there to get them.') : null);
}

// ---------- The markers ----------
// One clear frame: the app's markers to drag, or the person's taps; then Track through the video.
function markerStep({ url, onTrack, notice, implement = null }) {
  const video = h('video', { class: 'sp-video', src: url, playsinline: true, 'webkit-playsinline': true, muted: true, preload: 'auto' });
  video.muted = true;
  const canvas = h('canvas', { class: 'sp-overlay sp-overlay--tap mc-canvas', role: 'img', 'aria-label': 'The frame with your markers. Drag a marker to move it.' });
  const stage = h('div', { class: 'sp-stage mc-stage' }, video, canvas);
  const markers = {};
  let tapping = false, picked = null, drag = null;
  const promptEl = h('div', { class: 'mc-prompt', 'aria-live': 'polite' });
  const scrub = h('input', { type: 'range', min: '0', max: '1000', value: '0', step: '1', class: 'mc-scrub', 'aria-label': 'Move through the video' });
  const clock = h('span', { class: 'small muted num' });
  const chips = h('div', { class: 'mc-chips' });
  const status = h('div', { class: 'small', 'aria-live': 'polite' });
  const fit = () => { const r = canvas.getBoundingClientRect(); const vw = video.videoWidth || 1, vh = video.videoHeight || 1; const s = Math.min(r.width / vw, r.height / vh); return { r, s, ox: (r.width - vw * s) / 2, oy: (r.height - vh * s) / 2 }; };
  const toVideo = (ev) => { const { r, s, ox, oy } = fit(); return [(ev.clientX - r.left - ox) / s, (ev.clientY - r.top - oy) / s]; };
  const next = () => picked ?? missing(markers)[0] ?? null;
  const say = () => {
    const n = MARKER_KEYS.length - missing(markers).length;
    fill(promptEl, picked ? `Tap where ${picked === 'implement' ? implement.label.toLowerCase() : `the ${MARKER_LABEL[picked].toLowerCase()}`} is.` : tapping && next() ? h('span', null, 'Tap the ', h('strong', null, MARKER_LABEL[next()].toLowerCase()), ` (${n + 1} of ${MARKER_KEYS.length}). The athlete's own left and right.`)
      : n ? `${n} of ${MARKER_KEYS.length} markers placed. Drag any that are off, or tap a name below to place it again.` : 'Pick a frame where the whole body is clear (the start position is usually best), then place the markers.');
    const chip = (k, label, extra = {}) => h('button', { type: 'button', class: 'mc-chip', 'aria-pressed': picked === k ? 'true' : 'false', 'data-on': markers[k] ? '1' : '0', ...extra, onClick: () => { picked = picked === k ? null : k; say(); draw(); } }, markers[k] ? '✓ ' : '', label);
    fill(chips, MARKERS.map(([k, label]) => chip(k, label)),
      implement ? chip('implement', `${implement.label} (optional)`, { 'data-kind': 'implement', title: 'Tap it on this frame and the app follows it through the video, apart from the body.' }) : null);
  };
  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const { r, s, ox, oy } = fit();
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    const X = (q) => [ox + q[0] * s, oy + q[1] * s];
    g.lineCap = 'round';
    for (const [a, b] of BONES) { if (!markers[a] || !markers[b]) continue; const A = X(markers[a]), B = X(markers[b]); g.strokeStyle = 'rgba(232,240,74,.85)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.stroke(); }
    for (const [k, q] of Object.entries(markers)) {
      if (!q) continue;
      const [x, y] = X(q);
      const on = k === picked || k === drag;
      g.fillStyle = k === 'implement' ? '#F26B3A' : k.endsWith('L') ? '#7DBA70' : k.endsWith('R') ? '#F0B458' : '#E4E7E5';
      g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, on ? 9 : 6.5, 0, Math.PI * 2); g.fill(); g.stroke();
      if (on) { g.font = '600 12px "IBM Plex Sans", sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3; const name = k === 'implement' ? implement.label : MARKER_LABEL[k]; g.strokeText(name, x + 11, y - 9); g.fillText(name, x + 11, y - 9); }
    }
  };
  const nearest = (pt) => {
    const { s } = fit();
    let best = null, bd = 28 / s;   // within 28 screen pixels
    for (const [k, q] of Object.entries(markers)) { if (!q) continue; const d = Math.hypot(q[0] - pt[0], q[1] - pt[1]); if (d < bd) { bd = d; best = k; } }
    return best;
  };
  canvas.addEventListener('pointerdown', (ev) => {
    if (!video.videoWidth) return;
    const pt = toVideo(ev);
    const target = picked ?? (tapping ? next() : null);
    if (target) { markers[target] = pt; picked = null; if (tapping && !next()) tapping = false; say(); draw(); return; }
    const k = nearest(pt);
    if (k) { drag = k; canvas.setPointerCapture?.(ev.pointerId); draw(); ev.preventDefault(); }
  });
  canvas.addEventListener('pointermove', (ev) => { if (!drag) return; markers[drag] = toVideo(ev); draw(); ev.preventDefault(); });
  const end = () => { if (drag) { drag = null; say(); draw(); } };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  const seek = (t) => { video.currentTime = Math.max(0, Math.min(video.duration || 0, t)); };
  scrub.addEventListener('input', () => seek((Number(scrub.value) / 1000) * (video.duration || 0)));
  const tick = () => { clock.textContent = `${(video.currentTime || 0).toFixed(2)} s of ${(video.duration || 0).toFixed(2)} s`; if (video.duration) scrub.value = String(Math.round((video.currentTime / video.duration) * 1000)); draw(); };
  video.addEventListener('seeked', tick); video.addEventListener('loadeddata', () => { seek(Math.min(0.1, (video.duration || 0) / 2)); tick(); say(); });
  video.addEventListener('timeupdate', tick);
  new ResizeObserver(draw).observe(stage);
  const auto = (e) => busy(e.currentTarget, async () => {
    if (verdict?.level === 'unsupported') throw new Error(verdict.text);
    fill(status, 'Finding the joints on this frame…');
    if (!video.paused) video.pause();
    const found = seedFrom(await poseNow(video));
    const got = Object.keys(found).length;
    if (!got) { fill(status, 'No body found on this frame. Move to a frame where the whole body is clear, or tap the markers yourself.'); return; }
    for (const k of MARKER_KEYS) if (found[k]) markers[k] = found[k];
    tapping = false; picked = null;
    fill(status, `Placed ${got} of ${MARKER_KEYS.length}. Check each one and drag any that are off${got < MARKER_KEYS.length ? `; tap a name to place the ${MARKER_KEYS.length - got} it couldn't see` : ''}.`);
    say(); draw();
  });
  const track = (e) => busy(e.currentTarget, async () => {
    const need = ['hip', 'knee', 'ankle'].some((j) => markers[`${j}L`] && markers[`${j}R`]) || ['hip', 'knee', 'ankle'].every((j) => markers[`${j}L`] || markers[`${j}R`]);
    if (!need) throw new Error('Place at least the hip, knee and ankle first (one side is enough side-on).');
    await checkSpeed(notice);
    video.pause();
    const seeds = Object.fromEntries([...MARKER_KEYS, ...(implement ? ['implement'] : [])].filter((k) => markers[k]).map((k) => [k, [...markers[k]]]));
    await onTrack({ seeds, seedT: video.currentTime, size: { w: video.videoWidth, h: video.videoHeight }, status });
  });
  say();
  return h('div', { class: 'stack-tight mc-markers' },
    h('div', { class: 'mc-steptitle' }, h('span', { class: 'mc-num' }, '4'), 'Place the joint markers'),
    promptEl, stage,
    h('div', { class: 'row', style: 'gap:6px;align-items:center' },
      btn('◀', () => seek(video.currentTime - 1 / 30), 'ghost', { 'aria-label': 'Back one frame' }), scrub,
      btn('▶', () => seek(video.currentTime + 1 / 30), 'ghost', { 'aria-label': 'Forward one frame' }), clock),
    h('div', { class: 'row wrap', style: 'gap:8px' },
      btn('Place the markers for me', auto, 'secondary'),
      btn('Tap them myself', () => { for (const k of [...MARKER_KEYS, 'implement']) delete markers[k]; tapping = true; picked = null; say(); draw(); }, 'ghost'),
      btn('Track through the video', track, 'primary')),
    chips, status,
    h('p', { class: 'small muted', style: 'margin:0' }, 'Side-on, the far arm and leg hide behind the body: place them where they are, or leave them and the body tracker fills them in.'),
    implement ? h('p', { class: 'small muted', style: 'margin:0' }, `The equipment: tap ${implement.label.toLowerCase()} on this frame (the orange chip) and the app follows it on its own, kept apart from the hands, so its speed is measured and it is never taken for an arm. It moves fast: at normal speed it blurs and is often lost, so its speed is an estimate, best from slow motion. Leave it out and the body is still measured.`) : null);
}

// ---------- The key moments ----------
// Draw every moment on the video's own frame (seeking a hidden copy of the video), then pop them up.
async function momentPictures({ url, factor, moments, view, side, size, onProgress }) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  await new Promise((res, rej) => { v.addEventListener('loadeddata', res, { once: true }); v.addEventListener('error', () => rej(new Error('The video couldn\'t be read again for the pictures.')), { once: true }); });
  const out = [];
  for (const [i, km] of moments.entries()) {
    onProgress?.(`Picturing the key moments… ${i + 1} of ${moments.length}`);
    v.currentTime = Math.min(v.duration - 0.001, km.t * factor);
    await new Promise((res) => v.addEventListener('seeked', res, { once: true }));
    const c = momentCanvas({ source: v, w: size.w, h: size.h, km, view, side });
    out.push({ km, src: c.toDataURL('image/jpeg', 0.85) });
  }
  v.removeAttribute('src'); v.load();
  return out;
}
// The pictures as a strip under the report; a tap opens the pop-up at that picture.
export function momentsStrip(pics, { title = 'Key moments' } = {}) {
  if (!pics.length) return null;
  return h('div', { class: 'stack-tight' }, h('h3', { class: 'lf-h lf-h--green' }, title),
    h('div', { class: 'mc-thumbs' }, pics.map((p, i) => h('button', { type: 'button', class: 'mc-thumb', onClick: () => momentsDialog(pics, i) }, h('img', { src: p.src, alt: `Rep ${p.km.rep}, ${p.km.label}` }), h('span', { class: 'small' }, `Rep ${p.km.rep} · ${p.km.label}`)))));
}
export function momentsDialog(pics, start = 0) {
  let i = start;
  const d = h('dialog', { class: 'mc-dlg', 'aria-label': 'Key moments' });
  const draw = () => {
    const p = pics[i], km = p.km;
    fill(d, h('div', { class: 'row', style: 'align-items:center;gap:8px' }, h('h2', { class: 'mc-h grow', style: 'margin:0' }, `Rep ${km.rep} · ${km.label}`), h('span', { class: 'small muted' }, `${i + 1} of ${pics.length}`), btn('Close', () => d.close(), 'ghost')),
      h('img', { class: 'mc-big', src: p.src, alt: `Rep ${km.rep}, ${km.label}, with the joints and measurements drawn on it` }),
      km.about ? h('p', { class: 'small muted', style: 'margin:0' }, km.about) : null,
      h('ul', { class: 'mc-vals' }, km.values.map((x) => h('li', null, h('span', { class: 'lf-dot', style: `background:${toneOf(x.rating)}` }), h('span', { class: 'grow' }, x.text ?? x.label), x.norm ? h('span', { class: 'small muted' }, ` norm: ${x.norm}`) : null, RATINGS[x.rating] && x.rating !== 'info' ? h('span', { class: 'small strong' }, ` ${RATINGS[x.rating].label}`) : null))),
      km.needs_other_view?.length ? h('p', { class: 'small muted', style: 'margin:0' }, `Filmed from the ${km.other_view === 'front' ? 'side' : 'front'}: ${km.needs_other_view.join(', ').toLowerCase()} need a ${km.other_view === 'front' ? 'front or back' : 'side-on'} video.`) : null,
      h('div', { class: 'row wrap', style: 'gap:8px' },
        btn('◀ Previous', () => { i = (i - 1 + pics.length) % pics.length; draw(); }, 'secondary', { disabled: pics.length < 2 }),
        btn('Next ▶', () => { i = (i + 1) % pics.length; draw(); }, 'secondary', { disabled: pics.length < 2 }),
        native() ? h('span', { class: 'small muted' }, 'Press and hold the picture to save it.') : h('a', { class: 'dp-btn dp-btn--ghost', href: p.src, download: `rep-${km.rep}-${km.key}.jpg` }, 'Save the picture')));
  };
  draw();
  document.body.append(d);
  d.addEventListener('close', () => d.remove(), { once: true });
  d.showModal();
  return d;
}

// ---------- The analysis of one exercise ----------
function analyser({ choice, lib, file, label, heightM, factor, notice, onSave }) {
  const url = URL.createObjectURL(file);
  const box = h('div', { class: 'stack' });
  const result = h('div', { class: 'stack' });
  const spec = choice.spec;
  const onTrack = async ({ seeds, seedT, size, status }) => {
    fill(result);
    const read = await trackMarkers({ src: url, seedT, seeds, maxFrames: verdict?.level === 'slow' ? 450 : 900, onProgress: (t) => fill(status, t) });
    const raw = read.frames.map((x) => ({ t: x.t / factor, p: x.p }));
    raw.size = { w: read.w, h: read.h, factor };
    const skill = spec.pattern === 'skill';
    const measured = skill ? measureSkill(raw, spec, { heightM }) : measureLift(raw, spec, { heightM });
    if (!measured.ok) { fill(status, measured.note); return; }
    const note = trackingNote(read.rows);
    if (!measured.reps.length && skill) { fill(status, `${measured.note ?? `No ${spec.unit_word} was found.`} ${note.text}`); return; }
    if (!measured.reps.length) { fill(status, `No full rep was found. ${note.text} Film the whole set with the whole body in frame and the camera still, place the markers on a clear frame and track again.`); return; }
    measured.tracked = true;
    const rep = report(spec, measured, { sources: lib.sources });
    const moments = keyMomentsOf(spec, measured);
    let pics = [];
    try { pics = await momentPictures({ url, factor, moments, view: measured.view, side: measured.side, size, onProgress: (t) => fill(status, t) }); }
    catch (e) { toast(e.message, 'bad'); }
    const word = skill ? spec.unit_word : 'rep';
    fill(status, `${measured.reps.length} ${word}${measured.reps.length === 1 ? '' : 's'} found, filmed from the ${measured.view}. ${note.text}${note.none > 25 ? ' A lot of points weren\'t seen: the numbers are less sure. Check the pictures.' : ''}`);
    fill(result,
      spec.generic ? h('div', { class: 'test-banner' }, `Measured, not graded: there's no researched norm for ${(choice.exercise?.name ?? 'this exercise').toLowerCase()} in the lift library yet. The angles at each key moment are for you and your coach to compare over time.`) : null,
      measured.view === 'side' && spec.moments?.some((m) => m.front.includes('hip_shift')) ? h('p', { class: 'small muted', style: 'margin:0' }, 'Hip shift and knees caving in need a front or back video: this one is side-on.') : null,
      measured.height_assumed ? h('p', { class: 'small muted', style: 'margin:0' }, 'No height entered: distances (depth in cm, bar speed) assume 1.70 m, about ±12%.') : null,
      momentsStrip(pics),
      skill ? skillPanel({ spec, rep, measured, pics, athlete: label().athlete ?? null, title: label().title, url, frames: raw, factor }) : null,
      spec.generic ? null : reportView(rep, { lib }),
      saver({ measured, moments, size, rep }));
    if (pics.length) momentsDialog(pics, 0);
  };
  const saver = ({ measured, moments, size }) => {
    if (!onSave) return null;
    const progress = h('span', { class: 'small muted' }, lib.video_ready
      ? 'Saves the numbers, the key moments and the video to the athlete\'s profile, with their form checks.'
      : 'Saves the numbers and the key moments. The video isn\'t kept yet: video storage isn\'t set up.');
    const b = btn('Save to the profile', (e) => busy(e.currentTarget, async () => {
      await onSave({ lift: spec.key, exercise_id: choice.exercise?.id ?? null, guessed: null, measured: toSave(measured, { moments, size }), title: label().title || null, note: label().note || null },
        file, (p) => { progress.textContent = `Sending the video… ${Math.round(p * 100)}%`; });
      b.disabled = true; b.textContent = 'Saved';
    }), 'primary');
    return h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, b, progress);
  };
  fill(box, markerStep({ url, onTrack, notice, implement: spec.implement ?? null }), result);
  box.release = () => URL.revokeObjectURL(url);
  return box;
}

// ---------- The whole flow ----------
// opts: { api, prefix ('/v1' or '/app/api'), who: 'staff' | 'athlete', athleteField, pickAthlete (staff: () => client id),
//   sprint: { ready, start(body), finish(id), autoSave(id, body), onSent(clip) }, onSaved(analysis) }.
export function mobileCoach(opts) {
  const { api, prefix } = opts;
  const notice = deviceNotice();
  const box = h('div', { class: 'stack mc' }, notice, h('p', { class: 'muted' }, 'Loading the exercises…'));
  let lib = null, current = null, work = null;
  const cues = h('div');
  const rest = h('div', { class: 'stack' });
  const title = input({ maxlength: '80', placeholder: 'e.g. Back squat, 3 × 5 at 135 lb' });
  const note = input({ maxlength: '500', placeholder: opts.who === 'athlete' ? 'Anything your coach should know' : 'Optional' });
  const feet = input({ type: 'number', min: '3', max: '7', step: '1', placeholder: 'ft', inputmode: 'numeric', style: 'width:70px', 'aria-label': 'Height, feet' });
  const inches = input({ type: 'number', min: '0', max: '11.5', step: '0.5', placeholder: 'in', inputmode: 'decimal', style: 'width:70px', 'aria-label': 'Height, inches' });
  const slow = select([['1', 'Normal speed'], ['4', 'Slow motion, 120 fps (4×)'], ['8', 'Slow motion, 240 fps (8×)']], { value: '1', 'aria-label': 'Speed the video plays at' });
  const file = h('input', { type: 'file', accept: VIDEO_TYPES, class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
  const choose = btn('Choose the video', () => file.click(), 'primary');
  const heightM = () => { const f = Number(feet.value), i = Number(inches.value || 0); return f ? Math.round((f * 12 + i) * 2.54) / 100 : null; };
  const stepTitle = (n, text) => h('div', { class: 'mc-steptitle' }, h('span', { class: 'mc-num' }, String(n)), text);
  file.addEventListener('change', () => {
    const f = file.files?.[0]; file.value = '';
    if (!f || !current || current.kind !== 'lift') return;
    if (f.size > 600 * 1024 * 1024) { toast('That video is very large: trim it to the set first.', 'bad'); return; }
    if (opts.pickAthlete) { try { opts.pickAthlete(); } catch (e) { toast(e.message, 'bad'); return; } }
    work?.release?.();
    work = analyser({ choice: current, lib, file: f, label: () => ({ title: title.value.trim(), note: note.value.trim(), athlete: opts.athleteName?.() ?? null }), heightM: heightM(), factor: Number(slow.value) || 1, notice,
      onSave: async (body, video, onProgress) => {
        const path = opts.pickAthlete ? `${prefix}/clients/${opts.pickAthlete()}/lift-analyses` : `${prefix}/lift-analyses`;
        let saved = await api('POST', path, body);
        // The video goes with the athlete's form checks (the private clips bucket), the same two steps as a form check.
        if (lib.video_ready && video) {
          try {
            saved = await sendClip({ file: video, onProgress, start: (b) => api('POST', `${prefix}/lift-analyses/${saved.id}/video`, b).then((s) => ({ ...s, id: saved.id })),
              finish: (id) => api('POST', `${prefix}/lift-analyses/${id}/video/done`) });
          } catch (e) { toast(`Saved the numbers, but the video didn't go: ${e.message}`, 'bad'); opts.onSaved?.(saved); return; }
        }
        toast(saved.video ? 'Saved to the profile with the video.' : 'Saved to the profile.'); opts.onSaved?.(saved);
      } });
    fill(rest, labelStep(), work);
    work.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  });
  const labelStep = () => h('div', { class: 'stack-tight' }, stepTitle(3, 'Label it and choose the video'),
    h('div', { class: 'grid-2' }, opts.athleteField ?? null, field('Label', title), field('Note', note), field('Athlete\'s height', h('div', { class: 'row', style: 'gap:6px' }, feet, inches), 'For depth in centimetres and bar speed.'), field('The video plays at', slow)),
    h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, choose, h('span', { class: 'small muted' }, 'Analysed here on this device first.')), file);
  const pick = (value) => {
    work?.release?.(); work = null;
    current = resolve(lib, value);
    if (!current) { fill(cues); fill(rest); return; }
    fill(cues, h('div', { class: 'stack-tight' }, stepTitle(2, 'The cues'), cuesCard(current, lib)));
    if (current.kind === 'sprint') {
      const s = opts.sprint;
      fill(rest, h('div', { class: 'stack-tight' }, stepTitle(3, 'Label it and send the video'),
        opts.athleteField ?? null,
        s?.ready ? uploadForm({ api, kinds: [{ key: current.sprint.key, label: current.sprint.label, tip: current.sprint.tip }], who: opts.who, start: s.start, finish: s.finish, autoSave: s.autoSave, onSent: s.onSent })
          : h('p', { class: 'small muted', style: 'margin:0' }, opts.who === 'athlete' ? 'Sending sprint clips isn\'t set up yet. Ask your coach.' : 'Sprint clips go to the private clips bucket. Set it up first: Settings → Backups & jobs → Form-check videos.'),
        h('p', { class: 'small muted', style: 'margin:0' }, 'The sprint clip goes to the coach. The app suggests the five positions on every step; open the rep to check them, see the angles and the breakdown.')));
    } else fill(rest, labelStep());
  };
  (async () => {
    try {
      lib = await api('GET', `${prefix}/lifts`);
      const p = picker(lib, pick);
      fill(box, notice, h('div', { class: 'stack-tight' }, stepTitle(1, 'Choose the exercise'), p.el), cues, rest);
      if (opts.start) { p.set(opts.start); pick(opts.start); }
    } catch (e) { fill(box, notice, h('div', { class: 'empty' }, e.message)); }
  })();
  return box;
}
