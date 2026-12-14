// Lift analysis (owner's ask, December 9: "a personal trainer that evaluates every rep", from the Instagram post where
// Claude read 15 seconds of gym video with MediaPipe). Pure functions, no browser and no server: the page runs them on
// the pose model's points (lift-ui.js), the server runs grade/report on what was saved (services/lifts.js), and the
// test suite runs them on made-up lifts (test/lift-analyze.test.js).
//
// The flow: frames (the model's 33 body points per frame, in the video's pixels) → which way the camera looks (side or
// front) → a scale (metres per pixel, from the athlete's height) → per-frame measures (joint angles, the bar's height
// and where it sits over the foot) → reps (the bar, or the shoulders or hips for lifts that move the body, going up and
// back down) → each rep's moments (start, top, bottom, dip, catch...) and phases → each rep's measured values for the
// lift's checks → grade (on target, borderline, fix, variant, note) with the measuring error taken into account → a
// 0-100 score per rep → the report (verdict, per-rep table, what works, how it was measured, three things for next time).
//
// Honest about accuracy (docs/lift-analysis.md): a single phone camera and MediaPipe are good to roughly 3 to 6° for
// hips and knees seen side-on and worse for arms and front views; distances depend on the scale from the athlete's
// height. Every value carries its margin, a check within the margin of the line is never called a fault, and what a
// view can't see (the spine's curve, anything across the body from the side) isn't measured at all.

// ---------- Points ----------
// BlazePose's 33 points: the ones we use, by our names.
export const IDX = { nose: 0, shoulderL: 11, shoulderR: 12, elbowL: 13, elbowR: 14, wristL: 15, wristR: 16, hipL: 23, hipR: 24,
  kneeL: 25, kneeR: 26, ankleL: 27, ankleR: 28, heelL: 29, heelR: 30, toeL: 31, toeR: 32 };
// One frame of the model's normalized landmarks → { key: [x, y, visibility] } in pixels (null when nobody was found).
export function fromLandmarks(lm, w, h) {
  if (!lm?.length) return null;
  return Object.fromEntries(Object.entries(IDX).map(([k, i]) => [k, lm[i] ? [lm[i].x * w, lm[i].y * h, lm[i].visibility ?? 1] : null]));
}

const deg = (r) => (r * 180) / Math.PI;
const mid = (a, b) => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a ?? b ?? null);
const dist = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null);
const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const pct = (xs, p) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))] : null; };
const round = (x, d = 0) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
// The angle at o between o→a and o→b, 0..180 (180 = straight).
export function angleAt(o, a, b) {
  if (!o || !a || !b) return null;
  const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1];
  const n = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return n ? deg(Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / n)))) : null;
}
// How far the segment bottom→top leans from straight up; + when top is ahead (the way the athlete faces, dir).
export function fromVertical(top, bottom, dir = 1) {
  if (!top || !bottom) return null;
  const dx = (top[0] - bottom[0]) * dir, dy = bottom[1] - top[1];
  return dx === 0 && dy === 0 ? null : deg(Math.atan2(dx, dy));
}
// A line's tilt from level, 0..90.
const tilt = (a, b) => (a && b ? Math.abs(deg(Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0]) || 1e-9))) : null);

// ---------- The camera ----------
// Side or front, from how wide the shoulders look against the trunk: side-on they overlap, face-on they're about a
// trunk's length apart. Between the two the camera is at an angle, and the answer says so.
export function viewOf(frames) {
  const r = median(frames.filter(Boolean).map((f) => {
    const sw = dist(f.shoulderL, f.shoulderR), trunk = dist(mid(f.shoulderL, f.shoulderR), mid(f.hipL, f.hipR));
    return sw != null && trunk ? sw / trunk : null;
  }));
  if (r == null) return { view: 'side', ratio: null, angled: true };
  return { view: r >= 0.45 ? 'front' : 'side', ratio: round(r, 2), angled: r > 0.28 && r < 0.6 };
}
// Side-on, the side nearer the camera is the one the model sees best; the far side's points are guesses.
function nearSide(frames) {
  const score = (s) => frames.reduce((a, f) => a + (f ? ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].reduce((b, k) => b + (f[`${k}${s}`]?.[2] ?? 0), 0) : 0), 0);
  return score('L') >= score('R') ? 'L' : 'R';
}
// Which way the athlete faces (+1 right of the frame, -1 left): heel to toe on the near foot.
function facing(frames, s) {
  const d = median(frames.filter(Boolean).map((f) => (f[`toe${s}`] && f[`heel${s}`] ? f[`toe${s}`][0] - f[`heel${s}`][0] : null)));
  return d == null || d === 0 ? 1 : Math.sign(d);
}
// Metres per pixel from the athlete's height: the nose sits at about 93% of standing height and the ankle at about 4%,
// so nose-to-ankle is about 0.89 of it. The longest that distance gets (90th percentile, so a bad frame doesn't count)
// works standing, bent over or lying on a bench.
export function scaleOf(frames, heightM) {
  const len = pct(frames.filter(Boolean).map((f) => {
    const a = f.ankleL && f.ankleR ? mid(f.ankleL, f.ankleR) : f.ankleL ?? f.ankleR;
    return dist(f.nose, a);
  }), 0.9);
  return len ? (heightM * 0.89) / len : null;
}

// ---------- Per-frame measures ----------
// What each measure is, its unit, the view it needs and its margin (the measuring error we allow for: Bini et al. 2024
// found MediaPipe's hip and knee angles 3 to 6° off a marker system side-on; arms and front views are worse).
export const MEASURES = {
  knee: { label: 'Knee angle', unit: '°', view: 'side', margin: 5, about: '180° is straight.' },
  hip: { label: 'Hip angle', unit: '°', view: 'side', margin: 6, about: 'Trunk to thigh; 180° is standing straight.' },
  elbow: { label: 'Elbow', unit: '°', view: 'any', margin: 7, about: '180° is locked straight.' },
  torso: { label: 'Torso lean', unit: '°', view: 'side', margin: 5, about: 'Shoulder over hip against vertical; + leaning forward, − leaning back.' },
  shin: { label: 'Shin angle', unit: '°', view: 'side', margin: 5, about: 'Knee over ankle against vertical; + the knee ahead of the ankle.' },
  forearm: { label: 'Forearm from vertical', unit: '°', view: 'side', margin: 8, about: 'Elbow under the wrist is 0°.' },
  arm: { label: 'Arm from vertical', unit: '°', view: 'side', margin: 6, about: 'Shoulder to wrist against vertical; 0° is the wrist stacked over the shoulder, + ahead of it.' },
  thigh: { label: 'Thigh from level', unit: '°', view: 'side', margin: 5, about: 'Hip against knee; 0° is the thigh parallel to the floor, + the hip above the knee, − below.' },
  bar_midfoot: { label: 'Bar over midfoot', unit: 'cm', view: 'side', margin: 3, scaled: true, about: 'The hands (the bar) against the middle of the foot; + toward the toes, − toward the heels.' },
  bar_shoulder: { label: 'Bar vs shoulder', unit: 'cm', view: 'side', margin: 3, scaled: true, about: 'The hands against the shoulder, forward and back; + ahead of it.' },
  heel: { label: 'Heel off the floor', unit: 'cm', view: 'side', margin: 2, scaled: true, about: 'The heel above where it stands; 0 is flat.' },
  bar_height: { label: 'Bar height', unit: 'm', view: 'any', margin: 0.03, scaled: true, about: 'The hands above the floor.' },
  bar_tilt: { label: 'Bar tilt', unit: '°', view: 'front', margin: 3, about: 'The line through both hands against level.' },
  shoulder_tilt: { label: 'Shoulder tilt', unit: '°', view: 'front', margin: 3, about: 'The line through both shoulders against level.' },
  hip_shift: { label: 'Hips off the centre line', unit: 'cm', view: 'front', margin: 3, scaled: true, about: 'The middle of the hips against the middle of the feet, either side.' },
  knees_vs_feet: { label: 'Knees vs feet width', unit: 'cm', view: 'front', margin: 3, scaled: true, about: 'Each knee against its foot; − the knees inside the feet (caving in), + outside.' },
  elbow_diff: { label: 'Elbow left vs right', unit: '°', view: 'front', margin: 8, about: 'How different the two elbows are.' },
  // Key moments (December 13): how low the hips got against the knees, and which way the hips shift.
  hip_below_knee: { label: 'Hip below the knee', unit: 'cm', view: 'any', margin: 3, scaled: true, about: 'The hip crease against the top of the knee; + the hip below the knee (below parallel), − above it.' },
  hip_shift_dir: { label: 'Hip shift, which way', unit: 'cm', view: 'front', margin: 3, scaled: true, about: 'The middle of the hips against the middle of the feet; + toward the right of the picture, − toward the left.' },
  // Sport skills (December 14: swings, pitches, shots, serves, kicks; skill-analyze.js). Read from both legs and the
  // hitting or throwing arm, so they work side-on or face-on; the margins are wider because these are fast movements
  // read from a phone (a 30 fps frame can miss the exact moment of contact by up to 1/60 s).
  lead_knee: { label: 'Front knee', unit: '°', view: 'any', margin: 7, about: 'The stride (front or plant) leg; 180° is straight.' },
  back_knee: { label: 'Back knee', unit: '°', view: 'any', margin: 7, about: 'The other leg; 180° is straight.' },
  trunk_tilt: { label: 'Trunk tilt', unit: '°', view: 'any', margin: 6, about: 'The line from the middle of the hips to the middle of the shoulders against vertical, either way.' },
  throw_elbow: { label: 'Throwing or hitting elbow', unit: '°', view: 'any', margin: 8, about: 'The arm that moves fastest; 180° is straight.' },
  arm_up: { label: 'Arm from the trunk', unit: '°', view: 'any', margin: 8, about: 'The upper arm against the trunk line: 0° along the side, 90° out level with the shoulder, 180° straight overhead.' },
  stride_now: { label: 'Feet apart', unit: '%', view: 'any', margin: 4, about: 'Ankle to ankle along the ground, as a percent of the athlete\'s height.' },
  hand_height: { label: 'Hand height', unit: '%', view: 'any', margin: 4, about: 'The fastest hand above the floor, as a percent of the athlete\'s height.' }
};
// The frame's measures for one view. s: the near side (side view); dir: the way they face; floorY and midX from the setup.
function measureFrame(f, { view, s, dir, scale, floorY, midX, heelY }) {
  if (!f) return null;
  const P = (k) => f[`${k}${s}`];
  const bar = view === 'side' ? P('wrist') : mid(f.wristL, f.wristR);
  const out = { bar_height: bar && floorY != null && scale ? (floorY - bar[1]) * scale : null };
  if (view === 'side') {
    const S = P('shoulder'), E = P('elbow'), W = P('wrist'), H = P('hip'), K = P('knee'), A = P('ankle');
    out.knee = angleAt(K, H, A); out.hip = angleAt(H, S, K); out.elbow = angleAt(E, S, W);
    out.torso = fromVertical(S, H, dir); out.shin = fromVertical(K, A, dir);
    out.forearm = W && E ? Math.abs(fromVertical(W, E, dir) ?? 0) : null;
    out.arm = fromVertical(W, S, dir);
    out.thigh = H && K ? deg(Math.atan2(K[1] - H[1], Math.abs(K[0] - H[0]) || 1e-9)) : null;
    out.bar_midfoot = W && midX != null && scale ? (W[0] - midX) * dir * scale * 100 : null;
    out.bar_shoulder = W && S && scale ? (W[0] - S[0]) * dir * scale * 100 : null;
    const heel = P('heel');
    out.heel = heel && heelY != null && scale ? Math.max(0, (heelY - heel[1]) * scale * 100) : null;
    out.hip_below_knee = H && K && scale ? (H[1] - K[1]) * scale * 100 : null;
  } else {
    out.bar_tilt = tilt(f.wristL, f.wristR); out.shoulder_tilt = tilt(f.shoulderL, f.shoulderR);
    const hips = mid(f.hipL, f.hipR), feet = mid(f.ankleL, f.ankleR);
    out.hip_shift = hips && feet && scale ? Math.abs(hips[0] - feet[0]) * scale * 100 : null;
    out.hip_shift_dir = hips && feet && scale ? (hips[0] - feet[0]) * scale * 100 : null;
    const knees = mid(f.kneeL, f.kneeR);
    out.hip_below_knee = hips && knees && scale ? (hips[1] - knees[1]) * scale * 100 : null;
    out.knees_vs_feet = f.kneeL && f.kneeR && f.ankleL && f.ankleR && scale ? ((Math.abs(f.kneeL[0] - f.kneeR[0]) - Math.abs(f.ankleL[0] - f.ankleR[0])) / 2) * scale * 100 : null;
    const eL = angleAt(f.elbowL, f.shoulderL, f.wristL), eR = angleAt(f.elbowR, f.shoulderR, f.wristR);
    out.elbow = eL != null && eR != null ? Math.min(eL, eR) : eL ?? eR;
    out.elbow_diff = eL != null && eR != null ? Math.abs(eL - eR) : null;
    out.knee = Math.min(angleAt(f.kneeL, f.hipL, f.ankleL) ?? 999, angleAt(f.kneeR, f.hipR, f.ankleR) ?? 999);
    if (out.knee === 999) out.knee = null;
  }
  return out;
}
// The point a lift tracks to count reps: the hands (the bar), the shoulders (squats, lunges, pull-ups) or the hips.
function trackY(f, track, view, s) {
  if (!f) return null;
  const pick = (k) => (view === 'side' ? f[`${k}${s}`] : mid(f[`${k}L`], f[`${k}R`]));
  const p = track === 'shoulders' ? pick('shoulder') : track === 'hips' ? pick('hip') : pick('wrist');
  return p ? p[1] : null;
}
// A centred moving average over about a tenth of a second (n frames each side).
function smooth(xs, n) {
  return xs.map((_, i) => {
    let sum = 0, c = 0;
    for (let j = Math.max(0, i - n); j <= Math.min(xs.length - 1, i + n); j++) if (Number.isFinite(xs[j])) { sum += xs[j]; c++; }
    return c ? sum / c : null;
  });
}

// ---------- Reps and their moments ----------
// The tracked height (metres up, smoothed) goes from its low to its high and back. pattern up_first: a rep starts low
// (deadlift, clean, press from the rack); down_first: it starts high (squat, bench, RDL). Hysteresis so a wobble at the
// top or bottom isn't a rep; a rep needs at least min_travel metres.
export function findReps(t, y, { pattern = 'up_first', minTravel = 0.12 } = {}) {
  const lo = pct(y, 0.05), hi = pct(y, 0.95);
  if (lo == null || hi == null || hi - lo < minTravel) return { reps: [], lo, hi };
  const n = y.map((v) => (v == null ? null : (v - lo) / (hi - lo)));
  const sign = pattern === 'up_first' ? 1 : -1;
  const m = n.map((v) => (v == null ? null : pattern === 'up_first' ? v : 1 - v));   // 0 = resting end, 1 = the far end
  const reps = [];
  let armed = false, i0 = null, peak = null;
  for (let i = 0; i < m.length; i++) {
    const v = m[i];
    if (v == null) continue;
    if (i0 === null) {
      if (v < 0.15) armed = true;
      else if (armed && v > 0.3) {
        // walk back to where the movement started: the last frame still at rest before this.
        let s = i;
        while (s > 0 && m[s - 1] != null && m[s - 1] < m[s] - 1e-6 && m[s - 1] > 0.02) s--;
        i0 = s; peak = i;
      }
    } else {
      if (v > m[peak]) peak = i;
      if (v < 0.12 && m[peak] > 0.6) {
        let e = i;
        while (e < m.length - 1 && m[e + 1] != null && m[e + 1] < m[e] - 1e-6) e++;
        reps.push({ start: i0, far: peak, end: e }); i0 = null; armed = true; i = e;
      }
    }
  }
  return { reps, lo, hi, norm: n, sign };
}

// The moments a lift's checks and phases refer to. far = the top (up_first) or the bottom (down_first).
function momentsOf(rep, ctx) {
  const { t, y, m, spec, fps } = ctx;
  const mo = { start: rep.start, end: rep.end, far: rep.far };
  const far = rep.far;
  if (spec.pattern === 'up_first') {
    mo.top = far;
    // The top is held while the tracked point stays within 4% of the travel of its highest.
    const span = ctx.hi - ctx.lo;
    let a = far, b = far;
    while (a > rep.start && y[a - 1] != null && y[far] - y[a - 1] < 0.04 * span) a--;
    while (b < rep.end && y[b + 1] != null && y[far] - y[b + 1] < 0.04 * span) b++;
    mo.top_reached = a; mo.top_hold_end = b;
    mo.pre = Math.max(0, rep.start - Math.round(fps * 0.5));
  } else {
    mo.bottom = far;
    mo.top = rep.start;
    mo.pre = rep.start;
  }
  // Halfway back from the far point (out of the hole on a squat): the first frame past the middle of the travel.
  if (y[far] != null && y[rep.start] != null) {
    const half = (y[far] + y[rep.start]) / 2;
    for (let i = far; i <= rep.end; i++) if (y[i] != null && (spec.pattern === 'up_first' ? y[i] <= half : y[i] >= half)) { mo.mid_up = i; break; }
  }
  // Dip lifts (push press, jerks): the lowest hip in the second before the bar rises.
  if (spec.dip) {
    const from = Math.max(0, rep.start - Math.round(fps * 1)), to = Math.min(rep.far, rep.start + Math.round(fps * 0.25));
    let best = null;
    for (let i = from; i <= to; i++) if (m[i]?.knee != null && (best === null || m[i].knee < m[best].knee)) best = i;
    mo.dip_bottom = best ?? rep.start;
    let ds = mo.dip_bottom;
    while (ds > from && m[ds - 1]?.knee != null && m[ds - 1].knee > m[ds].knee + 0.2) ds--;
    mo.dip_start = ds;
  }
  // Pulls from the floor: the bar passing the knee (first pull done), full extension (the highest hip angle after),
  // the catch (the lowest hip in the second after extension) for the Olympic lifts.
  if (spec.pull) {
    let kp = null;
    for (let i = rep.start; i <= far; i++) if (m[i]?.bar_height != null && ctx.kneeH != null && m[i].bar_height >= ctx.kneeH) { kp = i; break; }
    mo.knee_pass = kp ?? Math.round((rep.start + far) / 2);
    let ext = mo.knee_pass;
    const extTo = spec.catch ? far : Math.min(rep.end, far);
    for (let i = mo.knee_pass; i <= extTo; i++) if (m[i]?.hip != null && (m[ext]?.hip == null || m[i].hip > m[ext].hip)) ext = i;
    mo.extension = ext;
    if (spec.catch) {
      let c = ext;
      const to = Math.min(rep.end, ext + Math.round(fps * 1.2));
      for (let i = ext; i <= to; i++) if (m[i]?.thigh != null && (m[c]?.thigh == null || m[i].thigh < m[c].thigh)) c = i;
      mo.catch = c;
      // Standing up out of the catch: the first frame after it with the knees nearly straight.
      let st = c;
      while (st < rep.end && !(m[st]?.knee > 165)) st++;
      mo.stand = st;
    }
  }
  return mo;
}

// ---------- One rep's values ----------
const AGG = { min: (xs) => Math.min(...xs), max: (xs) => Math.max(...xs), mean: (xs) => xs.reduce((a, b) => a + b, 0) / xs.length, range: (xs) => Math.max(...xs) - Math.min(...xs), maxabs: (xs) => Math.max(...xs.map(Math.abs)), gain: (xs) => Math.max(...xs) - xs[0], first: (xs) => xs[0] };
function valueOf(check, rep, mo, ctx) {
  const { m, t } = ctx;
  if (check.measure in REP_MEASURES) return rep.values[check.measure] ?? null;
  const key = check.measure;
  if (check.at) {
    const i = mo[check.at];
    if (i == null) return null;
    // the moment ± 1 frame, so one noisy frame doesn't decide
    const xs = []; for (let j = Math.max(0, i - 1); j <= Math.min(m.length - 1, i + 1); j++) if (Number.isFinite(m[j]?.[key])) xs.push(m[j][key]);
    return xs.length ? median(xs) : null;
  }
  const [a, b] = phaseBounds(check.over, mo, ctx);
  if (a == null || b == null || b < a) return null;
  const xs = [];
  for (let j = a; j <= b; j++) if (Number.isFinite(m[j]?.[key])) xs.push(m[j][key]);
  if (!xs.length) return null;
  // a 3-frame median first so a single bad frame can't set a min or max
  const sm = xs.map((_, i) => median(xs.slice(Math.max(0, i - 1), i + 2)));
  return AGG[check.agg ?? 'max'](sm);
}
function phaseBounds(key, mo, ctx) {
  const ph = (ctx.spec.phases ?? []).find((p) => p.key === key);
  if (ph) return [mo[ph.from], mo[ph.to]];
  if (key === 'rep') return [mo.start, mo.end];
  return [null, null];
}
// Measures of a whole rep (not of a frame).
export const REP_MEASURES = {
  up_s: { label: 'Time up', unit: 's', margin: 0.07 },
  lower_s: { label: 'Lowering time', unit: 's', margin: 0.07 },
  hold_s: { label: 'Hold at the top', unit: 's', margin: 0.07 },
  dip_s: { label: 'Dip time', unit: 's', margin: 0.07 },
  mean_v: { label: 'Average speed up', unit: 'm/s', margin: 0.08 },
  peak_v: { label: 'Peak speed up', unit: 'm/s', margin: 0.1 },
  travel_m: { label: 'Bar travel', unit: 'm', margin: 0.04 },
  catch_thigh: { label: 'Thigh at the catch', unit: '°', margin: 5 },
  velocity_drop: { label: 'Speed lost since the best rep', unit: '%', margin: 8 },
  // Sport skills (skill-analyze.js): one value per swing, pitch, shot, serve or kick.
  stride_pct: { label: 'Stride length', unit: '%', margin: 5 },
  fs_contact_s: { label: 'Front foot down to contact or release', unit: 's', margin: 0.05 },
  backswing_s: { label: 'Backswing time', unit: 's', margin: 0.05 },
  downswing_s: { label: 'Downswing time', unit: 's', margin: 0.05 },
  tempo_ratio: { label: 'Backswing to downswing', unit: ':1', margin: 0.4 },
  head_move_cm: { label: 'Head movement', unit: 'cm', margin: 3 },
  trunk_change: { label: 'Trunk angle change', unit: '°', margin: 6 },
  hand_speed: { label: 'Peak hand speed', unit: 'm/s', margin: 1 },
  foot_speed: { label: 'Peak foot speed', unit: 'm/s', margin: 1.5 },
  implement_speed: { label: 'Equipment speed (estimate)', unit: 'm/s', margin: 3 },
  launch_angle: { label: 'Ball launch angle (estimate)', unit: '°', margin: 6 },
  release_height_pct: { label: 'Release height', unit: '%', margin: 4 },
  jump_cm: { label: 'Jump at release', unit: 'cm', margin: 3 }
};

// Everything measured from the frames: the view, the scale, every frame's measures (for the live readout), the reps
// with their moments and values. frames: [{ t, p: fromLandmarks(...) }]. spec: the lift (services/lifts.js).
// For the general analysis (an exercise with no lift of its own, track 'auto'): the point that travels furthest up
// and down (the hands, the shoulders or the hips) counts the reps, and the rep goes up first when it starts near the
// bottom of that travel.
export function autoTrack(frames, view = 'side') {
  const pts = frames.map((f) => f.p).filter(Boolean);
  const s = nearSide(pts);
  let best = null;
  for (const track of ['hands', 'shoulders', 'hips']) {
    const ys = pts.map((f) => trackY(f, track, view, s)).filter(Number.isFinite);
    if (ys.length < 10) continue;
    const lo = pct(ys, 0.05), hi = pct(ys, 0.95), size = pct(pts.map((f) => dist(f.nose, mid(f.ankleL, f.ankleR))), 0.9) || 1;
    const travel = (hi - lo) / size;
    if (!best || travel > best.travel) best = { track, travel, first: median(ys.slice(0, Math.max(3, Math.round(ys.length * 0.08)))), lo, hi };
  }
  if (!best) return { track: 'hips', pattern: 'down_first' };
  // y grows downward: starting nearer the largest y (lowest on screen) means the rep goes up first
  return { track: best.track, pattern: best.first > (best.lo + best.hi) / 2 ? 'up_first' : 'down_first' };
}
export function measureLift(frames, spec, { heightM = null, view: forceView = null } = {}) {
  const pts = frames.map((f) => f.p);
  const t = frames.map((f) => f.t);
  const seen = pts.filter(Boolean);
  if (seen.length < 15) return { ok: false, note: 'Nobody was found in enough frames. Film the whole body, well lit, the camera still.' };
  const cam = viewOf(pts);
  const view = forceView ?? cam.view;
  if (spec.track === 'auto' || spec.pattern === 'auto') spec = { ...spec, ...autoTrack(frames, view) };
  const s = nearSide(pts), dir = facing(pts, s);
  const assumed = !(heightM > 0.8 && heightM < 2.4);
  const hM = assumed ? 1.7 : heightM;
  const scale = scaleOf(pts, hM);
  const fps = t.length > 1 ? (t.length - 1) / Math.max(1e-6, t[t.length - 1] - t[0]) : 30;
  // The floor: the lowest the feet get (y grows downward), and where the near heel stands flat.
  const floorY = pct(seen.flatMap((f) => [f.heelL?.[1], f.heelR?.[1], f.toeL?.[1], f.toeR?.[1], f.ankleL?.[1], f.ankleR?.[1]]), 0.9);
  const heelY = pct(seen.map((f) => f[`heel${s}`]?.[1]), 0.8);
  const midX = median(seen.map((f) => { const he = f[`heel${s}`], to = f[`toe${s}`]; return he && to ? (he[0] + to[0]) / 2 : null; }));
  const kneeH = median(seen.map((f) => { const k = view === 'side' ? f[`knee${s}`] : mid(f.kneeL, f.kneeR); return k && floorY != null && scale ? (floorY - k[1]) * scale : null; }));
  const m = pts.map((f) => measureFrame(f, { view, s, dir, scale, floorY, midX, heelY }));
  // The tracked height in metres (up = +), smoothed over about a tenth of a second.
  const half = Math.max(1, Math.round(fps * 0.05));
  const y = smooth(pts.map((f) => { const ty = trackY(f, spec.track ?? 'hands', view, s); return ty == null || floorY == null || !scale ? null : (floorY - ty) * scale; }), half);
  const vel = y.map((_, i) => (i > 0 && i < y.length - 1 && y[i + 1] != null && y[i - 1] != null ? (y[i + 1] - y[i - 1]) / (t[i + 1] - t[i - 1]) : null));
  let { reps: found, lo, hi } = findReps(t, y, { pattern: spec.pattern, minTravel: spec.min_travel ?? 0.12 });
  // The general analysis on a clip with no clear reps (a jump, a throw, a hold): the whole clip is one rep, its far
  // point where the tracked point is furthest from where it started.
  if (!found.length && spec.generic) {
    const idx = y.map((v, i) => (v == null ? null : i)).filter((i) => i != null);
    if (idx.length >= 10) {
      const a = idx[0], b = idx[idx.length - 1];
      const far = idx.reduce((k, i) => (Math.abs(y[i] - y[a]) > Math.abs(y[k] - y[a]) ? i : k), a);
      if (far > a && far < b) found = [{ start: a, far, end: b }];
      lo = lo ?? Math.min(...idx.map((i) => y[i])); hi = hi ?? Math.max(...idx.map((i) => y[i]));
    }
  }
  const ctx = { t, y, m, spec, fps, lo, hi, kneeH };
  const reps = found.map((r, idx) => {
    const rep = { n: idx + 1, start: r.start, far: r.far, end: r.end, values: {} };
    const mo = momentsOf(r, ctx);
    const up = spec.pattern === 'up_first' ? [mo.start, mo.top_reached] : [mo.bottom, mo.end];
    const down = spec.pattern === 'up_first' ? [mo.top_hold_end, mo.end] : [mo.start, mo.bottom];
    const secs = ([a, b]) => (a != null && b != null && b > a ? t[b] - t[a] : null);
    rep.values.up_s = secs(up);
    rep.values.lower_s = secs(down);
    rep.values.hold_s = spec.pattern === 'up_first' ? secs([mo.top_reached, mo.top_hold_end]) : null;
    if (spec.dip) rep.values.dip_s = secs([mo.dip_start, mo.dip_bottom]);
    const travel = up[0] != null && up[1] != null && y[up[1]] != null && y[up[0]] != null ? Math.abs(y[up[1]] - y[up[0]]) : null;
    rep.values.travel_m = travel;
    rep.values.mean_v = travel && rep.values.up_s ? travel / rep.values.up_s : null;
    const vs = []; for (let i = up[0]; i <= up[1]; i++) if (Number.isFinite(vel[i])) vs.push(Math.abs(vel[i]));
    rep.values.peak_v = vs.length ? Math.max(...vs) : null;
    if (spec.catch && mo.catch != null) rep.values.catch_thigh = m[mo.catch]?.thigh ?? null;
    for (const c of spec.checks) if (!(c.measure in REP_MEASURES) && (c.view === view || c.view === 'any')) rep.values[c.key] = valueOf(c, rep, mo, ctx);
    for (const [k, v] of Object.entries(rep.values)) rep.values[k] = v == null || !Number.isFinite(v) ? null : round(v, Math.abs(v) < 10 ? 2 : 1);
    rep.moments = Object.fromEntries(Object.entries(mo).filter(([, i]) => i != null).map(([k, i]) => [k, round(t[i], 3)]));
    rep.idx = Object.fromEntries(Object.entries(mo).filter(([, i]) => i != null));
    return rep;
  });
  // Speed lost through the set: each rep's peak speed against the best rep before it (Sánchez-Medina & González-Badillo 2011).
  let best = 0;
  for (const r of reps) { const pv = r.values.peak_v; if (pv) { r.values.velocity_drop = best ? round(Math.max(0, (1 - pv / best) * 100), 0) : 0; best = Math.max(best, pv); } }
  for (const r of reps) for (const c of spec.checks) if (c.measure in REP_MEASURES && c.key !== c.measure) r.values[c.key] = r.values[c.measure] ?? null;
  return {
    ok: true, view, camera: cam, side: s === 'L' ? 'left' : 'right', facing: dir, fps: round(fps, 1), frames: t.length, seen: seen.length, duration_s: round(t[t.length - 1] - t[0], 2),
    scale_mpp: scale, height_m: hM, height_assumed: assumed, travel: { low: round(lo, 3), high: round(hi, 3) },
    track: spec.track, pattern: spec.pattern,
    reps, series: { t, bar: y, vel, m, p: pts },
    note: reps.length ? null : `No reps found: the ${spec.track === 'shoulders' ? 'shoulders' : spec.track === 'hips' ? 'hips' : 'bar'} didn't travel far enough. Film the whole set with the whole body in frame.`
  };
}

// ---------- Which lift it looks like ----------
// From where the hands start and how high they go against the body: overhead from the floor = snatch, to the shoulders
// from the floor = clean, to the hips from the floor = deadlift, overhead from the shoulders = a press or jerk, the
// shoulders dropping past the hips' height range with the hands at the shoulders = squat. A guess to confirm.
export function guessLift(frames) {
  const pts = frames.map((f) => f.p).filter(Boolean);
  if (pts.length < 15) return null;
  const Y = (f, k) => mid(f[`${k}L`], f[`${k}R`])?.[1];
  const rel = (f) => { const w = Y(f, 'wrist'), s = Y(f, 'shoulder'), hp = Y(f, 'hip'), k = Y(f, 'knee'), a = Y(f, 'ankle'), nose = f.nose?.[1]; return { w, s, hp, k, a, nose }; };
  const rows = pts.map(rel).filter((r) => [r.w, r.s, r.hp, r.k, r.a].every(Number.isFinite));
  if (rows.length < 15) return null;
  const lowest = pct(rows.map((r) => (r.w - r.k) / (r.a - r.s)), 0.95);    // + below the knee
  const highest = pct(rows.map((r) => (r.s - r.w) / (r.a - r.s)), 0.95);   // + above the shoulder
  const hipDrop = pct(rows.map((r) => (r.hp - r.k) / (r.a - r.s)), 0.95);  // + hip below the knee
  const handsAtShoulders = median(rows.map((r) => Math.abs(r.w - r.s) / (r.a - r.s))) < 0.12;
  const out = (lift, confidence, why) => ({ lift, confidence, why });
  if (lowest > -0.05 && highest > 0.25) return out('snatch', 'medium', 'The bar went from below the knees to overhead.');
  if (lowest > -0.05 && highest > -0.1 && highest <= 0.25) return out('clean', 'medium', 'The bar went from below the knees to the shoulders.');
  if (lowest > -0.05) return out('deadlift', 'medium', 'The bar went from below the knees to the hips and back.');
  if (highest > 0.25) return out('push_press', 'low', 'The bar went from the shoulders to overhead (press, push press or jerk: the dip tells them apart).');
  if (handsAtShoulders && hipDrop > -0.15) return out('back_squat', 'low', 'The hands stayed at the shoulders while the hips dropped.');
  return null;
}
// Within a family, the variant the movement shows: a dip before a press (push press), a second bend under the bar
// (push jerk), the feet split (split jerk); a catch with the hips below the knees (a full clean or snatch, not a power).
export function variantOf(spec, measured) {
  const fam = spec.family;
  const reps = measured.reps ?? [];
  const med = (k) => median(reps.map((r) => r.values[k]));
  if (fam === 'press_overhead') {
    const dip = med('dip_knee');
    if (dip == null) return null;
    if (dip >= 160) return { lift: 'strict_press', why: `The knees stayed at ${Math.round(dip)}° or straighter before the press: no leg drive.` };
    return { lift: 'push_press', why: `The knees bent to ${Math.round(dip)}° before the bar left the shoulders: a leg drive.` };
  }
  if (fam === 'clean' || fam === 'snatch') {
    const th = med('catch_thigh');
    if (th == null) return null;
    const power = th > 0;
    const hang = spec.key.startsWith('hang');
    const lift = `${hang ? 'hang_' : ''}${power ? 'power_' : ''}${fam}`;
    return { lift, why: power ? `The hips stayed above the knees at the catch (thigh ${Math.round(th)}° above level): a power ${fam}.` : `The hips went below the knees at the catch (thigh ${Math.round(-th)}° below level): a full ${fam}.` };
  }
  return null;
}

// ---------- Grading ----------
export const RATINGS = {
  on_target: { label: 'on target', tone: 'good' }, borderline: { label: 'borderline', tone: 'ok' }, fix: { label: 'fix', tone: 'bad' },
  variant: { label: 'variant', tone: 'variant' }, info: { label: 'measured', tone: 'note' }, note: { label: 'note', tone: 'note' }, not_measured: { label: 'not measured', tone: 'none' }
};
const inBand = (x, [lo, hi]) => (lo == null || x >= lo) && (hi == null || x <= hi);
const outBy = (x, [lo, hi]) => (lo != null && x < lo ? lo - x : hi != null && x > hi ? x - hi : 0);
// One value against a check: on target inside target, borderline inside borderline, fix beyond. Anything within the
// check's measuring margin of a line gets the benefit of the doubt (one rating better, flagged within_error).
export function rate(value, check, scalePct = 0) {
  if (value == null) return { rating: 'not_measured' };
  if (check.kind === 'variant') return { rating: 'variant' };
  if (check.kind === 'info') return { rating: 'info' };
  if (check.kind === 'note') return { rating: inBand(value, check.target) ? 'on_target' : 'note' };
  const base = check.margin ?? MEASURES[check.measure]?.margin ?? REP_MEASURES[check.measure]?.margin ?? 0;
  const margin = base + (MEASURES[check.measure]?.scaled ? Math.abs(value) * scalePct : 0);
  if (inBand(value, check.target)) return { rating: 'on_target' };
  const border = check.borderline ?? check.target;
  if (inBand(value, border)) return { rating: 'borderline', within_error: outBy(value, check.target) <= margin };
  if (outBy(value, border) <= margin) return { rating: 'borderline', within_error: true };
  return { rating: 'fix' };
}
const PENALTY = { borderline: 4, fix: 10 };
// A rep's 0-100: 100 less 4 for each borderline and 10 for each fix, times the check's weight (safety checks weigh 2).
export function scoreOf(rated) {
  let s = 100;
  for (const r of rated) s -= (PENALTY[r.rating] ?? 0) * (r.weight ?? 1);
  return Math.max(0, Math.min(100, Math.round(s)));
}
export const scoreWord = (n) => (n >= 90 ? 'Excellent' : n >= 80 ? 'Solid' : n >= 65 ? 'Good, with things to fix' : n >= 50 ? 'Needs work' : 'Needs a coach\'s eye');

const fmt = (x, unit) => {
  if (x == null) return '—';
  const d = unit === 'm/s' || unit === 's' || unit === 'm' ? 2 : unit === ':1' ? 1 : 0;
  const n = round(x, d);
  return unit === '°' ? `${n}°` : unit === '%' ? `${n}%` : unit === ':1' ? `${n}:1` : `${n} ${unit}`;
};
const bandText = (b, unit) => {
  const [lo, hi] = b;
  if (lo != null && hi != null) return `${fmt(lo, unit)} to ${fmt(hi, unit)}`;
  if (lo != null) return `${fmt(lo, unit)} or more`;
  return `${fmt(hi, unit)} or less`;
};

// The report from what was measured: every rep graded against the lift's checks (with the owner's numbers), scored, and
// put into words. measured: { view, reps: [{ n, values }], height_assumed, scale_mpp, fps, frames, seen, ... }.
// spec: the lift with its checks (the owner's references already applied). Same on the page and on the server.
export function report(spec, measured, { sources = {} } = {}) {
  const view = measured.view ?? 'side';
  const checks = spec.checks.filter((c) => c.view === view || c.view === 'any');
  const unmeasurable = spec.checks.filter((c) => c.view !== view && c.view !== 'any');
  const scalePct = measured.height_assumed ? 0.12 : 0.05;
  const reps = (measured.reps ?? []).map((r) => {
    const rated = checks.map((c) => {
      const value = r.values?.[c.key] ?? null;
      return { key: c.key, value, weight: c.weight ?? 1, ...rate(value, c, scalePct) };
    });
    return { n: r.n, values: r.values, moments: r.moments, rated, score: scoreOf(rated) };
  });
  const unitOf = (c) => c.unit ?? MEASURES[c.measure]?.unit ?? REP_MEASURES[c.measure]?.unit ?? '';
  const rows = checks.map((c) => {
    const cells = reps.map((r) => r.rated.find((x) => x.key === c.key));
    const got = cells.filter((x) => x && x.rating !== 'not_measured');
    const worst = c.kind === 'info' && got.length ? 'info' : c.kind === 'variant' && got.length ? 'variant' : got.reduce((w, x) => (rank(x.rating) > rank(w) ? x.rating : w), got.length ? 'on_target' : 'not_measured');
    const vals = got.map((x) => x.value);
    const unit = unitOf(c);
    const failing = got.filter((x) => x.rating === 'fix' || x.rating === 'borderline').map((x) => reps[cells.indexOf(x)].n);
    let conclusion;
    if (!got.length) conclusion = 'Not seen clearly enough to measure.';
    else if (c.kind === 'info') conclusion = `${c.works ?? 'Measured, not scored.'}${vals.length > 1 ? ` ${fmt(Math.min(...vals), unit)} to ${fmt(Math.max(...vals), unit)}.` : ''}`;
    else if (c.kind === 'variant') conclusion = `${c.variant_text ?? 'The same in every rep'}${vals.length > 1 ? ` (${fmt(Math.min(...vals), unit)} to ${fmt(Math.max(...vals), unit)})` : ''}.`;
    else if (c.kind === 'note') conclusion = worst === 'note' ? c.fault : (c.works ?? 'Within the norm.');
    else if (worst === 'on_target') conclusion = c.works ?? `Within ${bandText(c.target, unit)}.`;
    else conclusion = `${failing.length === got.length ? (got.length > 1 ? 'Every rep: ' : '') : `Rep ${failing.join(' and ')}: `}${c.fault} Aim for ${bandText(c.target, unit)}.`;
    return { key: c.key, label: c.label, unit, rating: worst, safety: (c.weight ?? 1) > 1, values: cells.map((x) => x?.value ?? null), ratings: cells.map((x) => x?.rating ?? 'not_measured'),
      within_error: got.some((x) => x.within_error), conclusion, target: c.target, borderline: c.borderline ?? null, norm: c.norm ?? bandText(c.target, unit), cue: c.cue, source: c.source ?? null, basis: c.basis ?? 'coaching' };
  });
  const scores = reps.map((r) => r.score);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const fixes = rows.filter((r) => r.rating === 'fix'), borders = rows.filter((r) => r.rating === 'borderline');
  const works = rows.filter((r) => r.rating === 'on_target' || r.rating === 'variant').map((r) => {
    const vals = r.values.filter((x) => x != null);
    return { label: r.label, result: vals.length ? (vals.length > 1 ? `${fmt(Math.min(...vals), r.unit)} to ${fmt(Math.max(...vals), r.unit)}` : fmt(vals[0], r.unit)) : '—', norm: r.norm, variant: r.rating === 'variant' };
  });
  // Three things for next time: the fixes first (safety first, then how many reps), then the borderlines.
  const order = (a, b) => (b.safety - a.safety) || (b.ratings.filter((x) => x === 'fix' || x === 'borderline').length - a.ratings.filter((x) => x === 'fix' || x === 'borderline').length);
  const next = [...fixes.sort(order), ...borders.filter((b) => !b.within_error).sort(order), ...borders.filter((b) => b.within_error).sort(order)].slice(0, 3)
    .map((r) => ({ key: r.key, title: r.cue?.title ?? r.label, text: `${r.cue?.text ?? ''}`.trim(), now: (() => { const vals = r.values.filter((x) => x != null); return vals.length ? `Now ${vals.length > 1 ? `${fmt(Math.min(...vals), r.unit)} to ${fmt(Math.max(...vals), r.unit)}` : fmt(vals[0], r.unit)}; aim for ${bandText(r.target, r.unit)}.` : ''; })() }));
  const pv = reps.map((r) => r.values.peak_v).filter((x) => x != null), mv = reps.map((r) => r.values.mean_v).filter((x) => x != null);
  const drop = pv.length > 1 ? Math.round(Math.max(0, (1 - pv[pv.length - 1] / Math.max(...pv)) * 100)) : null;
  const safety = rows.filter((r) => r.safety && r.rating !== 'not_measured');
  const verdict = !reps.length ? (measured.note ?? 'No reps were found.') : [
    `${scoreWord(avg)}${avg >= 80 ? ', repeatable technique' : ''}.`,
    safety.length ? (safety.every((r) => r.rating === 'on_target') ? ` The safety check${safety.length > 1 ? 's that matter' : ' that matters'} most from the ${view} pass${safety.length > 1 ? '' : 'es'}: ${safety.map((r) => r.label.toLowerCase()).join(', ')}.` : ` Look first at ${safety.filter((r) => r.rating !== 'on_target').map((r) => r.label.toLowerCase()).join(' and ')}: it's the safety check.`) : '',
    fixes.length ? ` To fix: ${fixes.map((r) => r.label.toLowerCase()).join(', ')}.` : '',
    borders.length ? ` Borderline: ${borders.map((r) => `${r.label.toLowerCase()}${r.within_error ? ' (within the measuring error)' : ''}`).join(', ')}.` : '',
    drop != null && drop >= 20 ? ` Peak speed fell ${drop}% by the last rep: a sign of fatigue.` : ''
  ].join('').trim();
  const angled = measured.camera?.angled;
  const how = [
    measured.tracked ? `Your joint markers were followed through ${measured.frames ?? '?'} frames with optical flow (Google's MediaPipe Pose stepped in where a marker was lost), here on the device; the video wasn't uploaded.`
      : `${measured.model ?? 'Google\'s MediaPipe Pose Landmarker'} found the body in ${measured.seen ?? '?'} of ${measured.frames ?? '?'} frames, here on the device; the video wasn't uploaded.`,
    `Filmed from the ${view}${angled ? ' at an angle, so angles are less reliable than face-on or side-on' : ''}. Angles from a single camera are good to about ${view === 'side' ? '3 to 6° for hips and knees and about 7° for arms' : '8° or more'} (Bini et al. 2024), so a value within that of a line isn't called a fault.`,
    `Distances and speeds are scaled from ${measured.height_assumed ? 'an assumed height of 1.70 m (enter the athlete\'s height for better numbers; about ±12%)' : `the athlete's height (${measured.height_m} m; about ±5%)`}. The bar is the hands: speed is the hands' speed, close to the bar's when the grip is solid.`,
    unmeasurable.length ? `Not measured from this view: ${[...new Set(unmeasurable.map((c) => c.label.toLowerCase()))].join(', ')}. Film from the ${view === 'side' ? 'front' : 'side'} for those.` : '',
    'The spine\'s curve isn\'t measured: the model has no points along the back. Torso lean is the shoulder-to-hip line.'
  ].filter(Boolean);
  return {
    lift: spec.key, label: spec.name, view, reps: reps.map((r) => ({ n: r.n, score: r.score, word: scoreWord(r.score), moments: r.moments, values: r.values })), average: avg,
    tiles: { reps: reps.length, average: avg, scores, fix: fixes.length, borderline: borders.length, mean_v: mv.length ? round(mv.reduce((a, b) => a + b, 0) / mv.length, 2) : null, peak_drop_pct: drop },
    verdict, rows, works, next, how,
    sources: [...new Set(rows.map((r) => r.source).filter(Boolean))].map((k) => ({ key: k, ...(sources[k] ?? { cite: k }) }))
  };
}
const rank = (r) => ({ not_measured: -1, on_target: 0, variant: 0, info: 0, note: 1, borderline: 2, fix: 3 }[r] ?? 0);

// The live readout for one frame: the lift's per-frame checks for this view, numbered as on the overlay.
export function liveAt(spec, measured, i) {
  const f = measured.series?.m?.[i];
  const view = measured.view;
  const live = (spec.live ?? []).map((k) => ({ key: k, ...MEASURES[k] })).filter((x) => x.label && (x.view === view || x.view === 'any'));
  return live.map((x, n) => ({ n: n + 1, key: x.key, label: x.label, unit: x.unit, value: f?.[x.key] == null ? null : round(f[x.key], x.unit === 'm' ? 2 : x.unit === 'cm' ? 1 : 0) }));
}
// Which phase frame i is in, for the phase strip: the rep it belongs to and the phase key.
export function phaseAt(spec, measured, i) {
  const t = measured.series?.t?.[i];
  if (t == null) return null;
  for (const r of measured.reps) {
    const mo = r.moments;
    if (t < (mo.pre ?? mo.start) || t > mo.end + 0.2) continue;
    for (const p of (spec.phases ?? []).filter((x) => !x.hidden)) if (mo[p.from] != null && mo[p.to] != null && t >= mo[p.from] && t <= mo[p.to]) return { rep: r.n, phase: p.key };
    return { rep: r.n, phase: null };
  }
  return null;
}
// ---------- Key moments ----------
// The joints drawn on a key moment (owner's ask: "ankles, knees, hips, shoulders, elbows, wrists, head").
export const JOINT_KEYS = ['nose', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'heelL', 'heelR', 'toeL', 'toeR', 'implement'];
// A value in plain words for the picture's caption.
export function momentText(key, x) {
  if (x == null) return null;
  const r = (v, d = 0) => round(Math.abs(v), d);
  switch (key) {
    case 'hip_below_knee': return x >= 0 ? `hip ${r(x, 1)} cm below the knee: below parallel` : `hip ${r(x, 1)} cm above the knee: above parallel`;
    case 'thigh': return Math.abs(x) < 3 ? 'thigh about parallel to the floor' : x > 0 ? `thigh ${r(x)}° above parallel` : `thigh ${r(x)}° below parallel`;
    case 'hip_shift': return x < 1.5 ? 'hips centred over the feet' : `hips ${r(x, 1)} cm off the centre line`;
    case 'hip_shift_dir': return Math.abs(x) < 1.5 ? 'hips centred' : `hips shifted ${r(x, 1)} cm toward the ${x > 0 ? 'right' : 'left'} of the picture`;
    case 'knees_vs_feet': return x < -1.5 ? `knees ${r(x, 1)} cm inside the feet (caving in)` : x > 1.5 ? `knees ${r(x, 1)} cm outside the feet` : 'knees in line with the feet';
    case 'heel': return x < 1 ? 'heels flat' : `heels ${r(x, 1)} cm off the floor`;
    case 'torso': return `torso ${r(x)}° ${x >= 0 ? 'forward' : 'back'} from vertical`;
    case 'shin': return `shin ${r(x)}° ${x >= 0 ? 'forward' : 'back'} from vertical`;
    case 'knee': return `knee ${r(x)}°`;
    case 'hip': return `hip ${r(x)}°`;
    case 'elbow': return `elbow ${r(x)}°${x >= 168 ? ', locked' : ''}`;
    case 'lead_knee': return `front knee ${r(x)}°${x >= 168 ? ', firm' : ''}`;
    case 'back_knee': return `back knee ${r(x)}°`;
    case 'trunk_tilt': return `trunk ${r(x)}° from vertical`;
    case 'throw_elbow': return `elbow ${r(x)}°`;
    case 'arm_up': return `arm ${r(x)}° from the trunk`;
    case 'stride_now': return `feet ${r(x)}% of height apart`;
    case 'hand_height': return `hand at ${r(x)}% of height`;
    case 'bar_midfoot': return Math.abs(x) < 2 ? 'bar over the midfoot' : `bar ${r(x, 1)} cm ${x > 0 ? 'toward the toes' : 'toward the heels'}`;
    default: { const m = MEASURES[key]; return m ? `${m.label.toLowerCase()} ${m.unit === '°' ? `${r(x)}°` : `${round(x, 1)} ${m.unit}`}` : null; }
  }
}
// Every rep's key moments for the lift (spec.moments, from services/lifts.js): the frame, the measures for this view
// (median of the frame and its neighbours) rated against the lift's check at that moment where there is one, what the
// other view would add, and the body points for the picture. measured: measureLift's answer (series.p kept).
export function keyMomentsOf(spec, measured) {
  const view = measured.view;
  const out = [];
  for (const rep of measured.reps ?? []) {
    for (const km of spec.moments ?? []) {
      const i = rep.idx?.[km.at];
      if (i == null) continue;
      const keys = [...new Set([...(view === 'side' ? km.side : km.front), ...(view === 'front' && km.front.includes('hip_shift') ? ['hip_shift_dir'] : [])])];
      const values = keys.map((key) => {
        const xs = [];
        for (let j = Math.max(0, i - 1); j <= Math.min(measured.series.m.length - 1, i + 1); j++) if (Number.isFinite(measured.series.m[j]?.[key])) xs.push(measured.series.m[j][key]);
        const value = xs.length ? round(median(xs), MEASURES[key]?.unit === '°' ? 0 : 1) : null;
        const check = (spec.checks ?? []).find((c) => c.measure === key && c.at === km.at && c.kind !== 'info');
        const rated = check && value != null ? rate(value, check, measured.height_assumed ? 0.12 : 0.05) : null;
        return { key, label: MEASURES[key]?.label ?? key, unit: MEASURES[key]?.unit ?? '', value, text: momentText(key, value), rating: rated?.rating ?? (value == null ? 'not_measured' : 'info'), norm: check?.norm ?? null };
      }).filter((x) => x.value != null);
      const other = (view === 'side' ? km.front : km.side).filter((k) => !keys.includes(k)).map((k) => MEASURES[k]?.label ?? k);
      out.push({ rep: rep.n, key: km.key, label: km.label, about: km.about, at: km.at, i, t: measured.series.t[i], values, needs_other_view: [...new Set(other)], other_view: view === 'side' ? 'front' : 'side', points: measured.series.p?.[i] ?? null });
    }
  }
  return out;
}
// What gets saved: the reps' values and moments and a light series for the graph (no picture, no video). With key
// moments, each moment's numbers and the joints at that one frame (as fractions of the picture), so the saved
// analysis can draw the stick figure again; never a photo.
export function toSave(measured, { points = 240, moments = null, size = null } = {}) {
  const { t, bar } = measured.series;
  const step = Math.max(1, Math.ceil(t.length / points));
  const graph = [];
  for (let i = 0; i < t.length; i += step) graph.push([round(t[i], 3), round(bar[i], 3)]);
  const norm = (p) => (p && size?.w && size?.h ? Object.fromEntries(JOINT_KEYS.filter((k) => p[k]).map((k) => [k, [round(p[k][0] / size.w, 3), round(p[k][1] / size.h, 3)]])) : null);
  return { view: measured.view, camera: measured.camera, side: measured.side, ...(measured.tracked ? { tracked: true } : {}), fps: measured.fps, frames: measured.frames, seen: measured.seen, duration_s: measured.duration_s,
    height_m: measured.height_m, height_assumed: measured.height_assumed, reps: measured.reps.map((r) => ({ n: r.n, values: r.values, moments: r.moments, ...(r.result ? { result: r.result } : {}) })), graph,
    ...(moments ? { aspect: size?.w && size?.h ? round(size.w / size.h, 3) : null, key_moments: moments.slice(0, 40).map((k) => ({ rep: k.rep, key: k.key, label: k.label, t: round(k.t, 3), values: Object.fromEntries(k.values.map((x) => [x.key, x.value])), points: norm(k.points) })) } : {}) };
}
