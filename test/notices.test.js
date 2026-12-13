// No more texts (owner decision, December 13 2026): what used to go by text goes as an app notification to the athlete
// it is about (the bell, a push where a phone allowed it), with email as the fallback for the day-before reminder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { resetRateLimits } from '../src/services/security.js';
import { addDaysToDate, localDate, zonedToUtc, newId } from '../src/util.js';
import { sendReminders, reachable } from '../src/services/notices.js';

let app, base, owner, desk, facility;
const TZ = 'America/Chicago';
async function req(method, path, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const as = (cookie) => (method, path, body) => req(method, path, body, { cookie });
const signIn = async (email, password) => as((await req('POST', '/auth/login', { email, password })).cookie);
const day = (n) => addDaysToDate(localDate(new Date().toISOString(), TZ), n);
let n = 0;
const kid = async (name) => (await owner('POST', '/v1/clients', { name, birth_date: '2012-05-05', parent: { name: `Parent ${name}`, email: `notice${++n}@example.com`, phone: '+15125550100' } })).body;
const notices = (clientId, kind) => app.ctx.db.all('SELECT * FROM push_notices WHERE client_id = ? AND kind = ? ORDER BY rowid', clientId, kind);
const mailTo = (email) => app.ctx.db.all('SELECT subject, body FROM outbox WHERE to_email = ? ORDER BY rowid', email);
const subscribe = (clientId) => app.ctx.db.run(`INSERT INTO push_subscriptions (id, client_id, endpoint, endpoint_hash, p256dh, auth, created_at) VALUES (?, ?, ?, ?, 'k', 'a', ?)`,
  newId('ps'), clientId, `https://push.example.com/${clientId}`, `h_${clientId}`, app.ctx.now());

before(async () => {
  resetRateLimits();
  app = createApp({ testMode: true, jobs: false });
  app.ctx.pushFetch = async () => ({ ok: true, status: 201 });
  createUser(app.ctx, { email: 'owner@test.dev', name: 'Olivia Owner', password: 'owner-password-1' });
  createUser(app.ctx, { email: 'desk@test.dev', name: 'Dana Desk', password: 'desk-password-1', role: 'front_desk' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  owner = await signIn('owner@test.dev', 'owner-password-1');
  desk = await signIn('desk@test.dev', 'desk-password-1');
  await owner('PATCH', '/v1/settings', { timezone: TZ });
  facility = (await owner('POST', '/v1/locations', { name: 'Facility', kind: 'facility', address_line1: '1 Main', city: 'Austin', state: 'TX', postal_code: '78701' })).body;
});
after(() => app.server.close());

test('the day-before reminder is a notice to each booked athlete; a family that can\'t get a push is emailed instead', async () => {
  const pushed = await kid('Pia Push'), mailed = await kid('Mo Mail');
  subscribe(pushed.id);
  const d = day(1);
  const s = (await owner('POST', '/v1/sessions', { name: 'Speed', kind: 'group', location_id: facility.id, date: d, start_time: '18:00', capacity: 10 })).body;
  for (const c of [pushed, mailed]) {
    app.ctx.db.run(`INSERT INTO bookings (id, session_id, client_id, status, coverage, created_at, updated_at) VALUES (?, ?, ?, 'booked', 'none', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')`, newId('bkg'), s.id, c.id);
  }
  assert.equal(await sendReminders(app.ctx, zonedToUtc(d, '09:00', TZ)), 2);
  for (const c of [pushed, mailed]) {
    const [r] = notices(c.id, 'reminder');
    assert.match(r.title, /Speed tomorrow$/);
    assert.match(r.body, /has Speed .* at Facility\. Can't make it\? Cancel in the Athlete app\./);
  }
  assert.equal(mailTo(pushed.family.guardians[0].email).filter((m) => /^Reminder:/.test(m.subject)).length, 0, 'a phone gets it: no email');
  const fallback = mailTo(mailed.family.guardians[0].email).filter((m) => /^Reminder: Speed/.test(m.subject));
  assert.equal(fallback.length, 1, 'no phone: the parent is emailed');
  assert.match(fallback[0].body, /Turn on notifications in the Athlete app/);
  assert.equal(await sendReminders(app.ctx, zonedToUtc(d, '10:00', TZ)), 0, 'each booking is reminded once');
  assert.equal(app.ctx.db.get('SELECT COUNT(*) AS n FROM texts').n, 0, 'nothing goes by text');
});

test('a canceled session, a waitlist spot and a declined payment notify the athlete they are about, not their sibling', async () => {
  const ava = await kid('Ava Notice');
  const sib = (await owner('POST', `/v1/families/${ava.family.id}/athletes`, { name: 'Sid Notice', birth_date: '2014-02-02' })).body;
  const s = (await owner('POST', '/v1/sessions', { name: 'Agility', kind: 'group', location_id: facility.id, date: day(3), start_time: '17:00', capacity: 1 })).body;
  await owner('POST', `/v1/clients/${ava.id}/credits`, { delta: 1, credit_type: 'group' });
  await owner('POST', `/v1/clients/${sib.id}/credits`, { delta: 1, credit_type: 'group' });
  const first = (await owner('POST', `/v1/sessions/${s.id}/bookings`, { client_id: sib.id })).body;
  const wait = await owner('POST', `/v1/sessions/${s.id}/bookings`, { client_id: ava.id });
  assert.equal(wait.body.status, 'waitlisted');
  await owner('POST', `/v1/bookings/${first.id}/cancel`, {});
  assert.equal(notices(ava.id, 'waitlist').length, 1, 'Ava moved off the waitlist');
  assert.match(notices(ava.id, 'waitlist')[0].body, /^Ava is now booked for Agility/);
  assert.equal(notices(sib.id, 'waitlist').length, 0);
  await owner('POST', `/v1/sessions/${s.id}/cancel`, { reason: 'Field closed.' });
  assert.match(notices(ava.id, 'canceled')[0].body, /^Agility on .* is canceled\. Field closed\. Details are in your email\.$/);
  assert.equal(notices(sib.id, 'canceled').length, 0, 'Sid wasn\'t booked any more');
  // Turned off on Hours & settings: nothing for that kind.
  assert.equal((await owner('PATCH', '/v1/settings', { notices_off: ['canceled'] })).status, 200);
  const s2 = (await owner('POST', '/v1/sessions', { name: 'Hops', kind: 'group', location_id: facility.id, date: day(4), start_time: '17:00', capacity: 5 })).body;
  await owner('POST', `/v1/clients/${ava.id}/credits`, { delta: 1, credit_type: 'group' });
  await owner('POST', `/v1/sessions/${s2.id}/bookings`, { client_id: ava.id });
  await owner('POST', `/v1/sessions/${s2.id}/cancel`, {});
  assert.equal(notices(ava.id, 'canceled').length, 1);
  assert.equal((await owner('PATCH', '/v1/settings', { notices_off: ['texts'] })).status, 400);
  await owner('PATCH', '/v1/settings', { notices_off: [] });
});

test('staff see whether an athlete\'s phone gets notifications; the old text settings are gone', async () => {
  const c = await kid('Nia Nophone');
  assert.deepEqual((await desk('GET', `/v1/clients/${c.id}`)).body.notifications, { on: false });
  subscribe(c.id);
  assert.equal(reachable(app.ctx, c.id), true);
  assert.deepEqual((await owner('GET', `/v1/clients/${c.id}`)).body.notifications, { on: true });
  const settings = (await owner('GET', '/v1/settings')).body;
  assert.equal(settings.texts_off, undefined);
  assert.equal(settings.notices_off, '');
  assert.equal((await req('PATCH', '/portal/api/texts', { texts: true })).status, 404);
});
