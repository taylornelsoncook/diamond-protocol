import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { ensureReviewer, PARENT_EMAIL, COACH_EMAIL } from '../src/services/reviewer.js';

// Apple's reviewer can't read an emailed code: APP_REVIEW_PASSWORD makes a family and a coach login with that password,
// and removing it turns them off.
let app, base;
const PW = 'review-pass-123';
const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) });

before(async () => {
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Taylor', password: 'owner-pass-123', role: 'owner' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
});
after(() => app.server.close());

test('short passwords are refused and nothing is made', async () => {
  const r = await ensureReviewer(app.ctx, 'short');
  assert.equal(r.ok, false);
  assert.equal(app.ctx.db.get('SELECT id FROM guardians WHERE email = ?', PARENT_EMAIL), undefined);
});

test('the family and the coach sign in with the password, twice changes nothing, removing it turns them off', async () => {
  const owner = await (await post('/auth/login', { email: 'owner@test.dev', password: 'owner-pass-123' })).headers.get('set-cookie').split(';')[0];
  const prog = await (await post('/v1/programs', { name: 'Speed basics', weeks: 1 }, { cookie: owner })).json();
  const r = await ensureReviewer(app.ctx, PW);
  assert.equal(r.ok, true); assert.equal(r.program, 'Speed basics');
  await ensureReviewer(app.ctx, PW);
  const kids = app.ctx.db.all('SELECT c.id FROM clients c JOIN guardians g ON g.family_id = c.family_id WHERE g.email = ?', PARENT_EMAIL);
  assert.equal(kids.length, 2);
  for (const k of kids) assert.ok(app.ctx.db.get(`SELECT id FROM purchases WHERE client_id = ? AND item_id = ? AND status = 'active' AND granted_by IS NOT NULL`, k.id, prog.id));
  assert.equal(app.ctx.db.all('SELECT id FROM users WHERE email = ?', COACH_EMAIL).length, 1);
  assert.equal(app.ctx.db.get('SELECT COUNT(*) AS n FROM outbox WHERE to_email IN (?, ?)', PARENT_EMAIL, COACH_EMAIL)?.n ?? 0, 0);

  assert.equal((await post('/portal/api/login/password', { email: PARENT_EMAIL, password: PW })).status, 200);
  assert.equal((await post('/auth/login', { email: COACH_EMAIL, password: PW })).status, 200);

  const off = await ensureReviewer(app.ctx, '');
  assert.equal(off.off, true);
  assert.notEqual((await post('/portal/api/login/password', { email: PARENT_EMAIL, password: PW })).status, 200);
  assert.notEqual((await post('/auth/login', { email: COACH_EMAIL, password: PW })).status, 200);
});
