// The training calendar (schema 62). A program is written as weeks and days ("week 2, day 3"); each athlete's copy lands
// on real dates: the coach picks the start date and the weekdays the athlete trains, and every workout gets a date.
// Week 1 is the seven days from the start date. Day 1 falls on the first training weekday from the start date on,
// day 2 on the next, and so on, so a program started on a Wednesday with Monday/Wednesday/Friday runs Wed, Fri, Mon.
// A "day 4" in a week with three training days still gets a date of its own (the next free weekday), never another
// workout's. One workout of one athlete can be moved to another date (assignment_moves); the plan itself never changes,
// and setting the schedule again clears the moves. The app opens on today's workout, else the earliest one missed, else
// the next one coming up, and the athlete can open any workout from the calendar.
import { newId, notFound, badRequest, conflict, HttpError, localDate, weekdayOf, addDaysToDate, isDate } from '../util.js';
import { getSetting } from './families.js';
import { getProgram } from './programs.js';
import { endTrialByStaff } from './shop.js';

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// The usual spread for a program with n days a week, until the coach picks otherwise.
export const DEFAULT_DAYS = { 1: [1], 2: [2, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] };
export const defaultDays = (n) => DEFAULT_DAYS[Math.min(7, Math.max(1, n || 1))];
const tz = (ctx) => getSetting(ctx, 'timezone');
export const today = (ctx) => localDate(ctx.now(), tz(ctx));
// The most days any week of the program has: its "day 4" needs four training days.
export const daysNeeded = (ctx, programId) => ctx.db.get('SELECT COALESCE(MAX(day), 0) AS d FROM workouts WHERE program_id = ?', programId).d;
// Rows from before version 62 kept a timestamp as the start; the date is the business day it fell on.
export const dateOnly = (s, zone) => (typeof s === 'string' && s.includes('T') ? localDate(s, zone) : String(s).slice(0, 10));

export function parseDays(val, { optional = false } = {}) {
  if (val === undefined || val === null || val === '') { if (optional) return null; throw badRequest('Pick the training days.'); }
  const list = Array.isArray(val) ? val : String(val).split(',');
  const days = [...new Set(list.map((x) => Number(String(x).trim())))];
  if (!days.length || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw badRequest('Training days are weekdays from 0 (Sunday) to 6 (Saturday).');
  return days.sort((a, b) => a - b);
}
export function parseDate(val, field, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const s = String(val).slice(0, 10);
  if (!isDate(s)) throw badRequest(`${field} must be a date like 2026-10-05.`);
  return s;
}
const dayList = (days) => days.map((d) => WEEKDAYS[d].slice(0, 3)).join(', ');

// How many days after the week's start each program day falls: the training weekdays first, in order from the start
// date's weekday, then the other weekdays in the same order (index = program day - 1).
export function dayOffsets(startDate, trainingDays) {
  const start = weekdayOf(startDate);
  const off = (wd) => (wd - start + 7) % 7;
  const byOffset = (a, b) => off(a) - off(b);
  const rest = [0, 1, 2, 3, 4, 5, 6].filter((d) => !trainingDays.includes(d));
  return [...trainingDays].sort(byOffset).concat(rest.sort(byOffset)).map(off);
}
// The schedule of one assignment: start date, training days (the program's default until set), and a date for every workout.
export function scheduleOf(ctx, a, program) {
  const start = dateOnly(a.start_date, tz(ctx));
  const need = daysNeeded(ctx, program.id);
  const days = a.training_days ? parseDays(a.training_days) : defaultDays(need);
  const offsets = dayOffsets(start, days);
  const moves = new Map(ctx.db.all('SELECT workout_id, date FROM assignment_moves WHERE assignment_id = ?', a.id).map((m) => [m.workout_id, m.date]));
  const dates = new Map(program.workouts.map((w) => [w.id, moves.get(w.id) ?? addDaysToDate(start, (w.week - 1) * 7 + offsets[Math.min(Math.max(w.day, 1), 7) - 1])]));
  return { start_date: start, training_days: days, days_default: !a.training_days, days_needed: need, dates, moves };
}
// Every workout with its date and where it stands: done (logged), today, missed (dated before today and not logged) or
// upcoming, in date order.
export function datedWorkouts(ctx, a, program) {
  const s = scheduleOf(ctx, a, program);
  const day = today(ctx);
  const logged = new Map(ctx.db.all('SELECT id, workout_id, completed_at FROM workout_logs WHERE assignment_id = ?', a.id).map((l) => [l.workout_id, l]));
  // version 69: a phase advanced past; version 101: removed_by = a coach took it off the profile by hand
  const skipped = new Map(ctx.db.all('SELECT workout_id, removed_by FROM assignment_skips WHERE assignment_id = ?', a.id).map((r) => [r.workout_id, r.removed_by]));
  // Version 77: until the release date (published_from) every workout not yet logged is 'unpublished': the athlete sees
  // nothing, nothing counts as missed, and the weekly note, streaks and the adaptive plan leave them out.
  const hidden = !!a.published_from && a.published_from > day;
  const workouts = program.workouts.map((w) => {
    const date = s.dates.get(w.id), log = logged.get(w.id) ?? null;
    return { id: w.id, week: w.week, day: w.day, title: w.title, date, moved: s.moves.has(w.id), exercises: w.exercises.length,
      status: log ? 'done' : skipped.has(w.id) ? 'skipped' : hidden ? 'unpublished' : date === day ? 'today' : date < day ? 'missed' : 'upcoming', log_id: log?.id ?? null, completed_at: log?.completed_at ?? null,
      ...(!log && skipped.get(w.id) ? { removed: true, removed_by: skipped.get(w.id) } : {}) };
  }).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.week - y.week || x.day - y.day));
  const count = (st) => workouts.filter((w) => w.status === st).length;
  return { today: day, start_date: s.start_date, training_days: s.training_days, days_default: s.days_default, days_needed: s.days_needed, days_text: dayList(s.training_days),
    published_from: a.published_from ?? null, published: !hidden,
    end_date: workouts.at(-1)?.date ?? null, workouts, counts: { done: count('done'), missed: count('missed'), upcoming: count('upcoming') + count('today'), skipped: count('skipped'), unpublished: count('unpublished'), removed: workouts.filter((w) => w.removed).length, total: workouts.length - count('skipped') } };
}
// The Monday-to-Sunday week a date falls in.
export function weekOf(date) {
  const start = addDaysToDate(date, -((weekdayOf(date) + 6) % 7));
  return { start, end: addDaysToDate(start, 6) };
}
// This week for one athlete: planned, done and missed workouts dated Monday to Sunday of the week `day` is in, and how
// many planned workouts dated before today were missed in a row, counting back from the latest (a done one ends the run).
export function weekStats(workouts, day) {
  const { start, end } = weekOf(day);
  const inWeek = workouts.filter((w) => w.date >= start && w.date <= end && w.status !== 'skipped' && w.status !== 'unpublished');
  let streak = 0;
  for (const w of [...workouts].reverse()) { if (w.date >= day || w.status === 'skipped' || w.status === 'unpublished') continue; if (w.status === 'missed') streak++; else break; }
  return { start, end, planned: inWeek.length, done: inWeek.filter((w) => w.status === 'done').length, missed: inWeek.filter((w) => w.status === 'missed').length,
    today: inWeek.filter((w) => w.status === 'today').length, upcoming: inWeek.filter((w) => w.status === 'upcoming').length, missed_streak: streak };
}
// What the app opens on: today's workout; on a rest day, the earliest one missed (pick up where you left off), else
// the next one coming up. The athlete can open any other workout from the calendar.
export function pickNext(workouts) {
  const open = workouts.filter((w) => w.status !== 'done' && w.status !== 'skipped' && w.status !== 'unpublished');
  return open.find((w) => w.status === 'today') ?? open.find((w) => w.status === 'missed') ?? open[0] ?? null;
}

// ---- The coach's side ----
const clientOf = (ctx, clientId) => { const c = ctx.db.get('SELECT id, name FROM clients WHERE id = ?', clientId); if (!c) throw notFound('Client'); return c; };
const activeOf = (ctx, clientId) => ctx.db.get('SELECT * FROM assignments WHERE client_id = ? AND active = 1', clientId);
export function clientCalendar(ctx, clientId) {
  const c = clientOf(ctx, clientId);
  const a = activeOf(ctx, clientId);
  if (!a) {
    // Version 101: taken off a program by removing its workouts, with nothing started since: Put back can bring it back.
    const gone = ctx.db.get(`SELECT p.id, p.name FROM assignments a JOIN programs p ON p.id = a.program_id WHERE a.client_id = ? AND EXISTS (SELECT 1 FROM assignment_skips s WHERE s.assignment_id = a.id AND s.removed_by IS NOT NULL) ORDER BY a.created_at DESC LIMIT 1`, clientId);
    return { client_id: c.id, program: null, workouts: [], counts: { done: 0, missed: 0, upcoming: 0, total: 0 }, removed_program: gone ? { id: gone.id, name: gone.name } : null };
  }
  const program = getProgram(ctx, a.program_id);
  const cal = datedWorkouts(ctx, a, program);
  return { client_id: c.id, assignment_id: a.id, program: { id: program.id, name: program.name, weeks: program.weeks }, ...cal, next: pickNext(cal.workouts, cal.today) };
}
// Checks the days against the program (a four-day program needs four training days) and answers the list to store.
export function daysFor(ctx, programId, val) {
  const days = parseDays(val, { optional: true });
  if (!days) return null;
  const need = daysNeeded(ctx, programId);
  if (days.length < need) throw badRequest(`This program has ${need} training days a week. Pick at least ${need} days.`);
  return days.join(',');
}
// Start date and training days for the athlete's current program. Moves are cleared: they were dates on the old schedule.
export function setSchedule(ctx, clientId, body = {}) {
  const c = clientOf(ctx, clientId);
  const a = activeOf(ctx, clientId);
  if (!a) throw conflict(`${c.name.split(' ')[0]} isn't on a program. Assign one first.`);
  const start = parseDate(body.start_date, 'start_date', dateOnly(a.start_date, tz(ctx)));
  const days = body.training_days === undefined ? a.training_days : daysFor(ctx, a.program_id, body.training_days);
  let cleared = 0;
  ctx.db.tx(() => {
    ctx.db.run('UPDATE assignments SET start_date = ?, training_days = ? WHERE id = ?', start, days, a.id);
    cleared = ctx.db.run('DELETE FROM assignment_moves WHERE assignment_id = ?', a.id).changes;
  });
  return { ...clientCalendar(ctx, clientId), moves_cleared: cleared };
}
// Move one workout of this athlete's program to another date (date null puts it back on the plan's day).
export function moveWorkout(ctx, clientId, body = {}, actor = null) {
  const c = clientOf(ctx, clientId);
  const a = activeOf(ctx, clientId);
  if (!a) throw conflict(`${c.name.split(' ')[0]} isn't on a program.`);
  const w = ctx.db.get('SELECT id, title FROM workouts WHERE id = ? AND program_id = ?', String(body.workout_id ?? ''), a.program_id);
  if (!w) throw notFound('That workout in this athlete\'s program');
  if (ctx.db.get('SELECT 1 FROM workout_logs WHERE assignment_id = ? AND workout_id = ?', a.id, w.id)) throw conflict(`${w.title} is already logged. It stays on the day it was done.`);
  if (body.date === null || body.date === '') ctx.db.run('DELETE FROM assignment_moves WHERE assignment_id = ? AND workout_id = ?', a.id, w.id);
  else {
    const date = parseDate(body.date, 'date');
    if (!date) throw badRequest('date is required (or null to put the workout back on its day).');
    ctx.db.run(`INSERT INTO assignment_moves (id, assignment_id, workout_id, date, moved_by, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (assignment_id, workout_id) DO UPDATE SET date = excluded.date, moved_by = excluded.moved_by, created_at = excluded.created_at`, newId('mv'), a.id, w.id, date, actor?.name ?? null, ctx.now());
  }
  return clientCalendar(ctx, clientId);
}

// ---- Removing a program from the profile in a date range (version 101) ----
// Owner's ask: "an option to delete the program from the profile, during a certain date frame". Every workout of the
// athlete's current program dated from `from` (default today) to `to` (empty = to the end of the program) that isn't
// logged comes off their calendar: it's an assignment_skips row with removed_by, so it is never missed, never planned,
// never opened in the app, and the plan itself doesn't change. Logged workouts always stay as history. When nothing is
// left to do, the athlete comes off the program. Preview first (what goes, what stays, what it means for a purchase),
// then the same body with confirm: true; Put back undoes every workout removed by hand.
function purchaseNote(ctx, clientId, programId, first, ends) {
  const b = ctx.db.get(`SELECT status, granted_by, trial_ends_at, amount_cents FROM purchases WHERE client_id = ? AND item_kind = 'program' AND item_id = ? AND status IN ('active', 'trial') ORDER BY created_at DESC LIMIT 1`, clientId, programId);
  if (!b) return null;
  if (b.granted_by) return { kind: 'free', text: `${first} has this program free (given by ${b.granted_by}). Nothing is charged or refunded.` };
  if (b.status === 'trial') return { kind: 'trial', trial_ends_at: b.trial_ends_at, ends_trial: ends,
    text: ends ? `${first} is on a free trial of this program. Taking it off ends the trial, so nothing is charged on ${String(b.trial_ends_at).slice(0, 10)}. Putting it back later doesn't restart the trial.`
      : `${first} is on a free trial of this program that is charged when it ends on ${String(b.trial_ends_at).slice(0, 10)}. Removing some workouts doesn't end it; the trial ends only when the whole program comes off.` };
  return { kind: 'bought', text: `${first} bought this program online. Removing workouts doesn't refund anything; the owner refunds it on Billing if that's agreed.${ends ? ` Once ${first} is off the program the app closes for it unless a membership opens it.` : ''}` };
}
function removalPlan(ctx, clientId, body = {}) {
  const c = clientOf(ctx, clientId);
  const first = c.name.split(' ')[0];
  const a = activeOf(ctx, clientId);
  if (!a) throw conflict(`${first} isn't on a program.`);
  const day = today(ctx);
  const from = parseDate(body.from, 'from', day);
  const to = parseDate(body.to, 'to', null);
  if (to && to < from) throw badRequest('The end date is before the start date.');
  const program = getProgram(ctx, a.program_id);
  const cal = datedWorkouts(ctx, a, program);
  const inRange = (w) => w.date >= from && (!to || w.date <= to);
  const remove = cal.workouts.filter((w) => inRange(w) && w.status !== 'done' && w.status !== 'skipped');
  const kept = cal.workouts.filter((w) => inRange(w) && w.status === 'done');
  const left = cal.workouts.filter((w) => !remove.includes(w) && w.status !== 'done' && w.status !== 'skipped');
  const ends = remove.length > 0 && left.length === 0;
  const short = (w) => ({ id: w.id, date: w.date, week: w.week, day: w.day, title: w.title, status: w.status });
  return { c, first, a, program, from, to, remove, ends, answer: {
    client_id: c.id, program: { id: program.id, name: program.name }, from, to,
    removes: remove.map(short), keeps_logged: kept.map(short), left: left.length, ends_program: ends,
    purchase: purchaseNote(ctx, c.id, program.id, first, ends),
    summary: !remove.length ? `Nothing to remove: ${first} has no workouts left to do ${to ? `from ${from} to ${to}` : `from ${from} on`}.`
      : `${remove.length === 1 ? '1 workout' : `${remove.length} workouts`} of ${program.name} come off ${first}'s profile${kept.length ? `; ${kept.length === 1 ? 'the 1 already logged stays' : `the ${kept.length} already logged stay`} as history` : ''}.${ends ? ` Nothing would be left, so ${first} comes off ${program.name}.` : ` ${left === 1 ? '1 workout stays' : `${left.length} workouts stay`} on the calendar.`}` } };
}
export const removalPreview = (ctx, clientId, body) => removalPlan(ctx, clientId, body).answer;
export async function removeWorkouts(ctx, clientId, body = {}, actor = null) {
  const p = removalPlan(ctx, clientId, body);
  if (!p.remove.length) throw conflict(p.answer.summary);
  if (body.confirm !== true) { const e = new HttpError(409, 'confirm_needed', `${p.answer.summary} Send confirm: true to remove them.`); e.details = p.answer; throw e; }
  ctx.db.tx(() => {
    for (const w of p.remove) {
      ctx.db.run(`INSERT INTO assignment_skips (assignment_id, workout_id, adjustment_id, created_at, removed_by) VALUES (?, ?, NULL, ?, ?)
        ON CONFLICT (assignment_id, workout_id) DO UPDATE SET removed_by = excluded.removed_by`, p.a.id, w.id, ctx.now(), actor?.name ?? 'staff');
      ctx.db.run('DELETE FROM assignment_moves WHERE assignment_id = ? AND workout_id = ?', p.a.id, w.id);
    }
    if (p.ends) ctx.db.run('UPDATE assignments SET active = 0 WHERE id = ?', p.a.id);
  });
  // Owner decision ("only cancel the trial"): off the program means a free trial of it ends; nothing else about money changes.
  const trial = p.ends ? await endTrialByStaff(ctx, p.c.id, p.program.id) : null;
  return { ...p.answer, removed: p.remove.length, trial_canceled: !!trial, calendar: clientCalendar(ctx, clientId) };
}
// Put back every workout removed by hand from the athlete's current program, or, when the removal took them off it and
// they haven't started another, the program itself.
export function restoreRemoved(ctx, clientId) {
  const c = clientOf(ctx, clientId);
  const first = c.name.split(' ')[0];
  const active = activeOf(ctx, clientId);
  const a = active ?? ctx.db.get(`SELECT a.* FROM assignments a WHERE a.client_id = ? AND EXISTS (SELECT 1 FROM assignment_skips s WHERE s.assignment_id = a.id AND s.removed_by IS NOT NULL) ORDER BY a.created_at DESC LIMIT 1`, clientId);
  if (!a) throw conflict(`${first} has no removed workouts to put back.`);
  let restored = 0;
  ctx.db.tx(() => {
    restored = ctx.db.run('DELETE FROM assignment_skips WHERE assignment_id = ? AND removed_by IS NOT NULL', a.id).changes;
    if (!restored) throw conflict(`${first} has no removed workouts to put back.`);
    if (!active) ctx.db.run('UPDATE assignments SET active = 1 WHERE id = ?', a.id);
  });
  return { restored, program_restored: !active, calendar: clientCalendar(ctx, clientId) };
}
