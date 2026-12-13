// Removing a program from an athlete's profile in a date range (schema 101, owner's ask: "an option to delete the program
// from the profile, and it will delete during a certain date frame whatever program is on the profile"). Every workout
// dated in the range that isn't logged comes off the athlete's calendar and app, logged workouts stay as history, a
// preview says what goes first, nothing is charged or refunded, and Put back undoes it.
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

let app, base, coach, owner, desk, maya, token, program, workouts;
const PW = 'correct-horse-battery';
const NOW = '2026-10-07T15:00:00.000Z';   // a Wednesday
async function staff(email) {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}
const athlete = async (path) => { const r = await fetch(base + path, { headers: { 'x-client-token': token } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const cal = async () => (await coach('GET', `/v1/clients/${maya.id}/training-calendar`)).body;
const R = () => `/v1/clients/${maya.id}/training-calendar/remove`;

before(async () => {
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  app.ctx.now = () => NOW;
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia', password: PW });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley', password: PW, role: 'coach' });
  createUser(app.ctx, { email: 'desk@test.dev', name: 'Dana', password: PW, role: 'front_desk' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  coach = await staff('coach@test.dev'); owner = await staff('owner@test.dev'); desk = await staff('desk@test.dev');
  maya = (await coach('POST', '/v1/clients', { name: 'Maya Okafor', parent: { name: 'Ada Okafor', email: 'ada@example.com' } })).body;
  token = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', maya.id).access_token;
  const squat = (await coach('POST', '/v1/exercises', { name: 'Back squat' })).body;
  program = (await coach('POST', '/v1/programs', { name: 'Fall strength', weeks: 2 })).body;
  workouts = {};
  for (const [week, day, title] of [[1, 1, 'Lower A'], [1, 2, 'Upper A'], [1, 3, 'Speed A'], [2, 1, 'Lower B'], [2, 2, 'Upper B'], [2, 3, 'Speed B']]) {
    const w = (await coach('POST', `/v1/programs/${program.id}/workouts`, { week, day, title })).body;
    await coach('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: squat.id, sets: 3, reps: '5' });
    workouts[title] = w;
  }
  // Mon/Wed/Fri from Monday Oct 5: Lower A Oct 5 (logged), Upper A Oct 7 (today), Speed A Oct 9, then Oct 12, 14, 16.
  assert.equal((await coach('POST', `/v1/programs/${program.id}/assign`, { client_id: maya.id, start_date: '2026-10-05', training_days: [1, 3, 5] })).status, 201);
  const a = app.ctx.db.get('SELECT id FROM assignments WHERE client_id = ? AND active = 1', maya.id);
  app.ctx.db.run('INSERT INTO workout_logs (id, client_id, workout_id, assignment_id, completed_at) VALUES (?, ?, ?, ?, ?)', newId('wl'), maya.id, workouts['Lower A'].id, a.id, '2026-10-05T23:00:00.000Z');
  // Bought online, so the preview says nothing is refunded.
  app.ctx.db.run(`INSERT INTO purchases (id, client_id, item_kind, item_id, title, amount_cents, status, created_at) VALUES (?, ?, 'program', ?, 'Fall strength', 4900, 'active', ?)`, newId('pur'), maya.id, program.id, NOW);
});
after(() => app.server.close());

test('the preview lists what goes and what stays, and changes nothing', async () => {
  const p = await coach('POST', `${R()}/preview`, { from: '2026-10-01', to: '2026-10-11' });
  assert.equal(p.status, 200);
  assert.deepEqual(p.body.removes.map((w) => w.title), ['Upper A', 'Speed A'], 'logged Lower A is kept, Lower B (Oct 12) is outside the range');
  assert.deepEqual(p.body.keeps_logged.map((w) => w.title), ['Lower A']);
  assert.equal(p.body.left, 3);
  assert.equal(p.body.ends_program, false);
  assert.equal(p.body.purchase.kind, 'bought');
  assert.match(p.body.purchase.text, /doesn't refund/);
  assert.match(p.body.summary, /2 workouts of Fall strength/);
  assert.equal((await cal()).counts.skipped, 0, 'nothing changed');
  assert.equal((await coach('POST', `${R()}/preview`, { from: '2026-10-12', to: '2026-10-01' })).status, 400);
  assert.equal((await coach('POST', `${R()}/preview`, { from: 'soon' })).status, 400);
});

test('removing needs confirm, takes the range off the calendar and the app, and keeps logged workouts', async () => {
  const ask = await coach('POST', R(), { from: '2026-10-01', to: '2026-10-11' });
  assert.equal(ask.status, 409);
  assert.equal(ask.body.error.code, 'confirm_needed');
  assert.equal(ask.body.error.details.removes.length, 2);
  assert.equal((await desk('POST', R(), { from: '2026-10-01', to: '2026-10-11', confirm: true })).status, 403, 'front desk can\'t');
  const r = await coach('POST', R(), { from: '2026-10-01', to: '2026-10-11', confirm: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.removed, 2);
  const c = await cal();
  const st = Object.fromEntries(c.workouts.map((w) => [w.title, w.status]));
  assert.deepEqual(st, { 'Lower A': 'done', 'Upper A': 'skipped', 'Speed A': 'skipped', 'Lower B': 'upcoming', 'Upper B': 'upcoming', 'Speed B': 'upcoming' });
  assert.equal(c.workouts.find((w) => w.title === 'Upper A').removed_by, 'Riley');
  assert.equal(c.counts.removed, 2);
  assert.equal(c.counts.missed, 0);
  assert.equal(c.next.title, 'Lower B', 'the app opens on the next workout left');
  const home = await athlete('/app/api/home');
  assert.equal(home.status, 200);
  assert.equal(home.body.workout.title, 'Lower B');
  assert.ok(!home.body.upcoming.some((u) => u.title === 'Speed A'), 'a removed workout isn\'t coming up');
  const opened = await athlete(`/app/api/workouts/${workouts['Speed A'].id}`);
  assert.equal(opened.status, 409, 'a removed workout can\'t be opened');
  assert.equal(app.ctx.db.get('SELECT COUNT(*) AS n FROM workout_logs WHERE client_id = ?', maya.id).n, 1, 'the log stays');
  // Nothing left in that range now.
  assert.equal((await coach('POST', R(), { from: '2026-10-01', to: '2026-10-11', confirm: true })).status, 409);
});

test('an open end removes the rest and takes the athlete off the program; Put back brings it all back', async () => {
  const p = await owner('POST', `${R()}/preview`, {});
  assert.deepEqual(p.body.removes.map((w) => w.title), ['Lower B', 'Upper B', 'Speed B'], 'from today to the end');
  assert.equal(p.body.ends_program, true);
  assert.match(p.body.purchase.text, /app closes/);
  const r = await owner('POST', R(), { confirm: true });
  assert.equal(r.body.ends_program, true);
  const off = await cal();
  assert.equal(off.program, null, 'off the program');
  assert.equal(off.removed_program.name, 'Fall strength', 'Put back is offered');
  assert.equal(app.ctx.db.get('SELECT COUNT(*) AS n FROM workout_logs WHERE client_id = ?', maya.id).n, 1);
  assert.equal((await coach('POST', `${R()}/preview`, {})).status, 409, 'no program to remove from');
  const back = await coach('POST', `${R()}/undo`);
  assert.equal(back.status, 200);
  assert.equal(back.body.restored, 5);
  assert.equal(back.body.program_restored, true);
  const c = await cal();
  assert.equal(c.program.id, program.id);
  assert.equal(c.counts.skipped, 0);
  assert.equal(c.workouts.find((w) => w.title === 'Lower A').status, 'done');
  assert.equal((await coach('POST', `${R()}/undo`)).status, 409, 'nothing more to put back');
});

test('a free trial ends only when the whole program comes off (owner: "only cancel the trial")', async () => {
  app.ctx.db.run(`UPDATE purchases SET status = 'trial', trial_ends_at = '2026-10-20T15:00:00.000Z' WHERE client_id = ?`, maya.id);
  const some = await coach('POST', `${R()}/preview`, { from: '2026-10-12', to: '2026-10-12' });
  assert.equal(some.body.purchase.kind, 'trial');
  assert.equal(some.body.purchase.ends_trial, false);
  assert.match(some.body.purchase.text, /doesn't end it/);
  assert.equal(some.body.purchase.amount_cents, undefined, 'no money in it');
  const partial = await coach('POST', R(), { from: '2026-10-12', to: '2026-10-12', confirm: true });
  assert.equal(partial.body.trial_canceled, false);
  assert.equal(app.ctx.db.get('SELECT status FROM purchases WHERE client_id = ?', maya.id).status, 'trial');
  const all = await coach('POST', `${R()}/preview`, {});
  assert.equal(all.body.purchase.ends_trial, true);
  assert.match(all.body.purchase.text, /ends the trial/);
  const r = await coach('POST', R(), { confirm: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.trial_canceled, true);
  const b = app.ctx.db.get('SELECT status, canceled_at, amount_cents FROM purchases WHERE client_id = ?', maya.id);
  assert.equal(b.status, 'canceled');
  assert.ok(b.canceled_at);
  assert.equal(app.ctx.db.get(`SELECT COUNT(*) AS n FROM sales WHERE client_id = ?`, maya.id).n, 0, 'nothing charged or refunded');
  // Put back brings the workouts back, not the trial.
  assert.equal((await coach('POST', `${R()}/undo`)).status, 200);
  assert.equal(app.ctx.db.get('SELECT status FROM purchases WHERE client_id = ?', maya.id).status, 'canceled');
});

test('version 101 upgrades a version 100 database: assignment_skips gains removed_by', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dp-remove-'));
  const file = join(tmp, 'old.db');
  try {
    const old = new DatabaseSync(file);
    old.exec(readFileSync(new URL('./fixtures/schema-v100.sql', import.meta.url), 'utf8'));
    assert.ok(!old.prepare('PRAGMA table_info(assignment_skips)').all().some((c) => c.name === 'removed_by'));
    old.exec('PRAGMA user_version = 100');
    old.close();
    for (const round of [1, 2]) {
      const d = openDb(file);
      assert.equal(d.get('PRAGMA user_version').user_version, 103, `round ${round}`);
      assert.ok(d.all('PRAGMA table_info(assignment_skips)').some((c) => c.name === 'removed_by'));
      d.close();
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
