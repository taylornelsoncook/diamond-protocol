// Adaptive programming off for one athlete (schema 102; owner's ask: "an option in an athlete's training profile to turn
// off adaptive programming, so I won't get 65 notifications to increase reps per set in the warm up"). On by default;
// off means no progression steps and no adaptive-plan changes for that athlete alone, what's waiting is cleared, approved
// steps stay. Many suggestions are answered in one tap per athlete, and Today groups them by athlete.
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
import { checkAthlete } from '../src/services/adapt.js';

let app, base, coach, desk, ava, ben, tokens = {}, squat, pushup, workouts = [];
async function signIn(email) {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct-horse-battery' }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return async (method, path, body) => { const r = await fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
}
const athlete = async (who, method, path, body) => (await fetch(base + path, { method, headers: { 'x-client-token': tokens[who], ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
// Every set at the top of the range: squat 5 × 5, push-ups 3 × 10 (of 8-10).
async function finish(who, w) {
  const sq = w.exercises.find((x) => x.exercise_id === squat.id), pu = w.exercises.find((x) => x.exercise_id === pushup.id);
  const sets = [...Array.from({ length: 5 }, (_, i) => ({ workout_exercise_id: sq.id, set_no: i + 1, weight: 150, reps: 5 })), ...Array.from({ length: 3 }, (_, i) => ({ workout_exercise_id: pu.id, set_no: i + 1, reps: 10 }))];
  return athlete(who, 'POST', `/app/api/workouts/${w.id}/complete`, { request_id: newId('req'), exercise_ids: [sq.id, pu.id], sets });
}
const open = async (c) => (await coach('GET', `/v1/progressions?client_id=${c.id}&status=suggested`)).body.data;

before(async () => {
  app = createApp({ testMode: true, jobs: false });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley', password: 'correct-horse-battery', role: 'coach' });
  createUser(app.ctx, { email: 'desk@test.dev', name: 'Jess', password: 'correct-horse-battery', role: 'front_desk' });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia', password: 'correct-horse-battery' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  coach = await signIn('coach@test.dev'); desk = await signIn('desk@test.dev');
  ava = (await coach('POST', '/v1/clients', { name: 'Ava Lopez', parent: { name: 'Maria Lopez', email: 'maria@example.com' } })).body;
  ben = (await coach('POST', '/v1/clients', { name: 'Ben Ortiz', parent: { name: 'Rosa Ortiz', email: 'rosa@example.com' } })).body;
  const owner = await signIn('owner@test.dev');
  const plan = (await owner('POST', '/v1/plans', { name: 'Monthly', price_cents: 15000 })).body;
  for (const c of [ava, ben]) app.ctx.db.run(`INSERT INTO subscriptions (id, client_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`, newId('sub'), c.id, plan.id, '2026-09-01T00:00:00Z', '2099-10-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z');
  squat = (await coach('POST', '/v1/exercises', { name: 'Back squat', category: 'Lower body' })).body;
  pushup = (await coach('POST', '/v1/exercises', { name: 'Push-up', category: 'Upper body' })).body;
  const program = (await coach('POST', '/v1/programs', { name: 'Strength block', weeks: 1 })).body;
  for (let d = 1; d <= 4; d++) {
    const w = (await coach('POST', `/v1/programs/${program.id}/workouts`, { week: 1, day: d, title: `Day ${d}` })).body;
    await coach('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: squat.id, sets: 5, reps: '5' });
    await coach('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: pushup.id, sets: 3, reps: '8-10' });
  }
  workouts = (await coach('GET', `/v1/programs/${program.id}`)).body.workouts;
  for (const c of [ava, ben]) {
    await coach('POST', `/v1/programs/${program.id}/assign`, { client_id: c.id });
    tokens[c.id] = (await coach('GET', `/v1/clients/${c.id}`)).body.app_link.split('token=')[1];
  }
});
after(() => app.server.close());

test('on by default; front desk can look but not change it', async () => {
  assert.equal((await coach('GET', `/v1/clients/${ava.id}`)).body.adaptive, true);
  assert.deepEqual((await coach('GET', `/v1/clients/${ava.id}/adaptive`)).body, { on: true, progression_mode: 'suggest', adapt_mode: 'suggest' });
  assert.equal((await desk('PATCH', `/v1/clients/${ava.id}/adaptive`, { on: false })).status, 403);
  assert.equal((await desk('POST', `/v1/clients/${ava.id}/progressions/decide-all`, { decision: 'dismiss' })).status, 403);
  assert.equal((await coach('PATCH', `/v1/clients/${ava.id}/adaptive`, { on: 'no' })).status, 400);
});

test('Today groups suggestions by athlete, and one tap answers all of an athlete\'s', async () => {
  for (const c of [ava, ben]) { await finish(c.id, workouts[0]); await finish(c.id, workouts[1]); }
  assert.equal((await open(ava)).length, 2);
  const today = (await coach('GET', '/v1/dashboard')).body.attention.find((a) => a.kind === 'progressions');
  assert.equal(today.count, 4);
  assert.deepEqual(today.athletes.map((x) => [x.name, x.count]).sort(), [['Ava Lopez', 2], ['Ben Ortiz', 2]]);
  assert.equal(today.athlete_count, 2);
  const r = await coach('POST', `/v1/clients/${ben.id}/progressions/decide-all`, { decision: 'dismiss' });
  assert.deepEqual([r.status, r.body.count, r.body.data.every((p) => p.status === 'dismissed')], [200, 2, true]);
  assert.equal((await open(ben)).length, 0);
  assert.equal((await coach('POST', `/v1/clients/${ben.id}/progressions/decide-all`, { decision: 'maybe' })).status, 400);
});

test('off: what is waiting is cleared, nothing new is suggested, approved steps stay; on again brings it back', async () => {
  // One approved step that should survive.
  const [sq] = (await open(ava)).filter((p) => p.exercise_name === 'Back squat');
  await coach('POST', `/v1/progressions/${sq.id}/approve`);
  app.ctx.db.run(`INSERT INTO plan_adjustments (id, client_id, assignment_id, kind, status, detail, created_at) VALUES (?, ?, (SELECT id FROM assignments WHERE client_id = ? AND active = 1), 'minimum', 'suggested', '{}', ?)`, newId('adj'), ava.id, ava.id, new Date().toISOString());
  const off = await coach('PATCH', `/v1/clients/${ava.id}/adaptive`, { on: false });
  assert.equal(off.status, 200);
  assert.deepEqual([off.body.on, off.body.cleared], [false, { progressions: 1, plan_adjustments: 1 }]);
  assert.equal((await coach('GET', `/v1/clients/${ava.id}`)).body.adaptive, false);
  assert.equal((await open(ava)).length, 0);
  assert.equal(app.ctx.db.get(`SELECT decided_by FROM plan_adjustments WHERE client_id = ?`, ava.id).decided_by, 'Adaptive programming off');
  assert.equal((await coach('GET', `/v1/progressions?client_id=${ava.id}&status=approved`)).body.data.length, 1, 'the approved step stays');
  // Two more perfect workouts: nothing for Ava; Ben (still on) gets his again.
  for (const w of [workouts[2], workouts[3]]) { const f = await finish(ava.id, w); assert.deepEqual(f.finished.progressions, []); await finish(ben.id, w); }
  assert.equal((await open(ava)).length, 0);
  assert.ok((await open(ben)).length > 0, 'only Ava is off');
  assert.deepEqual(checkAthlete(app.ctx, ava.id), [], 'the adaptive plan leaves her alone too');
  const today = (await coach('GET', '/v1/dashboard')).body.attention.find((a) => a.kind === 'progressions');
  assert.ok(today.athletes.every((x) => x.name !== 'Ava Lopez'));
  const on = await coach('PATCH', `/v1/clients/${ava.id}/adaptive`, { on: true });
  assert.deepEqual([on.body.on, on.body.cleared], [true, { progressions: 0, plan_adjustments: 0 }]);
});

test('version 102 upgrades a version 101 database: clients gain adaptive_off, on for everyone', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dp-adaptive-'));
  const file = join(tmp, 'old.db');
  try {
    const old = new DatabaseSync(file);
    old.exec(readFileSync(new URL('./fixtures/schema-v101.sql', import.meta.url), 'utf8'));
    assert.ok(!old.prepare('PRAGMA table_info(clients)').all().some((c) => c.name === 'adaptive_off'));
    old.exec('PRAGMA user_version = 101');
    old.close();
    for (const round of [1, 2]) {
      const d = openDb(file);
      assert.equal(d.get('PRAGMA user_version').user_version, 102, `round ${round}`);
      const col = d.all('PRAGMA table_info(clients)').find((c) => c.name === 'adaptive_off');
      assert.ok(col);
      assert.equal(String(col.dflt_value), '0');
      d.close();
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
