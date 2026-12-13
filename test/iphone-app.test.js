// The iPhone app (schema 103; services/native.js): Apple push for parents and athletes with nothing personal in the push,
// Delete account from inside the app, digital sales hidden in the app (or a link to the website), universal links.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.js';
import { openDb } from '../src/db.js';
import { createUser } from '../src/services/access.js';
import * as push from '../src/services/push.js';
import { _providerToken, apnsConfig } from '../src/services/native.js';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 DiamondProtocolApp/1.0';
const TOKEN_A = 'a'.repeat(64), TOKEN_B = 'b'.repeat(64);
let app, base, owner, coach, ava, plans = {}, parent, athlete;

async function req(method, path, body, headers = {}) {
  const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
async function signIn(email) {
  const r = await req('POST', '/auth/login', { email, password: 'correct-horse-battery' });
  return (method, path, body) => req(method, path, body, { cookie: r.cookie });
}
// A portal sign-in, as the iPhone app (ua) or the website.
async function portal(email) {
  const code = (await req('POST', '/portal/api/login', { email })).body.dev_code;
  const { cookie } = await req('POST', '/portal/api/verify', { email, code });
  return (method, path, body, { ua } = {}) => req(method, path, body, { cookie, ...(ua ? { 'user-agent': ua } : {}) });
}

before(async () => {
  app = createApp({ testMode: true, jobs: false });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia', password: 'correct-horse-battery' });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley', password: 'correct-horse-battery', role: 'coach' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  owner = await signIn('owner@test.dev'); coach = await signIn('coach@test.dev');
  ava = (await owner('POST', '/v1/clients', { name: 'Ava Lopez', email: 'ava@example.com', parent: { name: 'Maria Lopez', email: 'maria@example.com' } })).body;
  plans.group = (await owner('POST', '/v1/plans', { name: 'Group training', price_cents: 15000 })).body;
  plans.app = (await owner('POST', '/v1/plans', { name: 'Program Only', price_cents: 3900, app_only: true })).body;
  parent = await portal('maria@example.com');
  athlete = await portal('ava@example.com');
  app.ctx.pushPending = [];
});
after(() => app.server.close());

test('a plan can be marked app only, and the owner can change it', async () => {
  assert.equal(plans.app.app_only, true);
  assert.equal(plans.group.app_only, false);
  const off = await owner('PATCH', `/v1/plans/${plans.app.id}`, { app_only: false });
  assert.equal(off.body.app_only, false);
  assert.equal((await owner('PATCH', `/v1/plans/${plans.app.id}`, { app_only: true })).body.app_only, true);
});

test('Apple push: a parent\'s and an athlete\'s phone register; the push carries no words, the phone fetches them', async () => {
  const noCookie = await req('POST', '/portal/api/native/devices', { token: TOKEN_A });
  assert.equal(noCookie.status, 401);
  assert.equal((await parent('POST', '/portal/api/native/devices', { token: 'not-hex' }, { ua: IOS })).status, 400);
  const p = await parent('POST', '/portal/api/native/devices', { token: TOKEN_A, environment: 'sandbox', device_name: 'Maria\'s iPhone' }, { ua: IOS });
  assert.equal(p.status, 201);
  assert.equal(p.body.apns, 'simulated');
  assert.ok(p.body.secret.length >= 20);
  const a = await athlete('POST', '/portal/api/native/devices', { token: TOKEN_B }, { ua: IOS });
  assert.equal(a.status, 201);
  const row = app.ctx.db.get('SELECT * FROM native_devices WHERE token = ?', TOKEN_A);
  assert.equal(row.app_version, '1.0');
  assert.notEqual(row.secret_hash, p.body.secret);   // only the hash is kept

  app.ctx.apnsLog = [];
  const sent = push.notify(app.ctx, ava.id, { title: 'Coach Riley answered your form check', body: 'Great depth. Keep your chest up.', kind: 'message', url: '/app#workout' });
  await Promise.all(app.ctx.pushPending);
  assert.equal(sent.iphones, 2);
  assert.equal(app.ctx.apnsLog.length, 2);
  for (const { payload } of app.ctx.apnsLog) {
    assert.equal(payload.aps.alert.body, 'You have a new notification.');
    assert.equal(payload.aps['mutable-content'], 1);
    assert.equal(payload.nid, sent.notice);
    assert.equal(payload.aps.badge, 1);
    assert.ok(!JSON.stringify(payload).includes('depth'));   // nothing personal through Apple
  }
  // The parent's phone sees whose notice it is; the athlete's phone sees it as it is.
  const forParent = await req('POST', '/push/native/notice', { token: TOKEN_A, secret: p.body.secret, id: sent.notice });
  assert.equal(forParent.body.title, 'Ava: Coach Riley answered your form check');
  assert.equal(forParent.body.body, 'Great depth. Keep your chest up.');
  assert.equal(forParent.body.url, '/app#workout');
  const forAthlete = await req('POST', '/push/native/notice', { token: TOKEN_B, secret: a.body.secret, id: sent.notice });
  assert.equal(forAthlete.body.title, 'Coach Riley answered your form check');
  // A wrong secret, or a notice for someone else, is not found.
  assert.equal((await req('POST', '/push/native/notice', { token: TOKEN_A, secret: a.body.secret, id: sent.notice })).status, 404);
  const ben = (await owner('POST', '/v1/clients', { name: 'Ben Ortiz', parent: { name: 'Rosa Ortiz', email: 'rosa@example.com' } })).body;
  const other = push.notify(app.ctx, ben.id, { title: 'Hello Ben', body: 'x' });
  assert.equal((await req('POST', '/push/native/notice', { token: TOKEN_A, secret: p.body.secret, id: other.notice })).status, 404);
});

test('Apple answers: a removed app drops the phone, other failures are kept and marked', async () => {
  const answers = { [TOKEN_A]: { status: 410, reason: 'Unregistered' }, [TOKEN_B]: { status: 500, reason: 'InternalServerError' } };
  app.ctx.apnsSend = async (d) => answers[d.token];
  push.notify(app.ctx, ava.id, { title: 'Today: Lower body', body: '4 exercises' });
  await Promise.all(app.ctx.pushPending);
  delete app.ctx.apnsSend;
  assert.equal(app.ctx.db.get('SELECT COUNT(*) AS n FROM native_devices WHERE token = ?', TOKEN_A).n, 0);
  assert.equal(app.ctx.db.get('SELECT fail_reason FROM native_devices WHERE token = ?', TOKEN_B).fail_reason, 'InternalServerError');
  // Signing out on the phone takes it off; someone else's phone isn't touched.
  assert.equal((await parent('DELETE', '/portal/api/native/devices', { token: TOKEN_B }, { ua: IOS })).body.removed, 0);
  assert.equal((await athlete('DELETE', '/portal/api/native/devices', { token: TOKEN_B }, { ua: IOS })).body.removed, 1);
});

test('the provider token Apple checks is a valid ES256 signature from the .p8 key', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  Object.assign(process.env, { APNS_KEY: pem.replace(/\n/g, '\\n'), APNS_KEY_ID: 'ABC123DEFG', APNS_TEAM_ID: 'TEAM123456' });
  try {
    const cfg = apnsConfig();
    assert.equal(cfg.ready, true);
    const [h, c, s] = _providerToken(cfg).split('.');
    assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'ABC123DEFG' });
    assert.equal(JSON.parse(Buffer.from(c, 'base64url')).iss, 'TEAM123456');
    assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
    process.env.APNS_KEY_ID = 'short';
    assert.equal(apnsConfig().ready, false);
    assert.match(apnsConfig().problems[0], /Key ID/);
  } finally { for (const k of ['APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID']) delete process.env[k]; }
});

test('digital sales: hidden in the iPhone app, a website link when the owner chooses, the website unchanged', async () => {
  const web = await parent('GET', '/portal/api/store');
  assert.deepEqual(web.body.plans.map((p) => p.name).sort(), ['Group training', 'Program Only']);
  assert.equal(web.body.app.native, false);
  const ios = await parent('GET', '/portal/api/store', null, { ua: IOS });
  assert.deepEqual(ios.body.plans.map((p) => p.name), ['Group training']);
  assert.equal(ios.body.app.digital_sales, 'hidden');
  const shop = await parent('GET', '/portal/api/shop', null, { ua: IOS });
  assert.deepEqual([shop.body.items, shop.body.hidden_in_app, shop.body.buy_on_website], [[], true, null]);
  assert.equal((await parent('GET', '/portal/api/shop')).body.hidden_in_app, undefined);
  const buy = await parent('POST', '/portal/api/shop/buy', { kind: 'program', item_id: 'prog_x', athlete_id: ava.id }, { ua: IOS });
  assert.deepEqual([buy.status, buy.body.error.code], [403, 'not_in_app']);
  // The public sales page in the app leaves out app-only plans too, and refuses one.
  assert.ok(!(await req('GET', '/portal/api/public/buy', null, { 'user-agent': IOS })).body.plans.some((p) => p.name === 'Program Only'));
  assert.ok((await req('GET', '/portal/api/public/buy')).body.plans.some((p) => p.name === 'Program Only'));
  assert.equal((await req('POST', '/portal/api/buy', { item: `plan:${plans.app.id}` }, { 'user-agent': IOS })).body.error.code, 'not_in_app');
  // The owner's other choice: a button to the website (United States App Store).
  assert.equal((await coach('PATCH', '/v1/settings', { iphone_digital_sales: 'link' })).status, 403);
  assert.equal((await owner('PATCH', '/v1/settings', { iphone_digital_sales: 'sell' })).status, 400);
  assert.equal((await owner('PATCH', '/v1/settings', { iphone_digital_sales: 'link' })).status, 200);
  const linked = await parent('GET', '/portal/api/shop', null, { ua: IOS });
  assert.match(linked.body.buy_on_website, /\/client\?tab=programs$/);
  assert.equal((await req('GET', '/portal/api/public/app', null, { 'user-agent': IOS })).body.digital_sales, 'link');
  const session = await athlete('GET', '/portal/api/session', null, { ua: IOS });
  assert.deepEqual([session.body.app.native, session.body.app.version], [true, '1.0']);
  await owner('PATCH', '/v1/settings', { iphone_digital_sales: 'hidden' });
});

test('Delete account from inside the app: a parent for the family, an athlete for themselves; the owner reviews it', async () => {
  const a = await athlete('POST', '/portal/api/account/delete', { note: 'Leaving the team' }, { ua: IOS });
  assert.equal(a.status, 201);
  assert.match(a.body.requested_by, /Ava Lopez <ava@example.com> \(athlete\)/);
  assert.equal((await parent('POST', '/portal/api/account/delete', {}, { ua: IOS })).status, 409);   // already with the owner
  assert.equal((await owner('GET', '/v1/data-requests')).body.data.filter((r) => r.kind === 'delete').length, 1);
  assert.equal((await req('POST', '/portal/api/account/delete', {})).status, 401);
  // Deleting the family takes every phone off.
  await parent('POST', '/portal/api/native/devices', { token: TOKEN_A }, { ua: IOS });
  const famName = (await owner('GET', `/v1/clients/${ava.id}`)).body.family.name;
  assert.equal((await owner('DELETE', `/v1/families/${ava.family.id}`, { confirm: famName, request_id: a.body.id })).status, 200);
  assert.equal(app.ctx.db.get('SELECT COUNT(*) AS n FROM native_devices').n, 0);
});

test('universal links: the site association answers only once the Apple team is set; the owner sees push status', async () => {
  assert.equal((await req('GET', '/.well-known/apple-app-site-association')).status, 404);
  process.env.APPLE_TEAM_ID = 'TEAM123456';
  try {
    const r = await req('GET', '/.well-known/apple-app-site-association');
    assert.deepEqual(r.body.applinks.details[0].appIDs, ['TEAM123456.com.diamondprotocol.app']);
  } finally { delete process.env.APPLE_TEAM_ID; }
  const st = await owner('GET', '/v1/native/status');
  assert.deepEqual([st.body.apns, st.body.digital_sales, st.body.bundle_id], ['simulated', 'hidden', 'com.diamondprotocol.app']);
  assert.equal((await coach('GET', '/v1/native/status')).status, 403);
});

test('version 103 upgrades a version 102 database: native_devices and plans.app_only', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dp-iphone-'));
  const file = join(tmp, 'old.db');
  try {
    const old = new DatabaseSync(file);
    old.exec(readFileSync(new URL('./fixtures/schema-v102.sql', import.meta.url), 'utf8'));
    old.exec(`INSERT INTO plans (id, name, price_cents, created_at) VALUES ('plan_1', 'Monthly', 1000, '2026-01-01T00:00:00Z')`);
    old.exec('PRAGMA user_version = 102');
    old.close();
    for (const round of [1, 2]) {
      const d = openDb(file);
      assert.equal(d.get('PRAGMA user_version').user_version, 103, `round ${round}`);
      assert.equal(d.get('SELECT app_only FROM plans WHERE id = ?', 'plan_1').app_only, 0);
      assert.ok(d.all('PRAGMA table_info(native_devices)').some((c) => c.name === 'secret_hash'));
      d.close();
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
