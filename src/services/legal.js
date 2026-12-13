import { readFileSync } from 'node:fs';
import { newId, v, notFound, conflict, badRequest, HttpError } from '../util.js';
import { gamesOf } from './gameweek.js';
import { getSetting, getFamily } from './families.js';
import { emit } from './events.js';
import { sendEmail } from './mail.js';
import { forgetFamily as forgetWearables } from './wearables.js';
import { forExport as formChecksOf, removeAllFor as removeFormChecks } from './formchecks.js';
import { forExport as sprintClipsOf, removeAllFor as removeSprintClips } from './sprint.js';
import { forExport as liftChecksOf } from './lifts.js';
import { forExport as progressionsOf } from './progression.js';
import { forExport as swapsOf } from './live.js';
import { forExport as groupsOf } from './groups.js';
import { forExport as monthlyOf } from './monthly.js';
import { forExport as trainingProfileOf, forgetClient as forgetTrainingProfile } from './startup.js';
import { forExport as adjustmentsOf, forgetClient as forgetAdjustments } from './adapt.js';
import { forgetClient as forgetPush } from './push.js';
import { forExport as weeklyOf, forgetClient as forgetWeekly } from './weekly.js';
import { forExport as feedOf } from './feed.js';
import { forExport as barSpeedOf, forgetClient as forgetBarSpeed } from './vbt.js';
import { forExport as profileTagsOf } from './profiletags.js';
import { forExport as priceLocksOf } from './pricelocks.js';
import { forExport as openGymOf } from './opengym.js';
import { forExport as mediaOf, published as mediaPublished } from './media.js';
import { exerciseMaxesExport } from './maxes.js';

// ---------- Terms and privacy ----------
export const published = (ctx, kind) => !getSetting(ctx, `${kind}_text`).trim().startsWith('[');
export function legalDocs(ctx) {
  const doc = (kind) => ({ text: getSetting(ctx, `${kind}_text`), version: Number(getSetting(ctx, `${kind}_version`)), updated: getSetting(ctx, `${kind}_updated`) || null, published: published(ctx, kind) });
  // The media release is signed per athlete in the portal, never a public page: only whether it is published is answered here.
  return { business_name: getSetting(ctx, 'business_name'), business_address: getSetting(ctx, 'business_address'), terms: doc('terms'), privacy: doc('privacy'), media_release: { version: Number(getSetting(ctx, 'media_release_version')), updated: getSetting(ctx, 'media_release_updated') || null, published: mediaPublished(ctx) } };
}
// The drafted wording (docs/legal/*.txt, written for the owner's lawyer to review): the owner presses "Use the drafted
// wording" on Settings and the text lands in the box with the business's details filled in, to read, change and save.
// Nothing is published by this: the owner still saves. {{contact_email}} is the sending address's email part.
export const DRAFT_KINDS = ['waiver', 'terms', 'privacy', 'media-release', 'card-consent'];
export function drafts(ctx) {
  const from = String(ctx.mail?.from ?? '');
  const email = (from.match(/<([^>]+)>/)?.[1] ?? (from.includes('@') ? from : '')).trim() || '[your contact email]';
  const fill = { business_name: getSetting(ctx, 'business_name'), business_address: getSetting(ctx, 'business_address') || '[your business address]', contact_email: email,
    late_cancel_hours: getSetting(ctx, 'late_cancel_hours'), public_url: ctx.publicUrl || '' };
  const out = {};
  for (const kind of DRAFT_KINDS) {
    const text = readFileSync(new URL(`../../docs/legal/${kind}.txt`, import.meta.url), 'utf8');
    out[kind.replace('-', '_')] = text.replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k] ?? '').trim();
  }
  return { ...out, filled_in: fill, note: 'Drafts for a lawyer to review, not legal advice. Saving them on Settings publishes them to families.' };
}
// What this parent still needs to accept (only published documents count).
export function consentStatus(ctx, guardianId) {
  const needs = [];
  for (const kind of ['terms', 'privacy']) {
    if (!published(ctx, kind)) continue;
    const version = Number(getSetting(ctx, `${kind}_version`));
    if (!ctx.db.get('SELECT 1 FROM consents WHERE guardian_id = ? AND kind = ? AND version = ?', guardianId, kind, version)) needs.push(kind);
  }
  return { needs, ok: needs.length === 0 };
}
export function recordConsent(ctx, guardian, { ip } = {}) {
  const out = [];
  for (const kind of ['terms', 'privacy']) {
    const version = Number(getSetting(ctx, `${kind}_version`));
    if (ctx.db.get('SELECT 1 FROM consents WHERE guardian_id = ? AND kind = ? AND version = ?', guardian.id, kind, version)) continue;
    ctx.db.run('INSERT INTO consents (id, guardian_id, family_id, kind, version, accepted_by, ip, accepted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      newId('cst'), guardian.id, guardian.family_id, kind, version, `${guardian.name} <${guardian.email}>`, ip ?? null, ctx.now());
    out.push({ kind, version });
  }
  return { accepted: out, ...consentStatus(ctx, guardian.id) };
}
export function requireAgreements(ctx, guardian) {
  const s = consentStatus(ctx, guardian.id);
  if (!s.ok) throw new HttpError(409, 'agreements_required', `Please accept the updated ${s.needs.map((k) => (k === 'terms' ? 'terms of service' : 'privacy policy')).join(' and ')} on the Family tab first.`);
}
export function familyConsents(ctx, familyId) {
  return ctx.db.all('SELECT kind, version, accepted_by, accepted_at FROM consents WHERE family_id = ? ORDER BY accepted_at DESC', familyId);
}

// ---------- A family's data, as a download ----------
export function exportFamily(ctx, familyId) {
  const f = ctx.db.get('SELECT id, name, created_at, card_brand, card_last4, card_exp, waiver_version, waiver_signed_by, waiver_signed_at FROM families WHERE id = ?', familyId);
  if (!f) throw notFound('Family');
  const kids = ctx.db.all(`SELECT id, athlete_id, name, email, phone, birth_date, sex, sport, position, school, grad_year, medical_notes, emergency_name, emergency_phone, created_at, archived_at FROM clients WHERE family_id = ?`, familyId);
  const per = (sql, id) => ctx.db.all(sql, id);
  return {
    exported_at: ctx.now(), business: getSetting(ctx, 'business_name'),
    family: { ...f, card: f.card_last4 ? `${f.card_brand} ending ${f.card_last4}${f.card_exp ? `, expires ${f.card_exp}` : ''}` : null, card_brand: undefined, card_last4: undefined, card_exp: undefined },
    parents: ctx.db.all('SELECT name, email, phone, relationship, sms_opt_in_at AS texts_turned_on_at, sms_opt_out_at AS texts_stopped_at, created_at FROM guardians WHERE family_id = ?', familyId),
    ...feedOf(ctx, familyId),   // team_feed_comments and team_feed_bumps (version 78)
    parent_lessons_read: ctx.db.all('SELECT g.name AS parent, l.title AS lesson, p.completed_at FROM guardian_lesson_progress p JOIN guardians g ON g.id = p.guardian_id JOIN lessons l ON l.id = p.lesson_id WHERE g.family_id = ? ORDER BY p.completed_at', familyId),
    texts: ctx.db.all('SELECT direction, phone, body, status, created_at FROM texts WHERE family_id = ? ORDER BY created_at', familyId),
    pay_links: ctx.db.all(`SELECT description, amount_cents, status, sent_to, sent_at, paid_at, created_at FROM pay_links WHERE client_id IN (SELECT id FROM clients WHERE family_id = ?) ORDER BY created_at`, familyId),
    announcement_emails: ctx.db.all('SELECT c.subject, r.email, r.sent_at, r.clicked_at, r.unsubscribed_at FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id WHERE r.family_id = ? ORDER BY r.sent_at', familyId),
    review_requests: ctx.db.all('SELECT reason, detail, sent_to, sent_at, clicked_at, opted_out_at FROM review_requests WHERE family_id = ? ORDER BY sent_at', familyId),
    inquiries: ctx.db.all(`SELECT parent_name, email, phone, athlete_name, athlete_age, sport, message, source, status, created_at FROM leads WHERE family_id = ? OR email IN (SELECT email FROM guardians WHERE family_id = ?)`, familyId, familyId),
    // CRM (version 45): notes, calls, emails and texts with the family or from their inquiry, and follow-up tasks.
    contact_history: ctx.db.all(`SELECT kind, outcome, subject, body, sent_to, by_name AS by, at FROM lead_activity WHERE family_id = ? OR client_id IN (SELECT id FROM clients WHERE family_id = ?)
      OR lead_id IN (SELECT id FROM leads WHERE family_id = ? OR email IN (SELECT email FROM guardians WHERE family_id = ?)) ORDER BY at`, familyId, familyId, familyId, familyId),
    follow_up_tasks: ctx.db.all(`SELECT title, due_date, done_at, created_at FROM crm_tasks WHERE family_id = ? OR client_id IN (SELECT id FROM clients WHERE family_id = ?)
      OR lead_id IN (SELECT id FROM leads WHERE family_id = ? OR email IN (SELECT email FROM guardians WHERE family_id = ?)) ORDER BY created_at`, familyId, familyId, familyId, familyId),
    agreements: familyConsents(ctx, familyId),
    // Parent portal: profiles a parent said were their child's (by Athlete ID), and the devices signed in.
    profile_claims: ctx.db.all('SELECT athlete_id, guardian_name AS asked_by, status, created_at, resolved_at FROM profile_claims WHERE family_id = ? ORDER BY created_at', familyId),
    signed_in_devices: ctx.db.all(`SELECT COALESCE(g.name, c.name) AS person, CASE WHEN g.id IS NOT NULL THEN 'parent' ELSE 'athlete' END AS kind, s.user_agent AS device, s.created_at, s.last_seen_at
      FROM portal_sessions s LEFT JOIN guardians g ON g.id = s.guardian_id LEFT JOIN clients c ON c.id = s.client_id
      WHERE (g.family_id = ? OR c.family_id = ?) AND s.expires_at > ? ORDER BY s.created_at`, familyId, familyId, ctx.now()),
    sign_in_passwords: ctx.db.all(`SELECT name, 'parent' AS kind, password_set_at AS set_at FROM guardians WHERE family_id = ? AND password_hash IS NOT NULL
      UNION ALL SELECT name, 'athlete', password_set_at FROM clients WHERE family_id = ? AND password_hash IS NOT NULL`, familyId, familyId),
    athletes: kids.map((k) => ({
      ...k,
      bookings: per(`SELECT s.name AS session, s.starts_at, b.status, b.coverage, b.note AS note_for_coach FROM bookings b JOIN class_sessions s ON s.id = b.session_id WHERE b.client_id = ? ORDER BY s.starts_at`, k.id),
      membership_requests: per(`SELECT kind, note, status, guardian_name AS asked_by, created_at, resolved_at, resolution_note FROM membership_requests WHERE client_id = ? ORDER BY created_at`, k.id),
      memberships: per(`SELECT p.name AS plan, s.status, s.created_at, s.current_period_end FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.client_id = ?`, k.id),
      invoices: per(`SELECT amount_cents, refunded_cents, status, period_start, period_end, paid_at, created_at FROM invoices WHERE client_id = ? ORDER BY created_at`, k.id),
      refunds: per(`SELECT r.amount_cents, r.reason, r.created_at FROM invoice_refunds r JOIN invoices i ON i.id = r.invoice_id WHERE i.client_id = ? ORDER BY r.created_at`, k.id),
      purchases: per(`SELECT (SELECT GROUP_CONCAT(i.name, ', ') FROM sale_items i WHERE i.sale_id = s.id) AS items, s.amount_cents, s.method, s.status, s.created_at FROM sales s WHERE s.client_id = ? ORDER BY s.created_at`, k.id),
      test_results: per(`SELECT t.name AS test, r.metric, r.side, r.attempt, r.value, m.unit, r.timing, r.recorded_at FROM perf_results r JOIN perf_tests t ON t.id = r.test_id JOIN perf_metrics m ON m.test_id = r.test_id AND m.key = r.metric WHERE r.client_id = ? AND r.voided = 0 ORDER BY r.recorded_at`, k.id),
      workouts: per(`SELECT COALESCE(p.name, l.program_name) AS program, COALESCE(w.title, l.workout_title) AS workout, l.completed_at, l.rpe AS effort, l.notes FROM workout_logs l
        LEFT JOIN workouts w ON w.id = l.workout_id LEFT JOIN programs p ON p.id = w.program_id WHERE l.client_id = ? ORDER BY l.completed_at`, k.id),
      workout_sets: per(`SELECT l.completed_at, s.exercise_name AS exercise, s.set_no, s.weight, s.reps, s.rpe AS effort, s.note FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id WHERE l.client_id = ? ORDER BY l.completed_at, s.exercise_name, s.set_no`, k.id),
      daily_check_ins: per(`SELECT date, sleep_hours, hydration, soreness, energy, mood, note FROM daily_checkins WHERE client_id = ? ORDER BY date`, k.id),
      // Outside data brought in from wearables and other apps (version 47).
      outside_data: per(`SELECT day, metric, value, label, unit, source FROM athlete_metrics WHERE client_id = ? ORDER BY day, metric`, k.id),
      outside_workouts: per(`SELECT started_at, ended_at, minutes, activity, strain, calories, avg_hr, max_hr, source FROM athlete_workouts WHERE client_id = ? ORDER BY started_at`, k.id),
      form_checks: formChecksOf(ctx, k.id),   // the notes around the clips; the clips themselves are removed with the family
      sprint_analyses: sprintClipsOf(ctx, k.id),   // grades, timing and the coach's notes; never the clips
      lift_checks: liftChecksOf(ctx, k.id),   // what the video analysis measured and the coach's notes; a kept video is one of the form_checks above
      exercise_maxes: exerciseMaxesExport(ctx, k.id),   // every max saved per exercise, who saved it, what it replaced
      progression_steps: progressionsOf(ctx, k.id),
      exercise_swaps: swapsOf(ctx, k.id),
      ...groupsOf(ctx, k.id),   // groups and group_messages (version 87): the groups the athlete is in and what they wrote on the boards
      bar_speed: barSpeedOf(ctx, k.id),   // sets from velocity-based training devices (version 81)
      games: gamesOf(ctx, k.id),   // the athlete's games for the game-week helper (version 82)
      media_release: mediaOf(ctx, k.id),   // the public uses a parent allowed for photos and video, and any withdrawal (version 98)
      monthly_reports: monthlyOf(ctx, k.id),
      training_profile: trainingProfileOf(ctx, k.id),   // the start-up answers and the gear at home (version 67)
      plan_adjustments: adjustmentsOf(ctx, k.id),   // the adaptive plan's changes to their calendar (version 69)
      ...weeklyOf(ctx, k.id),   // weekly_notes and team_board_opt_in (version 71)
      open_gym: openGymOf(ctx, k.id),   // open gym sign-ins from the front-desk tablet (version 91)
      prepaid_funds: per(`SELECT delta_cents, kind, note, created_at FROM account_funds WHERE client_id = ? ORDER BY created_at`, k.id),   // the prepaid balance's ledger lines done for this athlete (version 95)
      profile_tags: profileTagsOf(ctx, k.id),   // tags like Legacy (version 90): staff-only labels, handed over on a data request
      price_locks: priceLocksOf(ctx, k.id),   // locked package prices (version 97)
      wearables_linked: per(`SELECT provider, status, connected_by_kind, connected_at, last_sync_at FROM wearable_connections WHERE client_id = ? ORDER BY provider`, k.id),
      outside_data_imports: per(`SELECT source, file_kind, filename, days, workouts, from_day, to_day, created_by, created_by_kind, created_at, undone_at FROM data_imports WHERE client_id = ? ORDER BY created_at`, k.id),
      lessons_completed: per(`SELECT l.title AS lesson, p.completed_at FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.client_id = ? ORDER BY p.completed_at`, k.id),
      lessons_opened: per(`SELECT l.title AS lesson, v.opened_at FROM lesson_views v JOIN lessons l ON l.id = v.lesson_id WHERE v.client_id = ? ORDER BY v.opened_at`, k.id),
      reading_reminders: per(`SELECT sent_at FROM lesson_reminders WHERE client_id = ? ORDER BY sent_at`, k.id),
      quizzes: per(`SELECT l.title AS lesson, q.score, q.total, q.passed, q.created_at FROM quiz_attempts q JOIN lessons l ON l.id = q.lesson_id WHERE q.client_id = ? ORDER BY q.created_at`, k.id),
      certificates: per(`SELECT c.title AS course, x.issued_at FROM course_certificates x JOIN courses c ON c.id = x.course_id WHERE x.client_id = ? ORDER BY x.issued_at`, k.id),
      progress_notes: per(`SELECT s.name AS testing_day, s.date, n.body AS note, n.approved_at FROM progress_notes n JOIN perf_sessions s ON s.id = n.perf_session_id WHERE n.client_id = ? AND n.approved_at IS NOT NULL ORDER BY s.date`, k.id),
      bought_online: per(`SELECT item_kind AS kind, title, amount_cents, status, created_at, refunded_at, trial_ends_at, canceled_at, granted_by AS given_free_by FROM purchases WHERE client_id = ? ORDER BY created_at`, k.id),
      skill_badges: per(`SELECT b.name AS badge, a.note, a.awarded_by, a.awarded_at FROM badge_awards a JOIN skill_badges b ON b.id = a.badge_id WHERE a.client_id = ? ORDER BY a.awarded_at`, k.id),
      // Owner decision: coach-only notes never go to a family (this export is what parents download, and what the owner
      // hands over for a data request); there is no separate staff export.
      staff_notes: per(`SELECT author_name AS written_by, body AS note, pinned, created_at, updated_at FROM client_notes WHERE client_id = ? AND coach_only = 0 ORDER BY created_at`, k.id),
      messages: per(`SELECT CASE from_kind WHEN 'coach' THEN staff_name ELSE author_name END AS written_by, from_kind AS sender, body, created_at FROM coach_messages WHERE client_id = ? ORDER BY created_at`, k.id)
    }))
  };
}

// ---------- Deletion requests ----------
export async function requestDeletion(ctx, guardian, body = {}) {
  const fam = getFamily(ctx, guardian.family_id);
  if (ctx.db.get(`SELECT 1 FROM data_requests WHERE family_id = ? AND kind = 'delete' AND status = 'open'`, fam.id)) throw conflict('Your deletion request is already with us. We\'ll email you when it\'s done.');
  const id = newId('dr');
  ctx.db.run(`INSERT INTO data_requests (id, family_id, family_name, requested_by, kind, status, note, created_at) VALUES (?, ?, ?, ?, 'delete', 'open', ?, ?)`,
    id, fam.id, fam.name, `${guardian.name} <${guardian.email}>`, v.str(body.note, 'note', { max: 1000, optional: true }), ctx.now());
  emit(ctx, 'family.deletion_requested', { request_id: id, family_id: fam.id, family_name: fam.name, requested_by: guardian.name });
  for (const o of ctx.db.all(`SELECT email FROM users WHERE role = 'owner' AND active = 1`)) {
    sendEmail(ctx, { to: o.email, subject: `Deletion request: ${fam.name}`, text: `${guardian.name} (${guardian.email}) asked for the ${fam.name}'s data to be deleted.\n\nReview it under Settings → Data requests.` }).catch(() => {});
  }
  await sendEmail(ctx, { to: guardian.email, subject: 'We received your deletion request', text: `We received your request to delete the ${fam.name}'s account and data. We'll email you when it's done.\n\n${getSetting(ctx, 'business_name')}` });
  return listDataRequests(ctx).find((r) => r.id === id);
}
// An athlete signed in with their own email asks for their account to be deleted (Apple requires every account that can
// sign in to the iPhone app to be able to start its deletion from inside the app). It is the same request the owner
// reviews under Settings → Data requests, for the athlete's family; the owner deletes it there.
export async function requestAthleteDeletion(ctx, client, body = {}) {
  if (!client.family_id) throw conflict('Ask your coach to delete your account: it isn\'t part of a family account yet.');
  const fam = getFamily(ctx, client.family_id);
  if (ctx.db.get(`SELECT 1 FROM data_requests WHERE family_id = ? AND kind = 'delete' AND status = 'open'`, fam.id)) throw conflict('Your deletion request is already with us. We\'ll email you when it\'s done.');
  const id = newId('dr');
  ctx.db.run(`INSERT INTO data_requests (id, family_id, family_name, requested_by, kind, status, note, created_at) VALUES (?, ?, ?, ?, 'delete', 'open', ?, ?)`,
    id, fam.id, fam.name, `${client.name}${client.email ? ` <${client.email}>` : ''} (athlete)`, v.str(body.note, 'note', { max: 1000, optional: true }), ctx.now());
  emit(ctx, 'family.deletion_requested', { request_id: id, family_id: fam.id, family_name: fam.name, requested_by: client.name });
  for (const o of ctx.db.all(`SELECT email FROM users WHERE role = 'owner' AND active = 1`)) {
    sendEmail(ctx, { to: o.email, subject: `Deletion request: ${fam.name}`, text: `${client.name} (athlete${client.email ? `, ${client.email}` : ''}) asked for their account and data to be deleted from the iPhone app or the portal.\n\nReview it under Settings → Data requests.` }).catch(() => {});
  }
  if (client.email) await sendEmail(ctx, { to: client.email, subject: 'We received your deletion request', text: `We received your request to delete your account and data. We'll email you when it's done.\n\n${getSetting(ctx, 'business_name')}` });
  return listDataRequests(ctx).find((r) => r.id === id);
}
export function listDataRequests(ctx, { status } = {}) {
  return ctx.db.all(`SELECT * FROM data_requests ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC LIMIT 200`, ...(status ? [status] : []));
}

// Deletes a family's personal information. Money records stay for accounting, with no names attached.
export async function deleteFamilyData(ctx, familyId, { confirm, requestId, actor } = {}) {
  const fam = getFamily(ctx, familyId);
  if (String(confirm ?? '').trim().toLowerCase() !== fam.name.toLowerCase()) throw badRequest(`Type the family name exactly (${fam.name}) to confirm.`);
  const parents = fam.guardians.map((g) => g.email);
  const kids = ctx.db.all('SELECT id FROM clients WHERE family_id = ?', familyId).map((k) => k.id);
  await forgetWearables(ctx, familyId);   // tokens revoked and forgotten first, so no pull lands after the data is gone
  for (const id of kids) await removeFormChecks(ctx, id);   // the clips in the private bucket, before the rows go
  for (const id of kids) await removeSprintClips(ctx, id);   // sprint clips too
  ctx.db.tx(() => {
    for (const id of kids) {
      ctx.db.run(`UPDATE subscriptions SET status = 'canceled', canceled_at = COALESCE(canceled_at, ?) WHERE client_id = ? AND status != 'canceled'`, ctx.now(), id);
      ctx.db.run(`DELETE FROM perf_results WHERE client_id = ?`, id);
      ctx.db.run(`DELETE FROM athlete_links WHERE client_id = ?`, id);
      ctx.db.run(`DELETE FROM athlete_id_aliases WHERE client_id = ?`, id);
      // Team rosters: the athlete comes off, and the line keeps no name or ID (team attendance counts stay).
      ctx.db.run(`UPDATE team_roster SET name = 'Deleted athlete', athlete_id = NULL, position = NULL, grad_year = NULL, active = 0 WHERE client_id = ?`, id);
      ctx.db.run(`DELETE FROM workout_logs WHERE client_id = ?`, id);
      forgetTrainingProfile(ctx, id);
      forgetAdjustments(ctx, id);
      forgetPush(ctx, id);
      ctx.db.run('DELETE FROM native_devices WHERE client_id = ?', id);   // the iPhone app's push registrations (version 103)
      forgetWeekly(ctx, id);
      forgetBarSpeed(ctx, id);
      for (const t of ['daily_checkins', 'goal_checks', 'message_reads', 'lesson_progress', 'lesson_views', 'lesson_reminders', 'test_targets', 'goals', 'coach_messages', 'lesson_assignments', 'badge_awards', 'quiz_attempts', 'course_certificates', 'progress_notes', 'client_notes', 'report_links', 'athlete_metrics', 'athlete_workouts', 'data_import_replaced', 'data_imports', 'progressions', 'exercise_swaps', 'monthly_reports', 'media_releases']) ctx.db.run(`DELETE FROM ${t} WHERE client_id = ?`, id);
      ctx.db.run(`DELETE FROM bookings WHERE client_id = ? AND status IN ('booked','waitlisted')`, id);
      ctx.db.run(`DELETE FROM enrollments WHERE client_id = ?`, id);
      ctx.db.run(`UPDATE sales SET receipt_email = NULL, receipt_token = NULL WHERE client_id = ?`, id);   // sales stay; where receipts went and their links go
      ctx.db.run(`UPDATE bookings SET note = NULL WHERE client_id = ?`, id);                       // a note to the coach (parent portal)
      ctx.db.run(`DELETE FROM membership_requests WHERE client_id = ?`, id);
      // Membership payments and refunds stay as amounts; the free text typed about them (reasons, check numbers) goes.
      ctx.db.run(`UPDATE invoices SET void_reason = NULL, paid_reference = NULL, last_error = NULL WHERE client_id = ?`, id);
      ctx.db.run(`UPDATE invoice_refunds SET reason = NULL WHERE invoice_id IN (SELECT id FROM invoices WHERE client_id = ?)`, id);
      ctx.db.run(`UPDATE invoice_charges SET error = NULL, refund_error = NULL WHERE invoice_id IN (SELECT id FROM invoices WHERE client_id = ?)`, id);
      ctx.db.run('DELETE FROM portal_sessions WHERE client_id = ?', id);                      // an athlete's own sign-ins and codes (version 60)
      ctx.db.run('DELETE FROM login_codes WHERE client_id = ?', id);
      ctx.db.run(`UPDATE clients SET name = 'Deleted athlete', archived_by = NULL, athlete_id = NULL, email = NULL, phone = NULL, notes = NULL, birth_date = NULL, sex = NULL, sport = NULL, position = NULL, school = NULL, grad_year = NULL,
        medical_notes = NULL, emergency_name = NULL, emergency_phone = NULL, card_payment_method = NULL, card_brand = NULL, card_last4 = NULL, card_exp = NULL, stripe_customer_id = NULL, password_hash = NULL, password_set_at = NULL, access_token = ? WHERE id = ?`, newId('gone'), id);
    }
    ctx.db.run('DELETE FROM texts WHERE family_id = ?', familyId);
    // Pay links: unpaid ones go; paid ones stay as payment records, without names or contact details.
    ctx.db.run(`DELETE FROM pay_links WHERE status != 'paid' AND client_id IN (SELECT id FROM clients WHERE family_id = ?)`, familyId);
    ctx.db.run(`UPDATE pay_links SET description = 'Deleted family', sent_to = NULL WHERE client_id IN (SELECT id FROM clients WHERE family_id = ?)`, familyId);
    ctx.db.run('DELETE FROM review_requests WHERE family_id = ?', familyId);
    ctx.db.run('DELETE FROM spot_offers WHERE family_id = ?', familyId);
    ctx.db.run('UPDATE campaign_recipients SET email = \'deleted\', phone = NULL, name = NULL, family_id = NULL WHERE family_id = ?', familyId);
    // CRM: the family's contact history and tasks go; their leads (with their own history) go below.
    ctx.db.run('DELETE FROM lead_activity WHERE family_id = ? OR client_id IN (SELECT id FROM clients WHERE family_id = ?)', familyId, familyId);
    ctx.db.run('DELETE FROM crm_tasks WHERE family_id = ? OR client_id IN (SELECT id FROM clients WHERE family_id = ?)', familyId, familyId);
    ctx.db.run(`DELETE FROM leads WHERE family_id = ? OR client_id IN (SELECT id FROM clients WHERE family_id = ?) OR email IN (SELECT email FROM guardians WHERE family_id = ?)`, familyId, familyId, familyId);
    ctx.db.run('DELETE FROM guardian_lesson_progress WHERE guardian_id IN (SELECT id FROM guardians WHERE family_id = ?)', familyId);
    ctx.db.run('DELETE FROM guardian_message_reads WHERE guardian_id IN (SELECT id FROM guardians WHERE family_id = ?)', familyId);
    // The audit log keeps what was done and by which record, but not the names of the family's parents or athletes.
    ctx.db.run(`UPDATE audit_log SET actor_name = NULL WHERE (actor_type = 'parent' AND actor_id IN (SELECT id FROM guardians WHERE family_id = ?)) OR (actor_type = 'athlete' AND actor_id IN (${kids.map(() => '?').join(', ') || 'NULL'}))`, familyId, ...kids);
    ctx.db.run('DELETE FROM profile_claims WHERE family_id = ?', familyId);
    ctx.db.run(`DELETE FROM account_funds WHERE (payer_kind = 'families' AND payer_id = ?) OR client_id IN (${kids.map(() => '?').join(',') || "''"})`, familyId, ...kids);   // the prepaid balance ledger (version 95); the sales stay, without names
    ctx.db.run('DELETE FROM native_devices WHERE guardian_id IN (SELECT id FROM guardians WHERE family_id = ?)', familyId);
    ctx.db.run('DELETE FROM guardians WHERE family_id = ?', familyId);                            // their portal sessions and calendar feeds go with them
    ctx.db.run(`UPDATE families SET name = 'Deleted family', card_payment_method = NULL, card_brand = NULL, card_last4 = NULL, card_exp = NULL, stripe_customer_id = NULL, waiver_signed_by = NULL WHERE id = ?`, familyId);
    const note = `Deleted by ${actor?.name ?? 'an owner'} on ${ctx.now().slice(0, 10)}`;
    if (requestId) ctx.db.run(`UPDATE data_requests SET status = 'done', resolution = ?, resolved_at = ?, family_name = ? WHERE id = ?`, note, ctx.now(), fam.name, requestId);
    else ctx.db.run(`INSERT INTO data_requests (id, family_id, family_name, requested_by, kind, status, resolution, created_at, resolved_at) VALUES (?, ?, ?, ?, 'delete', 'done', ?, ?, ?)`,
      newId('dr'), familyId, fam.name, actor?.name ?? 'owner', note, ctx.now(), ctx.now());
    ctx.db.run(`UPDATE data_requests SET family_name = ? WHERE family_id = ?`, fam.name, familyId);
  });
  for (const email of parents) sendEmail(ctx, { to: email, subject: 'Your account has been deleted', text: `As requested, the ${fam.name}'s account and personal information have been deleted. Payment records we're required to keep no longer include your names.\n\n${getSetting(ctx, 'business_name')}` }).catch(() => {});
  emit(ctx, 'family.deleted', { family_id: familyId, athletes: kids.length });
  return { deleted: true, athletes: kids.length, parents: parents.length };
}
export function declineRequest(ctx, id, body = {}) {
  const r = ctx.db.get('SELECT * FROM data_requests WHERE id = ?', id);
  if (!r) throw notFound('Request');
  if (r.status !== 'open') throw conflict('This request is already closed.');
  ctx.db.run(`UPDATE data_requests SET status = 'declined', resolution = ?, resolved_at = ? WHERE id = ?`, v.str(body.reason, 'reason', { max: 1000 }), ctx.now(), id);
  return listDataRequests(ctx).find((x) => x.id === id);
}
