// Athlete maxes (owner decision: athletes and parents keep their own maxes, and when nothing is tested or typed the
// weight comes from an estimate out of their logged sets, so percent-of-max programs work for every athlete).
// A typed max is a perf_results row on the lift's 1RM test with no testing day and source athlete, parent or coach,
// so testing history, PRs, the progress report and the charts already know it, and the family sees it at once
// (performance.parentFilter). Estimates are never stored: on read, the best estimate from the owner's rep table (reptable.js)
// from sets of 1 to 12 reps in the last ESTIMATE_DAYS on an exercise that is that lift (LIFT_NAMES).
import { badRequest, notFound, isDate, addDaysToDate, localDate, newId, HttpError } from '../util.js';
import { getSetting } from './families.js';
import { recordResults, getTest, rangeOf, parentFilter, voidResult } from './performance.js';
import { LOAD_TESTS, latestMax } from './programs.js';
import { estimateSql, repTable, estimate as repEstimate, MAX_REPS } from './reptable.js';

export const ESTIMATE_DAYS = 90;
export const TREND_WEEKS = 26;
// Library names that count as each lift (matched after lower-casing and dropping anything in brackets).
export const LIFT_NAMES = {
  squat_1rm: ['back squat', 'barbell back squat', 'squat', 'high bar back squat', 'low bar back squat', 'barbell squat'],
  bench_1rm: ['bench press', 'barbell bench press', 'flat bench press', 'bench', 'flat barbell bench press'],
  power_clean_1rm: ['power clean', 'clean', 'barbell power clean', 'power clean from the floor', 'hang power clean']
};
const SOURCE_TEXT = { athlete: 'entered in the app', parent: 'entered by a parent', coach: 'entered by a coach', manual: 'testing day', stopwatch: 'testing day', api: 'device', estimated: 'estimated from sets' };
const norm = (s) => String(s ?? '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
export function liftExercises(ctx, testKey) {
  const names = new Set(LIFT_NAMES[testKey] ?? []);
  return ctx.db.all('SELECT id, name FROM exercises').filter((e) => names.has(norm(e.name))).map((e) => e.id);
}
const inList = (ids) => ids.map(() => '?').join(', ');
const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);
const limitOf = (ctx, testKey) => { const t = getTest(ctx, testKey); const m = t.metrics.find((x) => x.key === 'load') ?? t.metrics[0]; return rangeOf(t, m); };

// The best estimate from recent sets, or null. Sets whose estimate isn't a possible value for the lift (a typo) are left out.
export function estimatedMax(ctx, clientId, testKey, { days = ESTIMATE_DAYS } = {}) {
  const E1RM = estimateSql(ctx);
  const ids = liftExercises(ctx, testKey);
  if (!ids.length) return null;
  const [lo, hi] = limitOf(ctx, testKey);
  const since = addDaysToDate(localDate(ctx.now(), getSetting(ctx, 'timezone')), -days);
  const row = ctx.db.get(`SELECT s.weight, s.reps, s.exercise_name, l.completed_at, ${E1RM} AS e1rm FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id
    WHERE l.client_id = ? AND s.exercise_id IN (${inList(ids)}) AND s.weight > 0 AND s.reps BETWEEN 1 AND 12 AND l.completed_at >= ?
      ${lo != null ? `AND ${E1RM} >= ${Number(lo)}` : ''} ${hi != null ? `AND ${E1RM} <= ${Number(hi)}` : ''}
    ORDER BY e1rm DESC, l.completed_at DESC LIMIT 1`, clientId, ...ids, since);
  if (!row) return null;
  return { value: round5(row.e1rm), exact: Math.round(row.e1rm), date: row.completed_at, from: { weight: row.weight, reps: row.reps, exercise_name: row.exercise_name } };
}
// Weekly best estimate over the last TREND_WEEKS weeks, for the chart: [{ date (the week's Monday), value }].
export function trend(ctx, clientId, exerciseIds, { weeks = TREND_WEEKS } = {}) {
  const E1RM = estimateSql(ctx);
  if (!exerciseIds.length) return [];
  const since = addDaysToDate(localDate(ctx.now(), getSetting(ctx, 'timezone')), -7 * weeks);
  const rows = ctx.db.all(`SELECT substr(l.completed_at, 1, 10) AS date, MAX(${E1RM}) AS e1rm FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id
    WHERE l.client_id = ? AND s.exercise_id IN (${inList(exerciseIds)}) AND s.weight > 0 AND s.reps BETWEEN 1 AND 12 AND l.completed_at >= ? GROUP BY date ORDER BY date`, clientId, ...exerciseIds, since);
  const byWeek = new Map();
  for (const r of rows) {
    const wd = new Date(`${r.date}T12:00:00Z`).getUTCDay();
    const monday = addDaysToDate(r.date, -((wd + 6) % 7));
    byWeek.set(monday, Math.max(byWeek.get(monday) ?? 0, r.e1rm));
  }
  return [...byWeek.entries()].map(([date, value]) => ({ date, value: Math.round(value) }));
}
// The typed and tested maxes on file for a lift, newest first (only what the family may see when parentView).
function recorded(ctx, clientId, testKey, { parentView }) {
  return ctx.db.all(`SELECT r.id, r.value, r.recorded_at, r.source, r.notes, r.session_id FROM perf_results r JOIN perf_tests t ON t.id = r.test_id
    WHERE r.client_id = ? AND t.key = ? AND r.metric = 'load' AND r.voided = 0 ${parentView ? parentFilter(ctx) : ''} ORDER BY r.recorded_at DESC, r.rowid DESC`, clientId, testKey)
    .map((r) => ({ id: r.id, value: r.value, date: r.recorded_at, source: r.source, source_text: SOURCE_TEXT[r.source] ?? (r.source.startsWith('csv:') ? 'file' : r.source), note: r.notes, own: !r.session_id && ['athlete', 'parent'].includes(r.source) }));
}
// Every lift a program can load from: the max on file, the estimate from sets, which one weights use, and the trend.
export function maxesFor(ctx, clientId, { parentView = false } = {}) {
  if (!ctx.db.get('SELECT id FROM clients WHERE id = ?', clientId)) throw notFound('Client');
  const lifts = Object.entries(LOAD_TESTS).map(([test, lift]) => {
    const history = recorded(ctx, clientId, test, { parentView });
    const on = latestMax(ctx, clientId, test, { visibleOnly: parentView });
    const estimate = estimatedMax(ctx, clientId, test);
    const rec = on ? history.find((h) => h.value === on.value && h.date === on.recorded_at) ?? { value: on.value, date: on.recorded_at } : null;
    const using = rec ? 'recorded' : estimate ? 'estimate' : null;
    // An estimate well above the max on file (5 percent or more) is worth saving: the athlete is stronger than the file says.
    const suggest = estimate && (!rec || estimate.value >= rec.value * 1.05) ? estimate.value : null;
    return { test, lift, unit: 'lb', recorded: rec, estimate, using, value: rec?.value ?? estimate?.value ?? null, suggest: suggest && suggest !== rec?.value ? suggest : null,
      history: [...history].reverse().map((h) => ({ date: h.date.slice(0, 10), value: h.value, source: h.source })), trend: trend(ctx, clientId, liftExercises(ctx, test)) };
  });
  return { lifts, exercises: strengthByExercise(ctx, clientId), estimate_days: ESTIMATE_DAYS };
}
// Strength by exercise: every exercise with weights logged in the trend window, best estimate, latest, and the trend.
export function strengthByExercise(ctx, clientId, { limit = 12 } = {}) {
  const E1RM = estimateSql(ctx);
  const since = addDaysToDate(localDate(ctx.now(), getSetting(ctx, 'timezone')), -7 * TREND_WEEKS);
  const rows = ctx.db.all(`SELECT s.exercise_id, s.exercise_name AS name, COUNT(*) AS sets, MAX(${E1RM}) AS best, MAX(s.weight) AS top FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id
    WHERE l.client_id = ? AND s.exercise_id IS NOT NULL AND s.weight > 0 AND s.reps BETWEEN 1 AND 12 AND l.completed_at >= ? GROUP BY s.exercise_id ORDER BY sets DESC, best DESC LIMIT ?`, clientId, since, limit);
  return rows.map((r) => {
    const t = trend(ctx, clientId, [r.exercise_id]);
    return { exercise_id: r.exercise_id, name: r.name, sets: r.sets, best: Math.round(r.best), top: r.top, latest: t.at(-1)?.value ?? null, first: t[0]?.value ?? null, trend: t };
  });
}
// After a workout: lifts whose estimate from sets is now well above the max on file (or there is none), for the done
// screen's one-tap save.
export function suggestions(ctx, clientId) {
  return maxesFor(ctx, clientId, { parentView: true }).lifts.filter((l) => l.suggest).map((l) => ({ test: l.test, lift: l.lift, value: l.suggest, on_file: l.recorded?.value ?? null }));
}
// Save a max someone typed. by: athlete, parent or coach. value in lb (or unit kg); date today or earlier, within two years.
export function saveMax(ctx, clientId, body = {}, { by = 'athlete', name = null } = {}) {
  if (!ctx.db.get('SELECT id FROM clients WHERE id = ?', clientId)) throw notFound('Client');
  const test = String(body.test ?? '');
  if (!LOAD_TESTS[test]) throw badRequest(`test must be one of: ${Object.keys(LOAD_TESTS).join(', ')}.`);
  const value = Number(body.value);
  if (!Number.isFinite(value) || value <= 0) throw badRequest('Enter the max as a number of pounds, like 185.');
  const unit = body.unit === 'kg' ? 'kg' : 'lb';
  const today = localDate(ctx.now(), getSetting(ctx, 'timezone'));
  let date = today;
  if (body.date !== undefined && body.date !== null && body.date !== '') {
    date = String(body.date).slice(0, 10);
    if (!isDate(date)) throw badRequest('date must be a day like 2026-10-05.');
    if (date > today) throw badRequest('The date can\'t be in the future.');
    if (date < addDaysToDate(today, -730)) throw badRequest('The date can\'t be more than two years ago.');
  }
  const notes = body.note != null && String(body.note).trim() ? String(body.note).trim().slice(0, 200) : null;
  const out = recordResults(ctx, [{ client_id: clientId, test, metric: 'load', value, unit, recorded_at: `${date}T12:00:00.000Z`, notes, device: name ? `${by}: ${name}`.slice(0, 80) : by }], { source: by, queue: false, internal: true });
  if (out.errors.length) throw badRequest(out.errors[0].message);
  const saved = out.results[0];   // recordResults answers a count in created and the rows in results
  return { saved: { id: saved.id, test, value: saved.value, date, pr: saved.pr, first: saved.first }, ...maxesFor(ctx, clientId, { parentView: by !== 'coach' }) };
}
// Take back a max someone typed (never a testing day's result). The athlete and the family may remove their own.
export function removeMax(ctx, clientId, id, { ownOnly = true } = {}) {
  const r = ctx.db.get('SELECT id, source, session_id FROM perf_results WHERE id = ? AND client_id = ? AND voided = 0', String(id), clientId);
  if (!r) throw notFound('That max');
  if (ownOnly && (r.session_id || !['athlete', 'parent'].includes(r.source))) throw badRequest('Only a max entered in the Athlete app can be removed here. Ask your coach about the others.');
  if (r.session_id) throw badRequest('That result is from a testing day. Remove it from Testing.');
  voidResult(ctx, r.id);
  return { removed: true, ...maxesFor(ctx, clientId, { parentView: ownOnly }) };
}

// ---- A max for every exercise (owner's ask: "put their maxes in for each exercise inside of a program, and it stays in
// their profile when they mark it as 'this is my max'") ----
// exercise_maxes keeps every save (the newest one not removed is the max on file), who saved it and what it replaced.
// Back squat, bench press and power clean also land as a typed result (saveMax), so a percent-of-max program uses them.
// Safety (a typo or an inflated number would make every percent-of-max weight too heavy): a max more than
// JUMP_CONFIRM above the one on file, or above the best estimate from the athlete's own sets when there is none, is 409
// confirm_needed until the same request comes with confirm: true; coaches see every change and remove or correct one.
export const JUMP_CONFIRM = 0.2;          // 20 percent over the max on file asks first
export const ESTIMATE_CONFIRM = 0.3;      // with no max on file, 30 percent over the best estimate from their sets asks first
export const MAX_LB = 1500;
const BY_TEXT = { athlete: 'entered by the athlete', parent: 'entered by a parent', coach: 'entered by a coach', estimated: 'raised from a logged set' };
// The program-load test an exercise is (back squat → squat_1rm), or null.
export function testOfExercise(ctx, exerciseId) {
  const e = ctx.db.get('SELECT name FROM exercises WHERE id = ?', exerciseId);
  if (!e) return null;
  const n = norm(e.name);
  return Object.keys(LIFT_NAMES).find((k) => LIFT_NAMES[k].includes(n)) ?? null;
}
const shapeRow = (r) => ({ id: r.id, value: r.value, date: r.recorded_on, source: r.source, kind: r.source === 'estimated' ? 'estimated' : 'tested', source_text: BY_TEXT[r.source] ?? r.source, by: r.by_name, note: r.note,
  ...(r.source === 'estimated' ? { from: { weight: r.from_weight, reps: r.from_reps } } : {}),
  previous: r.previous_value, confirmed_jump: !!r.confirmed_jump, saved_at: r.created_at, own: ['athlete', 'parent', 'estimated'].includes(r.source) });
const rowsOf = (ctx, clientId, exerciseId = null) => ctx.db.all(`SELECT * FROM exercise_maxes WHERE client_id = ? AND removed_at IS NULL ${exerciseId ? 'AND exercise_id = ?' : ''} ORDER BY created_at DESC, rowid DESC`, clientId, ...(exerciseId ? [exerciseId] : []));
// The best estimated one-rep max from every set the athlete ever logged on this exercise (the rep table, 1 to 12 reps), or null.
// Whether this max sets any of the athlete's weights: one of the three program lifts, or an exercise their active
// program prescribes as a percent of its own max (load_test 'own').
export function drivesWeights(ctx, clientId, exerciseId, test = testOfExercise(ctx, exerciseId)) {
  if (test) return true;
  return !!ctx.db.get(`SELECT 1 FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id JOIN assignments a ON a.program_id = w.program_id
    WHERE a.client_id = ? AND a.active = 1 AND we.exercise_id = ? AND we.load_test = 'own' LIMIT 1`, clientId, exerciseId);
}
export function bestEstimateFor(ctx, clientId, exerciseId, { days = 0 } = {}) {
  const E1RM = estimateSql(ctx);
  const since = days ? addDaysToDate(localDate(ctx.now(), getSetting(ctx, 'timezone')), -days) : null;
  const r = ctx.db.get(`SELECT MAX(${E1RM}) AS e1rm FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id
    WHERE l.client_id = ? AND s.exercise_id = ? AND s.weight > 0 AND s.reps BETWEEN 1 AND 12 ${since ? 'AND l.completed_at >= ?' : ''}`, clientId, exerciseId, ...(since ? [since] : []));
  return r?.e1rm ? round5(r.e1rm) : null;
}
// The max on file for one exercise: the newest exercise max, or for a program-load lift the newer of that and a testing
// day's (or a typed) result. parentView leaves out testing-day results the family can't see yet.
export function exerciseMaxFor(ctx, clientId, exerciseId, { parentView = true } = {}) {
  if (!exerciseId) return null;
  const own = rowsOf(ctx, clientId, exerciseId)[0] ?? null;
  const test = testOfExercise(ctx, exerciseId);
  const res = test ? latestMax(ctx, clientId, test, { visibleOnly: parentView }) : null;
  const ownMax = own ? { ...shapeRow(own), test } : null;
  if (res && (!own || res.recorded_at.slice(0, 10) > own.recorded_on || (res.recorded_at.slice(0, 10) === own.recorded_on && res.value !== own.value && own.perf_result_id == null))) {
    return { id: null, value: res.value, date: res.recorded_at.slice(0, 10), source: 'result', kind: 'tested', source_text: 'from Testing', test, own: false };
  }
  return ownMax;
}
// Every exercise with a max on file, A to Z, with its history (newest first). parentView as above.
export function exerciseMaxes(ctx, clientId, { parentView = true } = {}) {
  if (!ctx.db.get('SELECT id FROM clients WHERE id = ?', clientId)) throw notFound('Client');
  const rows = rowsOf(ctx, clientId);
  const ids = [...new Set(rows.map((r) => r.exercise_id))];
  const names = new Map(rows.map((r) => [r.exercise_id, r.exercise_name]));
  const data = ids.map((id) => {
    const live = ctx.db.get('SELECT name FROM exercises WHERE id = ?', id);
    return { exercise_id: id, name: live?.name ?? names.get(id), current: exerciseMaxFor(ctx, clientId, id, { parentView }), test: testOfExercise(ctx, id),
      history: rows.filter((r) => r.exercise_id === id).map(shapeRow) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { data, jump_confirm_pct: Math.round(JUMP_CONFIRM * 100) };
}
// Save a max for an exercise. body: exercise_id, value (lb), optional note, workout_exercise_id, confirm.
// by: athlete, parent or coach; name: who, for the history.
export function saveExerciseMax(ctx, clientId, body = {}, { by = 'athlete', name = null } = {}) {
  const c = ctx.db.get('SELECT id, archived_at FROM clients WHERE id = ?', clientId);
  if (!c) throw notFound('Client');
  const ex = ctx.db.get('SELECT id, name FROM exercises WHERE id = ?', String(body.exercise_id ?? ''));
  if (!ex) throw notFound('Exercise');
  const value = Number(body.value);
  if (!Number.isFinite(value) || value <= 0) throw badRequest('Enter the max as a number of pounds, like 185.');
  if (value > MAX_LB) throw badRequest(`${Math.round(value)} lb isn't a possible max. Check the number and enter it in pounds.`);
  const rounded = Math.round(value * 2) / 2;
  const test = testOfExercise(ctx, ex.id);
  if (test) {   // the lift's own limits (the Test library) refuse an impossible number before anything is asked
    const [lo, hi] = limitOf(ctx, test);
    if ((lo != null && rounded < lo) || (hi != null && rounded > hi)) throw badRequest(`${rounded} lb isn't a possible ${LOAD_TESTS[test]} max${hi != null ? ` (up to ${hi} lb)` : ''}. Check the number.`);
  }
  const prev = exerciseMaxFor(ctx, clientId, ex.id, { parentView: by !== 'coach' });
  const estimate = bestEstimateFor(ctx, clientId, ex.id);
  const who = by === 'athlete' ? 'your' : 'their';
  let ask = null;
  if (prev && rounded > prev.value * (1 + JUMP_CONFIRM)) ask = `${rounded} lb is ${Math.round(((rounded - prev.value) / prev.value) * 100)}% more than ${who} ${ex.name} max on file (${prev.value} lb). Weights from a percent of this max go up with it.`;
  else if (!prev && estimate && rounded > estimate * (1 + ESTIMATE_CONFIRM)) ask = `${rounded} lb is well above what ${who} logged sets on ${ex.name} add up to (about ${estimate} lb).`;
  if (ask && body.confirm !== true) {
    const e = new HttpError(409, 'confirm_needed', `${ask} Is ${rounded} lb right? Send confirm: true to save it.`);
    e.details = { value: rounded, previous: prev?.value ?? null, estimate, exercise: ex.name };
    throw e;
  }
  const note = body.note != null && String(body.note).trim() ? String(body.note).trim().slice(0, 200) : null;
  const { id, date: today } = insertMax(ctx, clientId, ex, rounded, { source: by, name, note, previous: prev?.value ?? null, confirmed: !!ask, test,
    workoutExerciseId: body.workout_exercise_id ? String(body.workout_exercise_id).slice(0, 64) : null });
  return { saved: { id, exercise_id: ex.id, name: ex.name, value: rounded, date: today, previous: prev?.value ?? null, drives_weights: drivesWeights(ctx, clientId, ex.id, test), confirmed_jump: !!ask },
    current: exerciseMaxFor(ctx, clientId, ex.id, { parentView: by !== 'coach' }) };
}
// One saved max (a row in exercise_maxes and, for a program-load lift, a typed result so the weights follow it).
function insertMax(ctx, clientId, ex, value, { source, name = null, note = null, previous = null, confirmed = false, test = testOfExercise(ctx, ex.id), workoutExerciseId = null, fromWeight = null, fromReps = null, logId = null }) {
  const date = localDate(ctx.now(), getSetting(ctx, 'timezone'));
  const id = newId('emx');
  ctx.db.tx(() => {
    const perfId = test ? saveMax(ctx, clientId, { test, value, note: note ?? (source === 'estimated' ? `From ${fromWeight} lb × ${fromReps}` : 'This is my max') }, { by: source, name }).saved.id : null;
    ctx.db.run(`INSERT INTO exercise_maxes (id, client_id, exercise_id, exercise_name, value, recorded_on, source, by_name, note, previous_value, confirmed_jump, workout_exercise_id, perf_result_id, from_weight, from_reps, workout_log_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, clientId, ex.id, ex.name, value, date, source, name ? String(name).slice(0, 80) : null, note, previous, confirmed ? 1 : 0,
      workoutExerciseId, perfId, fromWeight, fromReps, logId, ctx.now());
  });
  return { id, date };
}
// After a workout is logged (owner's ask: "judge their maxes based off what they put in ... adjust their maxes for them
// even if it is for reps"; "if they do better than that number adjust their max, don't worry about reps in reserve"):
// each exercise's best set of the log, by the rep table, against the max on file. Higher raises it (source estimated,
// never lowers it); with no max on file it becomes the first one. A raise past JUMP_CONFIRM is held for the athlete to
// confirm on the done screen instead (a typo in a set would otherwise set every percent-of-max weight too heavy).
export function raiseFromLog(ctx, clientId, logId) {
  const table = repTable(ctx);
  const sets = ctx.db.all(`SELECT s.exercise_id, s.weight, s.reps FROM workout_sets s WHERE s.workout_log_id = ? AND s.exercise_id IS NOT NULL AND s.weight > 0 AND s.reps BETWEEN 1 AND ${MAX_REPS}`, logId);
  const best = new Map();
  for (const x of sets) {
    const e = repEstimate(table, x.weight, x.reps);
    if (e != null && (best.get(x.exercise_id)?.e ?? 0) < e) best.set(x.exercise_id, { e, weight: x.weight, reps: x.reps });
  }
  const raised = [], held = [];
  for (const [exerciseId, b] of best) {
    const ex = ctx.db.get('SELECT id, name FROM exercises WHERE id = ?', exerciseId);
    if (!ex) continue;
    const value = Math.round(b.e);
    if (value > MAX_LB) continue;
    const test = testOfExercise(ctx, ex.id);
    if (test) { const [lo, hi] = limitOf(ctx, test); if ((lo != null && value < lo) || (hi != null && value > hi)) continue; }   // an impossible set (a typo) never becomes a max
    const cur = exerciseMaxFor(ctx, clientId, ex.id, { parentView: true });
    if (cur && value <= cur.value) continue;
    const item = { exercise_id: ex.id, name: ex.name, value, previous: cur?.value ?? null, weight: b.weight, reps: b.reps, drives_weights: drivesWeights(ctx, clientId, ex.id, test) };
    if (cur && value > cur.value * (1 + JUMP_CONFIRM)) { held.push(item); continue; }
    insertMax(ctx, clientId, ex, value, { source: 'estimated', previous: cur?.value ?? null, test, fromWeight: b.weight, fromReps: b.reps, logId });
    raised.push(item);
  }
  const byName = (x, y) => x.name.localeCompare(y.name);
  return { raised: raised.sort(byName), held: held.sort(byName) };
}
// Take back a max. ownOnly: the athlete and the family remove only what the athlete app saved; a coach removes any.
// The row stays in the database (removed_at, removed_by) so who changed what is never lost.
export function removeExerciseMax(ctx, clientId, id, { ownOnly = true, name = null } = {}) {
  const r = ctx.db.get('SELECT * FROM exercise_maxes WHERE id = ? AND client_id = ? AND removed_at IS NULL', String(id), clientId);
  if (!r) throw notFound('That max');
  if (ownOnly && r.source === 'coach') throw badRequest('Your coach entered that max. Ask them to change it.');
  ctx.db.tx(() => {
    ctx.db.run('UPDATE exercise_maxes SET removed_at = ?, removed_by = ? WHERE id = ?', ctx.now(), name ? String(name).slice(0, 80) : r.source, r.id);
    if (r.perf_result_id && ctx.db.get('SELECT id FROM perf_results WHERE id = ? AND voided = 0 AND session_id IS NULL', r.perf_result_id)) voidResult(ctx, r.perf_result_id);
  });
  return { removed: true, current: exerciseMaxFor(ctx, clientId, r.exercise_id, { parentView: ownOnly }) };
}
// For the family export: every exercise max ever saved, removed ones marked.
export function exerciseMaxesExport(ctx, clientId) {
  return ctx.db.all('SELECT exercise_name, value, recorded_on, source, by_name, note, previous_value, from_weight, from_reps, removed_at FROM exercise_maxes WHERE client_id = ? ORDER BY created_at', clientId)
    .map((r) => ({ exercise: r.exercise_name, max_lb: r.value, date: r.recorded_on, entered_by: r.source === 'estimated' ? `raised from a logged set (${r.from_weight} lb × ${r.from_reps})` : r.by_name ? `${r.source}: ${r.by_name}` : r.source, note: r.note, replaced_lb: r.previous_value, removed: !!r.removed_at }));
}
