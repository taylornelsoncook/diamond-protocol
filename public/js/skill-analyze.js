// Sport skills in Mobile Coach (owner's asks, December 14: the "7 prompts" screenshots for golf, basketball and tennis,
// "add in a baseball swing, baseball pitch, soccer shot, lacrosse shot", "research all the most common angles" and
// "make sure it can dictate the equipment each athlete is using from the body as well"). Pure functions, no browser:
// mobile-coach.js runs them on the tracked markers, the test suite on made-up swings (test/skill-analyze.test.js).
//
// A lift is a rep that goes up and comes back down (lift-analyze.js findReps). A swing, pitch, shot, serve or kick is
// one fast action, so here each one is found from the moment the hitting or throwing hand (the kicking foot for a
// soccer shot) is at its fastest: that frame is contact or release. Around it: the front foot landing (the stride foot
// stops moving forward), the top of the backswing (golf: the hands at their highest) or the set point (a jump shot's
// and a serve's deepest knee bend), the takeaway (golf: the hands start moving), and the finish. Both legs, the trunk
// and the throwing or hitting arm are measured at each of those moments, so the answer has the same shape as
// measureLift's and lift-analyze.js report() and keyMomentsOf() grade and picture it unchanged.
//
// The equipment (bat, club, racket, stick or ball) is never taken for a hand or a foot: it is its own point, tapped by
// the person on one frame and followed by optical flow with the joints (marker-track.js EXTRA). Where the flow loses it
// (a bat blurs at 30 fps; a ball leaves the frame) it stays lost for that frame and nothing is guessed. Its speed and a
// ball's launch angle are reported as estimates, never graded.
import { angleAt, viewOf, scaleOf, rate, RATINGS } from './lift-analyze.js';

const deg = (r) => (r * 180) / Math.PI;
const mid = (a, b) => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a ?? b ?? null);
const dist = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null);
const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const pct = (xs, p) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))] : null; };
const round = (x, d = 0) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

// A point series smoothed over n frames each side (a frame without the point stays empty).
function smoothPts(arr, n) {
  return arr.map((q, i) => {
    if (!q) return null;
    let sx = 0, sy = 0, c = 0;
    for (let j = Math.max(0, i - n); j <= Math.min(arr.length - 1, i + n); j++) if (arr[j]) { sx += arr[j][0]; sy += arr[j][1]; c++; }
    return [sx / c, sy / c];
  });
}
// Speed in metres a second (centred difference), and the horizontal part alone.
function speedOf(pts, t, scale, horizontal = false) {
  return pts.map((_, i) => {
    const a = pts[i - 1], b = pts[i + 1];
    if (!a || !b || !scale) return null;
    const dt = t[i + 1] - t[i - 1];
    if (!(dt > 0)) return null;
    return (horizontal ? Math.abs(b[0] - a[0]) : Math.hypot(b[0] - a[0], b[1] - a[1])) * scale / dt;
  });
}
const argmax = (xs, a, b) => { let k = null; for (let i = a; i <= b; i++) if (Number.isFinite(xs[i]) && (k === null || xs[i] > xs[k])) k = i; return k; };
const argmin = (xs, a, b) => { let k = null; for (let i = a; i <= b; i++) if (Number.isFinite(xs[i]) && (k === null || xs[i] < xs[k])) k = i; return k; };

// The fastest moments: local peaks of the speed over the threshold, at least gap seconds apart (the higher one wins).
export function findActions(t, speed, { gap = 1.2, minSpeed = 3, share = 0.45 } = {}) {
  const top = pct(speed, 0.99);
  if (top == null) return [];
  const thr = Math.max(minSpeed, share * top);
  const fps = t.length > 1 ? (t.length - 1) / Math.max(1e-6, t[t.length - 1] - t[0]) : 30;
  const w = Math.max(1, Math.round(fps * 0.08));
  const peaks = [];
  for (let i = 0; i < speed.length; i++) {
    const v = speed[i];
    if (!Number.isFinite(v) || v < thr) continue;
    let isMax = true;
    for (let j = Math.max(0, i - w); j <= Math.min(speed.length - 1, i + w); j++) if (j !== i && Number.isFinite(speed[j]) && (speed[j] > v || (speed[j] === v && j < i))) { isMax = false; break; }
    if (isMax) peaks.push(i);
  }
  const out = [];
  for (const i of peaks) {
    const last = out[out.length - 1];
    if (last != null && t[i] - t[last] < gap) { if (speed[i] > speed[last]) out[out.length - 1] = i; }
    else out.push(i);
  }
  return out.slice(0, 30);
}

// Everything measured from the frames, in measureLift's shape. frames: [{ t, p }] with p the joints (fromLandmarks'
// shape) and, when the person tapped it, p.implement = [x, y] for the equipment. spec: the skill (services/lifts.js).
export function measureSkill(frames, spec, { heightM = null } = {}) {
  const pts = frames.map((f) => f.p);
  const t = frames.map((f) => f.t);
  const seen = pts.filter(Boolean);
  const word = spec.unit_word ?? 'swing';
  if (seen.length < 15) return { ok: false, note: 'Nobody was found in enough frames. Film the whole body, well lit, the camera still.' };
  const cam = viewOf(pts);
  const view = cam.view;
  const assumed = !(heightM > 0.8 && heightM < 2.4);
  const hM = assumed ? 1.7 : heightM;
  const scale = scaleOf(pts, hM);
  const fps = t.length > 1 ? (t.length - 1) / Math.max(1e-6, t[t.length - 1] - t[0]) : 30;
  const n = Math.max(1, Math.round(fps * 0.03));
  const floorY = pct(seen.flatMap((f) => [f.heelL?.[1], f.heelR?.[1], f.toeL?.[1], f.toeR?.[1], f.ankleL?.[1], f.ankleR?.[1]]), 0.9);
  const P = (k) => smoothPts(pts.map((f) => (f?.[k] ? [f[k][0], f[k][1]] : null)), n);
  const J = {};
  for (const k of ['nose', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR']) J[k] = P(k);
  const imp = pts.map((f) => (f?.implement ? [f.implement[0], f.implement[1]] : null));
  const foot = spec.action === 'foot';
  const act = foot ? 'ankle' : 'wrist';
  const spL = speedOf(J[`${act}L`], t, scale), spR = speedOf(J[`${act}R`], t, scale);
  const side = (pct(spL, 0.97) ?? 0) >= (pct(spR, 0.97) ?? 0) ? 'L' : 'R';
  const other = side === 'L' ? 'R' : 'L';
  const speed = side === 'L' ? spL : spR;
  const contacts = findActions(t, speed, { gap: spec.gap ?? 1.2, minSpeed: spec.min_speed ?? 3 });
  if (!contacts.length) return { ok: true, view, camera: cam, reps: [], fps: round(fps, 1), frames: t.length, seen: seen.length, height_m: hM, height_assumed: assumed, scale_mpp: scale, series: { t, bar: t.map(() => null), m: [], p: pts },
    note: `No ${word} was found: the ${foot ? 'kicking foot' : 'hands'} never moved fast enough. Film the whole body and the whole ${word}, the camera still.` };
  // Per frame, both legs and the fastest arm.
  const knee = (s, i) => angleAt(J[`knee${s}`][i], J[`hip${s}`][i], J[`ankle${s}`][i]);
  const arm = foot ? ((pct(speedOf(J.wristL, t, scale), 0.9) ?? 0) >= (pct(speedOf(J.wristR, t, scale), 0.9) ?? 0) ? 'L' : 'R') : side;
  const base = t.map((_, i) => {
    const sh = mid(J.shoulderL[i], J.shoulderR[i]), hp = mid(J.hipL[i], J.hipR[i]);
    const w = J[`wrist${arm}`][i];
    return {
      kneeL: knee('L', i), kneeR: knee('R', i),
      trunk_tilt: sh && hp ? Math.abs(deg(Math.atan2(sh[0] - hp[0], hp[1] - sh[1]))) : null,
      throw_elbow: angleAt(J[`elbow${arm}`][i], J[`shoulder${arm}`][i], w),
      arm_up: angleAt(J[`shoulder${arm}`][i], J[`elbow${arm}`][i], J[`hip${arm}`][i]),
      stride_now: J.ankleL[i] && J.ankleR[i] && scale ? (Math.abs(J.ankleL[i][0] - J.ankleR[i][0]) * scale / hM) * 100 : null,
      hand_height: w && floorY != null && scale ? ((floorY - w[1]) * scale / hM) * 100 : null
    };
  });
  const m = t.map(() => null);
  const near = (arr, i) => { const xs = []; for (let j = Math.max(0, i - 1); j <= Math.min(arr.length - 1, i + 1); j++) if (Number.isFinite(arr[j])) xs.push(arr[j]); return xs.length ? median(xs) : null; };
  const reps = contacts.map((c, idx) => {
    const prev = contacts[idx - 1], next = contacts[idx + 1];
    let s0 = Math.max(0, c - Math.round((spec.pre ?? 1.5) * fps));
    if (prev != null) s0 = Math.max(s0, Math.ceil((prev + c) / 2));
    let e0 = Math.min(t.length - 1, c + Math.round((spec.post ?? 0.6) * fps));
    if (next != null) e0 = Math.min(e0, Math.floor((c + next) / 2));
    // Which leg leads: the plant foot for a kick; the foot that travels furthest before contact (the stride) for the
    // others; else the foot further along the way the hands move at contact (the front foot in golf and the serve).
    const travel = (s) => { const xs = []; for (let i = s0; i <= c; i++) if (J[`ankle${s}`][i]) xs.push(J[`ankle${s}`][i][0]); return xs.length ? (Math.max(...xs) - Math.min(...xs)) * (scale ?? 0) : 0; };
    const dirX = (() => { const a = J[`${act}${side}`][Math.max(0, c - 2)], b = J[`${act}${side}`][Math.min(t.length - 1, c + 2)]; return a && b ? Math.sign(b[0] - a[0]) || 1 : 1; })();
    let lead;
    if (foot) lead = other;
    else if (spec.stride && Math.max(travel('L'), travel('R')) > 0.12 * hM) lead = travel('L') >= travel('R') ? 'L' : 'R';
    else { const aL = J.ankleL[c], aR = J.ankleR[c]; lead = aL && aR ? ((aL[0] - aR[0]) * dirX >= 0 ? 'L' : 'R') : 'L'; }
    const back = lead === 'L' ? 'R' : 'L';
    for (let i = s0; i <= e0; i++) m[i] = { lead_knee: base[i][`knee${lead}`], back_knee: base[i][`knee${back}`], trunk_tilt: base[i].trunk_tilt, throw_elbow: base[i].throw_elbow, arm_up: base[i].arm_up, stride_now: base[i].stride_now, hand_height: base[i].hand_height };
    const mo = { start: s0, contact: c, far: c, finish: e0, end: e0 };
    // The front foot landing: after its fastest forward move, the first frame it has nearly stopped.
    if (spec.stride || foot) {
      const hs = speedOf(J[`ankle${lead}`], t, scale, true);
      const pk = argmax(hs, s0, c - 1);
      if (pk != null && hs[pk] >= 0.8) { for (let i = pk + 1; i <= c; i++) if (Number.isFinite(hs[i]) && hs[i] < 0.3 * hs[pk]) { mo.foot_strike = i; break; } }
    }
    if (spec.top === 'hands_high') {
      const hy = J[`wrist${side}`].map((q) => (q ? q[1] : null));
      mo.top = argmin(hy, s0, c);
      // The takeaway: back from the top, the last still frame (the hands under a tenth of their speed at contact).
      if (mo.top != null) {
        const still = (i) => Number.isFinite(speed[i]) && speed[i] < 0.1 * speed[c];
        let k = mo.top;
        const turn = Math.max(s0, k - Math.round(fps * 0.3));
        while (k > turn && still(k)) k--;   // past the pause at the top first
        while (k > s0 && !(still(k) && still(k - 1))) k--;
        mo.takeaway = k;
      }
    } else if (spec.top === 'deepest_knee') {
      const kn = t.map((_, i) => (i >= s0 && i <= c ? Math.min(base[i].kneeL ?? 999, base[i].kneeR ?? 999) : null)).map((x) => (x === 999 ? null : x));
      mo.top = argmin(kn, Math.max(s0, c - Math.round(fps * 1.2)), c);
    }
    const rep = { n: idx + 1, start: s0, far: c, end: e0, lead: lead === 'L' ? 'left' : 'right', values: {} };
    const v = rep.values;
    const fs = mo.foot_strike;
    v.stride_pct = fs != null ? near(base.map((b) => b.stride_now), fs) : null;
    v.fs_contact_s = fs != null ? t[c] - t[fs] : null;
    if (mo.top != null && mo.takeaway != null) {
      v.backswing_s = t[mo.top] > t[mo.takeaway] ? t[mo.top] - t[mo.takeaway] : null;
      v.downswing_s = t[c] > t[mo.top] ? t[c] - t[mo.top] : null;
      v.tempo_ratio = v.backswing_s && v.downswing_s ? v.backswing_s / v.downswing_s : null;
      const a = near(base.map((b) => b.trunk_tilt), mo.takeaway), b = near(base.map((b) => b.trunk_tilt), c);
      v.trunk_change = a != null && b != null ? Math.abs(b - a) : null;
    }
    const ref = mo.takeaway ?? fs ?? mo.top ?? s0;
    let hm = null;
    for (let i = ref; i <= c; i++) { const d = dist(J.nose[i], J.nose[ref]); if (d != null && scale) hm = Math.max(hm ?? 0, d * scale * 100); }
    v.head_move_cm = hm;
    v[foot ? 'foot_speed' : 'hand_speed'] = speed[c];
    v.release_height_pct = near(base.map((b) => b.hand_height), c);
    const hipY = (i) => mid(J.hipL[i], J.hipR[i])?.[1];
    const stand = median(Array.from({ length: Math.max(1, Math.round(fps * 0.3)) }, (_, k) => hipY(s0 + k)).filter(Number.isFinite));
    v.jump_cm = stand != null && hipY(c) != null && scale ? Math.max(0, (stand - hipY(c)) * scale * 100) : null;
    // The equipment: its fastest speed within a tenth of a second of contact (needs 3 or more frames of it), and a
    // ball's launch angle from where it goes in the 0.15 s after contact.
    const span = Math.max(1, Math.round(fps * 0.1));
    const isp = speedOf(imp, t, scale);
    const win = []; for (let i = Math.max(0, c - span); i <= Math.min(t.length - 1, c + span); i++) if (Number.isFinite(isp[i])) win.push(isp[i]);
    v.implement_speed = win.length >= 3 ? Math.max(...win) : null;
    if (spec.implement?.kind === 'ball') {
      const after = []; for (let i = c + 1; i <= Math.min(t.length - 1, c + Math.round(fps * 0.15)); i++) if (imp[i]) after.push(imp[i]);
      if (after.length >= 3) { const a = after[0], b = after[after.length - 1]; const dx = Math.abs(b[0] - a[0]), dy = a[1] - b[1]; v.launch_angle = dx || dy ? deg(Math.atan2(dy, dx)) : null; }
    }
    for (const ch of spec.checks) {
      if (ch.at && m[mo[ch.at]] !== undefined && mo[ch.at] != null) v[ch.key] = near(m.map((x) => x?.[ch.measure]), mo[ch.at]);
      else if (ch.measure in v) v[ch.key] = v[ch.measure];
    }
    for (const [k, x] of Object.entries(v)) v[k] = x == null || !Number.isFinite(x) ? null : round(x, Math.abs(x) < 10 ? 2 : 1);
    rep.moments = Object.fromEntries(Object.entries(mo).filter(([, i]) => i != null).map(([k, i]) => [k, round(t[i], 3)]));
    rep.idx = Object.fromEntries(Object.entries(mo).filter(([, i]) => i != null));
    return rep;
  });
  const hand = J[`${act}${side}`].map((q) => (q && floorY != null && scale ? (floorY - q[1]) * scale : null));
  return {
    ok: true, skill: true, view, camera: cam, side: side === 'L' ? 'left' : 'right', facing: 1, fps: round(fps, 1), frames: t.length, seen: seen.length, duration_s: round(t[t.length - 1] - t[0], 2),
    scale_mpp: scale, height_m: hM, height_assumed: assumed, track: 'skill', pattern: 'skill', action: `${act}${side}`,
    implement_seen: imp.filter(Boolean).length,
    reps, series: { t, bar: hand, vel: speed, m, p: pts },
    note: null
  };
}

// ---------- The session (prompts 2 and 5 of the screenshots) ----------
// Every rep numbered with its score, its result (made or missed, when someone marked it) and the lift's three key
// numbers; the best and the worst with the one thing most different between them; the first half against the second;
// the best run in a row. Works for lifts too. rep: report()'s answer; measured: what was measured (results on reps).
const RANK = { not_measured: -1, info: 0, variant: 0, on_target: 0, note: 1, borderline: 2, fix: 3 };
const fmt = (x, unit) => (x == null ? '—' : unit === '°' ? `${Math.round(x)}°` : unit === '%' ? `${Math.round(x)}%` : unit === ':1' ? `${Math.round(x * 10) / 10}:1` : unit === 's' || unit === 'm/s' ? `${Math.round(x * 100) / 100} ${unit}` : `${Math.round(x * 10) / 10} ${unit}`);
export function sessionOf(spec, rep, measured = {}) {
  const word = spec.unit_word ?? 'rep';
  const results = (measured.reps ?? []).map((r) => r.result ?? null);
  const keys = (spec.key_numbers ?? rep.rows.filter((r) => r.rating !== 'not_measured' && r.values.some((x) => x != null)).slice(0, 3).map((r) => r.key));
  const rows = keys.map((k) => rep.rows.find((r) => r.key === k)).filter(Boolean);
  const list = rep.reps.map((r, i) => ({ n: r.n, score: r.score, result: results[i] ?? null,
    numbers: rows.map((row) => ({ key: row.key, label: row.label, value: row.values[i], text: fmt(row.values[i], row.unit), rating: row.ratings[i] })) }));
  if (!list.length) return null;
  const by = [...list].sort((a, b) => (b.score - a.score) || (a.n - b.n));
  const best = by[0], worst = by[by.length - 1];
  let difference = null;
  if (list.length > 1 && best.n !== worst.n) {
    const bi = best.n - 1, wi = worst.n - 1;
    let pick = null, gap = -1;
    for (const row of rep.rows) {
      const a = row.values[bi], b = row.values[wi];
      if (a == null || b == null) continue;
      const g = (RANK[row.ratings[wi]] ?? 0) - (RANK[row.ratings[bi]] ?? 0);
      const rel = Math.abs(a - b) / (Math.abs(a) + Math.abs(b) || 1);
      const s = g * 10 + rel;
      if (g > 0 && s > gap) { gap = s; pick = row; }
    }
    difference = pick ? { key: pick.key, text: `${pick.label}: ${fmt(pick.values[bi], pick.unit)} on ${word} ${best.n} against ${fmt(pick.values[wi], pick.unit)} on ${word} ${worst.n}.${pick.cue?.title ? ` ${pick.cue.title}.` : ''}` }
      : { key: null, text: `${word[0].toUpperCase()}${word.slice(1)} ${best.n} scored ${best.score} and ${word} ${worst.n} scored ${worst.score}; no single check stands out.` };
  }
  const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b.score, 0) / xs.length) : null);
  const half = list.length >= 4 ? Math.min(10, Math.floor(list.length / 2)) : 0;
  const halves = half ? { size: half, first: avg(list.slice(0, half)), last: avg(list.slice(-half)) } : null;
  const good = (x) => (x.result ? x.result === 'made' : x.score >= 80);
  let streak = 0, run = 0;
  for (const x of list) { run = good(x) ? run + 1 : 0; streak = Math.max(streak, run); }
  const marked = list.filter((x) => x.result);
  return {
    word, count: list.length, reps: list, best: { n: best.n, score: best.score }, worst: { n: worst.n, score: worst.score }, difference, halves,
    streak, streak_basis: marked.length ? 'made' : 'score of 80 or more',
    made: marked.length ? { made: marked.filter((x) => x.result === 'made').length, marked: marked.length } : null,
    average: rep.average,
    text: [
      `${list.length} ${word}${list.length === 1 ? '' : 's'}, average ${rep.average}.`,
      list.length > 1 ? ` Best: ${word} ${best.n} (${best.score}); worst: ${word} ${worst.n} (${worst.score}).` : '',
      halves ? ` First ${half}: ${halves.first}; last ${half}: ${halves.last}${halves.last < halves.first - 4 ? ' (dropping off: tired?)' : halves.last > halves.first + 4 ? ' (getting better)' : ''}.` : '',
      marked.length ? ` Made ${marked.filter((x) => x.result === 'made').length} of ${marked.length}.` : ''
    ].join('').trim()
  };
}

// ---------- The comparison table (prompt 3) ----------
// Each graded check with a youth or amateur and a skilled or pro number: the athlete's middle value, those two in
// words, and green (on target), yellow (borderline) or red (to fix). Info rows with levels show the levels without a
// colour. No "which famous player are you like": real people's names next to minors' numbers, from one phone video,
// would be guesswork (owner told why, December 14).
const COLOR = { on_target: 'green', borderline: 'yellow', fix: 'red' };
export function compareRows(spec, rep, { scalePct = 0.05 } = {}) {
  return spec.checks.filter((c) => c.levels).map((c) => {
    const row = rep.rows.find((r) => r.key === c.key);
    const vals = row ? row.values.filter((x) => x != null) : [];
    const mine = vals.length ? median(vals) : null;
    const rated = mine != null && c.kind !== 'info' ? rate(mine, c, scalePct).rating : null;
    return { key: c.key, label: c.label, unit: row?.unit ?? '', mine, mine_text: row ? fmt(mine, row.unit) : '—', youth: c.levels.youth ?? '—', pro: c.levels.pro ?? '—', norm: c.norm ?? null,
      color: COLOR[rated] ?? null, rating: rated, rating_label: rated ? RATINGS[rated].label : (mine == null ? 'not measured' : 'measured'), basis: c.basis, source: c.source };
  });
}

// ---------- Two strong points and one fix (prompt 3) ----------
export function strengthsAndFix(rep) {
  const strong = rep.rows.filter((r) => r.rating === 'on_target').sort((a, b) => (b.safety - a.safety)).slice(0, 2).map((r) => ({ label: r.label, text: r.conclusion }));
  const fix = rep.next[0] ?? null;
  return { strong, fix };
}
