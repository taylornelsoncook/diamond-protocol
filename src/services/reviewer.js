// Accounts for Apple's App Review (owner's yes, December 13). Apple's reviewer can't read an emailed code, so the
// made-up family signs in with a password, and the Coach app's reviewer with a coach login. The password lives only in
// the host's settings (APP_REVIEW_PASSWORD, 10+ characters): set, every start makes or refreshes the accounts with it;
// removed, the next start turns them off (the coach login off, the family's password cleared), so they don't outlive
// the review. Nothing is ever emailed to these addresses (they're on the stop list).
import { hashPassword, newId } from '../util.js';
import { createClient } from './clients.js';
import * as programs from './programs.js';
import { giveFree } from './shop.js';

export const PARENT_EMAIL = 'appreview.parent@diamondprotocol.org';
export const COACH_EMAIL = 'appreview.coach@diamondprotocol.org';
const PARENT = 'Jordan Reviewer', KIDS = ['Casey Reviewer', 'Riley Reviewer'], COACH = 'Coach Reviewer';

export async function ensureReviewer(ctx, password = process.env.APP_REVIEW_PASSWORD) {
  const pw = String(password ?? '').trim();
  if (!pw) return turnOff(ctx);
  if (pw.length < 10) return { ok: false, problem: 'APP_REVIEW_PASSWORD must be at least 10 characters.' };
  const now = ctx.now();
  for (const e of [PARENT_EMAIL, COACH_EMAIL]) ctx.db.run(`INSERT OR IGNORE INTO email_optouts (email, source, created_at) VALUES (?, 'app review', ?)`, e, now);

  // The family: a parent with a password, two athletes, the waiver signed so nothing stops a booking.
  let g = ctx.db.get('SELECT id, family_id FROM guardians WHERE email = ?', PARENT_EMAIL);
  if (!g) {
    const first = await createClient(ctx, { name: KIDS[0], birth_date: '2011-04-12', sport: 'Soccer', parent: { name: PARENT, email: PARENT_EMAIL }, send_welcome: false });
    await createClient(ctx, { name: KIDS[1], birth_date: '2013-09-03', sport: 'Baseball', family_id: first.family.id, send_welcome: false });
    g = ctx.db.get('SELECT id, family_id FROM guardians WHERE email = ?', PARENT_EMAIL);
  }
  ctx.db.run('UPDATE guardians SET password_hash = ?, password_set_at = ? WHERE id = ?', hashPassword(pw), now, g.id);
  const wv = ctx.db.get(`SELECT value FROM settings WHERE key = 'waiver_version'`)?.value ?? '1';
  ctx.db.run(`UPDATE families SET waiver_version = ?, waiver_signed_by = ?, waiver_signed_at = COALESCE(waiver_signed_at, ?) WHERE id = ?`, wv, `${PARENT} (App Review account)`, now, g.family_id);
  ctx.db.run('UPDATE clients SET archived_at = NULL WHERE family_id = ?', g.family_id);

  // A program, given free, so the athletes' workouts open (the app opens with a membership or a program).
  const program = ctx.db.get(`SELECT id, name FROM programs WHERE kind = 'program' AND sent_from IS NULL ORDER BY created_at LIMIT 1`);
  if (program) {
    for (const c of ctx.db.all('SELECT id FROM clients WHERE family_id = ?', g.family_id)) {
      if (!ctx.db.get('SELECT id FROM assignments WHERE client_id = ? AND active = 1', c.id)) programs.assign(ctx, program.id, c.id);
      const onIt = ctx.db.get('SELECT id FROM assignments WHERE client_id = ? AND program_id = ? AND active = 1', c.id, program.id);
      const has = ctx.db.get(`SELECT id FROM purchases WHERE client_id = ? AND item_kind = 'program' AND item_id = ? AND status IN ('active', 'trial')`, c.id, program.id);
      if (onIt && !has) giveFree(ctx, c.id, program.id, { name: 'App Review setup' });
    }
  }

  // The coach login for the Coach app.
  const u = ctx.db.get('SELECT id FROM users WHERE email = ?', COACH_EMAIL);
  if (u) ctx.db.run('UPDATE users SET password_hash = ?, active = 1, must_change_password = 0, failed_logins = 0, locked_until = NULL WHERE id = ?', hashPassword(pw), u.id);
  else ctx.db.run(`INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'coach', ?)`, newId('usr'), COACH_EMAIL, COACH, hashPassword(pw), now);
  return { ok: true, parent: PARENT_EMAIL, coach: COACH_EMAIL, program: program?.name ?? null };
}

function turnOff(ctx) {
  const g = ctx.db.get('SELECT id FROM guardians WHERE email = ? AND password_hash IS NOT NULL', PARENT_EMAIL);
  if (g) {
    ctx.db.run('UPDATE guardians SET password_hash = NULL, password_set_at = NULL WHERE id = ?', g.id);
    ctx.db.run('DELETE FROM portal_sessions WHERE guardian_id = ?', g.id);
  }
  const u = ctx.db.get('SELECT id FROM users WHERE email = ? AND active = 1', COACH_EMAIL);
  if (u) {
    ctx.db.run('UPDATE users SET active = 0 WHERE id = ?', u.id);
    ctx.db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  }
  return { ok: true, off: !!(g || u) };
}
