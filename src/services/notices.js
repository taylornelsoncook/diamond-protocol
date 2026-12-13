import { getSetting } from './families.js';
import { notify } from './push.js';
import { sendEmail } from './mail.js';

// Automatic notices to families (owner decision, December 13 2026: "delete the text option altogether ... create a
// notification service through the app"). Every event that used to go by text goes as an app notification to the
// athletes it is about: the bell in the Athlete app (parents see it through the family's Workout tab) and a push to every
// phone that allowed notifications (push.notify; the iPhone app hooks in there too). The emails that already go with
// these events are sent by their callers; the day-before reminder, which had no email, is emailed only to a family
// whose athletes can't get a push. Texting was removed in one pull request ("Remove text messages; notify through the
// app"), so a gym that wants texts back can find it in the history; the texts table and the parents' old text consent
// columns are kept as data (unused) so no history is lost.

export const NOTICE_KINDS = {
  reminder: 'Reminder the day before a booked session',
  waitlist: 'When an athlete moves off the waitlist',
  canceled: 'When you cancel a session',
  payment_failed: 'When a membership payment doesn\'t go through'
};
const TITLES = { reminder: 'Session tomorrow', waitlist: 'A spot opened', canceled: 'Session canceled', payment_failed: 'Payment didn\'t go through' };
export const noticesOn = (ctx, kind) => !getSetting(ctx, 'notices_off').split(',').includes(kind);

const hasTable = (ctx, name) => !!ctx.db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, name);
// Can this athlete's notices reach a phone right now? A web push subscription, or (once the iPhone app is in) a
// registered iPhone of the athlete or of a parent in the family.
export function reachable(ctx, clientId) {
  if (ctx.db.get('SELECT 1 FROM push_subscriptions WHERE client_id = ? LIMIT 1', clientId)) return true;
  if (hasTable(ctx, 'native_devices')) {
    return !!ctx.db.get(`SELECT 1 FROM native_devices WHERE client_id = ? OR guardian_id IN (SELECT g.id FROM guardians g JOIN clients c ON c.family_id = g.family_id WHERE c.id = ?) LIMIT 1`, clientId, clientId);
  }
  return false;
}

// A notice to each named athlete of the family (every current athlete when none are named), skipping archived ones.
export function notifyAthletes(ctx, familyId, clientIds, { kind, title = null, body, url = '/app' }) {
  if (!familyId || !noticesOn(ctx, kind)) return [];
  const ids = clientIds?.length ? clientIds : ctx.db.all('SELECT id FROM clients WHERE family_id = ?', familyId).map((c) => c.id);
  const out = [];
  for (const id of [...new Set(ids)]) {
    if (!ctx.db.get('SELECT 1 FROM clients WHERE id = ? AND family_id = ? AND archived_at IS NULL', id, familyId)) continue;
    out.push(notify(ctx, id, { title: title ?? `${getSetting(ctx, 'business_name')}: ${TITLES[kind] ?? 'Update'}`, body, url, kind }));
  }
  return out;
}

// Reminders for sessions starting in the next 24 hours, one per family per session. Bookings made less than a day ahead
// are skipped (the family just got a confirmation). Runs hourly; each booking is reminded at most once. Each athlete gets
// a notice; a family none of whose athletes can get a push is emailed instead (not to addresses that opted out).
export async function sendReminders(ctx, asOf = ctx.now()) {
  const until = new Date(Date.parse(asOf) + 24 * 3600000).toISOString();
  const rows = ctx.db.all(`SELECT b.id, b.created_at, b.client_id, s.id AS session_id, s.name AS session_name, s.starts_at, l.name AS location_name, c.name AS client_name, c.family_id
    FROM bookings b JOIN class_sessions s ON s.id = b.session_id JOIN locations l ON l.id = s.location_id JOIN clients c ON c.id = b.client_id
    WHERE b.status = 'booked' AND b.reminded_at IS NULL AND c.archived_at IS NULL AND s.status = 'scheduled' AND s.starts_at > ? AND s.starts_at <= ? ORDER BY s.starts_at, c.name`, asOf, until);
  const on = noticesOn(ctx, 'reminder');
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.family_id}|${r.session_id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const zone = getSetting(ctx, 'timezone'), biz = getSetting(ctx, 'business_name');
  const when = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  let sent = 0;
  for (const list of groups.values()) {
    const s = list[0];
    const due = list.filter((r) => Date.parse(r.created_at) <= Date.parse(r.starts_at) - 24 * 3600000);
    if (on && s.family_id && due.length) {
      const names = due.map((r) => r.client_name.split(' ')[0]);
      const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} have` : `${names[0]} has`;
      const line = `${who} ${s.session_name} ${when(s.starts_at)} at ${s.location_name}.`;
      for (const r of due) notify(ctx, r.client_id, { title: `${biz}: ${s.session_name} tomorrow`, body: `${r.client_name.split(' ')[0]} has ${s.session_name} ${when(s.starts_at)} at ${s.location_name}. Can't make it? Cancel in the Athlete app.`, url: '/app', kind: 'reminder' });
      if (!due.some((r) => reachable(ctx, r.client_id))) {
        const to = ctx.db.all('SELECT email FROM guardians WHERE family_id = ? AND email IS NOT NULL AND lower(email) NOT IN (SELECT lower(email) FROM email_optouts)', s.family_id);
        for (const g of to) sendEmail(ctx, { to: g.email, subject: `Reminder: ${s.session_name} ${when(s.starts_at)}`, text: `Reminder: ${line}\n\nCan't make it? Cancel in the Athlete app: ${ctx.publicUrl ?? ''}/client\n\nTurn on notifications in the Athlete app to get reminders on your phone instead.\n\n${biz}` }).catch(() => {});
      }
      sent++;
    }
    for (const r of list) ctx.db.run('UPDATE bookings SET reminded_at = ? WHERE id = ?', ctx.now(), r.id);
  }
  return sent;
}
