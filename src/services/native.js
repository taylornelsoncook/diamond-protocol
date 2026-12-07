// The iPhone apps (schema 103; owner's ask: "make it able to use by February 1 ... an amazing app that is user friendly
// and highly efficient for coach, athlete and parent"). The family app (ios/DiamondProtocol) is the portal at /client in
// a native shell; it says so in its user agent ("DiamondProtocolApp/<version>"), registers the phone for Apple push
// notifications (APNs) once someone signs in, and asks for each notice's words through a notification service extension,
// so nothing personal travels through Apple: the push itself carries only the business's name, a generic line, the
// notice's opaque id and the badge count (the owner's rule for Web Push, push.js, kept for Apple's push too).
//
// Apple push is sent from here over HTTP/2 with a token (a .p8 key from the Apple Developer account): APNS_KEY (the
// key's text; "\n" may be written as \n, or the whole file base64), APNS_KEY_ID, APNS_TEAM_ID and APNS_BUNDLE_ID
// (default com.diamondprotocol.app). Until they're set, pushes are simulated: logged in ctx.apnsLog (tests) and the
// console, and the notice still lands in the app's notifications list. Tests stand Apple in with ctx.apnsSend.
//
// Digital sales (Apple guideline 3.1.1): programs and courses sold online, and membership plans marked app only
// (plans.app_only: training in the app, no sessions in person), are digital goods Apple would want sold through in-app
// purchase. Setting iphone_digital_sales: 'hidden' (default) leaves them out of the iPhone app entirely; 'link' shows a
// "Buy on our website" button that opens Safari (allowed for apps on the United States App Store since May 2025:
// guideline 3.1.1(a) and 3.1.3, US storefront). The website is unchanged either way.
import http2 from 'node:http2';
import { createPrivateKey, sign, createHash, randomBytes } from 'node:crypto';
import { newId, v, badRequest, notFound, HttpError } from '../util.js';
import { getSetting } from './families.js';
import { rateLimit } from './security.js';

export const UA_MARK = /DiamondProtocolApp\/([\d.]+)/;
export const isNative = (userAgent) => UA_MARK.test(String(userAgent ?? ''));
export const nativeVersion = (userAgent) => String(userAgent ?? '').match(UA_MARK)?.[1] ?? null;
export const DIGITAL_MODES = ['hidden', 'link'];
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const MAX_DEVICES_PER_PERSON = 10;

// ---------- Digital sales in the iPhone app ----------
export const digitalMode = (ctx) => (DIGITAL_MODES.includes(getSetting(ctx, 'iphone_digital_sales')) ? getSetting(ctx, 'iphone_digital_sales') : 'hidden');
// What the app's pages need to know: whether this request is the iPhone app and what to do with digital sales.
export function appInfo(ctx, r) {
  if (!r?.native) return { native: false };
  const base = ctx.publicUrl || r.baseUrl || '';
  return { native: true, platform: 'ios', version: nativeVersion(r.userAgent), digital_sales: digitalMode(ctx), website: base ? `${base}/client?tab=programs` : null };
}
// A digital purchase made from inside the iPhone app is refused (the page hides them; this stops an old page or a
// hand-made request). 'link' mode sends people to the website, so it is refused there too.
export function refuseDigital(r, what = 'This') {
  if (!r?.native) return;
  throw new HttpError(403, 'not_in_app', `${what} can't be bought in the iPhone app. Buy it on our website, then it shows up here.`);
}
// The family shop as the iPhone app sees it: nothing for sale, what's owned still listed (so a program bought on the
// website keeps working), and how to buy.
export function shopFor(ctx, r, shop) {
  if (!r?.native) return shop;
  const info = appInfo(ctx, r);
  return { ...shop, items: [], hidden_in_app: true, buy_on_website: info.digital_sales === 'link' ? info.website : null };
}
export const plansFor = (r, plans) => (r?.native ? plans.filter((p) => !p.app_only) : plans);

// ---------- Devices ----------
// The family app registers the phone after sign-in: token (hex from Apple), environment (sandbox for builds from Xcode,
// production for TestFlight and the App Store). Answers a secret the notification extension sends back when it asks for
// a notice's words; only its hash is kept. A token registered again follows whoever is signed in now.
export function registerDevice(ctx, who, body = {}, { userAgent = null } = {}) {
  if (!who?.guardian && !who?.client) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
  const token = v.str(body.token, 'token', { max: 200 }).toLowerCase();
  if (!/^[0-9a-f]{32,200}$/.test(token)) throw badRequest('token must be the device token from Apple, in hex.');
  const environment = v.oneOf(body.environment ?? 'production', 'environment', ['sandbox', 'production']);
  const app = v.oneOf(body.app ?? 'family', 'app', ['family']);
  const secret = b64u(randomBytes(24)), now = ctx.now(), h = sha(token);
  const g = who.guardian?.id ?? null, c = who.client?.id ?? null;
  const cur = ctx.db.get('SELECT id FROM native_devices WHERE token_hash = ?', h);
  if (cur) ctx.db.run('UPDATE native_devices SET guardian_id = ?, client_id = ?, environment = ?, app = ?, secret_hash = ?, app_version = ?, device_name = ?, last_used_at = ?, failed_at = NULL, fail_reason = NULL WHERE id = ?',
    g, c, environment, app, sha(secret), nativeVersion(userAgent), v.str(body.device_name, 'device_name', { max: 80, optional: true }) ?? null, now, cur.id);
  else {
    const mine = ctx.db.all('SELECT id FROM native_devices WHERE (guardian_id IS ? AND client_id IS ?) ORDER BY COALESCE(last_used_at, created_at)', g, c);
    if (mine.length >= MAX_DEVICES_PER_PERSON) ctx.db.run('DELETE FROM native_devices WHERE id = ?', mine[0].id);
    ctx.db.run(`INSERT INTO native_devices (id, token_hash, token, app, environment, guardian_id, client_id, secret_hash, app_version, device_name, created_at, last_used_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, newId('dev'), h, token, app, environment, g, c, sha(secret), nativeVersion(userAgent), v.str(body.device_name, 'device_name', { max: 80, optional: true }) ?? null, now, now);
  }
  return { registered: true, secret, apns: apnsConfig().ready ? 'ready' : 'simulated' };
}
// Signing out on the phone takes the phone off (by its token; a token belonging to someone else is left alone).
export function removeDevice(ctx, who, body = {}) {
  const token = v.str(body.token, 'token', { max: 200 }).toLowerCase();
  const r = ctx.db.run('DELETE FROM native_devices WHERE token_hash = ? AND (guardian_id = ? OR client_id = ?)', sha(token), who?.guardian?.id ?? '', who?.client?.id ?? '');
  return { removed: r.changes };
}

// ---------- Sending ----------
export function apnsConfig() {
  let key = process.env.APNS_KEY || '';
  if (key && !key.includes('BEGIN')) { try { key = Buffer.from(key, 'base64').toString('utf8'); } catch { key = ''; } }
  key = key.replace(/\\n/g, '\n').trim();
  const keyId = (process.env.APNS_KEY_ID || '').trim(), teamId = (process.env.APNS_TEAM_ID || '').trim();
  const topic = (process.env.APNS_BUNDLE_ID || 'com.diamondprotocol.app').trim();
  const problems = [];
  if (key && !/BEGIN PRIVATE KEY/.test(key)) problems.push('APNS_KEY must be the text of the .p8 file from Apple (it starts with -----BEGIN PRIVATE KEY-----).');
  if (key && !/^[A-Z0-9]{10}$/.test(keyId)) problems.push('APNS_KEY_ID must be the 10-character Key ID shown beside the key in your Apple Developer account.');
  if (key && !/^[A-Z0-9]{10}$/.test(teamId)) problems.push('APNS_TEAM_ID must be your 10-character Team ID (Apple Developer → Membership).');
  return { ready: !!key && !problems.length, key, keyId, teamId, topic, problems, set: !!key };
}
let jwtCache = null;
function providerToken(cfg, now = Date.now()) {
  if (jwtCache && jwtCache.keyId === cfg.keyId && now - jwtCache.at < 40 * 60000) return jwtCache.token;   // Apple wants a fresh one within the hour, and no more than one every 20 minutes
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: cfg.keyId })), claims = b64u(JSON.stringify({ iss: cfg.teamId, iat: Math.floor(now / 1000) }));
  const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key: createPrivateKey(cfg.key), dsaEncoding: 'ieee-p1363' });
  jwtCache = { keyId: cfg.keyId, at: now, token: `${head}.${claims}.${b64u(sig)}` };
  return jwtCache.token;
}
export const _providerToken = providerToken;   // tests check the signature
const sessions = new Map();
function session(host) {
  let s = sessions.get(host);
  if (!s || s.closed || s.destroyed) {
    s = http2.connect(host);
    s.on('error', () => sessions.delete(host));
    s.on('close', () => sessions.delete(host));
    s.unref?.();
    sessions.set(host, s);
  }
  return s;
}
function sendToApple(cfg, device, payload) {
  const host = device.environment === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  return new Promise((resolve) => {
    let req;
    try {
      req = session(host).request({ ':method': 'POST', ':path': `/3/device/${device.token}`, authorization: `bearer ${providerToken(cfg)}`, 'apns-topic': cfg.topic, 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400), 'content-type': 'application/json' });
    } catch (e) { return resolve({ status: 0, reason: e.message }); }
    let status = 0, body = '';
    req.setTimeout(10000, () => { req.close(); resolve({ status: 0, reason: 'timeout' }); });
    req.on('response', (h) => { status = h[':status']; });
    req.on('data', (d) => { body += d; });
    req.on('end', () => { let reason = null; try { reason = JSON.parse(body).reason; } catch {} resolve({ status, reason }); });
    req.on('error', (e) => resolve({ status: 0, reason: e.message }));
    req.end(JSON.stringify(payload));
  });
}

// Every phone that should hear about one athlete's notice: the athlete's own sign-ins, and each parent of the family.
export function devicesFor(ctx, clientId) {
  return ctx.db.all(`SELECT d.* FROM native_devices d WHERE d.client_id = ?
    OR d.guardian_id IN (SELECT g.id FROM guardians g JOIN clients c ON c.family_id = g.family_id WHERE c.id = ?)`, clientId, clientId);
}
// Called by push.notify after the notice is written. Never awaited by callers; tests await ctx.pushPending.
export function notifyDevices(ctx, clientId, notice) {
  const devices = devicesFor(ctx, clientId);
  if (!devices.length) return 0;
  const cfg = apnsConfig();
  const p = Promise.allSettled(devices.map(async (d) => {
    const payload = {
      aps: { alert: { title: getSetting(ctx, 'business_name'), body: 'You have a new notification.' }, sound: 'default', 'mutable-content': 1, 'thread-id': String(notice.kind ?? 'message').split(':')[0], badge: unseenFor(ctx, d) },
      nid: notice.id
    };
    const send = ctx.apnsSend ?? (cfg.ready ? (dev, pl) => sendToApple(cfg, dev, pl) : null);
    if (!send) {   // simulated until the Apple key is set
      (ctx.apnsLog ??= []).push({ device: d.id, payload });
      if (!ctx.testMode && !process.env.DP_QUIET) console.log(`Apple push (simulated, no APNS_KEY): ${notice.kind} to device ${d.id}`);
      return { simulated: true };
    }
    const res = await send(d, payload);
    if (res.status === 200) ctx.db.run('UPDATE native_devices SET last_used_at = ?, failed_at = NULL, fail_reason = NULL WHERE id = ?', ctx.now(), d.id);
    else if (res.status === 410 || (res.status === 400 && ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(res.reason))) ctx.db.run('DELETE FROM native_devices WHERE id = ?', d.id);   // the app was removed, or the token isn't ours
    else ctx.db.run('UPDATE native_devices SET failed_at = ?, fail_reason = ? WHERE id = ?', ctx.now(), String(res.reason ?? res.status).slice(0, 120), d.id);
    return res;
  }));
  if (ctx.pushPending) ctx.pushPending.push(p);
  return devices.length;
}
// The app icon's badge: the notices not yet tapped for everyone this phone hears about.
function unseenFor(ctx, d) {
  const since = new Date(Date.parse(ctx.now()) - 30 * 86400000).toISOString();
  return ctx.db.get(`SELECT COUNT(*) AS n FROM push_notices WHERE seen_at IS NULL AND created_at >= ? AND client_id IN (
    SELECT ? UNION SELECT c.id FROM clients c JOIN guardians g ON g.family_id = c.family_id WHERE g.id = ? AND c.archived_at IS NULL)`, since, d.client_id ?? '', d.guardian_id ?? '').n;
}
// The notification service extension asks for the words of one notice: token + secret (the phone's own) + the notice id.
// Only a notice for someone this phone hears about is answered; a parent's phone sees the athlete's first name first.
export function noticeFor(ctx, body = {}, { ip = null } = {}) {
  if (ip) rateLimit(`native-notice:${ip}`, 240, 15 * 60000);
  const token = v.str(body.token, 'token', { max: 200 }).toLowerCase(), secret = v.str(body.secret, 'secret', { max: 100 }), id = v.str(body.id, 'id', { max: 60 });
  const d = ctx.db.get('SELECT * FROM native_devices WHERE token_hash = ?', sha(token));
  if (!d || d.secret_hash !== sha(secret)) throw notFound('Device');
  const n = ctx.db.get('SELECT n.id, n.client_id, n.kind, n.title, n.body, n.url, n.created_at, c.name AS athlete FROM push_notices n JOIN clients c ON c.id = n.client_id WHERE n.id = ?', id);
  if (!n || !devicesFor(ctx, n.client_id).some((x) => x.id === d.id)) throw notFound('Notification');
  const forParent = d.client_id !== n.client_id;
  ctx.db.run('UPDATE native_devices SET last_used_at = ? WHERE id = ?', ctx.now(), d.id);
  return { id: n.id, kind: n.kind, title: forParent ? `${n.athlete.split(' ')[0]}: ${n.title}` : n.title, body: n.body, url: n.url || '/client', created_at: n.created_at, badge: unseenFor(ctx, d) };
}

// The owner's view (API & integrations → iPhone app): is Apple push set up, how many phones, what digital sales do.
export function status(ctx) {
  const cfg = apnsConfig();
  const counts = ctx.db.get(`SELECT COUNT(*) AS n, SUM(CASE WHEN guardian_id IS NOT NULL THEN 1 ELSE 0 END) AS parents, SUM(CASE WHEN failed_at IS NOT NULL THEN 1 ELSE 0 END) AS failing FROM native_devices`);
  return { apns: cfg.ready ? 'ready' : cfg.set ? 'problem' : 'simulated', problems: cfg.problems, bundle_id: cfg.topic, devices: counts.n ?? 0, parent_devices: counts.parents ?? 0, failing: counts.failing ?? 0, digital_sales: digitalMode(ctx), team_id: cfg.teamId || process.env.APPLE_TEAM_ID || null };
}
export function forgetClient(ctx, clientId) { ctx.db.run('DELETE FROM native_devices WHERE client_id = ?', clientId); }

// Universal links (/.well-known/apple-app-site-association): with APPLE_TEAM_ID set, links to /client and /app (sign-in
// emails, notices) open the iPhone app when it's installed, else the website as before.
export function siteAssociation() {
  const team = (process.env.APPLE_TEAM_ID || process.env.APNS_TEAM_ID || '').trim();
  if (!/^[A-Z0-9]{10}$/.test(team)) return null;
  const app = `${team}.${(process.env.APNS_BUNDLE_ID || 'com.diamondprotocol.app').trim()}`;
  return { applinks: { details: [{ appIDs: [app], components: [{ '/': '/client*' }, { '/': '/app*' }, { '/': '/here/*' }] }] }, webcredentials: { apps: [app] } };
}
