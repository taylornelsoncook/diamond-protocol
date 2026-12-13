// Mobile Coach keeps the analysed video (owner's ask, December 13: "every time someone analyses a video, store it to the
// same account as the lifts from inside the workout programs"): after the analysis is saved, the clip goes to the private
// clips bucket as one of the athlete's form checks (workout_title "Mobile Coach"), the same two signed steps; it plays
// from a short-lived link, a coach's note on the analysis answers it, removing the analysis removes it, and without the
// bucket the numbers still save and the video step answers 503.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createUser } from '../src/services/access.js';
import { resetRateLimits } from '../src/services/security.js';

let app, base, coach, desk, maya, token, store, calls;
const PW = 'correct-horse-battery';
const ENV = { FORMCHECK_S3_ENDPOINT: 'https://acct.r2.cloudflarestorage.com', FORMCHECK_S3_BUCKET: 'dp-athlete-videos-test', FORMCHECK_S3_KEY_ID: 'key-test', FORMCHECK_S3_SECRET: 'secret-test' };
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
const s3Stub = () => async (url, init = {}) => {
  const u = new URL(url); calls.push({ method: init.method, path: u.pathname });
  const obj = store.get(u.pathname);
  if (init.method === 'HEAD') return obj ? new Response(null, { status: 200, headers: { 'content-length': String(obj.bytes), 'content-type': obj.type, etag: `"e-${obj.bytes}"` } }) : new Response(null, { status: 404 });
  if (init.method === 'DELETE') { store.delete(u.pathname); return new Response(null, { status: 204 }); }
  return new Response(null, { status: 405 });
};
const rep = (n) => ({ n, values: { knee_bottom: 80, hip_below_knee: 4, torso_bottom: 40 }, moments: { start: n * 2, bottom: n * 2 + 1, end: n * 2 + 1.8 } });
const measured = { view: 'side', fps: 30, frames: 300, seen: 300, duration_s: 10, height_m: 1.78, reps: [rep(1), rep(2)], graph: [] };
async function sendVideo(call, prefix, id) {
  const s = await call('POST', `${prefix}/lift-analyses/${id}/video`, { content_type: 'video/quicktime', bytes: 8_000_000, duration_s: 12 });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  const path = new URL(s.body.upload.url).pathname;
  assert.match(path, /\/dp-athlete-videos-test\/form-checks\//, 'the same place as form checks from a workout');
  store.set(path, { bytes: 8_000_000, type: 'video/quicktime' });
  const done = await call('POST', `${prefix}/lift-analyses/${id}/video/done`);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return { done: done.body, path, formCheckId: s.body.form_check_id };
}

before(async () => {
  resetRateLimits();
  store = new Map();
  Object.assign(process.env, ENV);
  app = createApp({ testMode: true, jobs: false, publicUrl: 'https://app.example.org' });
  createUser(app.ctx, { email: 'coach@test.dev', name: 'Riley Brooks', password: PW, role: 'coach' });
  createUser(app.ctx, { email: 'desk@test.dev', name: 'Dana Desk', password: PW, role: 'front_desk' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  coach = await staff('coach@test.dev'); desk = await staff('desk@test.dev');
  maya = (await coach('POST', '/v1/clients', { name: 'Maya Okafor', parent: { name: 'Ada Okafor', email: 'ada@example.com' } })).body;
  token = app.ctx.db.get('SELECT access_token FROM clients WHERE id = ?', maya.id).access_token;
});
beforeEach(() => { calls = []; app.ctx.s3Fetch = s3Stub(); });
after(() => { app.server.close(); for (const k of Object.keys(ENV)) delete process.env[k]; });

test('an athlete\'s analysed video lands with their form checks, plays, and a coach\'s note answers both', async () => {
  assert.equal((await athlete('GET', '/app/api/lifts')).body.video_ready, true);
  const a = await athlete('POST', '/app/api/lift-analyses', { lift: 'back_squat', measured, title: 'Back squat 3 × 5' });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.video, null);
  const { done, formCheckId } = await sendVideo(athlete, '/app/api', a.body.id);
  assert.equal(done.video.form_check_id, formCheckId);
  assert.ok(done.video.days_left >= 89);
  // In the athlete's form checks, beside the clips from their workouts, and waiting for the coach.
  const fcs = (await athlete('GET', '/app/api/form-checks')).body.data;
  const fc = fcs.find((f) => f.id === formCheckId);
  assert.deepEqual([fc.workout_title, fc.exercise_name, fc.status, fc.note], ['Mobile Coach', 'Back squat', 'sent', 'Back squat 3 × 5']);
  assert.ok((await coach("GET", `/v1/form-checks?client_id=${maya.id}`)).body.data.some((f) => f.id === formCheckId));
  // Plays from a short-lived link, on both sides; front desk has none.
  const play = await athlete('GET', `/app/api/lift-analyses/${a.body.id}/video`);
  assert.equal(play.status, 200, JSON.stringify(play.body));
  assert.match(play.body.url, /X-Amz-Signature=/);
  assert.equal((await coach('GET', `/v1/lift-analyses/${a.body.id}/video`)).status, 200);
  assert.equal((await desk('GET', `/v1/lift-analyses/${a.body.id}/video`)).status, 403);
  // A second video on the same analysis is refused.
  assert.equal((await athlete('POST', `/app/api/lift-analyses/${a.body.id}/video`, { content_type: 'video/mp4', bytes: 10 })).status, 409);
  // The coach's note on the analysis answers the form check too.
  assert.equal((await coach('POST', `/v1/lift-analyses/${a.body.id}/review`, { note: 'Sit back into the heels.' })).status, 200);
  const after = app.ctx.db.get('SELECT status, reply FROM form_checks WHERE id = ?', formCheckId);
  assert.deepEqual([after.status, after.reply], ['answered', 'Sit back into the heels.']);
});

test('a coach\'s video is filed by them; removing the analysis removes the clip; a clip that never arrived drops', async () => {
  const a = await coach('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'back_squat', measured, title: 'Coach filmed' });
  const { done, path, formCheckId } = await sendVideo(coach, '/v1', a.body.id);
  assert.ok(done.video);
  const fc = app.ctx.db.get('SELECT status, coach_name, note FROM form_checks WHERE id = ?', formCheckId);
  assert.deepEqual([fc.status, fc.coach_name, fc.note], ['answered', 'Riley Brooks', null], 'a coach\'s own clip doesn\'t wait on Today');
  const rm = await coach('DELETE', `/v1/lift-analyses/${a.body.id}`);
  assert.equal(rm.status, 200);
  assert.equal(store.has(path), false, 'the object is deleted');
  assert.equal(app.ctx.db.get('SELECT id FROM form_checks WHERE id = ?', formCheckId), undefined);
  // Missing in the store at /done: the row goes and the analysis keeps its numbers with no video.
  const b = await coach('POST', `/v1/clients/${maya.id}/lift-analyses`, { lift: 'back_squat', measured });
  assert.equal((await coach('POST', `/v1/lift-analyses/${b.body.id}/video`, { content_type: 'video/mp4', bytes: 1000 })).status, 201);
  assert.equal((await coach('POST', `/v1/lift-analyses/${b.body.id}/video/done`)).status, 400);
  assert.equal((await coach('GET', `/v1/lift-analyses/${b.body.id}`)).body.video, null);
  assert.equal((await coach('GET', `/v1/lift-analyses/${b.body.id}/video`)).status, 404);
});

test('without the clips bucket the numbers still save and the video step says it isn\'t set up', async () => {
  const keep = process.env.FORMCHECK_S3_BUCKET;
  delete process.env.FORMCHECK_S3_BUCKET;
  try {
    assert.equal((await athlete('GET', '/app/api/lifts')).body.video_ready, false);
    const a = await athlete('POST', '/app/api/lift-analyses', { lift: 'back_squat', measured });
    assert.equal(a.status, 201);
    const s = await athlete('POST', `/app/api/lift-analyses/${a.body.id}/video`, { content_type: 'video/mp4', bytes: 1000 });
    assert.equal(s.status, 503);
  } finally { process.env.FORMCHECK_S3_BUCKET = keep; }
});
