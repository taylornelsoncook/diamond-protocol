// Mobile Coach (December 13): the joint markers followed through a clip (public/js/marker-track.js), the device check
// and the iPhone line, the key moments of each exercise (lift-analyze.js keyMomentsOf: the bottom of a squat with its
// depth, hip shift from the front), the general analysis for exercises with no researched norm, the exercise drop-down
// the server answers (services/lifts.js), and saving a check against an exercise with its key moments.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { MARKER_KEYS, seedFrom, missing, refill, toFrame, trackingNote, deviceVerdict, NOTICE } from '../public/js/marker-track.js';
import { measureLift, keyMomentsOf, toSave, momentText, report } from '../public/js/lift-analyze.js';
import { specFor, analysisFor, LIFT_KEYS } from '../src/services/lifts.js';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { resetRateLimits } from '../src/services/security.js';

// ---------- A made-up squat, side-on or face-on ----------
const PX = 300, FLOOR = 900, FPS = 30;
const rad = (d) => (d * Math.PI) / 180;
const lerp = (a, b, x) => a + (b - a) * Math.max(0, Math.min(1, x));
function pose({ shin = 0, knee = 178, trunk = 0, front = false, shift = 0 }) {
  const up = (p, len, ang) => [p[0] + Math.sin(rad(ang)) * len * PX, p[1] - Math.cos(rad(ang)) * len * PX];
  const ankle = [500, FLOOR - 0.08 * PX];
  const kneeP = up(ankle, 0.43, shin);
  const hip = up(kneeP, 0.43, shin - (180 - knee));
  const sh = up(hip, 0.5, trunk);
  const nose = up(sh, 0.22, trunk);
  const elb = up(sh, 0.3, 150), wri = [sh[0] - 0.05 * PX, sh[1]];
  const heel = [ankle[0] - 0.05 * PX, FLOOR], toe = [ankle[0] + 0.15 * PX, FLOOR];
  const pt = (p) => [p[0], p[1], 0.95];
  if (!front) {
    const far = (p) => [p[0] + 4, p[1], 0.3];
    return { nose: pt(nose), shoulderL: pt(sh), shoulderR: far(sh), elbowL: pt(elb), elbowR: far(elb), wristL: pt(wri), wristR: far(wri), hipL: pt(hip), hipR: far(hip),
      kneeL: pt(kneeP), kneeR: far(kneeP), ankleL: pt(ankle), ankleR: far(ankle), heelL: pt(heel), heelR: far(heel), toeL: pt(toe), toeR: far(toe) };
  }
  const side = (dx, p, s = 0) => [500 + (dx + s) * PX, p[1], 0.95];
  return { nose: side(0, nose, shift), shoulderL: side(-0.2, sh, shift), shoulderR: side(0.2, sh, shift), elbowL: side(-0.25, elb), elbowR: side(0.25, elb), wristL: side(-0.25, wri), wristR: side(0.25, wri),
    hipL: side(-0.15, hip, shift), hipR: side(0.15, hip, shift), kneeL: side(-0.15, kneeP), kneeR: side(0.15, kneeP), ankleL: side(-0.15, ankle), ankleR: side(0.15, ankle),
    heelL: side(-0.15, heel), heelR: side(0.15, heel), toeL: side(-0.15, toe), toeR: side(0.15, toe) };
}
// Two squats to bottomKnee (56° is below parallel, 110° well above), the hips drifting `shift` metres sideways at the bottom.
function squats(bottomKnee = 56, { front = false, shift = 0 } = {}) {
  const frames = [];
  for (let i = 0; i < Math.round(3 * 2 * FPS) + FPS / 2; i++) {
    const t = i / FPS, r = t % 3;
    const d = r < 0.4 ? 0 : r < 1.6 ? (r - 0.4) / 1.2 : r < 2.6 ? 1 - (r - 1.6) / 1.0 : 0;
    frames.push({ t, p: pose({ knee: lerp(178, bottomKnee, d), shin: lerp(0, 30, d), trunk: lerp(2, 40, d), front, shift: shift * d }) });
  }
  return frames;
}
const ctx0 = { db: { get: () => null, all: () => [] } };

// ---------- The markers ----------
test('the markers: placed from the model, the missing ones listed, lost ones picked up from the model', () => {
  const p = pose({});
  const seeds = seedFrom(p);
  assert.equal(Object.keys(seeds).length, 13);
  assert.deepEqual(seeds.kneeL, [p.kneeL[0], p.kneeL[1]]);
  assert.deepEqual(missing({ ...seeds, wristR: undefined }), ['wristR']);
  // the flow lost the left knee: the model has it (visible), so it comes back; the far wrist is barely seen, so it stays lost
  const tracked = { ...seeds, kneeL: null, wristR: null };
  const model = { ...p, wristR: [1, 2, 0.2] };
  const r = refill(tracked, model);
  assert.deepEqual(r.refilled, ['kneeL']);
  assert.deepEqual(r.points.kneeL, [p.kneeL[0], p.kneeL[1]]);
  assert.equal(r.points.wristR, null);
});

test('a tracked frame in the analysis\'s shape: the feet follow the tracked ankle, or are set from the shin', () => {
  const p = pose({});
  const moved = Object.fromEntries(MARKER_KEYS.map((k) => [k, [p[k][0] + 10, p[k][1] + 5]]));
  const f = toFrame(moved, p);
  assert.deepEqual(f.ankleL.slice(0, 2), [p.ankleL[0] + 10, p.ankleL[1] + 5]);
  assert.deepEqual(f.heelL.slice(0, 2), [p.heelL[0] + 10, p.heelL[1] + 5]);   // the model's heel, moved with the ankle
  assert.equal(f.kneeL[2], 0.95);                                             // the model's visibility for that joint
  const alone = toFrame(moved, null);
  assert.ok(alone.heelL[1] > alone.ankleL[1] && alone.toeL[1] > alone.ankleL[1]);
  assert.equal(toFrame({}, p), p);                                            // no markers at all: the model's frame
  const note = trackingNote([{ source: Object.fromEntries(MARKER_KEYS.map((k, i) => [k, i < 10 ? 'flow' : i < 12 ? 'model' : 'none'])) }]);
  assert.deepEqual([note.flow, note.model, note.none], [77, 15, 8]);
  assert.match(note.text, /followed through 1 frames/);
});

test('the iPhone line: everyone sees it; iOS before 16.4 or no SIMD can\'t run the tracker; a slow device is told', () => {
  assert.match(NOTICE, /iPhone 14 or newer/);
  assert.match(NOTICE, /iPhone 13 and older/);
  const ios = (v) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${v} like Mac OS X) AppleWebKit/605.1.15`;
  assert.equal(deviceVerdict({ ua: ios('15_7') }).level, 'unsupported');
  assert.match(deviceVerdict({ ua: ios('16_3') }).text, /iOS 16\.4 or newer/);
  assert.equal(deviceVerdict({ ua: ios('16_4') }).level, 'ok');
  assert.equal(deviceVerdict({ ua: ios('17_5'), frameMs: 800 }).level, 'slow');
  assert.equal(deviceVerdict({ ua: ios('18_1'), frameMs: 40 }).level, 'ok');
  assert.equal(deviceVerdict({ ua: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120', simd: false }).level, 'unsupported');
});

// ---------- Key moments ----------
test('a back squat side-on: the bottom is pictured with how low they got, below or above parallel', () => {
  const spec = specFor(ctx0, 'back_squat', {});
  assert.ok(spec.moments.some((m) => m.key === 'bottom'));
  const deep = measureLift(squats(56), spec, { heightM: 1.75 });
  assert.ok(deep.ok, deep.note);
  const km = keyMomentsOf(spec, deep);
  const bottoms = km.filter((k) => k.key === 'bottom');
  assert.equal(bottoms.length, deep.reps.length);
  const depth = bottoms[0].values.find((x) => x.key === 'hip_below_knee');
  assert.ok(depth.value > 0, `hip below the knee: ${depth.value}`);
  assert.match(depth.text, /below parallel/);
  assert.ok(bottoms[0].values.some((x) => x.key === 'knee'));
  assert.ok(bottoms[0].points.hipL && bottoms[0].points.kneeL);
  assert.ok(bottoms[0].needs_other_view.some((x) => /hip/i.test(x)), 'hip shift needs the front view');
  const shallow = keyMomentsOf(spec, measureLift(squats(115), spec, { heightM: 1.75 })).find((k) => k.key === 'bottom');
  const sd = shallow.values.find((x) => x.key === 'hip_below_knee');
  assert.ok(sd.value < 0);
  assert.match(sd.text, /above parallel/);
});

test('a back squat from the front: hip shift at the bottom, and which way', () => {
  const spec = specFor(ctx0, 'back_squat', {});
  const m = measureLift(squats(70, { front: true, shift: 0.06 }), spec, { heightM: 1.75 });
  assert.ok(m.ok, m.note);
  assert.equal(m.view, 'front');
  const bottom = keyMomentsOf(spec, m).find((k) => k.key === 'bottom');
  const shift = bottom.values.find((x) => x.key === 'hip_shift');
  const dir = bottom.values.find((x) => x.key === 'hip_shift_dir');
  assert.ok(shift.value > 2, `shift ${shift.value} cm`);
  assert.ok(dir.value > 0);
  assert.match(dir.text, /right of the picture/);
  assert.equal(momentText('hip_shift', 0.5), 'hips centred over the feet');
});

test('an exercise with no researched norm is measured at its key moments, not graded', () => {
  assert.deepEqual(analysisFor('Barbell Back Squat', 'squat'), { lift: 'back_squat', match: 'name' });
  assert.deepEqual(analysisFor('Box jump', 'jump'), { lift: 'move_jump', match: 'general' });
  assert.equal(analysisFor('Hang Power Clean', null).match, 'same');
  assert.equal(analysisFor('Plank', null).lift, 'move_other');
  assert.ok(LIFT_KEYS.includes('move_squat'));
  const spec = specFor(ctx0, 'move_squat', {});
  assert.ok(spec.generic);
  const m = measureLift(squats(70), spec, { heightM: 1.75 });
  assert.ok(m.ok, m.note);
  assert.ok(m.reps.length >= 1);
  const km = keyMomentsOf(spec, m);
  assert.ok(km.some((k) => k.key === 'far' && k.values.some((x) => x.key === 'knee')));
  const rep = report(spec, m, {});
  assert.ok(rep.rows.every((r) => !['fix', 'borderline'].includes(r.rating)), 'nothing graded');
});

test('what is saved: the joints at each key moment as fractions of the picture, never a picture', () => {
  const spec = specFor(ctx0, 'back_squat', {});
  const m = measureLift(squats(56), spec, { heightM: 1.75 });
  const km = keyMomentsOf(spec, m);
  const out = toSave(m, { moments: km, size: { w: 1000, h: 1000 } });
  assert.equal(out.aspect, 1);
  assert.equal(out.key_moments.length, km.length);
  const b = out.key_moments.find((k) => k.key === 'bottom');
  assert.ok(b.values.hip_below_knee > 0);
  for (const [x, y] of Object.values(b.points)) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
  assert.equal(JSON.stringify(out).includes('data:image'), false);
});

// ---------- The server ----------
let app, base, coach, maya, token;
const PW = 'correct-horse-battery';
before(async () => {
  resetRateLimits();
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley Brooks', password: PW, role: 'coach' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'coach@test.dev', password: PW }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  coach = async (method, path, body) => { const r = await fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  maya = (await coach('POST', '/v1/clients', { name: 'Maya Okafor', parent: { name: 'Ada Okafor', email: 'ada@example.com' } })).body;
  token = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', maya.id).access_token;
});
after(() => app.server.close());

test('the drop-down: every library exercise with what analyses it, the sprint tests, and the lift library', async () => {
  const ex = await coach('POST', '/v1/exercises', { name: 'Barbell Back Squat', category: 'Lower body', movement: 'squat' });
  assert.equal(ex.status, 201, JSON.stringify(ex.body));
  await coach('POST', '/v1/exercises', { name: 'Box Jump', category: 'Power', movement: 'jump' });
  const lib = await fetch(base + '/app/api/lifts', { headers: { 'x-client-token': token } }).then((r) => r.json());
  const squat = lib.exercises.find((e) => e.name === 'Barbell Back Squat');
  assert.deepEqual(squat.analysis, { lift: 'back_squat', match: 'name' });
  assert.equal(lib.exercises.find((e) => e.name === 'Box Jump').analysis.lift, 'move_jump');
  assert.deepEqual(lib.sprints.map((s) => s.key).sort(), ['acceleration', 'cod', 'top_speed']);
  assert.ok(lib.sprints[0].positions[0].label);
  assert.ok(lib.general.some((g) => g.key === 'move_other'));
  assert.ok(lib.lifts.find((l) => l.key === 'back_squat').moments.some((m) => m.key === 'bottom'));
});

test('saving a check against a library exercise keeps the exercise and the key moments', async () => {
  const exId = (await coach('GET', '/v1/exercises')).body.data.find((e) => e.name === 'Barbell Back Squat').id;
  const spec = specFor(ctx0, 'back_squat', {});
  const m = measureLift(squats(56), spec, { heightM: 1.75 });
  const measured = toSave(m, { moments: keyMomentsOf(spec, m), size: { w: 1080, h: 1920 } });
  assert.equal((await coach('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'back_squat', exercise_id: 'nope', measured })).status, 400);
  const s = await coach('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'back_squat', exercise_id: exId, measured, title: 'Top set' });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  assert.equal(s.body.lift_name, 'Barbell Back Squat');
  assert.equal(s.body.analysed_as, 'Back squat');
  const a = (await coach('GET', `/v1/lift-analyses/${s.body.id}`)).body;
  assert.equal(a.measured.aspect, 0.563);
  const bottom = a.measured.key_moments.find((k) => k.key === 'bottom');
  assert.ok(bottom.values.hip_below_knee > 0 && bottom.points.kneeL);
  assert.ok(a.moments.some((x) => x.key === 'bottom'));
  // a general analysis (no norm): saved and listed as measured
  const g = await fetch(`${base}/app/api/lift-analyses`, { method: 'POST', headers: { 'x-client-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ lift: 'move_squat', measured: toSave(measureLift(squats(70), specFor(ctx0, 'move_squat', {}), {})) }) });
  assert.equal(g.status, 201);
  assert.equal((await g.json()).general, true);
});
