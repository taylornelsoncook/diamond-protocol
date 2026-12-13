// A max for every exercise (owner's asks, December 13: "put their maxes in for each exercise inside of a program and
// then it stays in their profile when they mark it as 'this is my max'"; "judge their maxes based off what they put in
// ... adjust their maxes for them ... even if it is for reps", with the owner's rep chart; "if they do better than that
// number adjust their max, don't worry about reps in reserve").
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { newId } from '../src/util.js';
import { DEFAULT_TABLE, estimate, repTable } from '../src/services/reptable.js';
import { exportFamily } from '../src/services/legal.js';

let app, base, coach, owner, desk, maya, token, squat, rdl, program, w1, w2, slotSquat, slotRdl, slotSquat2, slotRdl2;
const PW = 'correct-horse-battery';
let NOW = '2026-10-07T15:00:00.000Z';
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
const homeEx = async (id) => (await athlete('GET', '/app/api/home')).body.workout.exercises.find((x) => x.id === id);

before(async () => {
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  app.ctx.now = () => NOW;
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia', password: PW });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley', password: PW, role: 'coach' });
  createUser(app.ctx, { email: 'desk@test.dev', name: 'Dana', password: PW, role: 'front_desk' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  coach = await staff('coach@test.dev'); owner = await staff('owner@test.dev'); desk = await staff('desk@test.dev');
  maya = (await coach('POST', '/v1/clients', { name: 'Maya Okafor', birth_date: '2011-04-02', parent: { name: 'Ada Okafor', email: 'ada@example.com' } })).body;
  const plan = (await owner('POST', '/v1/plans', { name: 'Monthly', price_cents: 15000 })).body;
  app.ctx.db.run(`INSERT INTO subscriptions (id, client_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`,
    newId('sub'), maya.id, plan.id, '2026-10-01T00:00:00Z', '2026-11-01T00:00:00Z', NOW, NOW);
  token = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', maya.id).access_token;
  squat = (await coach('POST', '/v1/exercises', { name: 'Back squat' })).body;
  rdl = (await coach('POST', '/v1/exercises', { name: 'Romanian deadlift' })).body;
  program = (await coach('POST', '/v1/programs', { name: 'Fall strength', weeks: 1 })).body;
  w1 = (await coach('POST', `/v1/programs/${program.id}/workouts`, { week: 1, day: 1, title: 'Lower A' })).body;
  w2 = (await coach('POST', `/v1/programs/${program.id}/workouts`, { week: 1, day: 2, title: 'Lower B' })).body;
  await coach('POST', `/v1/workouts/${w1.id}/exercises`, { exercise_id: squat.id, sets: 3, reps: '5', load_test: 'squat_1rm', load_pct: 75 });
  let w = (await coach('POST', `/v1/workouts/${w1.id}/exercises`, { exercise_id: rdl.id, sets: 3, reps: '8' })).body;
  slotSquat = w.exercises.find((x) => x.exercise_id === squat.id).id; slotRdl = w.exercises.find((x) => x.exercise_id === rdl.id).id;
  await coach('POST', `/v1/workouts/${w2.id}/exercises`, { exercise_id: squat.id, sets: 3, reps: '5', load_test: 'squat_1rm', load_pct: 75 });
  w = (await coach('POST', `/v1/workouts/${w2.id}/exercises`, { exercise_id: rdl.id, sets: 3, reps: '8' })).body;
  slotSquat2 = w.exercises.find((x) => x.exercise_id === squat.id).id; slotRdl2 = w.exercises.find((x) => x.exercise_id === rdl.id).id;
  assert.equal((await coach('POST', `/v1/programs/${program.id}/assign`, { client_id: maya.id, start_date: '2026-10-05', training_days: [3, 4] })).status, 201);
});
after(() => app.server.close());

test('the rep table is the owner\'s chart; 11 reps sits between 10 and 12; over 12 gives nothing', () => {
  assert.deepEqual(repTable(app.ctx), DEFAULT_TABLE);
  assert.equal(DEFAULT_TABLE[11], 72.5);
  assert.equal(Math.round(estimate(DEFAULT_TABLE, 100, 10) * 100) / 100, 133.33);
  assert.equal(estimate(DEFAULT_TABLE, 100, 1), 100);
  assert.equal(estimate(DEFAULT_TABLE, 100, 13), null);
  assert.equal(estimate(DEFAULT_TABLE, 0, 5), null);
});

test('This is my max: saved on the profile with its history, a big jump asks first, the squat sets the weights', async () => {
  let rd = await homeEx(slotRdl);
  assert.equal(rd.my_max, null);
  const bad = await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 0 });
  assert.equal(bad.status, 400);
  assert.equal((await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 3000 })).status, 400, 'over 1,500 lb is never possible');
  const first = await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 155, workout_exercise_id: slotRdl });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.deepEqual([first.body.saved.value, first.body.saved.previous, first.body.saved.drives_weights, first.body.current.kind], [155, null, false, 'tested']);
  rd = await homeEx(slotRdl);
  assert.deepEqual([rd.my_max.value, rd.my_max.kind], [155, 'tested'], 'the workout card shows it');
  // 200 is 29% more than 155: asked once, then saved with confirm.
  const jump = await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 200 });
  assert.equal(jump.status, 409);
  assert.equal(jump.body.error.code, 'confirm_needed');
  assert.match(jump.body.error.message, /29% more than your Romanian deadlift max on file \(155 lb\)/);
  assert.deepEqual(jump.body.error.details, { value: 200, previous: 155, estimate: null, exercise: 'Romanian deadlift' });
  assert.equal((await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 200, confirm: true })).status, 201);
  assert.equal((await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 185 })).status, 201, 'going down never asks');
  const list = (await athlete('GET', '/app/api/exercise-maxes')).body;
  const r = list.data.find((m) => m.exercise_id === rdl.id);
  assert.equal(r.current.value, 185);
  assert.deepEqual(r.history.map((x) => [x.value, x.previous, x.confirmed_jump]), [[185, 200, false], [200, 155, true], [155, null, false]], 'every save is kept, newest first');
  // The squat is the lift a percent-of-max program loads from: the weight follows it.
  assert.equal((await athlete('POST', '/app/api/exercise-maxes', { exercise_id: squat.id, value: 200 })).status, 201);
  const sq = await homeEx(slotSquat);
  assert.deepEqual([sq.load.lb, sq.load.max_lb, sq.my_max.value], [150, 200, 200]);
  assert.equal((await athlete('GET', '/app/api/maxes')).body.lifts.find((l) => l.test === 'squat_1rm').recorded.value, 200, 'and it is the squat max on file');
  assert.equal((await athlete('POST', '/app/api/exercise-maxes', { exercise_id: squat.id, value: 1400 })).status, 400, 'the lift\'s own range refuses an impossible squat');
});

test('a logged set that beats the max by the rep table raises it; a weaker one never lowers it; a big jump waits for a yes', async () => {
  // Squat 185 × 5 → 185 / 0.87 = 212.6 → 213 (on file 200: raised). RDL 135 × 8 → 168.75 (on file 185: left alone).
  const fin = await athlete('POST', `/app/api/workouts/${w1.id}/complete`, { request_id: 'a-1', sets: [
    { workout_exercise_id: slotSquat, set_no: 1, weight: 185, reps: 5 }, { workout_exercise_id: slotSquat, set_no: 2, weight: 150, reps: 5 },
    { workout_exercise_id: slotRdl, set_no: 1, weight: 135, reps: 8 }] });
  assert.equal(fin.status, 201, JSON.stringify(fin.body));
  assert.deepEqual(fin.body.finished.maxes_raised.map((m) => [m.name, m.previous, m.value, m.weight, m.reps]), [['Back squat', 200, 213, 185, 5]]);
  assert.deepEqual(fin.body.finished.new_maxes, []);
  const list = (await athlete('GET', '/app/api/exercise-maxes')).body.data;
  const s = list.find((m) => m.exercise_id === squat.id);
  assert.deepEqual([s.current.value, s.current.kind, s.current.from], [213, 'estimated', { weight: 185, reps: 5 }]);
  assert.equal(list.find((m) => m.exercise_id === rdl.id).current.value, 185, 'never lowered');
  const sq = await homeEx(slotSquat2);
  assert.deepEqual([sq.load.max_lb, sq.load.lb], [213, 160], 'the next workout\'s weight uses the raised max');
  // RDL 205 × 10 → 273 is 48% over 185: held for the athlete to confirm, not raised on its own.
  NOW = '2026-10-08T15:00:00.000Z';
  const fin2 = await athlete('POST', `/app/api/workouts/${w2.id}/complete`, { request_id: 'a-2', sets: [{ workout_exercise_id: slotRdl2, set_no: 1, weight: 205, reps: 10 }] });
  assert.equal(fin2.status, 201, JSON.stringify(fin2.body));
  assert.deepEqual(fin2.body.finished.maxes_raised, []);
  assert.deepEqual(fin2.body.finished.new_maxes.map((m) => [m.name, m.previous, m.value]), [['Romanian deadlift', 185, 273]]);
  assert.equal((await athlete('GET', '/app/api/exercise-maxes')).body.data.find((m) => m.exercise_id === rdl.id).current.value, 185);
  const yes = await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 273, confirm: true });
  assert.equal(yes.status, 201);
  // The timeline says what happened.
  const tl = (await athlete('GET', '/app/api/timeline?kind=max')).body.data.map((i) => i.text);
  assert.ok(tl.includes('Max raised: Back squat 213 lb'), JSON.stringify(tl));
  assert.ok(tl.includes('New max: Romanian deadlift 273 lb'));
});

test('coaches see who changed what and correct it; the athlete removes only their own; front desk only looks', async () => {
  const mine = (await coach('GET', `/v1/clients/${maya.id}/exercise-maxes`)).body.data;
  const s = mine.find((m) => m.exercise_id === squat.id);
  assert.deepEqual(s.history.map((x) => [x.value, x.source]), [[213, 'estimated'], [200, 'athlete']]);
  assert.equal(s.history[1].by, 'Maya Okafor');
  // The coach corrects the squat: a new max in the history, by name, and the weights follow it.
  const c = await coach('POST', `/v1/clients/${maya.id}/exercise-maxes`, { exercise_id: squat.id, value: 205 });
  assert.equal(c.status, 201);
  const after1 = (await coach('GET', `/v1/clients/${maya.id}/exercise-maxes`)).body.data.find((m) => m.exercise_id === squat.id);
  assert.deepEqual([after1.current.value, after1.history[0].source, after1.history[0].by], [205, 'coach', 'Riley']);
  assert.equal((await athlete('DELETE', `/app/api/exercise-maxes/${after1.history[0].id}`)).status, 400, 'a coach\'s max isn\'t the athlete\'s to remove');
  // The coach removes it: the one before (213, raised from the set) is back, and the squat max on file with it.
  assert.equal((await coach('DELETE', `/v1/clients/${maya.id}/exercise-maxes/${after1.history[0].id}`)).status, 200);
  const back = (await coach('GET', `/v1/clients/${maya.id}/maxes`)).body.lifts.find((l) => l.test === 'squat_1rm');
  assert.equal(back.recorded.value, 213);
  assert.equal(app.ctx.db.get('SELECT removed_by FROM exercise_maxes WHERE id = ?', after1.history[0].id).removed_by, 'Riley', 'kept, with who removed it');
  assert.equal((await desk('GET', `/v1/clients/${maya.id}/exercise-maxes`)).status, 200);
  assert.equal((await desk('POST', `/v1/clients/${maya.id}/exercise-maxes`, { exercise_id: squat.id, value: 220 })).status, 403);
  assert.equal((await desk('DELETE', `/v1/clients/${maya.id}/exercise-maxes/${after1.history[1].id}`)).status, 403);
  // In the family's data export.
  const fam = app.ctx.db.get('SELECT family_id FROM clients WHERE id = ?', maya.id).family_id;
  const ex = exportFamily(app.ctx, fam);
  const rows = JSON.stringify(ex);
  assert.match(rows, /"exercise_maxes"/);
  assert.match(rows, /raised from a logged set \(185 lb × 5\)/);
});

test('the owner changes the rep table; coaches read it; a bad table is refused', async () => {
  const t = (await coach('GET', '/v1/max-table')).body;
  assert.deepEqual(t.rows.find((r) => r.reps === 5), { reps: 5, pct: 87, multiplier: 1.15, default_pct: 87 });
  assert.equal((await coach('PATCH', '/v1/max-table', { rows: { 5: 86 } })).status, 403);
  assert.equal((await owner('PATCH', '/v1/max-table', { rows: { 1: 95 } })).status, 400, '1 rep is the max');
  assert.equal((await owner('PATCH', '/v1/max-table', { rows: { 6: 90 } })).status, 400, 'more reps can\'t be a higher percent');
  const ok = await owner('PATCH', '/v1/max-table', { rows: { 5: 86 } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.custom, true);
  assert.equal(repTable(app.ctx)[5], 86);
  assert.equal((await owner('PATCH', '/v1/max-table', { reset: true })).body.custom, false);
  assert.equal(repTable(app.ctx)[5], 87);
});
