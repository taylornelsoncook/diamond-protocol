// Every exercise of a day has a label on the left (A1, A2, B1...: owner's ask, so a suggestion can name exactly one
// line), and suggestions point at their exercise: Claude's notes on a draft and the save's problems carry where they
// are, and a progression suggestion carries the slot in the athlete's program the builder opens on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { resetRateLimits } from '../src/services/security.js';
import { slotLabels } from '../src/services/rx.js';
import { newId } from '../src/util.js';

let app, base, owner, squat, rdl, bench;
const PW = 'correct-horse-battery';
async function signIn(email) {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}
const PDF = { name: 'Plan.pdf', data_base64: Buffer.from('%PDF-1.4\n1 0 obj\n<< >>\nendobj\n%%EOF\n').toString('base64') };
const ex = (name, extra = {}) => ({ name, library_match: '', sets: 3, reps: '8', distance: '', time_seconds: 0, tempo: '', rest_seconds: 0, rpe: 0, load_text: '', group: '', group_kind: '', load_lift: '', load_pct: 0, note: '', check: '', ...extra });

before(async () => {
  resetRateLimits();
  app = createApp({ testMode: true, jobs: false });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia Owner', password: PW });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  owner = await signIn('owner@test.dev');
  squat = (await owner('POST', '/v1/exercises', { name: 'Back squat' })).body;
  rdl = (await owner('POST', '/v1/exercises', { name: 'Barbell RDL' })).body;
  bench = (await owner('POST', '/v1/exercises', { name: 'Bench press' })).body;
});
after(() => app.server.close());

test('labels run a letter per block or lone exercise, numbered inside it', () => {
  const out = slotLabels([{ group_label: null }, { group_label: 'A' }, { group_label: 'A' }, { group_label: null }, { group_label: 'B' }, { group_label: 'B' }, { group_label: 'B' }]);
  assert.deepEqual(out.map((x) => x.label), ['A1', 'B1', 'B2', 'C1', 'D1', 'D2', 'D3']);
  assert.deepEqual(slotLabels([]), []);
});

test('the builder\'s exercises carry their label, and a progression suggestion links to its slot', async () => {
  const p = (await owner('POST', '/v1/programs', { name: 'Labels', weeks: 2 })).body;
  const w = (await owner('POST', `/v1/programs/${p.id}/workouts`, { week: 1, day: 1, title: 'Lower' })).body;
  await owner('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: squat.id, sets: 4, reps: '5' });
  const blk = (await owner('POST', `/v1/workouts/${w.id}/blocks`, { name: 'Strength', kind: 'superset' })).body;
  await owner('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: rdl.id, sets: 3, reps: '8', block_id: blk.block_id });
  await owner('POST', `/v1/workouts/${w.id}/exercises`, { exercise_id: bench.id, sets: 3, reps: '8', block_id: blk.block_id });
  const got = (await owner('GET', `/v1/programs/${p.id}`)).body;
  const day = got.workouts.find((x) => x.id === w.id).exercises;
  assert.deepEqual(day.map((x) => `${x.label} ${x.name}`), ['A1 Back squat', 'B1 Barbell RDL', 'B2 Bench press']);

  const c = (await owner('POST', '/v1/clients', { name: 'Ava Lopez', parent: { name: 'Maria Lopez', email: 'maria@example.com' } })).body;
  const as = await owner('POST', `/v1/programs/${p.id}/assign`, { client_id: c.id });
  assert.ok(as.status < 300, JSON.stringify(as.body));
  app.ctx.db.run(`INSERT INTO progressions (id, client_id, exercise_id, kind, amount, basis, status, created_at) VALUES (?, ?, ?, 'weight', 5, '{}', 'suggested', ?)`, newId('pg'), c.id, rdl.id, new Date().toISOString());
  const [s] = (await owner('GET', `/v1/progressions?client_id=${c.id}`)).body.data;
  const rdlLine = day.find((x) => x.name === 'Barbell RDL');
  assert.deepEqual(s.slot, { program_id: p.id, program_name: 'Labels', week: 1, day: 1, workout_id: w.id, workout_exercise_id: rdlLine.id, label: 'B1' });
  const dash = (await owner('GET', '/v1/dashboard')).body;
  assert.match(JSON.stringify(dash), new RegExp(rdlLine.id));   // Today's "ready for a step" item links there too
});

test('Claude\'s notes on a draft and the save\'s problems say which line they are about', async () => {
  app.ctx.readWorkoutFile = async () => ({ is_program: true, program: { name: 'Plan', description: '', level: '' }, unclear: ['Page 3 is blurry.'], workouts: [
    { week: 1, day: 2, title: 'Second', exercises: [ex('Bench press', { check: 'The reps could be 8 or 6.' })] },
    { week: 1, day: 1, title: 'First', exercises: [ex('Box jump'), ex('Barbell RDL', { group: 'A', group_kind: 'superset', tempo: 'slow' }), ex('Back squat', { group: 'A', group_kind: 'superset' })] }
  ] });
  const d = (await owner('POST', '/v1/programs/import/draft', { file: PDF })).body;
  assert.deepEqual(d.workouts[0].exercises.map((x) => x.label), ['A1', 'B1', 'B2']);   // sorted: day 1 first
  const items = d.note_items;
  assert.equal(items.length, d.notes.length);
  assert.deepEqual(items[0], { text: 'Page 3 is blurry.', workout: null, exercise: null, label: null });
  const tempo = items.find((n) => /tempo/i.test(n.text));
  assert.deepEqual([tempo.workout, tempo.exercise, tempo.label], [0, 1, 'B1']);
  assert.match(tempo.text, /^Week 1, day 1, B1 Barbell RDL: /);
  const reps = items.find((n) => /8 or 6/.test(n.text));
  assert.deepEqual([reps.workout, reps.exercise, reps.label], [1, 0, 'A1']);

  const bad = await owner('POST', '/v1/programs/import', { program: { name: 'Plan' }, workouts: [
    { week: 1, day: 1, title: 'First', exercises: [{ exercise_id: squat.id, sets: 3, reps: '5' }, { exercise_id: 'nope', sets: 3, reps: '5' }] },
    { week: 1, day: 9, title: 'Bad day', exercises: [] }
  ] });
  assert.equal(bad.status, 400);
  const { problems, problem_refs: refs } = bad.body.error.details;
  assert.equal(refs.length, problems.length);
  const i = problems.findIndex((m) => /isn't in the library/.test(m));
  assert.deepEqual(refs[i], { workout: 0, exercise: 1 });
  const j = problems.findIndex((m) => /day must be/.test(m));
  assert.deepEqual(refs[j], { workout: 1, exercise: null });
});
