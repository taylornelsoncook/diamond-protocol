import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.js';
import { openDb } from '../src/db.js';
import { createUser } from '../src/services/access.js';
import { newId } from '../src/util.js';
import { isWarmup } from '../src/services/progression.js';

// Adaptive programming off per athlete (schema 102, owner's ask: "an option in an athlete's training profile to turn off
// adaptive programming, meaning I won't get 65 notifications to increase reps per set in the warm up"), and warm-up,
// cool-down and mobility work never earning a step for anyone.
let app, base, coach, desk, ava, token, jacks, hips, pushup, workouts = [];
async function signIn(email) {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct-horse-battery' }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return async (method, path, body) => { const r = await fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
}
const athlete = async (method, path, body) => (await fetch(base + path, { method, headers: { 'x-client-token': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
// Every set at the top of the range: jumping jacks 3 × 10 (warm-up block), hip circles 2 × 10 (mobility), push-ups 3 × 10.
async function finish(w) {
  const sets = [];
  for (const [ex, n] of [[jacks, 3], [hips, 2], [pushup, 3]]) {
    const slot = w.exercises.find((x) => x.exercise_id === ex.id);
    for (let i = 1; i <= n; i++) sets.push({ workout_exercise_id: slot.id, set_no: i, reps: 10 });
  }
  return athlete('POST', `/app/api/workouts/${w.id}/complete`, { request_id: newId('req'), exercise_ids: w.exercises.map((x) => x.id), sets });
}
const names = (r) => r.finished.progressions.map((p) => p.exercise_name);

before(async () => {
  app = createApp({ testMode: true, jobs: false });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley', password: 'correct-horse-battery', role: 'coach' });
  createUser(app.ctx, { email: 'desk@test.dev', name: 'Jess', password: 'correct-horse-battery', role: 'front_desk' });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia', password: 'correct-horse-battery' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  coach = await signIn('coach@test.dev'); desk = await signIn('desk@test.dev');
  const owner = await signIn('owner@test.dev');
  ava = (await coach('POST', '/v1/clients', { name: 'Ava Lopez', parent: { name: 'Maria Lopez', email: 'maria@example.com' } })).body;
  const plan = (await owner('POST', '/v1/plans', { name: 'Monthly', price_cents: 15000 })).body;
  app.ctx.db.run(`INSERT INTO subscriptions (id, client_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`, newId('sub'), ava.id, plan.id, '2026-09-01T00:00:00Z', '2026-10-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z');
  jacks = (await coach('POST', '/v1/exercises', { name: 'Jumping jacks', category: 'Conditioning' })).body;
  hips = (await coach('POST', '/v1/exercises', { name: 'Hip circles', category: 'Core', movement: 'mobility' })).body;
  pushup = (await coach('POST', '/v1/exercises', { name: 'Push-up', category: 'Upper body' })).body;
  const program = (await coach('POST', '/v1/programs', { name: 'Base', weeks: 2 })).body;
  for (let d = 1; d <= 8; d++) {
    const w = (await coach('POST', `/v1/programs/${program.id}/workouts`, { week: d > 7 ? 2 : 1, day: d > 7 ? d - 7 : d, title: `Day ${d}` })).body;
    const block = (await coach('POST', `/v1/workouts/${w.id}/blocks`, { name: 'Warm Up' })).body.blocks[0];
    await coach('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: jacks.id, sets: 3, reps: '10', block_id: block.id });
    await coach('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: hips.id, sets: 2, reps: '10' });
    await coach('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: pushup.id, sets: 3, reps: '8-10' });
  }
  workouts = (await coach('GET', `/v1/programs/${program.id}`)).body.workouts;
  await coach('POST', `/v1/programs/${program.id}/assign`, { client_id: ava.id });
  token = (await coach('GET', `/v1/clients/${ava.id}`)).body.app_link.split('token=')[1];
});
after(() => app.server.close());

test('warm-up, cool-down and mobility work never earns a step; the main work still does', async () => {
  assert.equal(isWarmup({ block_name: 'Warm Up' }), true);
  assert.equal(isWarmup({ block_name: 'Cool down' }), true);
  assert.equal(isWarmup({ block_name: 'Strength', movement: 'mobility' }), true);
  assert.equal(isWarmup({ block_name: 'Strength', category: 'Upper body', movement: 'push' }), false);
  assert.deepEqual(names(await finish(workouts[0])), []);
  assert.deepEqual(names(await finish(workouts[1])), ['Push-up'], 'the warm-up block and the mobility drill hit every set too, and are left out');
});

test('turned off for one athlete: the waiting ones are dismissed, nothing new comes, and it turns back on', async () => {
  assert.equal((await coach('GET', `/v1/clients/${ava.id}`)).body.adaptive, true, 'on by default');
  assert.equal((await desk('PUT', `/v1/clients/${ava.id}/adaptive`, { on: false })).status, 403, 'front desk can\'t');
  assert.equal((await coach('PUT', `/v1/clients/${ava.id}/adaptive`, { on: 'no' })).status, 400);
  const off = await coach('PUT', `/v1/clients/${ava.id}/adaptive`, { on: false });
  assert.equal(off.status, 200);
  assert.deepEqual([off.body.adaptive, off.body.dismissed.progressions], [false, 1]);
  assert.equal((await coach('GET', `/v1/clients/${ava.id}`)).body.adaptive, false);
  assert.deepEqual((await coach('GET', '/v1/progressions?status=suggested')).body.data, [], 'Today clears at once');
  assert.deepEqual(names(await finish(workouts[2])), []);
  assert.deepEqual(names(await finish(workouts[3])), [], 'two more good workouts suggest nothing while it is off');
  assert.deepEqual((await coach('POST', `/v1/clients/${ava.id}/plan-adjustments/check`)).body.data, [], 'the adaptive plan is quiet too');
  const on = await coach('PUT', `/v1/clients/${ava.id}/adaptive`, { on: true });
  assert.equal(on.body.adaptive, true);
  assert.deepEqual(names(await finish(workouts[4])), ['Push-up'], 'back on: the workouts logged while it was off still count as the hit before');
});

test('version 102 upgrades a version 101 database: clients gain adaptive_off, on for everyone', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dp-adaptive-'));
  const file = join(tmp, 'old.db');
  try {
    const old = new DatabaseSync(file);
    old.exec(readFileSync(new URL('./fixtures/schema-v101.sql', import.meta.url), 'utf8'));
    assert.ok(!old.prepare('PRAGMA table_info(clients)').all().some((c) => c.name === 'adaptive_off'));
    old.exec("INSERT INTO clients (id, name, access_token, created_at) VALUES ('cli_old', 'Old Athlete', 'tok_old', '2026-01-01T00:00:00Z')");
    old.exec('PRAGMA user_version = 101');
    old.close();
    for (const round of [1, 2]) {
      const d = openDb(file);
      assert.equal(d.get('PRAGMA user_version').user_version, 102, `round ${round}`);
      assert.equal(d.get("SELECT adaptive_off FROM clients WHERE id = 'cli_old'").adaptive_off, 0);
      d.close();
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
