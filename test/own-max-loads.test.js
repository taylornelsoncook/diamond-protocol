// Every saved max sets weights (owner, December 13: "yes i want it" to programs prescribing a percent of the max of any
// exercise, not only back squat, bench press and power clean). load_test 'own' = a percent of the max on file for the
// exercise in the slot.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { newId } from '../src/util.js';
import { loadText } from '../src/services/programexport.js';

let app, base, coach, maya, token, trap, rdl, program, w1, slot;
const PW = 'correct-horse-battery';
const NOW = '2026-10-07T15:00:00.000Z';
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
const homeEx = async () => (await athlete('GET', '/app/api/home')).body.workout.exercises.find((x) => x.id === slot);

before(async () => {
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  app.ctx.now = () => NOW;
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley', password: PW, role: 'coach' });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia', password: PW });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  coach = await staff('coach@test.dev');
  const owner = await staff('owner@test.dev');
  maya = (await coach('POST', '/v1/clients', { name: 'Maya Okafor', birth_date: '2011-04-02', parent: { name: 'Ada Okafor', email: 'ada@example.com' } })).body;
  const plan = (await owner('POST', '/v1/plans', { name: 'Monthly', price_cents: 15000 })).body;
  app.ctx.db.run(`INSERT INTO subscriptions (id, client_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`,
    newId('sub'), maya.id, plan.id, '2026-10-01T00:00:00Z', '2026-11-01T00:00:00Z', NOW, NOW);
  token = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', maya.id).access_token;
  trap = (await coach('POST', '/v1/exercises', { name: 'Trap bar deadlift' })).body;
  rdl = (await coach('POST', '/v1/exercises', { name: 'Romanian deadlift' })).body;
  program = (await coach('POST', '/v1/programs', { name: 'Fall strength', weeks: 1 })).body;
  w1 = (await coach('POST', `/v1/programs/${program.id}/workouts`, { week: 1, day: 1, title: 'Lower A' })).body;
});
after(() => app.server.close());

test('a coach prescribes a percent of the exercise\'s own max; anything else off the list is refused', async () => {
  assert.equal((await coach('POST', `/v1/workouts/${w1.id}/exercises`, { exercise_id: trap.id, sets: 3, reps: '5', load_test: 'deadlift_1rm', load_pct: 70 })).status, 400);
  const w = await coach('POST', `/v1/workouts/${w1.id}/exercises`, { exercise_id: trap.id, sets: 3, reps: '5', load_test: 'own', load_pct: 70 });
  assert.equal(w.status, 201, JSON.stringify(w.body));
  const x = w.body.exercises.find((e) => e.exercise_id === trap.id);
  slot = x.id;
  assert.deepEqual([x.load_test, x.load_pct], ['own', 70]);
  assert.equal(loadText(x), '70% of their max');
  assert.equal((await coach('POST', `/v1/programs/${program.id}/assign`, { client_id: maya.id, start_date: '2026-10-05', training_days: [3] })).status, 201);
});

test('with no max yet the card asks for one; once saved, the weight follows it', async () => {
  let x = await homeEx();
  assert.equal(x.load.missing, true);
  assert.equal(x.load.lift, 'Trap bar deadlift');
  assert.match(x.load.text, /^70% of your Trap bar deadlift max\. Tap This is my max/);
  const saved = await athlete('POST', '/app/api/exercise-maxes', { exercise_id: trap.id, value: 300, workout_exercise_id: slot });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal(saved.body.saved.drives_weights, true, 'the program uses it, so the app says the weights follow');
  x = await homeEx();
  assert.deepEqual([x.load.lb, x.load.max_lb, x.load.own], [210, 300, true]);
  assert.equal(x.load.text, '210 lb (70% of your 300 lb Trap bar deadlift max)');
  // A coach correcting it moves the weight at once.
  assert.equal((await coach('POST', `/v1/clients/${maya.id}/exercise-maxes`, { exercise_id: trap.id, value: 320 })).status, 201);
  assert.equal((await homeEx()).load.lb, 225);
});

test('with no max, recent logged sets stand in as an estimate', async () => {
  // Another athlete on the same program with only sets logged.
  const ben = (await coach('POST', '/v1/clients', { name: 'Ben Ito', birth_date: '2010-01-02', parent: { name: 'Kei Ito', email: 'kei@example.com' } })).body;
  const { loadFor } = await import('../src/services/programs.js');
  const logId = newId('wl');
  app.ctx.db.run(`INSERT INTO workout_logs (id, client_id, workout_id, completed_at) VALUES (?, ?, ?, ?)`, logId, ben.id, w1.id, NOW);
  app.ctx.db.run(`INSERT INTO workout_sets (id, workout_log_id, workout_exercise_id, exercise_id, exercise_name, set_no, weight, reps, created_at) VALUES (?, ?, ?, ?, ?, 1, 200, 5, ?)`, newId('ws'), logId, slot, trap.id, 'Trap bar deadlift', NOW);
  const l = loadFor(app.ctx, ben.id, { load_test: 'own', load_pct: 70, exercise_id: trap.id, name: 'Trap bar deadlift' });
  // 200 × 5 = 87% → 229.9, rounded to 230; 70% → 161 → 160.
  assert.deepEqual([l.max_lb, l.lb, l.estimated], [230, 160, true]);
  assert.match(l.text, /estimated from your sets/);
});

test('a swapped-in exercise brings its own max to the same percent', async () => {
  const sw = await coach('POST', `/v1/clients/${maya.id}/swaps`, { workout_exercise_id: slot, exercise_id: rdl.id, reason: 'Back is sore' });
  assert.equal(sw.status, 201, JSON.stringify(sw.body));
  let x = await homeEx();
  assert.equal(x.name, 'Romanian deadlift');
  assert.deepEqual([x.load.missing, x.load.lift], [true, 'Romanian deadlift']);
  await athlete('POST', '/app/api/exercise-maxes', { exercise_id: rdl.id, value: 200 });
  x = await homeEx();
  assert.equal(x.load.lb, 140);
});
