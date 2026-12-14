// Sport skills in Mobile Coach (public/js/skill-analyze.js) on made-up pitches and swings: a stick figure seen side-on
// whose stride, knees, trunk and throwing hand move through known values, so the finder (contact at the fastest hand,
// the front foot landing, the top of a golf backswing), the values, the report, the session summary and the comparison
// table can be checked against what was drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureSkill, findActions, sessionOf, compareRows, strengthsAndFix } from '../public/js/skill-analyze.js';
import { report, keyMomentsOf, toSave, MEASURES, REP_MEASURES } from '../public/js/lift-analyze.js';
import { specFor, LIFT_KEYS, library } from '../src/services/lifts.js';
import { toFrame } from '../public/js/marker-track.js';

const PX = 350, FLOOR = 900, FPS = 60, H = 1.7;
const rad = (d) => (d * Math.PI) / 180;
const lerp = (a, b, x) => a + (b - a) * Math.max(0, Math.min(1, x));
const ramp = (t, t0, t1, a, b) => lerp(a, b, (t - t0) / (t1 - t0));
const sig = (x) => 1 / (1 + Math.exp(-x));
const spec = (key) => specFor({ db: { get: () => null } }, key, {});
// A leg with its knee at the angle asked (180° straight), the knee bending forward (+x).
function leg(hip, ankle, kneeDeg) {
  const d = Math.hypot(ankle[0] - hip[0], ankle[1] - hip[1]);
  const L = d / Math.sqrt(2 * (1 - Math.cos(rad(kneeDeg))));
  const m = [(hip[0] + ankle[0]) / 2, (hip[1] + ankle[1]) / 2];
  const h = Math.sqrt(Math.max(0, L * L - (d / 2) ** 2));
  let ux = -(ankle[1] - hip[1]) / d, uy = (ankle[0] - hip[0]) / d;
  if (ux < 0) { ux = -ux; uy = -uy; }
  return [m[0] + ux * h, m[1] + uy * h];
}
// One pitch (or several, `at` the release times): the left leg strides 80% of the height toward +x, lands at at-0.25 s
// with the knee at 138°, firms to 146° by release; the trunk tilts to 32° at release; the right hand whips through.
function pitchFrames({ at = [1.4], dur = 2.4, implement = false } = {}) {
  const frames = [], released = {};
  for (let i = 0; i < dur * FPS; i++) {
    const t = i / FPS;
    const r = at.find((x) => t < x + 1.2) ?? at[at.length - 1];   // this pitch's cycle: 1.2 s either side of release
    const back = [400, FLOOR];
    const lead = [t < r + 0.5 ? ramp(t, r - 0.6, r - 0.25, 420, 400 + 0.8 * H * PX) : ramp(t, r + 0.5, r + 1.1, 400 + 0.8 * H * PX, 420), FLOOR];
    const hip = [(back[0] + lead[0]) / 2, FLOOR - 0.53 * H * PX];
    const kLead = t < r - 0.25 ? 165 : ramp(t, r - 0.25, r, 138, 146);
    const tilt = t < r + 0.5 ? ramp(t, r - 0.25, r, 0, 32) : ramp(t, r + 0.5, r + 1.1, 32, 0);
    const sh = [hip[0] + Math.sin(rad(tilt)) * 0.5 * PX, hip[1] - Math.cos(rad(tilt)) * 0.5 * PX];
    const phi = -Math.PI * 0.9 + Math.PI * 1.4 * (sig((t - r) / 0.04) - sig((t - r - 0.7) / 0.15));
    const wR = [sh[0] + Math.cos(phi) * 0.55 * PX, sh[1] + Math.sin(phi) * 0.55 * PX];
    const eR = [sh[0] + Math.cos(phi + 0.3) * 0.3 * PX, sh[1] + Math.sin(phi + 0.3) * 0.3 * PX];
    const p = {
      nose: [sh[0] + 10, sh[1] - 0.12 * PX, 1], shoulderL: [sh[0] - 4, sh[1], 1], shoulderR: [sh[0] + 4, sh[1], 1],
      elbowL: [sh[0], sh[1] + 0.3 * PX, 1], wristL: [sh[0] + 10, sh[1] + 0.55 * PX, 1], elbowR: [...eR, 1], wristR: [...wR, 1],
      hipL: [hip[0] - 3, hip[1], 1], hipR: [hip[0] + 3, hip[1], 1],
      kneeL: [...leg(hip, lead, kLead), 1], kneeR: [...leg(hip, back, 160), 1], ankleL: [...lead, 1], ankleR: [...back, 1],
      heelL: [lead[0] - 10, FLOOR + 5, 1], toeL: [lead[0] + 30, FLOOR + 5, 1], heelR: [back[0] - 10, FLOOR + 5, 1], toeR: [back[0] + 30, FLOOR + 5, 1]
    };
    // the ball leaves the hand at release, up and forward at 10°
    if (t >= r && !released[r]) released[r] = wR;
    const q = released[r];
    if (implement) p.implement = t < r ? [wR[0], wR[1]] : t < r + 0.2 ? [q[0] + (t - r) * 30 * PX * Math.cos(rad(10)), q[1] - (t - r) * 30 * PX * Math.sin(rad(10))] : null;
    frames.push({ t, p });
  }
  return frames;
}

test('the seven sport skills are in the lift library with sourced bands and key moments', () => {
  for (const key of ['baseball_swing', 'baseball_pitch', 'golf_swing', 'basketball_shot', 'tennis_serve', 'soccer_shot', 'lacrosse_shot']) {
    assert.ok(LIFT_KEYS.includes(key), key);
    const s = spec(key);
    assert.equal(s.pattern, 'skill');
    assert.ok(s.implement?.label, `${key} names its equipment`);
    assert.ok(s.moments.length >= 2, `${key} has key moments`);
    for (const ch of s.checks) {
      assert.ok(ch.measure in MEASURES || ch.measure in REP_MEASURES, `${key}.${ch.key} measures ${ch.measure}`);
      assert.ok(['published', 'coaching'].includes(ch.basis));
    }
    for (const k of s.key_numbers) assert.ok(s.checks.some((ch) => ch.key === k), `${key} key number ${k}`);
    assert.ok(s.checks.some((ch) => ch.levels), `${key} has youth and pro levels`);
  }
  const lib = library({ db: { get: () => null, all: () => [] } });
  assert.ok(lib.groups.includes('Sport skills'));
  assert.ok(lib.sources.escamilla2009 && lib.sources.vincent2015 && lib.sources.cabarkapa2021);
});

test('findActions keeps the fastest moment of each action, a gap apart', () => {
  const t = Array.from({ length: 300 }, (_, i) => i / 60);
  const speed = t.map((x) => 12 * Math.exp(-(((x - 1) / 0.05) ** 2)) + 10 * Math.exp(-(((x - 3.5) / 0.05) ** 2)) + 6 * Math.exp(-(((x - 3.9) / 0.05) ** 2)) + 0.5);
  const found = findActions(t, speed, { gap: 1.2, minSpeed: 3 });
  assert.deepEqual(found.map((i) => Math.round(t[i] * 10) / 10), [1, 3.5]);
});

test('a pitch: release at the fastest hand, the front foot landing, stride, knees and trunk', () => {
  const s = spec('baseball_pitch');
  const m = measureSkill(pitchFrames(), s, { heightM: H });
  assert.ok(m.ok);
  assert.equal(m.view, 'side');
  assert.equal(m.reps.length, 1);
  const r = m.reps[0];
  assert.equal(r.lead, 'left');
  assert.ok(Math.abs(r.moments.contact - 1.4) <= 0.05, `release at ${r.moments.contact}`);
  assert.ok(Math.abs(r.moments.foot_strike - 1.15) <= 0.08, `foot strike at ${r.moments.foot_strike}`);
  assert.ok(Math.abs(r.values.stride - 80) <= 6, `stride ${r.values.stride}`);
  assert.ok(Math.abs(r.values.lead_knee_fs - 138) <= 6, `front knee at landing ${r.values.lead_knee_fs}`);
  assert.ok(Math.abs(r.values.lead_knee_release - 146) <= 6, `front knee at release ${r.values.lead_knee_release}`);
  assert.ok(Math.abs(r.values.trunk_release - 32) <= 6, `trunk at release ${r.values.trunk_release}`);
  assert.ok(r.values.hand_speed > 8, `hand speed ${r.values.hand_speed}`);
  const rep = report(s, m, {});
  const row = (k) => rep.rows.find((x) => x.key === k);
  for (const k of ['stride', 'lead_knee_fs', 'lead_knee_release', 'trunk_release']) assert.equal(row(k).rating, 'on_target', k);
  const km = keyMomentsOf(s, m);
  assert.deepEqual(km.map((x) => x.key), ['foot_strike', 'release', 'finish']);
  assert.ok(km[0].values.some((x) => x.key === 'stride_now' && Math.abs(x.value - 80) <= 6));
});

test('the equipment is its own point: tracked apart from the hand, its speed and a ball\'s launch angle estimated', () => {
  const s = spec('baseball_pitch');
  const m = measureSkill(pitchFrames({ implement: true }), s, { heightM: H });
  const v = m.reps[0].values;
  assert.ok(v.implement_speed > 20, `ball speed ${v.implement_speed}`);
  const b = spec('basketball_shot');
  const mb = measureSkill(pitchFrames({ implement: true }), b, { heightM: H });
  assert.ok(Math.abs(mb.reps[0].values.launch_angle - 10) <= 4, `launch angle ${mb.reps[0].values.launch_angle}`);
  // the saved joints keep it, never as a hand
  const saved = toSave(m, { moments: keyMomentsOf(s, m), size: { w: 1280, h: 720 } });
  assert.ok(saved.key_moments.some((k) => k.points.implement), 'the equipment point is saved with the moments');
  // the flow's extra point goes through to the frame the analysis reads
  const f = toFrame({ nose: [1, 1], implement: [5, 6] }, null);
  assert.deepEqual(f.implement, [5, 6, 0.9]);
  const none = measureSkill(pitchFrames(), s, { heightM: H });
  assert.equal(none.reps[0].values.implement_speed, null, 'no equipment tapped: nothing guessed');
});

test('a session of pitches: numbered, best and worst with the difference, halves, streak, made and missed', () => {
  const s = spec('baseball_pitch');
  const m = measureSkill(pitchFrames({ at: [1.4, 3.8, 6.2, 8.6], dur: 9.6 }), s, { heightM: H });
  assert.equal(m.reps.length, 4);
  m.reps[2].values.lead_knee_release = 118; m.reps[2].values.trunk_release = 10;   // a bad one
  m.reps.forEach((r, i) => { r.result = i === 2 ? 'missed' : 'made'; });
  const rep = report(s, m, {});
  const ses = sessionOf(s, rep, m);
  assert.equal(ses.count, 4);
  assert.equal(ses.worst.n, 3);
  assert.ok(ses.best.score > ses.worst.score);
  assert.ok(/on pitch \d against .* on pitch 3/.test(ses.difference.text), ses.difference.text);
  assert.deepEqual(ses.halves && [ses.halves.size], [2]);
  assert.deepEqual(ses.made, { made: 3, marked: 4 });
  assert.equal(ses.streak, 2);
  assert.equal(ses.reps[0].numbers.length, 3);
  const cmp = compareRows(s, rep);
  const stride = cmp.find((x) => x.key === 'stride');
  assert.equal(stride.color, 'green');
  assert.match(stride.pro, /85%/);
  const sf = strengthsAndFix(rep);
  assert.ok(sf.strong.length >= 1 && sf.fix);
});

test('a golf swing: the top of the backswing, the takeaway and the tempo', () => {
  const s = spec('golf_swing');
  const frames = [];
  for (let i = 0; i < 3 * FPS; i++) {
    const t = i / FPS;
    // hands: still at address to 0.5 s, up to the top by 1.4 s (0.9 s back), down to impact at 1.7 s (0.3 s): 3:1
    const up = t < 0.5 ? 0 : t < 1.4 ? (t - 0.5) / 0.9 : t < 1.7 ? 1 - ((t - 1.4) / 0.3) ** 2 : -((t - 1.7) / 0.3);
    const hip = [500, 600], sh = [500 + Math.sin(rad(35)) * 175, 600 - Math.cos(rad(35)) * 175];
    const w = [sh[0] + 40 - up * 60, sh[1] + 190 - up * 330];
    const p = { nose: [sh[0] + 15, sh[1] - 60, 1], shoulderL: [sh[0] - 3, sh[1], 1], shoulderR: [sh[0] + 3, sh[1], 1], elbowL: [sh[0] + 20, sh[1] + 90, 1], elbowR: [sh[0] + 20, sh[1] + 90, 1],
      wristL: [...w, 1], wristR: [w[0] + 2, w[1] + 2, 1], hipL: [...hip, 1], hipR: [hip[0] + 2, hip[1], 1],
      kneeL: [...leg(hip, [520, FLOOR], 160), 1], kneeR: [...leg(hip, [470, FLOOR], 160), 1], ankleL: [520, FLOOR, 1], ankleR: [470, FLOOR, 1],
      heelL: [510, FLOOR, 1], toeL: [550, FLOOR, 1], heelR: [460, FLOOR, 1], toeR: [500, FLOOR, 1] };
    frames.push({ t, p });
  }
  const m = measureSkill(frames, s, { heightM: H });
  assert.equal(m.reps.length, 1, m.note);
  const v = m.reps[0].values;
  assert.ok(Math.abs(m.reps[0].moments.top - 1.4) <= 0.05, `top at ${m.reps[0].moments.top}`);
  assert.ok(Math.abs(v.tempo - 3) <= 0.8, `tempo ${v.tempo} (back ${v.backswing_s}, down ${v.downswing_s})`);
  assert.ok(Math.abs(v.spine_address - 35) <= 5, `spine ${v.spine_address}`);
  assert.ok(v.spine_kept <= 3);
});

test('nothing fast enough is no swing, said plainly', () => {
  const frames = pitchFrames().map((f) => ({ t: f.t, p: { ...f.p, wristR: f.p.wristL, elbowR: f.p.elbowL } }));
  const m = measureSkill(frames, spec('baseball_swing'), { heightM: H });
  assert.equal(m.reps.length, 0);
  assert.match(m.note, /No swing was found/);
});

test('every sport skill has three drills and its made-or-missed words for the player report', () => {
  for (const l of LIFT_KEYS.map(spec).filter((x) => x?.family === 'skill')) {
    assert.equal(l.drills?.length, 3, `${l.key} drills`);
    for (const d of l.drills) assert.ok(d.name && d.reps && d.why, `${l.key} drill fields`);
    assert.equal(l.results?.length, 2, `${l.key} results`);
    assert.ok(l.implement?.label, `${l.key} equipment`);
  }
});
