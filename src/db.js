import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import crypto from 'node:crypto';
import { newId, token, slugify } from './util.js';
import { newAthleteId } from './services/athlete-ids.js';
import { splitRx, splitDistance, normalizeTempo } from './services/rx.js';

// Thin wrapper over node:sqlite. Every query in the app goes through all/get/run/tx,
// so moving to Postgres later means reimplementing this file and adjusting SQL dialect.
export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  migrate(raw, schema);
  raw.exec(schema);
  raw.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) { s = raw.prepare(sql); cache.set(sql, s); }
    return s;
  };
  const clean = (params) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
  const plain = (row) => (row ? { ...row } : undefined);
  let depth = 0;
  return {
    all: (sql, ...p) => stmt(sql).all(...clean(p)).map(plain),
    get: (sql, ...p) => plain(stmt(sql).get(...clean(p))),
    run: (sql, ...p) => stmt(sql).run(...clean(p)),
    tx(fn) {
      if (depth > 0) return fn();
      depth++;
      raw.exec('BEGIN IMMEDIATE');
      try { const out = fn(); raw.exec('COMMIT'); return out; }
      catch (e) { raw.exec('ROLLBACK'); throw e; }
      finally { depth--; }
    },
    close: () => raw.close()
  };
}

// Brings databases created by earlier versions up to the current schema.
// Tables whose constraints changed are rebuilt from their definition in schema.sql (SQLite's documented method).
const SCHEMA_VERSION = 103;   // 44 Education, 45 the CRM, 46 the owner's improvements, 47 outside data (data import), 48 the video library, 49 structured set details, 50 the planner's phases, 51 the card fee, 52 wearable sync, 53 form checks, 54 import sources (data_imports takes any file kind), 55 progression steps, 56 exercise swaps, 57 exercise substitutions, 58 warm-up and cool-down blocks, 59 monthly parent reports, 60 one portal (athletes sign in too, optional passwords), 61 form checks asked in the plan, 62 the training calendar (training days on an assignment, moved workouts), 63 templates (programs.kind), 64 exercise tags (movement, muscles, equipment), 65 sprint analysis (sprint_clips, sprint_marks), 66 the distance a sprint clip covers and suggested marks (sprint_clips.segment/auto_at/auto_note, sprint_marks.source), 67 the start-up questions and equipment swaps (training_profiles, program_rules, swap_optouts; exercise_swaps.by_kind takes 'equipment'), 68 the coach's cues (exercise_cues), 69 the adaptive plan (plan_adjustments, assignment_skips), 70 push notifications (push_subscriptions, push_notices), 71 the weekly coach's note and the team board (weekly_notes, leaderboard_optins), 72 the sales page (programs.pitch/coach_id/trial_days, users.title/bio/photo_url, purchases rebuilt with trials), 73 distance as its own set field and tempo as four counts (workout_exercises.distance; reps that were a distance move over, tempos get their fourth count), 74 named blocks and complexes (workout_blocks, complexes, complex_exercises, workout_exercises.block_id; lettered groups become blocks), 75 the day's instructions (workouts.instructions), 76 days sent to athletes (programs.sent_from), 77 publish and unpublish (assignments.published_from), 78 the team feed (feed_posts, feed_reactions, feed_comments), 79 the sign-up link's channels as lead sources (leads rebuilt with the wider source check), 80 courses in order (courses.in_order), 81 bar speed (vbt_imports, vbt_sets: sets from velocity-based training devices), 82 the athlete's games (games: the game-week helper), 83 the public blog (lessons.slug and image_url), 84 the coach's calendar feed (users.calendar_token_hash/calendar_created_at), 85 class colours and one-off descriptions (class_series.color, class_sessions.color/description), 86 membership visits (plans.sessions_per_month), 87 groups (groups, group_members, group_messages: a named group of athletes with a shared board), 88 the card's funding and carried-over sessions (card_funding on clients and families, sale_refunds.fee, visit_carryovers), 89 the online sales page (web_orders), 90 profile tags (profile_tags, client_tags), 91 open gym (open_gym_visits), 92 the day's note (class_series.day_notes, class_sessions.day_note), 93 a time per set and up to 99 sets (workout_exercises.time_seconds, complex_exercises.time_seconds; workout_sets rebuilt so set_no goes to 99), 94 a program given free (purchases.granted_by), 95 the prepaid balance (account_funds, sales.deposit_cents; sales rebuilt so method takes 'balance'), 96 the notifications list and the athlete's reminder hour (push_notices.seen_at, clients.reminder_hour), 97 locked prices (price_locks, profile_tags.locks_price/lock_limit, subscriptions.pending_keep_lock), 98 the photo, video and media release (media_releases), 99 effort and a note per logged set (workout_sets.rpe/note) and the athlete's workout settings that turn them on (clients.track_set_rpe/track_set_note), 100 profiles and groups made from an OVR workbook (clients.created_by_import, import_batches.vbt_import_id, groups.created_by_import, group_members.import_batch_id), 101 workouts removed from a profile by hand (assignment_skips.removed_by), 102 adaptive programming off for one athlete (clients.adaptive_off), 103 the iPhone app (native_devices for Apple push; plans.app_only)
const REBUILD = { 2: ['clients', 'products', 'session_credits'] };
// Whole tables added in a version, created from their definition in schema.sql.
const ADDED_TABLES = {
  12: ['daily_checkins', 'goals', 'goal_checks', 'coach_messages', 'message_reads', 'test_targets', 'courses', 'lessons', 'lesson_progress', 'lesson_assignments'],   // accountability, targets, education
  13: ['texts'],                                                          // text messages
  14: ['leads'],                                                          // leads and follow-up
  15: ['pay_links'],                                                      // pay links
  16: ['kiosks'],                                                         // self check-in tablets
  17: ['product_variants', 'stock_moves'],                                // retail inventory
  18: ['review_requests'],                                                // Google review requests
  19: ['campaigns', 'campaign_recipients', 'email_optouts'],              // announcement emails
  22: ['skill_badges', 'badge_awards'],                                   // skill badges
  24: ['quiz_attempts', 'course_certificates'],                           // lesson quizzes and course certificates
  25: ['guardian_lesson_progress'],                                       // parent education
  26: ['purchases'],                                                      // programs and courses sold online
  27: ['spot_offers'],                                                    // open-spot offers for light classes
  28: ['progress_notes'],                                                 // progress notes for parents
  29: ['money_checks'],                                                   // daily money checks
  30: ['guardian_message_reads'],                                         // parents' own read state for coach messages
  31: ['time_off', 'client_notes'],                                       // coach time off, staff notes on clients
  33: ['job_runs', 'job_state'],                                          // background job history and leases
  // ---- version 34 (batch B10): test presets and report share links
  34: ['test_presets', 'report_links'],
  // ---- Version 35: testing days, undo an upload (B9) ----
  35: ['import_batch_items'],
  // ---- version 36 (batch B5, point of sale): refunds with their own date, for the day's takings
  36: ['sale_refunds'],
  // ---- Version 37: one profile per athlete (team roster athletes are clients) ----
  37: ['athlete_id_aliases'],
  // ---- Version 38: billing (batch B6): membership refunds with their own rows ----
  38: ['invoice_refunds'],
  // ---- Version 39: Schedule and Today (batches B2 and B3): follow-ups hidden from Today for a while ----
  39: ['today_snoozes'],
  // ---- Version 40 (batch B8): programs builder and set-by-set workout logging ----
  40: ['workout_sets'],
  // ---- Version 41: parent portal (batches B12 and B13): membership requests, claiming a profile by Athlete ID ----
  41: ['membership_requests', 'profile_claims'],
  // ---- Version 42 (batch B14): API key request log, staff "forgot password" links ----
  42: ['api_requests', 'password_resets'],
  // ---- Version 43: owner decisions (every membership charge attempt, for late approvals) ----
  43: ['invoice_charges'],
  // ---- Version 44 (batch B11): Education, coach side: lessons opened, reading reminders sent ----
  44: ['lesson_views', 'lesson_reminders'],
  // ---- Version 45 (batch B15, CRM): stage history, contact log, follow-up tasks, message templates ----
  45: ['lead_stage_history', 'lead_activity', 'crm_tasks', 'message_templates'],
  47: ['data_imports', 'athlete_metrics', 'athlete_workouts', 'data_import_replaced'],                 // outside data: wearables and spreadsheets brought in by hand
  50: ['program_phases'],                                                                             // the mesocycle planner's phases
  52: ['wearable_connections', 'wearable_auth_states'],                                               // WHOOP and Oura accounts linked for automatic pulls
  53: ['form_checks', 'form_check_orphans'],                                                                               // form-check clips sent from the athlete app
  55: ['progressions'],                                                                               // progression steps per athlete and exercise
  56: ['exercise_swaps'],                                                                             // one athlete's exercise swapped by a coach in the live session view
  57: ['exercise_alternatives'],                                                                      // the swaps an athlete may pick on their own
  58: ['routines', 'routine_exercises'],                                                              // warm-up and cool-down blocks
  59: ['monthly_reports'],                                                                            // monthly progress reports for parents
  62: ['assignment_moves'],                                                                           // the training calendar: one athlete's workout moved to another date
  65: ['sprint_clips', 'sprint_marks'],                                                               // sprint analysis: clips, marked frames and tapped points
  67: ['training_profiles', 'program_rules', 'swap_optouts'],                                        // the start-up questions, which program they lead to, equipment swaps put back
  68: ['exercise_cues'],                                                                              // the coach's recorded cue, its words and a short clip per exercise
  69: ['plan_adjustments', 'assignment_skips'],                                                       // the adaptive plan: shifts, minimum weeks, advancing a phase; skipped workouts
  70: ['push_subscriptions', 'push_notices'],                                                         // push notifications for the athlete app
  71: ['weekly_notes', 'leaderboard_optins'],                                                         // the weekly coach's note; who is on the team board
  74: ['complexes', 'workout_blocks', 'complex_exercises'],                                           // named blocks in a workout; complexes written once and loaded into any workout
  78: ['feed_posts', 'feed_reactions', 'feed_comments'],                                            // the team feed
  81: ['vbt_imports', 'vbt_sets'],                                                                  // bar speed from velocity-based training devices
  82: ['games'],                                                                                   // the athlete's games (the game-week helper)
  87: ['groups', 'group_members', 'group_messages'],                                                // a named group of athletes (Kings 2031) with a shared board
  88: ['visit_carryovers'],                                                                         // membership sessions the owner agreed to carry into another month
  89: ['web_orders'],                                                                               // orders started on the online sales page (/buy)
  90: ['profile_tags', 'client_tags'],                                                              // profile tags (Legacy ★ for everyone who joined in set dates)
  91: ['open_gym_visits'],                                                                          // open gym sign-ins from the front-desk tablet
  95: ['account_funds'],                                                                            // the prepaid balance ledger (a lump sum sessions and packs come out of)
  97: ['price_locks'],                                                                               // a member's locked price on a package (the Legacy price lock),
  98: ['media_releases'],
  103: ['native_devices']                                                                        // phones running the iPhone app (Apple push notifications)                                                                           // the photo, video and media release: a parent's ticked public uses per athlete
};
const ADDED_COLUMNS = {
  workout_sets: ['rpe REAL', 'note TEXT'],   // version 99: how hard one set was and the athlete's note on it (the logger's optional extras)
  sale_refunds: ['fee INTEGER NOT NULL DEFAULT 0'],   // version 88: the card fee given back on a debit or prepaid card
  plans: ['sessions_per_month INTEGER', 'app_only INTEGER NOT NULL DEFAULT 0'],   // version 86; app_only: version 103 (training in the app only, hidden in the iPhone app): group classes a membership covers each paid month (NULL = unlimited)
  users: ['title TEXT', 'bio TEXT', 'photo_url TEXT', 'calendar_token_hash TEXT', 'calendar_created_at TEXT'],   // version 72: the coach on a sales page; 84: the coach's calendar feed
  sprint_clips: ['segment TEXT', 'auto_at TEXT', 'auto_note TEXT'],   // version 66: which part of the run the clip shows (0-10 … 40+ yards); when the app last suggested its marks
  sprint_marks: ["source TEXT NOT NULL DEFAULT 'manual'"],   // version 66: 'auto' = suggested by the app, 'manual' = placed or confirmed by a person
  assignments: ['training_days TEXT', 'published_from TEXT'],   // version 62: the weekdays the athlete trains (the training calendar); version 77: the release date
  workouts: ['instructions TEXT',   // version 75: the coach's instructions for the day
    'warmup_id TEXT REFERENCES routines(id) ON DELETE SET NULL', 'cooldown_id TEXT REFERENCES routines(id) ON DELETE SET NULL'],   // version 58
  exercise_swaps: ["by_kind TEXT NOT NULL DEFAULT 'coach' CHECK (by_kind IN ('coach','athlete','equipment'))"],   // version 57; 'equipment' version 67
  purchases: ['granted_by TEXT'],                                         // version 94: a program given free by a staff member
  push_notices: ['seen_at TEXT'],                                         // version 96: tapped in the app's notifications list
  profile_tags: ['locks_price INTEGER NOT NULL DEFAULT 0', 'lock_limit INTEGER'],   // version 97: a tag that locks package prices, and for how many members
  clients: ['stripe_customer_id TEXT', 'card_payment_method TEXT', 'card_brand TEXT', 'card_last4 TEXT', 'athlete_id TEXT', "sex TEXT CHECK (sex IN ('M','F'))", 'archived_at TEXT', 'archived_by TEXT', 'card_exp TEXT',
    "training_type TEXT CHECK (training_type IN ('hybrid','in_facility','remote'))", 'password_hash TEXT', 'password_set_at TEXT', 'card_funding TEXT', 'reminder_hour INTEGER', 'track_set_rpe INTEGER NOT NULL DEFAULT 0', 'track_set_note INTEGER NOT NULL DEFAULT 0', 'created_by_import TEXT', 'adaptive_off INTEGER NOT NULL DEFAULT 0'],   // version 46; password: version 60; reminder_hour: version 96   // athlete_id: version 6, sex: version 10, archive: version 31, card_exp: version 41
  team_roster: ['athlete_id TEXT'],
  subscriptions: ['trial_reminded_at TEXT', 'pending_plan_id TEXT REFERENCES plans(id)', 'pending_set_at TEXT', 'pending_keep_lock INTEGER NOT NULL DEFAULT 0'],   // version 11; a plan change at renewal: version 46; keeping the lock on it: version 97
  guardians: ['sms_opt_in_at TEXT', 'sms_opt_out_at TEXT', 'calendar_token_hash TEXT', 'calendar_created_at TEXT', 'password_hash TEXT', 'password_set_at TEXT'],   // texts: version 13; calendar feed: version 41; password: version 60
  bookings: ['reminded_at TEXT', 'note TEXT'],                            // reminders: version 13; note for the coach: version 41
  locations: ['checkin_code TEXT'],                                       // version 16
  products: ['track_stock INTEGER NOT NULL DEFAULT 0', 'low_stock_at INTEGER'],   // version 17
  sale_items: ['variant_id TEXT'],                                        // version 17
  workout_exercises: ['block_id TEXT REFERENCES workout_blocks(id) ON DELETE CASCADE',   // version 74: the named block the exercise sits in
    'distance TEXT',   // version 73: a distance per set, beside the reps
    'time_seconds INTEGER',   // version 93: how long each set runs
    'form_check INTEGER NOT NULL DEFAULT 0', 'form_check_note TEXT',   // version 61: a form check asked on the exercise
    'load_test TEXT', 'load_pct INTEGER',              // version 21: weights from tested maxes
    'sets INTEGER', 'reps TEXT', 'tempo TEXT', 'rest_seconds INTEGER', 'target_rpe REAL', 'load_text TEXT',   // version 49: structured set details
    'group_label TEXT', "group_kind TEXT CHECK (group_kind IN ('superset','circuit','block'))", 'note TEXT'],
  complex_exercises: ['time_seconds INTEGER'],                            // version 93: how long each set runs
  coach_messages: ["from_kind TEXT NOT NULL DEFAULT 'coach'", 'author_name TEXT', 'guardian_id TEXT', 'staff_read_at TEXT'],   // version 20: replies
  class_series: ['contract_id TEXT REFERENCES team_contracts(id) ON DELETE SET NULL', 'coach_id TEXT REFERENCES users(id) ON DELETE SET NULL', 'color TEXT', 'day_notes TEXT'],      // version 4; coach: version 31; colour: version 85; notes by day: version 92
  // class_sessions: see version 39 below (workout_id: version 23 weight-room screen; coach_id: version 31)
  availability: ['coach_id TEXT REFERENCES users(id) ON DELETE SET NULL'],                  // version 31
  workout_logs: ['session_id TEXT REFERENCES class_sessions(id) ON DELETE SET NULL',         // version 23 (then rebuilt so assignment_id can be empty)
    'rpe INTEGER', 'started_at TEXT', 'request_id TEXT', 'edited_at TEXT',                  // version 40 (batch B8): effort, time taken, one save per Finish
    'program_id TEXT', 'program_name TEXT', 'workout_title TEXT', 'workout_week INTEGER', 'workout_day INTEGER', 'exercises_snapshot TEXT'],   // version 43: what a deleted workout was
  lessons: ['quiz TEXT', "category TEXT NOT NULL DEFAULT 'athlete' CHECK (category IN ('athlete','parent','coach','blog','research'))", 'slug TEXT', 'image_url TEXT'],   // version 24: lesson quizzes; 46: Education tabs; 83: the public blog
  courses: ["audience TEXT NOT NULL DEFAULT 'athletes' CHECK (audience IN ('athletes','parents'))", 'age_min INTEGER', 'age_max INTEGER', 'for_sale INTEGER NOT NULL DEFAULT 0', 'price_cents INTEGER', 'in_order INTEGER NOT NULL DEFAULT 1'],   // version 25: parent education; 26: sold online; 80: lessons in order
  programs: ['sent_from TEXT REFERENCES programs(id) ON DELETE SET NULL',   // version 76: a short program sent from another's days
    'sport TEXT', "setting TEXT CHECK (setting IN ('facility','remote','both'))", 'author_id TEXT REFERENCES users(id) ON DELETE SET NULL', 'author_name TEXT',   // version 74: the Programs list's filters
    'for_sale INTEGER NOT NULL DEFAULT 0', 'price_cents INTEGER',                  // version 26: sold online
    "kind TEXT NOT NULL DEFAULT 'program' CHECK (kind IN ('program','template','workouts'))",   // version 63: templates
    'pitch TEXT', 'coach_id TEXT REFERENCES users(id) ON DELETE SET NULL', 'trial_days INTEGER NOT NULL DEFAULT 0'],   // version 72: the sales page
  spot_offers: ['price_cents INTEGER'],                                                       // version 32: trial offers at a special price
  // ---- version 34 (batch B10): coach-written protocols, edits to built-in tests that survive the library refresh, possible ranges
  perf_tests: ['protocol TEXT', "edited TEXT NOT NULL DEFAULT '[]'"],
  perf_metrics: ['min_value REAL', 'max_value REAL'],
  // ---- Version 35: testing days (families emailed), undo an upload (B9) ----
  perf_sessions: ['shared_at TEXT', 'parent_note TEXT', 'notified_at TEXT'],                  // shared: version 10; notified_at: version 35
  groups: ['created_by_import TEXT'],   // version 100
  assignment_skips: ['removed_by TEXT'],   // version 101: workouts a coach removed from the athlete's profile in a date range
  group_members: ['import_batch_id TEXT'],   // version 100
  import_batches: ['kind TEXT', 'source_label TEXT', 'result_source TEXT', 'session_id TEXT', 'replaced INTEGER NOT NULL DEFAULT 0', 'unchanged INTEGER NOT NULL DEFAULT 0',
    'prs INTEGER NOT NULL DEFAULT 0', "added_tests TEXT NOT NULL DEFAULT '[]'", 'created_by TEXT', 'undone_at TEXT', 'undone_by TEXT', 'undo_summary TEXT', 'vbt_import_id TEXT'],
  // ---- version 36 (batch B5, point of sale): discounts, a second press of Charge, emailed and printable receipts
  sales: ['deposit_cents INTEGER NOT NULL DEFAULT 0', 'fee_cents INTEGER NOT NULL DEFAULT 0', 'discount_cents INTEGER NOT NULL DEFAULT 0', 'discount_reason TEXT', 'request_id TEXT', 'receipt_opt INTEGER', 'receipt_email TEXT', 'receipt_sent_at TEXT', 'receipt_token TEXT',
    'booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL'],        // booking_id: version 38
  // ---- Version 38: billing (batch B6): refunds, card reminders, voids and payments recorded by hand ----
  pay_links: ['fee_cents INTEGER NOT NULL DEFAULT 0'],                     // version 51: the card fee a link carries
  invoices: ['fee_cents INTEGER NOT NULL DEFAULT 0', 'refunded_cents INTEGER NOT NULL DEFAULT 0', 'reminded_at TEXT', 'voided_at TEXT', 'void_reason TEXT', 'paid_method TEXT', 'paid_reference TEXT',
    'auto_attempts INTEGER NOT NULL DEFAULT 0',
    'note TEXT'],                                                         // version 46: a plan change's price difference                          // version 43: automatic charges only (retries the owner or a parent starts don't count)
  // ---- Version 39: Schedule (batch B2): the class day a moved session stands for, and a staff note on one session
  class_sessions: ['workout_id TEXT REFERENCES workouts(id) ON DELETE SET NULL', 'coach_id TEXT REFERENCES users(id) ON DELETE SET NULL', 'slot_date TEXT', 'staff_note TEXT', 'color TEXT', 'description TEXT', 'day_note TEXT'],   // colour and description: version 85; the day's own note: version 92
  // ---- Version 40 (batch B8): exercise categories (effort, time taken and one save per Finish on workout logs: see workout_logs above)
  exercises: ['category TEXT', 'poster_url TEXT', 'movement TEXT', 'muscles TEXT', 'equipment TEXT'],   // category: version 40; poster_url: version 48 (the still shown before a video plays); tags: version 64
  // ---- Version 41 (batches B12 and B13): the card's expiry, signed-in devices (card_exp on clients, calendar feed on guardians and the note on bookings: see above)
  families: ['card_exp TEXT', 'card_funding TEXT'],   // version 88: the card's funding (no fee on debit or prepaid)
  portal_sessions: ['created_at TEXT', 'user_agent TEXT', 'last_seen_at TEXT'],
  // ---- Version 42 (batch B14): API & integrations, Staff & security ----
  sessions: ['id TEXT', 'kind TEXT', 'created_at TEXT', 'last_seen_at TEXT', 'ip TEXT', 'user_agent TEXT'],   // devices a staff member is signed in on
  api_keys: ["scope TEXT NOT NULL DEFAULT 'full' CHECK (scope IN ('read','results','full'))"],                 // access levels (existing keys keep full access)
  webhook_endpoints: ['label TEXT', 'previous_secret TEXT', 'previous_secret_until TEXT', 'secret_rotated_at TEXT', 'failures INTEGER NOT NULL DEFAULT 0'],
  webhook_deliveries: ['event_type TEXT', 'payload TEXT', 'test INTEGER NOT NULL DEFAULT 0', 'last_attempt_at TEXT', 'duration_ms INTEGER', 'response_body TEXT'],   // then rebuilt, below
  outbox: ['sensitive INTEGER NOT NULL DEFAULT 0'],
  // ---- Version 43: owner decisions: leads given to a coach (invoices.auto_attempts and the workout_logs snapshot are in
  // those tables' lists above; workout_logs is also rebuilt so a log outlives its program)
  leads: ['coach_id TEXT REFERENCES users(id) ON DELETE SET NULL',
    // ---- Version 45 (batch B15, CRM): days in stage, stale leads, the client a lead became, lost reasons, text consent's source
    'stage_changed_at TEXT', 'last_activity_at TEXT', 'client_id TEXT REFERENCES clients(id) ON DELETE SET NULL', 'lost_note TEXT', 'texts_ok_source TEXT', 'texts_ok_at TEXT'],
  campaigns: ["channel TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email','text'))"],   // version 45: group texts
  campaign_recipients: ['phone TEXT']                                                          // version 45 (then rebuilt: email can be empty)
};

function migrate(raw, schema) {
  const version = raw.prepare('PRAGMA user_version').get().user_version;
  const hasTables = raw.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'clients'`).get().n > 0;
  if (!hasTables) return;                                  // brand-new database: schema.sql creates everything
  if (version >= SCHEMA_VERSION) return;
  for (const [table, cols] of Object.entries(ADDED_COLUMNS)) {
    const existing = raw.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!existing.length) continue;                        // table is created later by schema.sql
    for (const col of cols) if (!existing.includes(col.split(' ')[0])) raw.exec(`ALTER TABLE ${table} ADD COLUMN ${col}`);
  }
  if (version < 3) rebuild(raw, schema, ['clients', 'products', 'session_credits'], ['families', 'guardians']);
  if (version < 9) rebuild(raw, schema, ['users']);                                   // staff roles and sign-in protection
  if (version < 15) rebuild(raw, schema, ['sales']);                                  // 'online' payment method for pay links
  if (version < 23) rebuild(raw, schema, ['workout_logs']);                           // screen logs without a program assignment
  if (version < 43) rebuild(raw, schema, ['workout_logs']);                           // version 43: logs outlive a deleted program or workout
  if (version < 54) rebuild(raw, schema, ['data_imports']);                           // version 54: files from any system (Apple Health and Fitbit zips), no fixed list of kinds
  if (version < 60) rebuild(raw, schema, ['login_codes', 'portal_sessions']);        // version 60: a code or session can be an athlete's (guardian_id may be empty, client_id added)
  if (version < 67) rebuild(raw, schema, ['exercise_swaps']);                         // version 67: a swap made for the athlete's gear at home (by_kind 'equipment')
  if (version < 72) rebuild(raw, schema, ['purchases']);                              // version 72: a purchase can be a free trial ('trial') or a trial that ended unpaid ('canceled')
  if (version < 79) rebuild(raw, schema, ['leads']);                                  // version 79: a lead's source can be a sign-up link channel (qr, website, email, text, flyer, ad)
  if (version < 93) rebuild(raw, schema, ['workout_sets']);                           // version 93: up to 99 sets a workout exercise (set_no was capped at 12); the index comes back with schema.sql
  if (version < 95) rebuild(raw, schema, ['sales']);                                  // version 95: a sale can be paid from the prepaid balance (method 'balance'); the indexes come back with schema.sql
  for (const [v, tables] of Object.entries(ADDED_TABLES)) if (version < Number(v)) for (const t of tables) raw.exec(createStatement(schema, t));
  // Version 35: device names are matched in lower case, so results that waited under "Swift" join "swift".
  if (version < 35 && raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'results_queue'`).get()) {
    raw.exec('UPDATE results_queue SET provider = lower(trim(provider)) WHERE provider != lower(trim(provider))');
  }
  // Version 36: refunds made before refunds had their own rows get one (dated when the sale was paid, the best we know),
  // so a sale's details and the day's takings add up; paid sales get a receipt link.
  if (version < 36 && raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sales'`).get()) {
    raw.exec(`INSERT INTO sale_refunds (id, sale_id, amount_cents, kind, reason, created_at)
      SELECT 'ref_' || lower(hex(randomblob(8))), id, refunded_cents, 'refund', 'Refunded before refunds were logged', COALESCE(completed_at, created_at) FROM sales
      WHERE refunded_cents > 0 AND id NOT IN (SELECT sale_id FROM sale_refunds)`);
    raw.exec(`UPDATE sales SET receipt_token = lower(hex(randomblob(18))) WHERE receipt_token IS NULL AND (client_id IS NULL OR client_id NOT IN (SELECT id FROM clients WHERE name = 'Deleted athlete'))`);
  }
  // ---- Version 37: one profile per athlete ----
  if (version < 37) oneProfilePerAthlete(raw, schema);
  // ---- Version 38: billing (batch B6) ----
  // A sale taken for a booking said so in its note ('booking:<id>'); now it's the sale's booking_id. Copied for every such
  // sale whose booking still exists and is the sale's own client's (the new check), so a Tap to Pay sale still waiting for the card when the upgrade runs settles its
  // booking when it's paid. The note is left as it was (it is only a note now).
  if (version < 38 && raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sales'`).get()) {
    raw.exec(`UPDATE sales SET booking_id = substr(note, 9) WHERE booking_id IS NULL AND note LIKE 'booking:%' AND substr(note, 9) IN (SELECT b.id FROM bookings b WHERE b.client_id = sales.client_id)`);
  }
  // ---- Version 42 (batch B14): API & integrations, Staff & security ----
  // Webhook deliveries: test events have no event row and a delivery can be 'sending', so the table is rebuilt (its rows
  // are copied as they are). Devices signed in before this version get a device id; their sign-in time and address
  // weren't recorded and stay empty.
  if (version < 42) {
    rebuild(raw, schema, ['webhook_deliveries']);
    raw.exec(`UPDATE sessions SET id = 'ses_' || lower(hex(randomblob(8))) WHERE id IS NULL`);
  }
  // ---- Version 43: owner decisions ----
  if (version < 43) {
    const has = (t) => !!raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t);
    // Which earlier tries were the owner's isn't known, so every try so far counts as automatic (as it did before).
    // A database made by the unreleased parent portal branch counted parents' and the owner's retries in
    // invoices.manual_attempts: those stay uncounted, and the column goes (auto_attempts is the one counter now).
    if (has('invoices')) {
      const manualCol = raw.prepare('PRAGMA table_info(invoices)').all().some((c) => c.name === 'manual_attempts');
      raw.exec(`UPDATE invoices SET auto_attempts = max(0, attempts${manualCol ? ' - manual_attempts' : ''}) WHERE auto_attempts < attempts${manualCol ? ' - manual_attempts' : ''}`);
      if (manualCol) raw.exec('ALTER TABLE invoices DROP COLUMN manual_attempts');
    }
    // Only the owner gives discounts now: a limit set for staff before goes back to 0 (the owner can raise it again).
    if (has('settings')) raw.exec(`UPDATE settings SET value = '0' WHERE key = 'staff_discount_max_pct'`);
  }
  // ---- Version 45 (batch B15, CRM) ----
  if (version < 45) crmUpgrade(raw, schema);
  // ---- Version 46: the owner's improvements. Lessons in parent courses are parent education; everything else stays athlete education.
  if (version < 46 && raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'lessons'`).get()) {
    raw.exec(`UPDATE lessons SET category = 'parent' WHERE course_id IN (SELECT id FROM courses WHERE audience = 'parents')`);
  }
  // ---- Version 49: structured set details. Prescriptions typed as text ("3 × 8 @ 135 lb, RPE 8") are split into sets,
  // reps, a typed load and a target RPE, the best we can tell; the text itself stays as it was.
  if (version < 49 && raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workout_exercises'`).get()) {
    const upd = raw.prepare('UPDATE workout_exercises SET sets = ?, reps = ?, load_text = ?, target_rpe = ? WHERE id = ?');
    raw.exec('BEGIN');
    try {
      for (const r of raw.prepare('SELECT id, prescription FROM workout_exercises WHERE sets IS NULL AND reps IS NULL').all()) {
        const f = splitRx(r.prescription);
        upd.run(f.sets, f.reps, f.load_text, f.target_rpe, r.id);
      }
      raw.exec('COMMIT');
    } catch (e) { raw.exec('ROLLBACK'); throw e; }
  }
  if (version < 73) splitDistances(raw);
  if (version < 74) groupsToBlocks(raw);
  if (version < 83) blogSlugs(raw);
  if (version < 85) classColors(raw);
}

// ---------- Version 73: distance and tempo ----------
// Reps that were only a distance ("20 yd", "5 × 20 yd") move to the distance field, and a tempo gets its fourth count
// ("3-1-1" → "3-1-1-0"). Text that isn't a tempo is left as it is. The short text is rebuilt where the reps moved.
function splitDistances(raw) {
  if (!raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workout_exercises'`).get()) return;
  const upd = raw.prepare('UPDATE workout_exercises SET reps = ?, distance = ?, tempo = ?, prescription = ? WHERE id = ?');
  raw.exec('BEGIN');
  try {
    for (const r of raw.prepare('SELECT id, sets, reps, distance, tempo, load_text, prescription FROM workout_exercises WHERE distance IS NULL AND (reps IS NOT NULL OR tempo IS NOT NULL)').all()) {
      const d = r.reps ? splitDistance(r.reps) : { reps: r.reps, distance: null };
      const tempo = r.tempo ? normalizeTempo(r.tempo) ?? r.tempo : r.tempo;
      if (d.distance == null && tempo === r.tempo) continue;
      const text = d.distance == null ? r.prescription : rxLine({ sets: r.sets, reps: d.reps, distance: d.distance, load_text: r.load_text });
      upd.run(d.reps, d.distance, tempo, text, r.id);
    }
    raw.exec('COMMIT');
  } catch (e) { raw.exec('ROLLBACK'); throw e; }
}
// Version 74: exercises that shared a group letter in a workout become a named block ("Superset A", "Circuit B",
// "Block C") of that kind, in the order the groups first appear; exercises in no group stay where they are. Every
// workout's positions are renumbered so a block's exercises sit together where the block starts.
function groupsToBlocks(raw) {
  if (!raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workout_exercises'`).get()) return;
  const KIND = { superset: 'Superset', circuit: 'Circuit', block: 'Block' };
  const insBlock = raw.prepare('INSERT INTO workout_blocks (id, workout_id, name, kind, position) VALUES (?, ?, ?, ?, ?)');
  const setBlock = raw.prepare('UPDATE workout_exercises SET block_id = ? WHERE workout_id = ? AND group_label = ?');
  const setPos = raw.prepare('UPDATE workout_exercises SET position = ? WHERE id = ?');
  raw.exec('BEGIN');
  try {
    const grouped = raw.prepare(`SELECT workout_id, group_label, MIN(position) AS first, COALESCE(MAX(group_kind), 'block') AS kind FROM workout_exercises
      WHERE group_label IS NOT NULL AND block_id IS NULL GROUP BY workout_id, group_label ORDER BY workout_id, first`).all();
    const seen = new Map();
    for (const g of grouped) {
      const n = (seen.get(g.workout_id) ?? 0) + 1; seen.set(g.workout_id, n);
      const id = 'wb_' + crypto.randomBytes(8).toString('hex');
      const kind = KIND[g.kind] ? g.kind : 'block';
      insBlock.run(id, g.workout_id, `${KIND[kind]} ${g.group_label}`, kind, n);
      setBlock.run(id, g.workout_id, g.group_label);
    }
    for (const wid of seen.keys()) {
      const rows = raw.prepare('SELECT id, block_id, position FROM workout_exercises WHERE workout_id = ? ORDER BY position, rowid').all(wid);
      const anchor = new Map();
      for (const r of rows) if (r.block_id && !anchor.has(r.block_id)) anchor.set(r.block_id, r.position);
      const key = (r) => (r.block_id ? anchor.get(r.block_id) : r.position);
      rows.sort((a, b) => key(a) - key(b) || a.position - b.position);
      rows.forEach((r, i) => setPos.run(i + 1, r.id));
    }
    raw.exec('COMMIT');
  } catch (e) { raw.exec('ROLLBACK'); throw e; }
}
const rxLine = (f) => { const core = f.sets && (f.reps || f.distance) ? [f.sets, f.reps, f.distance].filter(Boolean).join(' × ') : f.sets ? `${f.sets} sets` : [f.reps, f.distance].filter(Boolean).join(' × '); return [core, f.load_text ? `@ ${f.load_text}` : null].filter(Boolean).join(' '); };

// ---------- Version 45: CRM ----------
// Leads gain a trial stage and more sources, so the table is rebuilt (rows copied as they are); a group text has no email,
// so campaign_recipients is rebuilt too. Every lead gets a stage history: New when it came in and, if it has moved on,
// its current stage when it was last changed (the best we know). Phones typed before numbers were cleaned up are stored
// as +15125550100 where they can be. A free-text reason for a lost lead becomes the note, under the reason "other".
const LOST_KEYS = ['price', 'schedule', 'distance', 'elsewhere', 'no_response', 'not_ready', 'other'];
function crmUpgrade(raw, schema) {
  const has = (t) => !!raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t);
  rebuild(raw, schema, ['leads', 'campaign_recipients']);
  if (!has('leads')) return;
  const e164 = (p) => {
    const s = String(p ?? '').trim(), d = s.replace(/\D/g, '');
    if (!s) return null;
    if (s.startsWith('+')) return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
    if (d.length === 10) return `+1${d}`;
    if (d.length === 11 && d.startsWith('1')) return `+${d}`;
    return null;
  };
  raw.exec('BEGIN');
  try {
    for (const l of raw.prepare('SELECT id, phone, status, lost_reason, lost_note, created_at, updated_at, stage_changed_at, last_activity_at, last_contacted_at FROM leads').all().map((r) => ({ ...r }))) {
      const phone = l.phone ? e164(l.phone) ?? l.phone : null;
      const lost = l.status === 'lost' && l.lost_reason && !LOST_KEYS.includes(l.lost_reason);
      const changed = l.stage_changed_at ?? (l.status === 'new' ? l.created_at : l.updated_at);
      raw.prepare(`UPDATE leads SET phone = ?, stage_changed_at = ?, last_activity_at = COALESCE(last_activity_at, last_contacted_at, updated_at),
        lost_reason = ?, lost_note = ? WHERE id = ?`).run(phone, changed, lost ? 'other' : l.lost_reason, lost ? (l.lost_note ?? l.lost_reason) : l.lost_note, l.id);
      if (raw.prepare('SELECT 1 FROM lead_stage_history WHERE lead_id = ?').get(l.id)) continue;
      const add = raw.prepare('INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, auto, reason, by_name, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      add.run(newId('lsh'), l.id, null, 'new', 1, 'Came in', null, l.created_at);
      if (l.status !== 'new') add.run(newId('lsh'), l.id, 'new', l.status, 1, 'Moved before stage history was kept', null, changed);
    }
    raw.exec('COMMIT');
  } catch (e) { raw.exec('ROLLBACK'); throw e; }
}

// ---------- Version 37: one profile per athlete ----------
// Before version 37 a team athlete could be only a roster line with its own Athlete ID, results, device links and
// attendance. Now every roster line links a client and everything is kept on that client:
// - A line without a client gets one (name, position, grad year; the school for a school team; no family, no membership),
//   with the line's own Athlete ID, so printed IDs keep working. If a client already has that ID (only possible in
//   hand-edited data), the new client gets the next free ID; the old ID keeps finding the client that had it, as before.
// - A line already linked to a client keeps that client; the line's own ID becomes an alias of the client, so sheets and
//   devices that use it still land on the right profile.
// - Results, device links, testing day athlete lists and team attendance move from the line to its client. A result that
//   is now on the profile twice (same test, metric, side, attempt, value, time and testing day, from the client and the
//   line) is kept once: the extra copy is set aside (voided), never deleted, and nothing that points at it breaks.
// Everything happens in one transaction; each collision and merged duplicate is written to the audit log, and the
// counts to the upgrade_v37 setting.
function oneProfilePerAthlete(raw, schema) {
  const has = (t) => !!raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t);
  if (!has('team_roster')) return;
  const cols = (t) => (has(t) ? raw.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name) : []);
  const get = (sql, ...p) => { const r = raw.prepare(sql).get(...p); return r ? { ...r } : undefined; };
  const all = (sql, ...p) => raw.prepare(sql).all(...p).map((r) => ({ ...r }));
  const run = (sql, ...p) => raw.prepare(sql).run(...p);
  const now = new Date().toISOString();
  const ctx = { db: { get, all, run }, now: () => now };
  const stats = { roster_lines: 0, clients_created: 0, already_linked: 0, deleted_profiles: 0, deleted_results_set_aside: 0, slot_conflicts: 0, aliases: 0, collisions: [], results_moved: 0, duplicates_set_aside: 0, device_links_moved: 0, testing_days_updated: 0, attendance_moved: 0, attendance_merged: 0 };
  const log = (message, target = null) => {
    if (has('audit_log')) run('INSERT INTO audit_log (id, at, actor_type, actor_name, action, target) VALUES (?, ?, ?, ?, ?, ?)', newId('aud'), now, 'system', 'Upgrade to version 37', message, target);
  };
  const addAlias = (id, clientId, line) => {
    const owner = get('SELECT id FROM clients WHERE athlete_id = ?', id), alias = get('SELECT client_id FROM athlete_id_aliases WHERE athlete_id = ?', id);
    if (owner && owner.id !== clientId) {
      stats.collisions.push({ athlete_id: id, roster_id: line.id, kept_on: owner.id });
      log(`Roster line ${line.name} (${id}) is linked to another profile, but ${id} already belongs to a different client, so ${id} keeps finding that client.`, clientId);
      return;
    }
    if (owner || (alias && alias.client_id === clientId)) return;
    if (alias) { stats.collisions.push({ athlete_id: id, roster_id: line.id, kept_on: alias.client_id }); log(`${id} (roster line ${line.name}) already finds another profile; left as it is.`, clientId); return; }
    run('INSERT INTO athlete_id_aliases (athlete_id, client_id, source, created_at) VALUES (?, ?, ?, ?)', id, clientId, 'roster', now);
    stats.aliases++;
  };
  raw.exec('PRAGMA foreign_keys = OFF');
  raw.exec('BEGIN');
  try {
    raw.exec('DROP INDEX IF EXISTS roster_athlete_id');   // several roster lines (teams) now share their client's ID
    const clientCols = cols('clients');
    const lines = all(`SELECT r.*, o.name AS org_name, o.kind AS org_kind FROM team_roster r LEFT JOIN team_contracts t ON t.id = r.contract_id LEFT JOIN organizations o ON o.id = t.org_id ORDER BY r.created_at, r.id`);
    stats.roster_lines = lines.length;
    for (const line of lines) {
      const aid = line.athlete_id ? String(line.athlete_id).trim().toUpperCase() : null;
      const client = line.client_id ? get('SELECT id, athlete_id, access_token FROM clients WHERE id = ?', line.client_id) : null;
      if (client && String(client.access_token ?? '').startsWith('gone_')) {
        // Linked to a profile whose family was deleted (before version 37 that left the roster line alone). Do what a
        // deletion does now: the line comes off the roster with no name or ID, its device links go, and its results are
        // set aside (voided, not deleted) on the nameless profile. Its old ID finds nobody, so nothing new lands there.
        run(`UPDATE team_roster SET name = 'Deleted athlete', athlete_id = NULL, position = NULL, grad_year = NULL, active = 0 WHERE id = ?`, line.id);
        if (cols('perf_results').includes('roster_id')) stats.deleted_results_set_aside += run('UPDATE perf_results SET client_id = ?, roster_id = NULL, voided = 1 WHERE roster_id = ?', client.id, line.id).changes;
        if (cols('athlete_links').includes('roster_id')) run('DELETE FROM athlete_links WHERE roster_id = ?', line.id);
        stats.deleted_profiles++;
        log('A team roster athlete whose family was deleted came off the roster; their roster results were set aside.', client.id);
        continue;
      }
      if (client) {
        stats.already_linked++;
        if (aid && aid !== client.athlete_id) {
          if (!client.athlete_id && !get('SELECT 1 FROM clients WHERE athlete_id = ?', aid)) run('UPDATE clients SET athlete_id = ? WHERE id = ?', aid, client.id);
          else addAlias(aid, client.id, line);
        }
        continue;
      }
      // A roster-only athlete: a new client with the line's ID.
      let id = aid;
      if (!id || get('SELECT 1 FROM clients WHERE athlete_id = ?', id) || get('SELECT 1 FROM athlete_id_aliases WHERE athlete_id = ?', id)) {
        run('UPDATE team_roster SET athlete_id = NULL WHERE id = ?', line.id);   // so the line's own ID doesn't block the new one
        id = newAthleteId(ctx, line.name, line.created_at);
        if (aid) {
          const had = get('SELECT id FROM clients WHERE athlete_id = ?', aid) ?? get('SELECT client_id AS id FROM athlete_id_aliases WHERE athlete_id = ?', aid);
          stats.collisions.push({ athlete_id: aid, roster_id: line.id, kept_on: had?.id ?? null, new_athlete_id: id });
          log(`Roster athlete ${line.name} had the ID ${aid}, which already belongs to another client. Their new profile's Athlete ID is ${id}; ${aid} keeps finding the client that had it.`, null);
        }
      }
      const cid = newId('cli');
      const row = { id: cid, name: line.name, athlete_id: id, position: line.position ?? null, grad_year: line.grad_year ?? null, school: line.org_kind === 'school' ? line.org_name : null, access_token: token(24), created_at: line.created_at };
      const keys = Object.keys(row).filter((k) => clientCols.includes(k));
      run(`INSERT INTO clients (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => row[k]));
      run('UPDATE team_roster SET client_id = ? WHERE id = ?', cid, line.id);
      stats.clients_created++;
    }
    // Two roster-only lines with the same name became two profiles (never merged by name). Say so, so the owner can check.
    for (const d of all(`SELECT lower(r.name) AS n, COUNT(DISTINCT r.client_id) AS k FROM team_roster r GROUP BY lower(r.name) HAVING k > 1`)) log(`${d.k} athletes named "${d.n}" are on team rosters as separate profiles. If they're the same person, move one onto the other's profile.`, null);
    // Roster lines carry a copy of their client's ID.
    run('UPDATE team_roster SET athlete_id = (SELECT c.athlete_id FROM clients c WHERE c.id = team_roster.client_id) WHERE client_id IS NOT NULL');

    // Results: from the line to its client. Remember where each came from, to spot copies from two profiles.
    if (cols('perf_results').includes('roster_id')) {
      const origin = new Map(all('SELECT id, roster_id, client_id FROM perf_results').map((r) => [r.id, r.roster_id ? `r:${r.roster_id}` : `c:${r.client_id}`]));
      stats.results_moved = run(`UPDATE perf_results SET client_id = (SELECT t.client_id FROM team_roster t WHERE t.id = perf_results.roster_id), roster_id = NULL
        WHERE roster_id IS NOT NULL AND (SELECT t.client_id FROM team_roster t WHERE t.id = perf_results.roster_id) IS NOT NULL`).changes;
      if (stats.results_moved) {
        const groups = all(`SELECT GROUP_CONCAT(id, ',') AS ids FROM perf_results WHERE voided = 0 AND client_id IS NOT NULL
          GROUP BY client_id, test_id, metric, COALESCE(side, ''), COALESCE(attempt, -1), value, recorded_at, COALESCE(session_id, '') HAVING COUNT(*) > 1`);
        for (const g of groups) {
          const rows = g.ids.split(',').map((id) => get('SELECT id, created_at FROM perf_results WHERE id = ?', id)).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
          const byOrigin = new Map();
          for (const r of rows) { const o = origin.get(r.id); if (!byOrigin.has(o)) byOrigin.set(o, []); byOrigin.get(o).push(r); }
          if (byOrigin.size < 2) continue;                   // copies from one profile were there before: left alone
          // Keep the client's own copies (or the earliest origin's), and as many copies as the fullest origin had.
          const origins = [...byOrigin.keys()].sort((a, b) => (a.startsWith('c:') ? -1 : 0) - (b.startsWith('c:') ? -1 : 0) || byOrigin.get(a)[0].created_at.localeCompare(byOrigin.get(b)[0].created_at));
          const keep = byOrigin.get(origins[0]);
          for (const o of origins.slice(1)) {
            for (const [i, r] of byOrigin.get(o).entries()) {
              if (i >= keep.length) { keep.push(r); continue; }
              run(`UPDATE perf_results SET voided = 1, notes = trim(COALESCE(notes, '') || ' ' || ?) WHERE id = ?`, `(Same result as ${keep[i].id}, merged onto one profile in the version 37 upgrade.)`, r.id);
              stats.duplicates_set_aside++;
              log(`Result ${r.id} was on the athlete's profile twice (from the team roster and the client); the copy was set aside.`, r.id);
            }
          }
        }
        // One attempt on a testing day with two different values, one from the roster and one from the client: both are
        // kept (neither is known to be wrong), and the coach is told so they can delete the wrong one.
        const slots = all(`SELECT client_id, session_id, GROUP_CONCAT(id, ',') AS ids FROM perf_results WHERE voided = 0 AND client_id IS NOT NULL AND session_id IS NOT NULL AND attempt IS NOT NULL
          GROUP BY client_id, session_id, test_id, metric, COALESCE(side, ''), attempt HAVING COUNT(DISTINCT value) > 1`);
        for (const s of slots) {
          if (new Set(s.ids.split(',').map((id) => origin.get(id)?.[0])).size < 2) continue;   // not caused by the merge
          stats.slot_conflicts++;
          log(`Results ${s.ids.split(',').join(' and ')} are the same attempt on one testing day with different values (one from the team roster, one from the client). Both were kept: delete the wrong one on the testing day.`, s.client_id);
        }
      }
    }
    // Device links.
    if (cols('athlete_links').includes('roster_id')) {
      stats.device_links_moved = run(`UPDATE athlete_links SET client_id = (SELECT t.client_id FROM team_roster t WHERE t.id = athlete_links.roster_id), roster_id = NULL
        WHERE roster_id IS NOT NULL AND (SELECT t.client_id FROM team_roster t WHERE t.id = athlete_links.roster_id) IS NOT NULL`).changes;
    }
    // Testing days: [{roster_id}] becomes [{client_id}], each athlete once.
    if (has('perf_sessions')) {
      for (const s of all('SELECT id, athletes FROM perf_sessions')) {
        let list;
        try { list = JSON.parse(s.athletes); } catch { continue; }
        if (!Array.isArray(list) || !list.some((a) => a?.roster_id)) continue;
        const out = [];
        for (const a of list) {
          const cid = a?.client_id ?? (a?.roster_id ? get('SELECT client_id FROM team_roster WHERE id = ?', a.roster_id)?.client_id : null);
          if (cid && !out.some((x) => x.client_id === cid)) out.push({ client_id: cid });
        }
        run('UPDATE perf_sessions SET athletes = ? WHERE id = ?', JSON.stringify(out), s.id);
        stats.testing_days_updated++;
      }
    }
    // Team attendance: by client instead of by roster line (a client on the roster twice counts once per session).
    if (cols('team_attendance').includes('roster_id')) {
      const before = get('SELECT COUNT(*) AS n FROM team_attendance').n;
      raw.exec(createStatement(schema, 'team_attendance').replace('CREATE TABLE IF NOT EXISTS team_attendance (', 'CREATE TABLE team_attendance_v37 ('));
      run(`INSERT OR IGNORE INTO team_attendance_v37 (session_id, client_id, created_at) SELECT a.session_id, t.client_id, MIN(a.created_at)
        FROM team_attendance a JOIN team_roster t ON t.id = a.roster_id WHERE t.client_id IS NOT NULL GROUP BY a.session_id, t.client_id`);
      stats.attendance_moved = get('SELECT COUNT(*) AS n FROM team_attendance_v37').n;
      stats.attendance_merged = before - stats.attendance_moved;
      raw.exec('DROP TABLE team_attendance');
      raw.exec('ALTER TABLE team_attendance_v37 RENAME TO team_attendance');
    }
    if (has('settings')) run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'upgrade_v37', JSON.stringify({ at: now, ...stats }));
    raw.exec('COMMIT');
  } catch (e) { raw.exec('ROLLBACK'); throw e; }
  finally { raw.exec('PRAGMA foreign_keys = ON'); }
  if (stats.collisions.length) console.warn(`Upgrade to version 37: ${stats.collisions.length} Athlete ID ${stats.collisions.length === 1 ? 'collision' : 'collisions'} resolved (see the audit log).`);
}
// SQLite can't change constraints in place: create the new table, copy shared columns, swap.
function rebuild(raw, schema, tables, prerequisites = []) {
  raw.exec('PRAGMA foreign_keys = OFF');
  raw.exec('BEGIN');
  try {
    for (const t of prerequisites) raw.exec(createStatement(schema, t));
    for (const table of tables) {
      const newCols = columnsOf(createStatement(schema, table));
      const oldCols = raw.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      if (!oldCols.length) continue;
      const shared = newCols.filter((c) => oldCols.includes(c));
      raw.exec(createStatement(schema, table).replace(`CREATE TABLE IF NOT EXISTS ${table} (`, `CREATE TABLE ${table}_new (`));
      raw.exec(`INSERT INTO ${table}_new (${shared.join(', ')}) SELECT ${shared.join(', ')} FROM ${table}`);
      raw.exec(`DROP TABLE ${table}`);
      raw.exec(`ALTER TABLE ${table}_new RENAME TO ${table}`);
    }
    raw.exec('COMMIT');
  } catch (e) { raw.exec('ROLLBACK'); throw e; }
  finally { raw.exec('PRAGMA foreign_keys = ON'); }
}
function createStatement(schema, table) {
  const m = schema.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\n\\);`));
  if (!m) throw new Error(`No definition for ${table} in schema.sql`);
  return m[0];
}
function columnsOf(stmt) {
  return stmt.split('\n').slice(1).map((l) => l.trim().split(/\s+/)[0]).filter((w) => /^[a-z_0-9]+$/.test(w) && !['UNIQUE', 'PRIMARY', 'CHECK', 'FOREIGN'].includes(w.toUpperCase()) && w === w.toLowerCase());
}

// Version 83: every blog post gets a web address made from its title (the public blog is /blog/<slug>), unique, so the
// posts already written are reachable the moment the page goes up.
function blogSlugs(raw) {
  const taken = new Set(raw.prepare('SELECT slug FROM lessons WHERE slug IS NOT NULL').all().map((r) => r.slug));
  for (const l of raw.prepare("SELECT id, title FROM lessons WHERE category = 'blog' AND slug IS NULL ORDER BY created_at").all()) {
    const base = slugify(l.title) || 'post';
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    taken.add(slug);
    raw.prepare('UPDATE lessons SET slug = ? WHERE id = ?').run(slug, l.id);
  }
}

// Version 85: every class gets its own colour on the schedule, and so does every upcoming one-off session, round the
// palette in the order they were made (new ones take the least-used colour, services/schedule.js pickColor).
export const CLASS_PALETTE = ['#2f6b34', '#2b5c8a', '#5a4a8c', '#7a5a1c', '#1f6b6b', '#7a2e4a', '#8a4a1c', '#3d6b2a', '#4a5a8c', '#6b2f2f', '#2f6b5a', '#5a5a1c'];   // lower case, as colours are stored
function classColors(raw) {
  let i = 0;
  for (const s of raw.prepare('SELECT id FROM class_series WHERE color IS NULL ORDER BY active DESC, created_at').all()) raw.prepare('UPDATE class_series SET color = ? WHERE id = ?').run(CLASS_PALETTE[i++ % CLASS_PALETTE.length], s.id);
  for (const s of raw.prepare("SELECT id FROM class_sessions WHERE series_id IS NULL AND color IS NULL AND status = 'scheduled' ORDER BY starts_at").all()) raw.prepare('UPDATE class_sessions SET color = ? WHERE id = ?').run(CLASS_PALETTE[i++ % CLASS_PALETTE.length], s.id);
}
