// Lift analysis screens (services/lifts.js, lift-analyze.js; owner's ask, December 9, from the Instagram post of a
// "personal trainer that evaluates every rep"): pick the lift (or let the app tell), pick a video, and the page reads
// the body in every frame with Google's MediaPipe pose model here on the device (as the Sprint tab already does), then
// plays the video back with the skeleton drawn over it, the midfoot line, numbered live readouts, the phase of the
// lift, the bar's height over time and its speed, and below it the report: a 0-100 score per rep, what each rep showed
// against the norm, what works, how it was measured and three things for next session. Saving sends only the numbers.
// Since December 13 the analysing itself is Mobile Coach's flow (mobile-coach.js); this file keeps the report, the list
// of saved checks, one saved check (with its key moments drawn again from the joints kept) and the lift library.
import { h, fill, btn, busy, toast, field, input, select, ago } from './ui.js';
import { RATINGS } from './lift-analyze.js';
import { momentCanvas, savedMoments } from './moment-pics.js';
import { momentsStrip } from './mobile-coach.js';

const SVG = 'http://www.w3.org/2000/svg';
const TONE = { good: '#3FA34D', ok: '#D9A43A', bad: '#C0392B', variant: '#7B5BD6', note: '#8A9590', none: '#5A625E' };
const toneOf = (rating) => TONE[RATINGS[rating]?.tone ?? 'none'];
const fmt = (x, unit) => (x == null ? '—' : unit === '°' ? `${Math.round(x)}°` : unit === '%' ? `${Math.round(x)}%` : unit === 'cm' ? `${Math.round(x * 10) / 10} cm` : unit === ':1' ? `${Math.round(x * 10) / 10}:1` : `${Math.round(x * 100) / 100} ${unit}`);
const unitOf = (lib, ch) => ch.unit ?? lib.measures[ch.measure]?.unit ?? lib.rep_measures[ch.measure]?.unit ?? '';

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

// ---------- Saved analyses ----------
export function liftList(rows, { onOpen, showName = false, athlete = false }) {
  if (!rows.length) return h('div', { class: 'empty' }, athlete ? 'No lift checks yet.' : 'No lift analyses yet.');
  return h('div', { class: 'list' }, rows.map((a) => h('div', { class: 'list-item', style: 'gap:10px;align-items:center' },
    h('span', { class: 'lf-mini', style: `border-color:${a.general || a.average == null ? TONE.none : a.average >= 85 ? TONE.good : a.average >= 65 ? TONE.ok : TONE.bad}` }, a.general ? '–' : a.average ?? '–'),
    h('button', { type: 'button', class: 'linkish grow', style: 'text-align:left', onClick: () => onOpen(a.id) },
      h('div', { class: 'strong' }, `${showName ? `${a.client_name} · ` : ''}${a.title || a.lift_name}`),
      h('div', { class: 'small muted' }, [a.analysed_as && a.analysed_as !== a.lift_name ? `${a.lift_name} (as a ${a.analysed_as.toLowerCase()})` : a.lift_name, a.general ? 'measured' : null, `${a.reps} ${a.reps === 1 ? 'rep' : 'reps'}`, !a.general && a.scores.length ? `scores ${a.scores.join(', ')}` : null, a.fix ? `${a.fix} to fix` : null, a.mean_v ? `${a.mean_v} m/s` : null, a.video ? '▶ video' : null, ago(a.created_at), a.by_kind !== 'staff' && a.by_name ? `by ${a.by_name}` : null].filter(Boolean).join(' · '))),
    a.reviewed_at ? (athlete && !a.seen_at ? h('span', { class: 'dp-badge dp-badge--good' }, 'New note') : h('span', { class: 'small muted' }, 'Coach\'s note')) : null)));
}
export async function liftAnalysisView({ api, prefix, id, staff = false, onBack, onRemoved }) {
  const box = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  // The video, kept with the athlete's form checks: played from a short-lived link, fetched only when asked.
  const videoBox = (a) => {
    if (!a.video) return null;
    const holder = h('div', { class: 'stack-tight' });
    const kept = h('span', { class: 'small muted' }, `Kept with ${staff ? 'the athlete\'s' : 'your'} form checks for ${a.video.days_left} more ${a.video.days_left === 1 ? 'day' : 'days'}.`);
    fill(holder, h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, btn('▶ Watch the video', (e) => busy(e.currentTarget, async () => {
      const p = await api('GET', `${prefix}/lift-analyses/${id}/video`);
      fill(holder, h('video', { src: p.url, controls: true, playsinline: true, preload: 'metadata', style: 'width:100%;max-height:70vh;background:#000;border-radius:8px' }), kept);
    }), 'secondary'), kept));
    return holder;
  };
  const draw = async () => {
    const a = await api('GET', `${prefix}/lift-analyses/${id}`);
    if (!staff && a.reviewed_at && !a.seen_at) api('POST', `${prefix}/lift-analyses/${id}/seen`).catch(() => {});
    const note = h('textarea', { class: 'dp-input', rows: 3, maxlength: 1500, placeholder: 'What to work on, in your words' });
    fill(box,
      h('div', { class: 'row wrap', style: 'gap:10px;align-items:center' }, h('div', { class: 'grow' }, h('div', { class: 'sp-kicker' }, `${a.lift_name}${staff ? ` · ${a.client_name}` : ''}`), h('h2', { class: 'sp-title' }, a.title || `${a.lift_name}, ${a.reps} ${a.reps === 1 ? 'rep' : 'reps'}`),
        h('div', { class: 'small muted' }, [ago(a.created_at), a.by_name ? `by ${a.by_name}` : null, a.note].filter(Boolean).join(' · '))), onBack ? btn('Back', onBack, 'secondary') : null),
      a.review_note ? h('div', { class: 'dp-panel' }, h('div', { class: 'small strong' }, `From ${a.reviewed_by_name ?? 'your coach'}`), h('p', { style: 'margin:4px 0 0' }, a.review_note)) : null,
      a.general ? h('div', { class: 'test-banner' }, `Measured, not graded: no researched norm for ${a.lift_name.toLowerCase()} in the lift library yet.`) : a.exercise && a.analysed_as !== a.lift_name ? h('p', { class: 'small muted', style: 'margin:0' }, `Analysed as a ${a.analysed_as.toLowerCase()}.`) : null,
      videoBox(a),
      momentsStrip(savedMoments(a.measured, a.moments).map((m) => ({ km: m.km, src: momentCanvas({ w: m.w, h: m.h, km: m.km, view: a.measured.view, maxW: 720 }).toDataURL('image/png') })), { title: a.video ? 'Key moments (the joints as tracked)' : 'Key moments (the joints as tracked; no video kept)' }),
      a.general ? null : reportView(a.report, { graph: a.measured.graph }),
      staff ? h('div', { class: 'dp-panel stack-tight' }, h('h3', { class: 'dp-panel-title' }, a.reviewed_at ? 'Send another note' : 'Send a note to the athlete'), note,
        h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Send', (e) => busy(e.currentTarget, async () => { await api('POST', `${prefix}/lift-analyses/${id}/review`, { note: note.value }); toast('Sent.'); draw(); }), 'primary'),
          btn('Remove this analysis', (e) => { if (confirm(a.video ? 'Remove this analysis and its video?' : 'Remove this analysis?')) busy(e.currentTarget, async () => { await api('DELETE', `${prefix}/lift-analyses/${id}`); toast('Removed.'); onRemoved?.(); }); }, 'ghost'))) : null);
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
    h('div', { class: 'row wrap', style: 'gap:8px' }, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sprint' }, 'Mobile Coach'))),
    h('div', { class: 'test-banner' }, h('strong', null, 'How accurate it is. '), lib.accuracy, ' Checks within that error of a line are never called a fault. "Published" numbers come from a study; "coaching" numbers are the coaching standard or our starting estimate: change them to your own.'),
    owner ? h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Add these lifts to the exercise library', (e) => busy(e.currentTarget, async () => { const r = await api('POST', '/v1/lifts/add-to-library'); toast(r.count ? `Added ${r.count} to the exercise library.` : 'They\'re all in the exercise library already.'); liftLibraryView(main, { api, header, role }); }), 'secondary')) : null,
    lib.groups.map((g) => h('div', { class: 'stack-tight' }, h('h2', { class: 'eg-h' }, g), lib.lifts.filter((l) => l.group === g).map(card))),
    owner ? h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Save my numbers', save, 'primary'), btn('Back to the starting values', (e) => { if (confirm('Put every lift back to the starting values?')) busy(e.currentTarget, async () => { await api('PATCH', '/v1/lifts/references', { reset: true }); toast('Back to the starting values.'); liftLibraryView(main, { api, header, role }); }); }, 'ghost'))
      : h('p', { class: 'small muted' }, 'The owner changes these numbers.'),
    h('details', { class: 'dp-panel' }, h('summary', { class: 'strong' }, 'Sources'), h('ul', { class: 'small' }, Object.entries(lib.sources).map(([k, s]) => h('li', null, h('strong', null, `${k}: `), s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.cite) : s.cite)))));
}
