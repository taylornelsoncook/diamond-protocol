// Lift analysis engine (public/js/lift-analyze.js) on made-up lifts: a stick figure seen side-on (and face-on) moving
// through known angles, so the reps, phases, variant, values, ratings and report can be checked against what was drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureLift, report, rate, scoreOf, variantOf, guessLift, viewOf, toSave, liveAt, phaseAt, angleAt } from '../public/js/lift-analyze.js';
import { specFor, LIFT_KEYS, library } from '../src/services/lifts.js';

const PX = 300, FLOOR = 900, FPS = 30;
const rad = (d) => (d * Math.PI) / 180;
const lerp = (a, b, x) => a + (b - a) * Math.max(0, Math.min(1, x));
// A pose from angles (degrees): shin from vertical (+ knee forward), knee (180 straight), trunk lean (+ forward),
// upper arm from straight down (+ forward and up), elbow (180 straight). Facing right. Returns fromLandmarks' shape.
function pose({ shin = 0, knee = 178, trunk = 0, armU = 10, elbow = 170, wristAt = null, front = false }) {
  const up = (p, len, ang) => [p[0] + Math.sin(rad(ang)) * len * PX, p[1] - Math.cos(rad(ang)) * len * PX];   // ang from vertical-up, + forward
  const ankle = [500, FLOOR - 0.08 * PX];
  const kneeP = up(ankle, 0.43, shin);
  const thighDir = shin - (180 - knee);
  const hip = up(kneeP, 0.43, thighDir);
  const sh = up(hip, 0.5, trunk);
  const nose = up(sh, 0.22, trunk);
  const elb = up(sh, 0.3, 180 - armU);   // straight down is 180 from vertical-up
  const fore = 180 - armU - (180 - elbow);
  const wri = wristAt ? [sh[0] + wristAt[0] * PX, sh[1] - wristAt[1] * PX] : up(elb, 0.27, fore);
  const heel = [ankle[0] - 0.05 * PX, FLOOR], toe = [ankle[0] + 0.15 * PX, FLOOR];
  const pt = (p, vis = 0.95) => [p[0], p[1], vis];
  if (!front) {
    const far = (p) => [p[0] + 4, p[1], 0.3];
    return { nose: pt(nose), shoulderL: pt(sh), shoulderR: far(sh), elbowL: pt(elb), elbowR: far(elb), wristL: pt(wri), wristR: far(wri), hipL: pt(hip), hipR: far(hip),
      kneeL: pt(kneeP), kneeR: far(kneeP), ankleL: pt(ankle), ankleR: far(ankle), heelL: pt(heel), heelR: far(heel), toeL: pt(toe), toeR: far(toe) };
  }
  // Face-on: mirror the side figure's heights onto two sides 0.2 m either side of the centre.
  const side = (dx, p) => [500 + dx * PX, p[1], 0.95];
  return { nose: side(0, nose), shoulderL: side(-0.2, sh), shoulderR: side(0.2, sh), elbowL: side(-0.25, elb), elbowR: side(0.25, elb), wristL: side(-0.25, wri), wristR: side(0.25, wri),
    hipL: side(-0.15, hip), hipR: side(0.15, hip), kneeL: side(-0.15, kneeP), kneeR: side(0.15, kneeP), ankleL: side(-0.15, ankle), ankleR: side(0.15, ankle), heelL: side(-0.15, heel), heelR: side(0.15, heel), toeL: side(-0.15, toe), toeR: side(0.15, toe) };
}
function film(reps, rep, opts = {}) {
  const frames = [];
  const per = rep.length;
  for (let i = 0; i < Math.round(per * reps * FPS) + FPS / 2; i++) {
    const t = i / FPS;
    const r = Math.min(reps - 1, Math.floor(t / per));
    frames.push({ t, p: pose({ ...rep.at(t - r * per, r), front: opts.front }) });
  }
  return frames;
}
// A push press: stand, dip to 135° at the knee, drive, press to a locked overhead, hold, lower in `lower` seconds.
const pushPress = (lower = 0.9, dipKnee = 135) => ({ length: 1.9 + lower, at: (t) => {
  const dip = t < 0.3 ? 0 : t < 0.6 ? (t - 0.3) / 0.3 : t < 0.8 ? 1 - (t - 0.6) / 0.2 : 0;
  const press = t < 0.65 ? 0 : t < 1.0 ? (t - 0.65) / 0.35 : t < 1.4 ? 1 : t < 1.4 + lower ? 1 - (t - 1.4) / lower : 0;
  return { knee: lerp(178, dipKnee, dip), shin: lerp(0, 20, dip), trunk: 0, armU: lerp(40, 178, press), elbow: lerp(40, 179, press) };
} });
// A back squat just below parallel: the knee from 178° to 56° with the shin at 30° and the trunk at 40°.
const squat = (bottomKnee = 56, trunkBottom = 40) => ({ length: 3, at: (t) => {
  const d = t < 0.4 ? 0 : t < 1.6 ? (t - 0.4) / 1.2 : t < 2.6 ? 1 - (t - 1.6) / 1.0 : 0;
  return { knee: lerp(178, bottomKnee, d), shin: lerp(0, 30, d), trunk: lerp(2, trunkBottom, d), wristAt: [-0.05, 0] };
} });

test('every lift in the library has phases, checks with a measure, a band and a source, and a camera note', () => {
  assert.ok(LIFT_KEYS.length >= 20);
  for (const key of LIFT_KEYS.filter((k) => !k.startsWith('move_'))) {
    const s = specFor({ db: { get: () => null } }, key, {});
    assert.ok(s.phases.length >= 2, key);
    assert.ok(s.film && s.about && s.setup && s.look.length && s.cues.length, `${key} words`);
    for (const ch of s.checks) {
      assert.ok(ch.measure, `${key} ${ch.key}`);
      assert.ok(Array.isArray(ch.target), `${key} ${ch.key} target`);
      assert.ok(ch.source, `${key} ${ch.key} source`);
      for (const p of s.phases) assert.ok(p.from && p.to, `${key} phase ${p.key}`);
      if (ch.over && ch.over !== 'rep') assert.ok(s.phases.some((p) => p.key === ch.over), `${key} ${ch.key} phase ${ch.over}`);
    }
  }
});

test('angles: a right angle, straight, and the side view is told from the front', () => {
  assert.equal(Math.round(angleAt([0, 0], [1, 0], [0, 1])), 90);
  assert.equal(Math.round(angleAt([0, 0], [1, 0], [-1, 0])), 180);
  const side = film(1, pushPress()), front = film(1, pushPress(), { front: true });
  assert.equal(viewOf(side.map((f) => f.p)).view, 'side');
  assert.equal(viewOf(front.map((f) => f.p)).view, 'front');
});

test('a push press side-on: three reps, the dip, the variant, lockout on target and a fast lowering flagged', () => {
  const spec = specFor({ db: { get: () => null } }, 'push_press', {});
  const m = measureLift(film(3, pushPress(0.9)), spec, { heightM: 1.75 });
  assert.equal(m.ok, true);
  assert.equal(m.view, 'side');
  assert.equal(m.reps.length, 3);
  for (const r of m.reps) {
    assert.ok(Math.abs(r.values.dip_knee - 135) <= 6, `dip ${r.values.dip_knee}`);
    assert.ok(r.values.elbow_lock >= 172, `lockout ${r.values.elbow_lock}`);
    assert.ok(r.values.lower_s > 0.7 && r.values.lower_s < 1.2, `lower ${r.values.lower_s}`);
    assert.ok(r.values.peak_v > 1, `peak ${r.values.peak_v}`);
  }
  assert.deepEqual(variantOf(spec, m).lift, 'push_press');
  const rep = report(spec, m);
  const row = (k) => rep.rows.find((x) => x.key === k);
  assert.equal(row('dip_knee').rating, 'variant');
  assert.equal(row('elbow_lock').rating, 'on_target');
  assert.equal(row('lower_s').rating, 'fix');
  assert.equal(rep.next[0].key, 'lower_s');
  assert.ok(rep.reps.every((r) => r.score < 100 && r.score >= 80), JSON.stringify(rep.reps.map((r) => r.score)));
  assert.match(rep.verdict, /lowering time/);
  assert.ok(rep.works.some((w) => w.label === 'Elbow at lockout'));
  assert.ok(rep.how.some((x) => /spine/.test(x)));
  // what a side view can't see is named, not guessed
  assert.ok(rep.how.some((x) => /bar tilt/.test(x)));
  assert.equal(row('bar_tilt_top'), undefined);
  // the live readout and the phase strip
  const mid = m.reps[0].moments;
  const i = Math.round(((mid.dip_bottom ?? 0.6)) * FPS);
  assert.equal(phaseAt(spec, m, i)?.phase, 'dip');
  assert.ok(liveAt(spec, m, i).find((x) => x.key === 'knee').value < 150);
  // what is saved is numbers only, and grades the same on the server
  const saved = toSave(m);
  assert.equal(JSON.stringify(saved).includes('"p"'), false);
  assert.deepEqual(report(spec, saved).reps.map((r) => r.score), rep.reps.map((r) => r.score));
});

test('a strict press is recognised by straight legs; slow, controlled lowering passes', () => {
  const spec = specFor({ db: { get: () => null } }, 'push_press', {});
  const m = measureLift(film(2, pushPress(1.7, 177)), spec, { heightM: 1.75 });
  assert.equal(m.reps.length, 2);
  assert.equal(variantOf(spec, m).lift, 'strict_press');
  const strict = specFor({ db: { get: () => null } }, 'strict_press', {});
  const rep = report(strict, measureLift(film(2, pushPress(1.7, 177)), strict, { heightM: 1.75 }));
  assert.equal(rep.rows.find((r) => r.key === 'dip_knee').rating, 'on_target');
  assert.equal(rep.rows.find((r) => r.key === 'lower_s').rating, 'on_target');
});

test('a back squat to parallel: depth on target; a shallow squat is a fix; front view reads the knees', () => {
  const spec = specFor({ db: { get: () => null } }, 'back_squat', {});
  const deep = report(spec, measureLift(film(2, squat()), spec, { heightM: 1.75 }));
  assert.equal(deep.reps.length, 2);
  assert.equal(deep.rows.find((r) => r.key === 'depth').rating, 'on_target');
  const shallow = report(spec, measureLift(film(2, squat(110)), spec, { heightM: 1.75 }));
  assert.equal(shallow.rows.find((r) => r.key === 'depth').rating, 'fix');
  const front = measureLift(film(2, squat(), { front: true }), spec, { heightM: 1.75 });
  assert.equal(front.view, 'front');
  const fr = report(spec, front);
  assert.equal(fr.rows.find((r) => r.key === 'knees_vs_feet').rating, 'on_target');
  assert.equal(fr.rows.find((r) => r.key === 'hip_shift').rating, 'on_target');
});

test('rating: the measuring error gives the benefit of the doubt; scores; the guess', () => {
  const ch = { measure: 'elbow', target: [168, 180], borderline: [160, 180] };
  assert.equal(rate(170, ch).rating, 'on_target');
  assert.equal(rate(164, ch).rating, 'borderline');
  assert.equal(rate(155, ch).rating, 'borderline');   // 5° under the borderline line: within the 7° margin
  assert.equal(rate(155, ch).within_error, true);
  assert.equal(rate(150, ch).rating, 'fix');
  assert.equal(scoreOf([{ rating: 'fix', weight: 1 }, { rating: 'borderline', weight: 1 }, { rating: 'borderline', weight: 2 }]), 78);
  const g = guessLift(film(1, pushPress()));
  assert.equal(g?.lift, 'push_press');
  assert.equal(guessLift(film(1, squat()))?.lift, 'back_squat');
});

test('the library answers every lift with its sources and the accuracy note', () => {
  const ctx = { db: { get: () => null, all: () => [] } };
  const lib = library(ctx);
  assert.equal(lib.lifts.length + lib.general.length, LIFT_KEYS.length);
  assert.ok(lib.sources.harbili2014.url);
  assert.match(lib.accuracy, /3 to 6°/);
});
