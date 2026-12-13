import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';

// Apple 1.2: anyone can report a feed comment or a board message (hidden at once, the owners emailed) and block who wrote it.
// Apple 3.1.1: the iPhone app never lists digital programs on the public store pages either.
let app, base, owner, coach, ava, ben, avaTok, benTok, parentCookie, group, post;
const PW = 'correct-horse-battery';
async function signIn(email) {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return async (method, path, body) => { const r = await fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
}
const asAthlete = (tok) => async (method, path, body) => { const r = await fetch(base + path, { method, headers: { 'x-client-token': tok, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const parent = async (method, path, body) => { const r = await fetch(base + path, { method, headers: { cookie: parentCookie, origin: base, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };

before(async () => {
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Taylor', password: PW, role: 'owner' });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley Reyes', password: PW, role: 'coach' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  owner = await signIn('owner@test.dev'); coach = await signIn('coach@test.dev');
  ava = (await coach('POST', '/v1/clients', { name: 'Ava Lopez', parent: { name: 'Maria Lopez', email: 'maria@example.com' } })).body;
  ben = (await coach('POST', '/v1/clients', { name: 'Ben Park', parent: { name: 'Dana Park', email: 'dana@example.com' } })).body;
  avaTok = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', ava.id).access_token;
  benTok = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', ben.id).access_token;
  app.ctx.db.run('DELETE FROM login_codes');
  const code = (await (await fetch(`${base}/portal/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maria@example.com' }) })).json()).dev_code;
  const ver = await fetch(`${base}/portal/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maria@example.com', code }) });
  parentCookie = ver.headers.get('set-cookie').split(';')[0];
  group = (await owner('POST', '/v1/groups', { name: 'Kings 2031' })).body;
  await owner('POST', `/v1/groups/${group.id}/members`, { client_ids: [ava.id, ben.id] });
  post = (await coach('POST', '/v1/feed', { audience: 'everyone', title: 'Great week', body: 'Proud of you all.' })).body;
});
after(() => app.server.close());

test('reporting a board message hides it for athletes at once and emails the owners; your own and a coach\'s can\'t be reported', async () => {
  const m = (await asAthlete(benTok)('POST', `/app/api/groups/${group.id}/messages`, { body: 'something rude' })).body;
  const coachMsg = (await coach('POST', `/v1/groups/${group.id}/messages`, { body: 'Practice at 5' })).body;
  assert.equal((await asAthlete(benTok)('POST', '/app/api/reports', { kind: 'group_message', id: m.id })).status, 400);
  assert.equal((await asAthlete(avaTok)('POST', '/app/api/reports', { kind: 'group_message', id: coachMsg.id })).status, 400);
  const r = await asAthlete(avaTok)('POST', '/app/api/reports', { kind: 'group_message', id: m.id, reason: 'mean' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const board = (await asAthlete(benTok)('GET', `/app/api/groups/${group.id}/messages`)).body.data;
  assert.ok(!board.some((x) => x.id === m.id));
  const staffView = (await coach('GET', `/v1/groups/${group.id}`)).body;
  assert.ok(JSON.stringify(staffView).includes('Reported by a member: mean'));
  assert.ok(app.ctx.db.get(`SELECT 1 FROM outbox WHERE to_email = 'owner@test.dev' AND subject LIKE 'Reported on%'`));
  assert.equal((await asAthlete(avaTok)('POST', '/app/api/reports', { kind: 'group_message', id: 'gm_nope' })).status, 404);
});

test('blocking hides everything that person writes, for the one who blocked them only; unblock brings it back', async () => {
  const m = (await asAthlete(benTok)('POST', `/app/api/groups/${group.id}/messages`, { body: 'hello' })).body;
  const b = await asAthlete(avaTok)('POST', '/app/api/blocks', { kind: 'group_message', id: m.id });
  assert.equal(b.status, 201, JSON.stringify(b.body));
  await asAthlete(benTok)('POST', `/app/api/groups/${group.id}/messages`, { body: 'hello again' });
  const avaBoard = (await asAthlete(avaTok)('GET', `/app/api/groups/${group.id}/messages`)).body.data;
  assert.ok(!avaBoard.some((x) => x.author_name === 'Ben'));
  assert.ok((await asAthlete(benTok)('GET', `/app/api/groups/${group.id}/messages`)).body.data.some((x) => x.body === 'hello again'));
  const blocks = (await asAthlete(avaTok)('GET', '/app/api/blocks')).body.data;
  assert.deepEqual(blocks.map((x) => x.name), ['Ben']);
  assert.equal((await asAthlete(avaTok)('DELETE', `/app/api/blocks/${blocks[0].id}`)).status, 200);
  assert.ok((await asAthlete(avaTok)('GET', `/app/api/groups/${group.id}/messages`)).body.data.some((x) => x.body === 'hello again'));
});

test('a parent reports and blocks a feed comment from the family account', async () => {
  const c = (await asAthlete(benTok)('POST', `/app/api/feed/${post.id}/comments`, { body: 'nice' })).body;
  const b = await parent('POST', '/portal/api/blocks', { kind: 'feed_comment', id: c.id });
  assert.equal(b.status, 201, JSON.stringify(b.body));
  const feed = (await parent('GET', '/portal/api/feed')).body.data;
  assert.ok(!feed.find((p) => p.id === post.id).comments.some((x) => x.id === c.id));
  assert.ok((await asAthlete(benTok)('GET', '/app/api/feed')).body.data.find((p) => p.id === post.id).comments.some((x) => x.id === c.id));
  const c2 = (await asAthlete(benTok)('POST', `/app/api/feed/${post.id}/comments`, { body: 'again' })).body;
  assert.equal((await parent('POST', '/portal/api/reports', { kind: 'feed_comment', id: c2.id })).status, 200);
  assert.ok(app.ctx.db.get('SELECT hidden_at FROM feed_comments WHERE id = ?', c2.id).hidden_at);
});

test('the iPhone app sees no digital programs on the public store pages', async () => {
  const ua = { 'user-agent': 'Mozilla/5.0 (iPhone) DiamondProtocolApp/1.0' };
  const r = await (await fetch(`${base}/portal/api/public/shop`, { headers: ua })).json();
  assert.deepEqual(r.items, []);
  assert.equal(r.hidden_in_app, true);
  assert.equal((await fetch(`${base}/portal/api/public/shop/prg_any`, { headers: ua })).status, 403);
});
