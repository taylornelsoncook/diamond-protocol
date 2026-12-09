// Lift analysis on the server (services/lifts.js): the library, saving what the page measured (numbers only), the
// report graded on read with the owner's bands, a coach's note, the athlete app's side, who may do what, the family
// export; and the sprint report the same screens show for sprint clips.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { resetRateLimits } from '../src/services/security.js';
import { reportOf } from '../src/services/sprint.js';

let app, base, owner, coach, desk, maya, token;
const PW = 'correct-horse-battery';
async function staff(email) {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}
const athlete = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'x-client-token': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
// What the page measured for three push-press reps: the elbows short of lockout in every rep (borderline), the lowering
// too fast (fix), the rest on target.
const rep = (n, extra = {}) => ({ n, values: { dip_knee: 130, torso_dip: 2, heel_dip: 0, knee_top: 176, elbow_lock: 165, arm_top: 2, bar_midfoot_top: -3, torso_top: 4, forearm_rack: 4, lower_s: 0.8, up_s: 0.5, peak_v: 1.1 - n * 0.1, mean_v: 0.73, velocity_drop: n === 3 ? 21 : 0, ...extra }, moments: { start: n * 2, end: n * 2 + 1.8 } });
const measured = { view: 'side', camera: { view: 'side', ratio: 0.1, angled: false }, fps: 30, frames: 450, seen: 450, duration_s: 15, height_m: 1.78, height_assumed: false, reps: [rep(1), rep(2), rep(3)], graph: [[0, 1.4], [1, 2.0], [2, 1.4]] };

before(async () => {
  resetRateLimits();
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia Owner', password: PW });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley Brooks', password: PW, role: 'coach' });
  createUser(app.ctx, { email: 'desk@test.dev', name: 'Dana Desk', password: PW, role: 'front_desk' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  owner = await staff('owner@test.dev'); coach = await staff('coach@test.dev'); desk = await staff('desk@test.dev');
  maya = (await coach('POST', '/v1/clients', { name: 'Maya Okafor', parent: { name: 'Ada Okafor', email: 'ada@example.com' } })).body;
  token = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', maya.id).access_token;
});
after(() => app.server.close());

test('the library lists the lifts with sources; front desk has no part; only the owner changes bands', async () => {
  const lib = await coach('GET', '/v1/lifts');
  assert.equal(lib.status, 200);
  assert.ok(lib.body.lifts.some((l) => l.key === 'snatch') && lib.body.lifts.some((l) => l.key === 'back_squat'));
  const pp = lib.body.lifts.find((l) => l.key === 'push_press');
  assert.ok(pp.checks.find((c) => c.key === 'elbow_lock').source);
  assert.equal((await desk('GET', '/v1/lifts')).status, 403);
  assert.equal((await coach('PATCH', '/v1/lifts/references', { references: { push_press: { elbow_lock: { target: [165, 180] } } } })).status, 403);
  assert.equal((await owner('PATCH', '/v1/lifts/references', { references: { push_press: { elbow_lock: { target: [190, 170] } } } })).status, 400);
  assert.equal((await owner('PATCH', '/v1/lifts/references', { references: { nope: {} } })).status, 400);
});

test('a coach saves an analysis: graded on read, the report in words, re-graded when the owner moves a band', async () => {
  const s = await coach('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'push_press', measured: { ...measured, extra: 'x', reps: measured.reps.map((r) => ({ ...r, values: { ...r.values, not_a_check: 5 } })) }, title: '3 × 50 kg' });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  const a = s.body;
  assert.deepEqual([a.reps, a.lift_name, a.view], [3, 'Push press', 'side']);
  const row = (k) => a.report.rows.find((r) => r.key === k);
  assert.equal(row('lower_s').rating, 'fix');
  assert.equal(row('elbow_lock').rating, 'borderline');
  assert.equal(row('dip_knee').rating, 'variant');
  assert.equal(row('velocity_drop').rating, 'note');
  assert.deepEqual(a.report.next.map((x) => x.key).slice(0, 2), ['lower_s', 'elbow_lock']);
  assert.ok(a.scores.every((x) => x === 86), JSON.stringify(a.scores));
  assert.equal(a.report.reps[0].values.not_a_check, undefined, 'only the lift\'s own keys are kept');
  // the owner says 165° is a lockout for them: every saved rep is re-graded
  assert.equal((await owner('PATCH', '/v1/lifts/references', { references: { push_press: { elbow_lock: { target: [164, 180], borderline: [158, 180] } } } })).status, 200);
  const again = (await coach('GET', `/v1/lift-analyses/${a.id}`)).body;
  assert.equal(again.report.rows.find((r) => r.key === 'elbow_lock').rating, 'on_target');
  assert.ok(again.scores.every((x) => x === 90));
  assert.equal((await owner('PATCH', '/v1/lifts/references', { reset: true })).status, 200);
  // bad input
  assert.equal((await coach('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'curl', measured })).status, 400);
  assert.equal((await coach('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'push_press', measured: { ...measured, reps: [] } })).status, 400);
  assert.equal((await desk('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'push_press', measured })).status, 403);
  // a note goes to the athlete as a coach message
  const n = await coach('POST', `/v1/lift-analyses/${a.id}/review`, { note: 'Slow the lowering to 2 seconds.' });
  assert.equal(n.status, 200);
  assert.ok(app.ctx.db.get(`SELECT 1 FROM coach_messages WHERE client_id = ? AND body LIKE 'Lift check, push press%'`, maya.id));
  const list = (await coach('GET', `/v1/clients/${maya.id}/lift-analyses`)).body.data;
  assert.equal(list[0].review_note, 'Slow the lowering to 2 seconds.');
});

test('the athlete checks a lift in the app, sees the coach\'s note, and the family export carries the numbers', async () => {
  const s = await athlete('POST', '/app/api/lift-analyses', { lift: 'back_squat', measured: { ...measured, reps: [{ values: { depth: -4, torso_bottom: 38, torso_rise: 3, bar_path: 4, heel_bottom: 0, knee_top: 176, lower_s: 1.8, mean_v: 0.6 } }] } });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  assert.equal(s.body.by_kind, 'athlete');
  assert.equal(s.body.report.rows.find((r) => r.key === 'depth').rating, 'on_target');
  const mine = (await athlete('GET', '/app/api/lift-analyses')).body.data;
  assert.equal(mine.length, 2);
  const other = (await coach('POST', '/v1/clients', { name: 'Theo Park' })).body;
  const theirs = (await coach('POST', `/v1/clients/${other.id}/lift-analyses`, { lift: 'deadlift', measured })).body;
  assert.equal((await athlete('GET', `/app/api/lift-analyses/${theirs.id}`)).status, 404);
  assert.equal((await athlete('DELETE', `/app/api/lift-analyses/${theirs.id}`)).status, 404);
  const exp = (await owner('GET', `/v1/families/${maya.family.id}/export`)).body;
  const kid = JSON.stringify(exp);
  assert.match(kid, /lift_checks/);
  assert.match(kid, /Slow the lowering/);
  assert.equal((await athlete('DELETE', `/app/api/lift-analyses/${s.body.id}`)).status, 200);
});

test('the owner adds the lifts to the exercise library once', async () => {
  assert.equal((await coach('POST', '/v1/lifts/add-to-library')).status, 403);
  const r = await owner('POST', '/v1/lifts/add-to-library');
  assert.equal(r.status, 200);
  assert.ok(r.body.count >= 20);
  const e = app.ctx.db.get(`SELECT * FROM exercises WHERE name = 'Back squat'`);
  assert.equal(e.movement, 'squat');
  assert.equal((await owner('POST', '/v1/lifts/add-to-library')).body.count, 0);
  assert.ok((await coach('GET', '/v1/lifts')).body.lifts.find((l) => l.key === 'back_squat').exercise_id);
});

test('the sprint report: a score, ratings per step, three things and how it was measured', () => {
  const m = (measure, label, value, target, a, b, grade, cue = null) => ({ measure, label, value, target, a, b, grade, cue });
  const a = { steps: 2, marked: 4, suggested: 4, total: 11, calibrated: false, timing: { contact_s: 0.11, step_rate_hz: 4.5 }, breakdown: null,
    positions: [
      { step: 1, position: 'toe_off', label: 'Toe-off', cue: '"Step over the knee"', measures: [m('thigh_separation', 'Thigh separation', 88, 90, 12, 25, 'A'), m('stance_knee', 'Stance knee', 178, 155, 10, 20, 'C', 'The stance knee is straighter than the reference.')] },
      { step: 2, position: 'toe_off', label: 'Toe-off', cue: '"Step over the knee"', measures: [m('thigh_separation', 'Thigh separation', 92, 90, 12, 25, 'A'), m('stance_knee', 'Stance knee', 168, 155, 10, 20, 'B', 'The stance knee is straighter than the reference.')] }
    ] };
  const r = reportOf({ kind: 'top_speed', capture_fps: 240, file_fps: 30 }, a);
  assert.ok(r.score > 0 && r.score < 100);
  const knee = r.rows.find((x) => x.measure === 'stance_knee');
  assert.deepEqual([knee.rating, knee.values], ['fix', [178, 168]]);
  assert.equal(r.next[0].title, 'Toe-off: stance knee');
  assert.ok(r.works.some((w) => w.label === 'Toe-off: thigh separation'));
  assert.match(r.how.join(' '), /3 to 6°/);
  assert.equal(reportOf({ kind: 'top_speed' }, { ...a, positions: [] }), null);
});
