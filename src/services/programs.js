import { newId, v, notFound, badRequest, conflict, HttpError, startOfLocalDay } from '../util.js';
import { clientLock, athleteLockMessage } from './lockout.js';
import { emit } from './events.js';
import { parentFilter } from './performance.js';
import { readinessToday } from './engage.js';
import { suggestAfterLog, appliedFor } from './progression.js';
import { blocksFor, attachFields as routineFields } from './routines.js';
import { getSetting } from './families.js';
import { MAX_SETS, GROUP_KINDS, SET_FIELDS, REST_MAX, TIME_MAX, splitRx, rxText, parseRx, tagGroups, splitDistance, normalizeTempo, parseTime } from './rx.js';
import { trimPhases, copyPhases } from './planner.js';
import { datedWorkouts, pickNext, parseDate, daysFor, today as localToday, weekOf, weekStats } from './training-calendar.js';
import { estimatedMax, raiseFromLog, exerciseMaxFor, bestEstimateFor, ESTIMATE_DAYS } from './maxes.js';
import { repTable, estimate as repEstimate } from './reptable.js';
import { equipmentSwaps, getProfile as trainingProfile } from './startup.js';
import { cuesFor } from './cues.js';
import { activeMinimum, forAthlete as adjustmentsFor, checkAthlete as adaptAfterLog } from './adapt.js';
import { thisWeek as weekStrip, forAthlete as weeklyNoteFor } from './weekly.js';
import { homeSummary as gameSummary, cutFor as gameCutFor, cutSets as gameCutSets } from './gameweek.js';
import { unseenCount as unseenNotices } from './push.js';
export { parseRx, rxText, splitRx, GROUP_KINDS, SET_FIELDS } from './rx.js';

// ---- Exercise library ----
// Categories for finding exercises in the library. An exercise can have none.
// The reasons a coach lists a swap under (services/substitutions.js); the app shows the label.
export const ALT_TAGS = { no_barbell: 'No barbell', no_equipment: 'No equipment', at_home: 'At home', knee: 'Knee', shoulder: 'Shoulder', back: 'Back', easier: 'Easier', harder: 'Harder', other: 'Other' };
export const CATEGORIES = ['Speed', 'Power', 'Lower body', 'Upper body', 'Core', 'Arm care', 'Mobility', 'Conditioning'];
// Tags (version 64, Relay plan step 9): one movement pattern, and any number of muscles and pieces of equipment, for
// finding exercises in the library and the builder. Stored as text (comma lists), answered as arrays.
export const MOVEMENTS = ['squat', 'hinge', 'lunge', 'push', 'pull', 'carry', 'rotation', 'jump', 'sprint', 'throw', 'core', 'mobility', 'conditioning', 'other'];
export const MUSCLES = ['quads', 'hamstrings', 'glutes', 'calves', 'back', 'chest', 'shoulders', 'arms', 'core', 'hips', 'full body'];
export const EQUIPMENT = ['barbell', 'dumbbell', 'kettlebell', 'bodyweight', 'band', 'medicine ball', 'box', 'sled', 'machine', 'cable', 'trap bar', 'bench', 'other'];
export const TAGS = { movements: MOVEMENTS, muscles: MUSCLES, equipment: EQUIPMENT };
const oneTag = (val, list, field) => {
  if (val === undefined || val === null || val === '') return null;
  const s = String(val).trim().toLowerCase();
  if (!list.includes(s)) throw badRequest(`${field} must be one of: ${list.join(', ')}. Or leave it empty.`);
  return s;
};
const manyTags = (val, list, field) => {
  if (val === undefined || val === null || val === '') return null;
  const items = [...new Set((Array.isArray(val) ? val : String(val).split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  if (!items.length) return null;
  const bad = items.find((x) => !list.includes(x));
  if (bad) throw badRequest(`${field}: "${bad}" isn't one of ${list.join(', ')}.`);
  return list.filter((x) => items.includes(x)).join(',');
};
export const tagFields = (body, cur = {}) => ({
  movement: body.movement !== undefined ? oneTag(body.movement, MOVEMENTS, 'movement') : cur.movement ?? null,
  muscles: body.muscles !== undefined ? manyTags(body.muscles, MUSCLES, 'muscles') : cur.muscles ?? null,
  equipment: body.equipment !== undefined ? manyTags(body.equipment, EQUIPMENT, 'equipment') : cur.equipment ?? null
});
const splitTags = (s) => (s ? String(s).split(',').filter(Boolean) : []);
export const shapeExercise = (e) => (e ? { ...e, muscles: splitTags(e.muscles), equipment: splitTags(e.equipment) } : e);
const category = (val) => {
  if (val === undefined || val === null || val === '') return null;
  if (!CATEGORIES.includes(val)) throw badRequest(`Choose a category: ${CATEGORIES.join(', ')}. Or leave it empty.`);
  return val;
};
const uniqueName = (ctx, name, exceptId = '') => {
  if (ctx.db.get('SELECT id FROM exercises WHERE name = ? COLLATE NOCASE AND id != ?', name, exceptId)) throw conflict(`${name} is already in the library.`);
  return name;
};

// Every exercise with how many workouts use it and the programs it's in. Filters: q (name or cues), category,
// filter=no_video (missing a demo video) or unused (in no workout).
export function listExercises(ctx, { q, category: cat, filter, movement, muscle, equipment } = {}) {
  const inPrograms = new Map();
  for (const r of ctx.db.all(`SELECT DISTINCT we.exercise_id, p.id, p.name FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id
    JOIN programs p ON p.id = w.program_id ORDER BY p.name COLLATE NOCASE`)) {
    if (!inPrograms.has(r.exercise_id)) inPrograms.set(r.exercise_id, []);
    inPrograms.get(r.exercise_id).push({ id: r.id, name: r.name });
  }
  const needle = String(q ?? '').trim().toLowerCase();
  const uses = new Map(ctx.db.all('SELECT exercise_id, COUNT(*) AS n FROM workout_exercises GROUP BY exercise_id').map((r) => [r.exercise_id, r.n]));
  const mv = movement ? String(movement).toLowerCase() : null, mu = muscle ? String(muscle).toLowerCase() : null, eq = equipment ? String(equipment).toLowerCase() : null;
  const cueOf = cuesFor(ctx, ctx.db.all('SELECT exercise_id FROM exercise_cues').map((r) => r.exercise_id));
  return ctx.db.all('SELECT e.* FROM exercises e ORDER BY e.name COLLATE NOCASE').map((e) => ({ ...shapeExercise(e), uses: uses.get(e.id) ?? 0, cue: cueOf.get(e.id) ?? null }))
    .map((e) => ({ ...e, programs: inPrograms.get(e.id) ?? [] }))
    .filter((e) => (!needle || e.name.toLowerCase().includes(needle) || (e.instructions ?? '').toLowerCase().includes(needle))
      && (!cat || e.category === cat) && (filter !== 'no_video' || !e.video_url) && (filter !== 'unused' || !e.uses)
      && (!mv || e.movement === mv) && (!mu || e.muscles.includes(mu)) && (!eq || e.equipment.includes(eq)));
}
export function getExercise(ctx, id) {
  const e = ctx.db.get('SELECT * FROM exercises WHERE id = ?', id);
  if (!e) throw notFound('Exercise');
  return shapeExercise(e);
}
export function createExercise(ctx, body) {
  const e = {
    id: newId('ex'),
    name: uniqueName(ctx, v.str(body.name, 'name', { max: 120 }).normalize('NFC')),
    video_url: v.url(body.video_url, 'video_url', { optional: true }),
    poster_url: v.url(body.poster_url, 'poster_url', { optional: true }),
    instructions: v.str(body.instructions, 'instructions', { max: 4000, optional: true }),
    category: category(body.category),
    ...tagFields(body)
  };
  ctx.db.run('INSERT INTO exercises (id, name, video_url, poster_url, instructions, category, movement, muscles, equipment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', e.id, e.name, e.video_url, e.poster_url, e.instructions, e.category, e.movement, e.muscles, e.equipment, ctx.now());
  return getExercise(ctx, e.id);
}
export function updateExercise(ctx, id, body) {
  const e = getExercise(ctx, id);
  // A new video link drops the old still unless a new one comes with it (the still showed the old video).
  const newVideo = body.video_url !== undefined ? v.url(body.video_url, 'video_url', { optional: true }) : e.video_url;
  const poster = body.poster_url !== undefined ? v.url(body.poster_url, 'poster_url', { optional: true }) : newVideo === e.video_url ? e.poster_url : null;
  const raw = ctx.db.get('SELECT movement, muscles, equipment FROM exercises WHERE id = ?', id);
  const tags = tagFields(body, raw);
  ctx.db.run('UPDATE exercises SET name = ?, video_url = ?, poster_url = ?, instructions = ?, category = ?, movement = ?, muscles = ?, equipment = ? WHERE id = ?',
    body.name !== undefined ? uniqueName(ctx, v.str(body.name, 'name', { max: 120 }).normalize('NFC'), id) : e.name,
    newVideo, poster,
    body.instructions !== undefined ? v.str(body.instructions, 'instructions', { max: 4000, optional: true }) : e.instructions,
    body.category !== undefined ? category(body.category) : e.category,
    tags.movement, tags.muscles, tags.equipment,
    id);
  return getExercise(ctx, id);
}
// Only an exercise no workout uses. Sets athletes logged keep its name.
export function deleteExercise(ctx, id) {
  const e = getExercise(ctx, id);
  const used = ctx.db.all(`SELECT DISTINCT p.name FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id JOIN programs p ON p.id = w.program_id WHERE we.exercise_id = ? ORDER BY p.name`, id).map((r) => r.name);
  if (used.length) throw conflict(`${e.name} is in ${used.join(', ')}. Remove it from ${used.length === 1 ? 'that program' : 'those programs'} first.`);
  const inComplex = ctx.db.all('SELECT DISTINCT c.name FROM complex_exercises cx JOIN complexes c ON c.id = cx.complex_id WHERE cx.exercise_id = ? ORDER BY c.name', id).map((r) => r.name);
  if (inComplex.length) throw conflict(`${e.name} is in the ${inComplex.length === 1 ? 'complex' : 'complexes'} ${inComplex.join(', ')}. Take it out there first (Settings → Exercise library → Complexes).`);
  const swapped = ctx.db.get('SELECT COUNT(DISTINCT client_id) AS n FROM exercise_swaps WHERE exercise_id = ?', id).n;
  if (swapped) throw conflict(`${e.name} is swapped in for ${swapped === 1 ? 'an athlete' : `${swapped} athletes`} right now. Undo those swaps first.`);
  ctx.db.run('DELETE FROM exercises WHERE id = ?', id);
  return { id, deleted: true };
}

// ---- Programs ----
const WEEK_AGO = (ctx) => new Date(Date.parse(ctx.now()) - 7 * 86400000).toISOString();
export const SETTINGS = { facility: 'In the facility', remote: 'Out of the facility', both: 'Both' };
// The Programs list (version 74, owner's ask): one line per program, filtered by sport, setting (in or out of the
// facility), who wrote it (author) and level. Filters match exactly, ignoring case; 'unset' matches programs with none.
export function listPrograms(ctx, { kind = 'program', sport, setting, author, level, sent = false } = {}) {
  const where = ['p.kind = ?', sent ? 'p.sent_from IS NOT NULL' : 'p.sent_from IS NULL'], args = [WEEK_AGO(ctx), v.oneOf(kind, 'kind', ['program', 'template'])];
  const filter = (col, val) => { if (val === undefined || val === null || val === '') return; if (val === 'unset') where.push(`${col} IS NULL`); else { where.push(`lower(${col}) = lower(?)`); args.push(String(val)); } };
  if (setting && setting !== 'unset') v.oneOf(setting, 'setting', Object.keys(SETTINGS));
  filter('p.sport', sport); filter('p.setting', setting); filter('p.author_id', author); filter('p.level', level);
  return ctx.db.all(
    `SELECT p.*,
      (SELECT COUNT(*) FROM workouts w WHERE w.program_id = p.id) AS workout_count,
      (SELECT COUNT(*) FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.program_id = p.id AND a.active = 1 AND c.archived_at IS NULL) AS client_count,
      (SELECT MAX(n) FROM (SELECT COUNT(*) AS n FROM workouts w WHERE w.program_id = p.id GROUP BY w.week)) AS days_per_week,
      (SELECT COUNT(*) FROM workout_logs l JOIN workouts w ON w.id = l.workout_id JOIN clients c ON c.id = l.client_id
        WHERE w.program_id = p.id AND c.archived_at IS NULL AND l.completed_at >= ?) AS logged_7d
     FROM programs p WHERE ${where.join(' AND ')} ORDER BY p.name COLLATE NOCASE`, ...args);
}
export function getProgram(ctx, id) {
  const p = ctx.db.get('SELECT * FROM programs WHERE id = ?', id);
  if (!p) throw notFound('Program');
  const items = ctx.db.all(
    `SELECT we.id, we.workout_id, we.position, we.prescription, we.load_test, we.load_pct, ${SLOT_COLS.map((c) => `we.${c}`).join(', ')},
       we.block_id, b.name AS block_name, b.kind AS block_kind,
       e.id AS exercise_id, e.name, e.video_url, e.poster_url, e.instructions, e.category
     FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id LEFT JOIN workout_blocks b ON b.id = we.block_id
     JOIN workouts w ON w.id = we.workout_id WHERE w.program_id = ? ORDER BY we.position`, id);
  const rows = ctx.db.all('SELECT * FROM workouts WHERE program_id = ? ORDER BY week, day', id);
  const blocks = blocksFor(ctx, rows);   // every warm-up and cool-down the program uses, read once
  const named = ctx.db.all('SELECT b.* FROM workout_blocks b JOIN workouts w ON w.id = b.workout_id WHERE w.program_id = ? ORDER BY b.position', id);   // the named blocks (version 74), empty ones too
  p.workouts = rows.map((w) => ({
    ...w, warmup: blocks.get(w.warmup_id) ?? null, cooldown: blocks.get(w.cooldown_id) ?? null,
    blocks: named.filter((b) => b.workout_id === w.id).map(({ workout_id, ...b }) => blockShape(b, items.filter((i) => i.block_id === b.id))),
    exercises: tagGroups(items.filter((i) => i.workout_id === w.id).map(({ workout_id, ...rest }) => rest))
  }));
  p.clients = ctx.db.all(
    `SELECT c.id, c.name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.program_id = ? AND a.active = 1 AND c.archived_at IS NULL ORDER BY c.name`, id);
  return p;
}
// The builder's view: the program, how many times each workout was logged, each client's progress, and the last week
// that has workouts (the program can't be made shorter than that).
export function programDetail(ctx, id) {
  const p = getProgram(ctx, id);
  const logs = new Map(ctx.db.all('SELECT l.workout_id, COUNT(*) AS n FROM workout_logs l JOIN workouts w ON w.id = l.workout_id WHERE w.program_id = ? GROUP BY l.workout_id', id).map((r) => [r.workout_id, r.n]));
  for (const w of p.workouts) w.logs = logs.get(w.id) ?? 0;
  p.last_week = p.workouts.reduce((m, w) => Math.max(m, w.week), 0);
  p.clients = clientProgress(ctx, { programId: id });
  p.logged_7d = ctx.db.get(`SELECT COUNT(*) AS n FROM workout_logs l JOIN workouts w ON w.id = l.workout_id JOIN clients c ON c.id = l.client_id
    WHERE w.program_id = ? AND c.archived_at IS NULL AND l.completed_at >= ?`, id, WEEK_AGO(ctx)).n;
  return p;
}
const lastWeekOf = (ctx, programId) => ctx.db.get('SELECT COALESCE(MAX(week), 0) AS w FROM workouts WHERE program_id = ?', programId).w;
const setWeeks = (ctx, programId, weeks) => { ctx.db.run('UPDATE programs SET weeks = ? WHERE id = ?', weeks, programId); trimPhases(ctx, programId, weeks); };

// adjust (the planner's progression) changes each exercise's fields on the way.
function copyWorkoutInto(ctx, src, programId, week, day, title, adjust = null) {
  const id = newId('wo');
  ctx.db.run('INSERT INTO workouts (id, program_id, week, day, title, warmup_id, cooldown_id, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, programId, week, day, title ?? src.title, src.warmup_id ?? null, src.cooldown_id ?? null, src.instructions ?? null);
  const blockIds = new Map();   // the named blocks come along (version 74)
  for (const b of ctx.db.all('SELECT * FROM workout_blocks WHERE workout_id = ? ORDER BY position', src.id)) {
    const bid = newId('wb');
    ctx.db.run('INSERT INTO workout_blocks (id, workout_id, name, kind, position, complex_id) VALUES (?, ?, ?, ?, ?, ?)', bid, id, b.name, b.kind, b.position, b.complex_id);
    blockIds.set(b.id, bid);
  }
  for (const x of ctx.db.all('SELECT * FROM workout_exercises WHERE workout_id = ? ORDER BY position', src.id)) insertSlot(ctx, id, x.exercise_id, x.position, { ...(adjust ? adjust(x) : x), block_id: blockIds.get(x.block_id) ?? null });
  return id;
}
// The set-detail columns of workout_exercises, and one row written with them (the builder, a copy, a program read from a PDF).
const SLOT_COLS = SET_FIELDS;
const slotVal = (c, f) => (c === 'form_check' ? (f.form_check ? 1 : 0) : f[c] ?? null);   // the ask is 0 or 1, never empty
export function insertSlot(ctx, workoutId, exerciseId, position, f, id = newId('wex')) {
  ctx.db.run(`INSERT INTO workout_exercises (id, workout_id, exercise_id, position, prescription, load_test, load_pct, block_id, ${SLOT_COLS.join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${SLOT_COLS.map(() => '?').join(', ')})`,
    id, workoutId, exerciseId, position, f.prescription, f.load_test ?? null, f.load_pct ?? null, f.block_id ?? null, ...SLOT_COLS.map((c) => slotVal(c, f)));
  return id;
}
// A new program, empty or as a copy of another (copy_from: its workouts in the weeks kept).
const listFields = (body, cur = null) => ({
  sport: body.sport !== undefined ? v.str(body.sport, 'sport', { max: 40, optional: true }) || null : cur?.sport ?? null,
  setting: body.setting !== undefined ? (body.setting === null || body.setting === '' ? null : v.oneOf(body.setting, 'setting', Object.keys(SETTINGS))) : cur?.setting ?? null
});
export function createProgram(ctx, body, user = null) {
  const src = body.copy_from ? getProgram(ctx, v.str(body.copy_from, 'copy_from')) : null;
  const id = newId('prog');
  const weeks = v.int(body.weeks ?? src?.weeks ?? 4, 'weeks', { min: 1, max: 52 });
  const kind = body.kind === undefined ? 'program' : v.oneOf(body.kind, 'kind', ['program', 'template']);
  const lf = listFields(body, src);
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO programs (id, name, description, level, weeks, created_at, kind, sport, setting, author_id, author_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, v.str(body.name, 'name', { max: 120 }),
      body.description !== undefined ? v.str(body.description, 'description', { max: 2000, optional: true }) : src?.description ?? null,
      body.level !== undefined ? v.str(body.level, 'level', { max: 40, optional: true }) : src?.level ?? null,
      weeks, ctx.now(), kind, lf.sport, lf.setting, user?.id ?? null, user?.name ?? null);
    if (src) { for (const w of src.workouts.filter((x) => x.week <= weeks)) copyWorkoutInto(ctx, w, id, w.week, w.day); copyPhases(ctx, src.id, id, weeks); }
  });
  return getProgram(ctx, id);
}
// Duplicate: every week and workout, under a new name. Not for sale until the owner says so.
export function duplicateProgram(ctx, id, body = {}) {
  const src = getProgram(ctx, id);
  const name = body.name ? v.str(body.name, 'name', { max: 120 }) : `${src.name} (copy)`.slice(0, 120);
  return createProgram(ctx, { name, copy_from: id, weeks: Math.max(src.weeks, lastWeekOf(ctx, id)), kind: body.kind });
}

// ---- Templates (version 63; Relay plan step 6) ----
// A program template is a program with kind 'template': the builder edits it like any program, nobody is ever assigned
// to it and it isn't sold. New program's copy_from takes a template like any program. Workout templates are the
// workouts of one hidden holder program (kind 'workouts'), so every copy path (fields, groups, blocks) already works.
export const TEMPLATE_HOLDER = 'Workout templates';
function templateHolder(ctx) {
  let h = ctx.db.get(`SELECT id FROM programs WHERE kind = 'workouts'`);
  if (!h) { h = { id: newId('prog') }; ctx.db.run(`INSERT INTO programs (id, name, weeks, created_at, kind) VALUES (?, ?, 52, ?, 'workouts')`, h.id, TEMPLATE_HOLDER, ctx.now()); }
  return h.id;
}
// Save a program as a template (a copy with every week, workout and phase, under the template's name).
export function saveProgramTemplate(ctx, programId, body = {}) {
  const src = getProgram(ctx, programId);
  if (src.kind === 'workouts') throw conflict('That isn\'t a program.');
  return duplicateProgram(ctx, programId, { name: body.name ? v.str(body.name, 'name', { max: 120 }) : src.kind === 'template' ? `${src.name} (copy)` : src.name, kind: 'template' });
}
const shapeWorkoutTemplate = (w) => ({ id: w.id, program_id: w.program_id, name: w.title, exercises: w.exercises.length, exercise_names: w.exercises.map((x) => x.name), warmup: w.warmup?.name ?? null, cooldown: w.cooldown?.name ?? null, created_at: w.created_at ?? null });
export function listWorkoutTemplates(ctx) {
  const h = ctx.db.get(`SELECT id FROM programs WHERE kind = 'workouts'`);
  if (!h) return [];
  return getProgram(ctx, h.id).workouts.sort((a, b) => a.week - b.week || a.day - b.day).map(shapeWorkoutTemplate);
}
// Save a workout as a template: a copy of its exercises and blocks under a name, in the holder.
export function saveWorkoutTemplate(ctx, workoutId, body = {}) {
  const w = workoutRow(ctx, workoutId);
  const name = body.name ? v.str(body.name, 'name', { max: 120 }) : w.title;
  const holderId = templateHolder(ctx);
  const n = ctx.db.get('SELECT COUNT(*) AS n FROM workouts WHERE program_id = ?', holderId).n;
  if (n >= 364) throw conflict('You have 364 workout templates already. Delete some first.');
  const id = ctx.db.tx(() => copyWorkoutInto(ctx, w, holderId, Math.floor(n / 7) + 1, (n % 7) + 1, name));
  return shapeWorkoutTemplate(getProgram(ctx, holderId).workouts.find((x) => x.id === id));
}
export function deleteWorkoutTemplate(ctx, id) {
  const w = ctx.db.get(`SELECT w.id FROM workouts w JOIN programs p ON p.id = w.program_id WHERE w.id = ? AND p.kind = 'workouts'`, id);
  if (!w) throw notFound('Workout template');
  ctx.db.run('DELETE FROM workouts WHERE id = ?', w.id);
  return { id: w.id, deleted: true };
}
// Start a day from a workout template: the template's exercises and blocks copied into week/day of the program.
function workoutFromTemplate(ctx, programId, body) {
  const t = ctx.db.get(`SELECT w.* FROM workouts w JOIN programs p ON p.id = w.program_id WHERE w.id = ? AND p.kind = 'workouts'`, v.str(body.template_id, 'template_id'));
  if (!t) throw notFound('Workout template');
  const p = getProgram(ctx, programId);
  const week = v.int(body.week, 'week', { min: 1, max: p.weeks });
  const day = freeDay(ctx, programId, week, body.day);
  const id = ctx.db.tx(() => copyWorkoutInto(ctx, t, programId, week, day, v.str(body.title, 'title', { max: 120, optional: true }) ?? t.title));
  return getProgram(ctx, programId).workouts.find((w) => w.id === id);
}
// Templates and the holder are never assigned or sold.
export function assertAssignable(ctx, programId) {
  const p = ctx.db.get('SELECT kind, name FROM programs WHERE id = ?', programId);
  if (!p) throw notFound('Program');
  if (p.kind !== 'program') throw conflict(`${p.name} is a template. Start a program from it first, then assign that.`);
}
export function updateProgram(ctx, id, body) {
  const p = getProgram(ctx, id);
  const weeks = body.weeks !== undefined ? v.int(body.weeks, 'weeks', { min: 1, max: 52 }) : p.weeks;
  const last = lastWeekOf(ctx, id);
  if (weeks < last) throw conflict(`Week ${last} still has workouts. Delete week ${last} first, or keep ${last} weeks.`);
  const name = body.name !== undefined ? v.str(body.name, 'name', { max: 120 }) : p.name;
  const description = body.description !== undefined ? v.str(body.description, 'description', { max: 2000, optional: true }) : p.description;
  const level = body.level !== undefined ? v.str(body.level, 'level', { max: 40, optional: true }) : p.level;
  const lf = listFields(body, p);
  ctx.db.tx(() => {
    ctx.db.run('UPDATE programs SET name = ?, description = ?, level = ?, weeks = ?, sport = ?, setting = ? WHERE id = ?', name, description, level, weeks, lf.sport, lf.setting, id);
    if (weeks < p.weeks) trimPhases(ctx, id, weeks);       // a shorter program cuts its phases back too
  });
  return getProgram(ctx, id);
}
// Owner decision: deleting a program or workout keeps every athlete's logged workouts (and their sets) in their history.
// Before the workout goes, each of its logs is given what it was (program, workout, week and day, and the exercises with
// whether each was done), so the log reads the same without it; the log's workout and assignment become empty, so it
// drops out of the program's numbers but stays in the athlete's history, the app, the client page and exports.
function keepLogsOf(ctx, workoutIds) {
  for (const wid of workoutIds) {
    const w = ctx.db.get('SELECT w.*, p.name AS program_name FROM workouts w JOIN programs p ON p.id = w.program_id WHERE w.id = ?', wid);
    if (!w) continue;
    const items = tagGroups(ctx.db.all(`SELECT we.id, we.exercise_id, e.name, we.prescription, ${SLOT_COLS.map((c) => `we.${c}`).join(', ')}, b.name AS block_name FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id LEFT JOIN workout_blocks b ON b.id = we.block_id WHERE we.workout_id = ? ORDER BY we.position`, wid));
    for (const l of ctx.db.all('SELECT id, client_id FROM workout_logs WHERE workout_id = ?', wid)) {
      const done = new Set(ctx.db.all('SELECT workout_exercise_id FROM exercise_logs WHERE workout_log_id = ?', l.id).map((r) => r.workout_exercise_id));
      const swaps = swapsFor(ctx, l.client_id, wid);   // the snapshot keeps the exercise this athlete actually did
      ctx.db.run('UPDATE workout_logs SET program_id = ?, program_name = ?, workout_title = ?, workout_week = ?, workout_day = ?, exercises_snapshot = ? WHERE id = ?',
        w.program_id, w.program_name, w.title, w.week, w.day, JSON.stringify(items.map((i) => { const { swapped, ...x } = slotFor(i, swaps.get(i.id)); return { ...x, ...(swapped ? { swapped_from: swapped.from } : {}), done: done.has(i.id) }; })), l.id);
    }
  }
}
const deleteWorkouts = (ctx, ids) => { keepLogsOf(ctx, ids); for (const id of ids) ctx.db.run('DELETE FROM workouts WHERE id = ?', id); };

// Refused while current clients are on it. Archived clients still on it (not shown on the program) are taken off.
// Athletes' logged workouts stay in their history (keepLogsOf).
export function deleteProgram(ctx, id) {
  if (getProgram(ctx, id).kind === 'workouts') throw conflict('That holds your workout templates. Delete the templates one at a time.');
  const on = ctx.db.get('SELECT COUNT(*) AS n FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.program_id = ? AND a.active = 1 AND c.archived_at IS NULL', id).n;
  if (on) throw conflict(`${on} ${on === 1 ? 'client is' : 'clients are'} on this program. Move them to another program or remove them first.`);
  const kept = ctx.db.get('SELECT COUNT(*) AS n FROM workout_logs l JOIN workouts w ON w.id = l.workout_id WHERE w.program_id = ?', id).n;
  ctx.db.tx(() => {
    keepLogsOf(ctx, ctx.db.all('SELECT id FROM workouts WHERE program_id = ?', id).map((w) => w.id));
    ctx.db.run('DELETE FROM programs WHERE id = ?', id);
  });
  return { id, deleted: true, logs_kept: kept };
}

const workoutRow = (ctx, id) => {
  const w = ctx.db.get('SELECT w.*, p.weeks AS program_weeks, p.name AS program_name FROM workouts w JOIN programs p ON p.id = w.program_id WHERE w.id = ?', id);
  if (!w) throw notFound('Workout');
  return w;
};
// The day asked for, or the next free day of the week. A week has at most 7 days.
function freeDay(ctx, programId, week, day) {
  if (day === undefined || day === null || day === '') {
    const next = ctx.db.get('SELECT COALESCE(MAX(day), 0) + 1 AS n FROM workouts WHERE program_id = ? AND week = ?', programId, week).n;
    if (next > 7) throw conflict(`Week ${week} already has 7 days.`);
    return next;
  }
  const d = v.int(day, 'day', { min: 1, max: 7 });
  if (ctx.db.get('SELECT id FROM workouts WHERE program_id = ? AND week = ? AND day = ?', programId, week, d)) throw conflict(`Week ${week}, day ${d} already has a workout. Pick another day.`);
  return d;
}
// The day's instructions (version 75, from the TeamBuildr screenshots): a text the coach writes for the day, shown
// first in the app and at the top of the day in the builder.
const instructionsOf = (body) => (body.instructions === undefined || body.instructions === null || body.instructions === '' ? null : v.str(body.instructions, 'instructions', { max: 2000 }));
export function addWorkout(ctx, programId, body) {
  if (body.template_id) return workoutFromTemplate(ctx, programId, body);
  const p = getProgram(ctx, programId);
  const week = v.int(body.week, 'week', { min: 1, max: p.weeks });
  const day = freeDay(ctx, programId, week, body.day);
  const id = newId('wo');
  const blocks = routineFields(ctx, {}, body);
  ctx.db.run('INSERT INTO workouts (id, program_id, week, day, title, warmup_id, cooldown_id, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, programId, week, day, v.str(body.title, 'title', { max: 120, optional: true }) ?? `Day ${day}`, blocks.warmup_id ?? null, blocks.cooldown_id ?? null, instructionsOf(body));
  return getProgram(ctx, programId).workouts.find((w) => w.id === id);
}
// Rename a workout, or attach or clear its warm-up and cool-down blocks (warmup_id / cooldown_id, null clears).
export function updateWorkout(ctx, workoutId, body = {}) {
  const w = workoutRow(ctx, workoutId);
  const title = body.title !== undefined ? v.str(body.title, 'title', { max: 120 }) : w.title;
  const blocks = routineFields(ctx, w, body);
  const instructions = body.instructions !== undefined ? instructionsOf(body) : w.instructions ?? null;
  ctx.db.run('UPDATE workouts SET title = ?, warmup_id = ?, cooldown_id = ?, instructions = ? WHERE id = ?', title, blocks.warmup_id, blocks.cooldown_id, instructions, workoutId);
  return getProgram(ctx, w.program_id).workouts.find((x) => x.id === workoutId);
}
// Like clearing a week, removing a workout athletes logged needs confirm: true (their logs stay in their history).
export function deleteWorkout(ctx, workoutId, body = {}) {
  const w = workoutRow(ctx, workoutId);
  guardLogged(ctx, [workoutId], body?.confirm, w.title);
  ctx.db.tx(() => deleteWorkouts(ctx, [workoutId]));
  return { id: workoutId, deleted: true };
}
// Copy a workout to another week and day (default: the next free day of that week).
export function copyWorkout(ctx, workoutId, body = {}) {
  const w = workoutRow(ctx, workoutId);
  const week = v.int(body.week ?? w.week, 'week', { min: 1, max: w.program_weeks });
  const day = freeDay(ctx, w.program_id, week, body.day);
  const id = ctx.db.tx(() => copyWorkoutInto(ctx, w, w.program_id, week, day, v.str(body.title, 'title', { max: 120, optional: true }) ?? w.title));
  return getProgram(ctx, w.program_id).workouts.find((x) => x.id === id);
}
// Removing workouts athletes already logged needs confirm: true. Their logs stay in the athletes' history (keepLogsOf)
// but leave the program's numbers.
export function guardLogged(ctx, ids, confirm, what) {
  if (!ids.length) return;
  const n = ctx.db.get(`SELECT COUNT(*) AS n FROM workout_logs WHERE workout_id IN (${ids.map(() => '?').join(', ')})`, ...ids).n;
  if (n && confirm !== true) {
    const e = new HttpError(409, 'confirm_needed', `${what} ${n === 1 ? 'has 1 logged workout' : `has ${n} logged workouts`}. ${n === 1 ? 'That log stays' : 'Those logs stay'} in the athletes' history but ${n === 1 ? 'leaves' : 'leave'} this program's numbers. Send confirm: true to go ahead.`);
    e.details = { logs: n };
    throw e;
  }
}
// Copy every workout in a week to another week, or to a run of weeks (to ... through). Weeks that already have workouts
// are replaced only with replace: true. The program grows to the last week copied to.
export function copyWeek(ctx, programId, fromWeek, body = {}, adjustFor = null) {
  const p = getProgram(ctx, programId);
  const from = v.int(fromWeek, 'week', { min: 1, max: 52 });
  const to = v.int(body.to ?? from + 1, 'to', { min: 1, max: 52 });
  const through = body.through === undefined || body.through === null || body.through === '' ? to : v.int(body.through, 'through', { min: to, max: 52 });
  if (through - to > 51) throw badRequest('Copy to at most 52 weeks.');
  const targets = [];
  for (let w = to; w <= through; w++) if (w !== from) targets.push(w);
  if (!targets.length) throw badRequest('Choose a different week to copy to.');
  const src = p.workouts.filter((w) => w.week === from);
  if (!src.length) throw badRequest(`Week ${from} has no workouts to copy.`);
  const taken = targets.filter((w) => p.workouts.some((x) => x.week === w));
  if (taken.length && body.replace !== true) {
    const e = new HttpError(409, 'replace_needed', `${taken.length === 1 ? `Week ${taken[0]} already has` : `Weeks ${taken.slice(0, -1).join(', ')} and ${taken.at(-1)} already have`} workouts. Replace them to copy.`);
    e.details = { weeks: taken };
    throw e;
  }
  const replaced = p.workouts.filter((w) => taken.includes(w.week)).map((w) => w.id);
  guardLogged(ctx, replaced, body.confirm, taken.length === 1 ? `Week ${taken[0]}` : `Weeks ${taken.join(', ')}`);
  ctx.db.tx(() => {
    deleteWorkouts(ctx, replaced);
    for (const w of targets) for (const s of src) copyWorkoutInto(ctx, s, programId, w, s.day, undefined, adjustFor?.(w));
    if (through > p.weeks) setWeeks(ctx, programId, through);
  });
  return programDetail(ctx, programId);
}
// ---- Days in bulk (the builder's ticked days, version 75): copy, move, repeat, delete ----
// workouts: ids of this program's workouts. copy: to_week (each keeps its weekday; days from several weeks land in
// consecutive weeks from to_week), to_program_id for another program (or a template); move: to_week in this program;
// repeat: into the next `times` weeks (1 to 26). A target day that already has a workout needs replace: true, and
// replacing or deleting logged workouts needs confirm: true (their logs stay in the athletes' history). The program
// grows to the last week written to. All or nothing.
export function bulkDays(ctx, programId, action, body = {}) {
  const p = getProgram(ctx, programId);
  const ids = Array.isArray(body.workouts) ? [...new Set(body.workouts.map(String))] : [];
  if (!ids.length) throw badRequest('Tick at least one day.');
  const src = ids.map((id) => p.workouts.find((w) => w.id === id) ?? (() => { throw notFound('Workout'); })());
  const act = v.oneOf(action, 'action', ['copy', 'move', 'repeat', 'delete']);
  const weeksOf = [...new Set(src.map((w) => w.week))].sort((a, b) => a - b);
  const span = weeksOf.length;
  if (act === 'delete') {
    guardLogged(ctx, ids, body.confirm, ids.length === 1 ? 'That day' : `${ids.length} days`);
    ctx.db.tx(() => deleteWorkouts(ctx, ids));
    return { deleted: ids.length, ...programDetail(ctx, programId) };
  }
  // Where each source day lands: (week, day) pairs in the target program.
  const targetProgram = act === 'copy' && body.to_program_id && String(body.to_program_id) !== programId ? getProgram(ctx, v.str(body.to_program_id, 'to_program_id')) : p;
  if (targetProgram.kind === 'workouts') throw badRequest('Choose a program or a template to copy to.');
  const plan = [];   // { src, week, day }
  if (act === 'repeat') {
    const times = v.int(body.times ?? 1, 'times', { min: 1, max: 26 });
    const last = weeksOf.at(-1);
    for (let k = 1; k <= times; k++) for (const w of src) plan.push({ src: w, week: w.week - weeksOf[0] + last + 1 + (k - 1) * span, day: w.day });
  } else {
    const toWeek = v.int(body.to_week, 'to_week', { min: 1, max: 52 });
    // to_day (owner's ask: copy or move a workout to a certain day in a certain week): one day at a time lands on that day;
    // several ticked days keep their weekdays.
    const toDay = body.to_day != null && body.to_day !== '' ? v.int(body.to_day, 'to_day', { min: 1, max: 7 }) : null;
    if (toDay && src.length > 1) throw badRequest('Pick a day for one workout at a time. With several ticked, each keeps its weekday.');
    if (toDay && act === 'move' && src[0].week === toWeek && src[0].day === toDay) throw badRequest(`That workout is already on week ${toWeek}, day ${toDay}.`);
    for (const w of src) plan.push({ src: w, week: toWeek + (w.week - weeksOf[0]), day: toDay ?? w.day });
  }
  const lastWeek = Math.max(...plan.map((x) => x.week));
  if (lastWeek > 52) throw badRequest('That goes past week 52.');
  if (act === 'move' && plan.some((x) => src.some((s) => s.week === x.week && s.day === x.day && s.id !== x.src.id))) throw badRequest('Those days would land on each other.');
  const taken = plan.map((x) => targetProgram.workouts.find((w) => w.week === x.week && w.day === x.day && !ids.includes(w.id))).filter(Boolean);
  if (taken.length && body.replace !== true) {
    const e = new HttpError(409, 'replace_needed', `${taken.length === 1 ? `Week ${taken[0].week}, day ${taken[0].day} already has a workout` : `${taken.length} of those days already have workouts`}. Replace ${taken.length === 1 ? 'it' : 'them'} to go on.`);
    e.details = { days: taken.map((w) => ({ id: w.id, week: w.week, day: w.day, title: w.title })) };
    throw e;
  }
  guardLogged(ctx, taken.map((w) => w.id), body.confirm, taken.length === 1 ? `Week ${taken[0]?.week}, day ${taken[0]?.day}` : `${taken.length} days`);
  if (act === 'move') guardLogged(ctx, ids, body.confirm, ids.length === 1 ? 'That day' : `${ids.length} days`);
  const made = [];
  ctx.db.tx(() => {
    deleteWorkouts(ctx, taken.map((w) => w.id));
    if (act === 'move') {
      // Two passes so a day never collides with another being moved: park them, then place them.
      for (const x of plan) ctx.db.run('UPDATE workouts SET week = ?, day = ? WHERE id = ?', 100 + x.week, x.day, x.src.id);
      for (const x of plan) { ctx.db.run('UPDATE workouts SET week = ? WHERE id = ?', x.week, x.src.id); made.push({ id: x.src.id, week: x.week, day: x.day }); }
    } else {
      for (const x of plan) made.push({ id: copyWorkoutInto(ctx, x.src, targetProgram.id, x.week, x.day), week: x.week, day: x.day });
    }
    if (lastWeek > targetProgram.weeks) setWeeks(ctx, targetProgram.id, lastWeek);
  });
  return { action: act, days: made, replaced: taken.length, to_program_id: targetProgram.id, ...programDetail(ctx, programId) };
}
// ---- Drag and drop (step 2): move one exercise to a place, in one call ----
// { workout_id (another day of the same program; default its own), block_id (null = no block), before_id (the exercise
// it lands ahead of; none = the end of that block, or of the day) }. Both days' blocks and letters are put back in step.
export function moveExercise(ctx, id, body = {}) {
  const x = ctx.db.get('SELECT * FROM workout_exercises WHERE id = ?', id);
  if (!x) throw notFound('Workout exercise');
  const from = workoutRow(ctx, x.workout_id);
  const toId = body.workout_id ? v.str(body.workout_id, 'workout_id') : x.workout_id;
  const to = toId === x.workout_id ? from : workoutRow(ctx, toId);
  if (to.program_id !== from.program_id) throw badRequest('An exercise moves within one program.');
  let block = null;
  if (body.block_id) { block = blockOf(ctx, v.str(body.block_id, 'block_id')); if (block.workout_id !== to.id) throw badRequest('That block is on another day.'); }
  let before = null;
  if (body.before_id) {
    before = ctx.db.get('SELECT * FROM workout_exercises WHERE id = ?', v.str(body.before_id, 'before_id'));
    if (!before || before.workout_id !== to.id) throw badRequest('Drop it on an exercise of that day.');
    if (before.id === id) return getProgram(ctx, to.program_id).workouts.find((w) => w.id === to.id);
    if (!block && before.block_id) block = blockOf(ctx, before.block_id);   // dropping on a block's exercise puts it in that block
  }
  ctx.db.tx(() => {
    const last = ctx.db.get('SELECT COALESCE(MAX(position), 0) AS n FROM workout_exercises WHERE workout_id = ?', to.id).n;
    let at;
    if (before) at = before.position - 0.5;
    else if (block) { const end = ctx.db.get('SELECT MAX(position) AS n FROM workout_exercises WHERE block_id = ? AND id != ?', block.id, id).n; at = end != null ? end + 0.5 : (firstPlaceFor(ctx, block) ?? last + 1) - 0.5; }
    else at = last + 1;
    ctx.db.run('UPDATE workout_exercises SET workout_id = ?, block_id = ?, position = ? WHERE id = ?', to.id, block?.id ?? null, at, id);
    syncBlocks(ctx, to.id);
    if (to.id !== from.id) syncBlocks(ctx, from.id);
  });
  return getProgram(ctx, to.program_id).workouts.find((w) => w.id === to.id);
}
// ---- Send days to athletes, teams or whole schools (step 2) ----
// The ticked days become a short program of their own (weeks packed from 1, each day keeping its weekday; sent_from
// says where it came from; left out of the Programs list), assigned from start_date to every client_id, every active
// roster athlete of every contract_id, and every active roster of every org_id (a whole school). An athlete on another
// program is skipped unless replace: true; one already on a program sent from these days is skipped. All or nothing.
export function sendDays(ctx, programId, body = {}) {
  const p = getProgram(ctx, programId);
  if (p.kind !== 'program' && p.kind !== 'template') throw badRequest('Send days from a program or a template.');
  const ids = Array.isArray(body.workouts) ? [...new Set(body.workouts.map(String))] : [];
  if (!ids.length) throw badRequest('Tick at least one day.');
  const src = ids.map((id) => p.workouts.find((w) => w.id === id) ?? (() => { throw notFound('Workout'); })());
  const weeksOf = [...new Set(src.map((w) => w.week))].sort((a, b) => a - b);
  const list = (k) => (Array.isArray(body[k]) ? [...new Set(body[k].map(String))] : []);
  const clientIds = list('client_ids'), contractIds = list('contract_ids'), orgIds = list('org_ids');
  if (!clientIds.length && !contractIds.length && !orgIds.length) throw badRequest('Choose at least one athlete, team or school.');
  // Everyone it goes to, once each, with where they came from.
  const people = new Map();
  for (const id of clientIds) { const c = ctx.db.get('SELECT id, name, archived_at FROM clients WHERE id = ?', id); if (!c) throw notFound('Client'); if (!c.archived_at) people.set(c.id, { ...c, via: 'athlete' }); }
  const rosterOf = (contractId, via) => { for (const c of ctx.db.all(`SELECT c.id, c.name FROM team_roster r JOIN clients c ON c.id = r.client_id WHERE r.contract_id = ? AND r.active = 1 AND c.archived_at IS NULL`, contractId)) if (!people.has(c.id)) people.set(c.id, { ...c, via }); };
  const teams = [];
  for (const id of contractIds) { const t = ctx.db.get('SELECT t.id, t.name, o.name AS org_name FROM team_contracts t JOIN organizations o ON o.id = t.org_id WHERE t.id = ?', id); if (!t) throw notFound('Team'); teams.push(`${t.org_name} ${t.name}`); rosterOf(t.id, `${t.org_name} ${t.name}`); }
  const schools = [];
  for (const id of orgIds) {
    const o = ctx.db.get('SELECT id, name FROM organizations WHERE id = ?', id); if (!o) throw notFound('School');
    schools.push(o.name);
    for (const t of ctx.db.all(`SELECT id FROM team_contracts WHERE org_id = ? AND status = 'active'`, o.id)) rosterOf(t.id, o.name);
  }
  if (!people.size) throw conflict('Nobody to send to: the rosters are empty or everyone is archived.');
  const start = parseDate(body.start_date, 'start_date', localToday(ctx));
  const name = v.str(body.name, 'name', { max: 120, optional: true }) ?? `${p.name} · sent ${start}`;
  const assigned = [], skipped = [];
  const newId_ = newId('prog');
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO programs (id, name, description, level, weeks, created_at, kind, sport, setting, author_id, author_name, sent_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      newId_, name, p.description ?? null, p.level ?? null, weeksOf.length, ctx.now(), 'program', p.sport ?? null, p.setting ?? null, p.author_id ?? null, p.author_name ?? null, p.id);
    for (const w of src) copyWorkoutInto(ctx, w, newId_, weeksOf.indexOf(w.week) + 1, w.day);
    const days = daysFor(ctx, newId_, body.training_days);
    for (const c of people.values()) {
      const cur = ctx.db.get('SELECT a.program_id, pr.name, pr.sent_from FROM assignments a JOIN programs pr ON pr.id = a.program_id WHERE a.client_id = ? AND a.active = 1', c.id);
      if (cur && cur.sent_from === p.id && cur.name === name) { skipped.push({ id: c.id, name: c.name, reason: 'already has these days' }); continue; }
      if (cur && !body.replace) { skipped.push({ id: c.id, name: c.name, reason: `on ${cur.name}`, program_name: cur.name }); continue; }
      const r = assign(ctx, newId_, c.id, start, { training_days: days ? days.split(',').map(Number) : undefined });
      assigned.push({ id: c.id, name: c.name, via: c.via, previous_program: r.previous_program });
    }
    if (!assigned.length) throw conflict(`Nobody could take these days: ${skipped.map((s) => `${s.name} is ${s.reason}`).join(', ')}. Send again with replace to move them.`);
  });
  return { program: { id: newId_, name, weeks: weeksOf.length, days: src.length }, start_date: start, teams, schools, assigned, skipped };
}
// ---- Publish and unpublish (step 3, schema 77) ----
// published_from on the active assignments of this program (all of them, or client_ids / contract_id): null = published
// now, a date = released from that date, 'unpublished' = hidden until the coach publishes (stored as 9999-12-31).
export const UNPUBLISHED = '9999-12-31';
export function publishProgram(ctx, programId, body = {}) {
  const p = ctx.db.get('SELECT id, name FROM programs WHERE id = ?', programId);
  if (!p) throw notFound('Program');
  const from = body.published_from === 'unpublished' ? UNPUBLISHED : body.published_from === undefined || body.published_from === null || body.published_from === '' ? null : parseDate(body.published_from, 'published_from');
  const where = ['a.program_id = ?', 'a.active = 1'], args = [programId];
  if (Array.isArray(body.client_ids) && body.client_ids.length) { where.push(`a.client_id IN (${body.client_ids.map(() => '?').join(', ')})`); args.push(...body.client_ids.map(String)); }
  if (body.contract_id) { where.push('a.client_id IN (SELECT client_id FROM team_roster WHERE contract_id = ? AND active = 1)'); args.push(v.str(body.contract_id, 'contract_id')); }
  const rows = ctx.db.all(`SELECT a.id, a.client_id, c.name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE ${where.join(' AND ')} AND c.archived_at IS NULL`, ...args);
  if (!rows.length) throw conflict('Nobody on this program matches.');
  ctx.db.tx(() => { for (const r of rows) ctx.db.run('UPDATE assignments SET published_from = ? WHERE id = ?', from, r.id); });
  return { program_id: programId, published_from: from, state: from === null ? 'published' : from === UNPUBLISHED ? 'unpublished' : 'scheduled', athletes: rows.map((r) => ({ id: r.client_id, name: r.name })) };
}
// ---- The month calendar (step 3): what the picked people have on each day ----
// pick: program_id (everyone on it), contract_id (the team's roster, whatever programs they are on), client_id (one
// athlete), or nothing (everyone on a program). Each day lists its workouts grouped by program and workout, with how
// many athletes have it, how many logged it, missed it or can't see it yet, and the average effort they gave.
export function calendarMonth(ctx, { month, program_id, contract_id, client_id } = {}) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month ?? ''));
  const first = m ? `${m[1]}-${m[2]}-01` : `${localToday(ctx).slice(0, 7)}-01`;
  const [y, mo] = first.split('-').map(Number);
  const last = `${first.slice(0, 7)}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
  const where = ['a.active = 1', 'c.archived_at IS NULL'], args = [];
  if (program_id) { where.push('a.program_id = ?'); args.push(String(program_id)); }
  if (contract_id) { where.push('a.client_id IN (SELECT client_id FROM team_roster WHERE contract_id = ? AND active = 1)'); args.push(String(contract_id)); }
  if (client_id) { where.push('a.client_id = ?'); args.push(String(client_id)); }
  const rows = ctx.db.all(`SELECT a.*, c.name AS client_name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE ${where.join(' AND ')} ORDER BY c.name COLLATE NOCASE`, ...args);
  const programs = new Map();
  const days = {};
  const effort = new Map(rows.length ? ctx.db.all(`SELECT workout_id, assignment_id, rpe FROM workout_logs WHERE assignment_id IN (${rows.map(() => '?').join(', ')}) AND rpe IS NOT NULL`, ...rows.map((r) => r.id)).map((l) => [`${l.assignment_id}:${l.workout_id}`, l.rpe]) : []);
  for (const a of rows) {
    if (!programs.has(a.program_id)) programs.set(a.program_id, getProgram(ctx, a.program_id));
    const program = programs.get(a.program_id);
    const cal = datedWorkouts(ctx, a, program);
    for (const w of cal.workouts) {
      if (w.date < first || w.date > last) continue;
      const day = (days[w.date] ??= { date: w.date, workouts: [] });
      let card = day.workouts.find((x) => x.workout_id === w.id);
      if (!card) { const full = program.workouts.find((x) => x.id === w.id); card = { workout_id: w.id, program_id: program.id, program_name: program.name, week: w.week, day: w.day, title: w.title, blocks: (full?.blocks ?? []).map((b) => b.name), exercises: w.exercises, athletes: [], done: 0, missed: 0, upcoming: 0, unpublished: 0, efforts: [] }; day.workouts.push(card); }
      card.athletes.push({ id: a.client_id, name: a.client_name, status: w.status, log_id: w.log_id });
      if (w.status === 'done') card.done++; else if (w.status === 'missed') card.missed++; else if (w.status === 'unpublished') card.unpublished++; else card.upcoming++;
      const rpe = effort.get(`${a.id}:${w.id}`); if (rpe != null) card.efforts.push(rpe);
    }
  }
  for (const d of Object.values(days)) for (const c of d.workouts) { c.effort_avg = c.efforts.length ? Math.round((c.efforts.reduce((s, x) => s + x, 0) / c.efforts.length) * 10) / 10 : null; delete c.efforts; }
  const assignments = rows.map((a) => ({ id: a.id, client_id: a.client_id, name: a.client_name, program_id: a.program_id, program_name: programs.get(a.program_id).name, published_from: a.published_from ?? null, state: !a.published_from ? 'published' : a.published_from === UNPUBLISHED ? 'unpublished' : a.published_from > localToday(ctx) ? 'scheduled' : 'published' }));
  return { month: first.slice(0, 7), first, last, today: localToday(ctx), days: Object.values(days).sort((x, y) => x.date.localeCompare(y.date)), assignments, people: rows.length };
}
// Clear a week. The last week also comes off the program (down to the last week that still has workouts).
export function deleteWeek(ctx, programId, week, body = {}) {
  const p = getProgram(ctx, programId);
  const n = v.int(week, 'week', { min: 1, max: 52 });
  const ids = p.workouts.filter((w) => w.week === n).map((w) => w.id);
  if (!ids.length && n !== p.weeks) throw badRequest(`Week ${n} has no workouts.`);
  guardLogged(ctx, ids, body.confirm, `Week ${n}`);
  ctx.db.tx(() => {
    deleteWorkouts(ctx, ids);
    if (n >= p.weeks && p.weeks > 1) setWeeks(ctx, programId, Math.max(1, lastWeekOf(ctx, programId), n - 1));
  });
  return programDetail(ctx, programId);
}

// Add an exercise to a workout. position puts it back where it was (Undo after removing); otherwise it goes last.
export function addWorkoutExercise(ctx, workoutId, body) {
  const w = ctx.db.get('SELECT * FROM workouts WHERE id = ?', workoutId);
  if (!w) throw notFound('Workout');
  getExercise(ctx, v.str(body.exercise_id, 'exercise_id'));
  const load = loadInput(body);
  const f = slotFields(body);
  const id = newId('wex');
  ctx.db.tx(() => {
    const block = blockFor(ctx, workoutId, body, f, null);
    const last = ctx.db.get('SELECT COALESCE(MAX(position), 0) AS n FROM workout_exercises WHERE workout_id = ?', workoutId).n;
    // No position given: last in its block (or last of the exercises in no block). A given place is kept within the block.
    const scope = block ? ['block_id = ?', block.id] : ['block_id IS NULL', null];
    const span = ctx.db.get(`SELECT MIN(position) AS lo, MAX(position) AS hi FROM workout_exercises WHERE workout_id = ? AND ${scope[0]}`, ...[workoutId, scope[1]].filter((x) => x !== null));
    let at = body.position === undefined || body.position === null ? (span?.hi ? span.hi + 1 : block ? firstPlaceFor(ctx, block) ?? last + 1 : last + 1) : Math.min(v.int(body.position, 'position', { min: 1, max: 1000 }), last + 1);
    if (span?.hi) at = Math.min(Math.max(at, span.lo), span.hi + 1);
    if (at <= last) ctx.db.run('UPDATE workout_exercises SET position = position + 1 WHERE workout_id = ? AND position >= ?', workoutId, at);
    insertSlot(ctx, workoutId, body.exercise_id, at, { ...f, load_test: load.test, load_pct: load.pct, block_id: block?.id ?? null }, id);
    syncBlocks(ctx, workoutId);
  });
  return getProgram(ctx, w.program_id).workouts.find((x) => x.id === workoutId);
}
// ---- Named blocks (version 74) ----
// A workout's exercises sit in named blocks (Warm up, Speed, Power, Strength, Cool down...), each with a kind: one after
// another (block), or one set of each then rest (superset, circuit). The exercises' group_label/group_kind are kept in
// step with their block (a letter by the block's position, the block's kind) for everything that reads them: the app's
// flows, the A1/A2 tags, the snapshot a deleted workout leaves. Exercises in no block come first.
export const MAX_BLOCKS = 20, MAX_BLOCK_NAME = 40;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const BLOCK_NAMES = ['Warm up', 'Activation', 'Acceleration', 'Speed', 'Plyometrics', 'Power', 'Strength', 'Accessory', 'Conditioning', 'Core', 'Cool down'];   // offered in the builder; any name goes
// Keeps a block's exercises together where the block sits in the workout (its first exercise's place), leaves loose
// exercises where they are, renumbers positions 1..n, orders the blocks (ones with exercises by where they sit, then
// empty ones) and writes each exercise's letter and kind from its block.
export function syncBlocks(ctx, workoutId) {
  const blocks = ctx.db.all('SELECT id, kind, position FROM workout_blocks WHERE workout_id = ? ORDER BY position, rowid', workoutId);
  const rows = ctx.db.all('SELECT id, block_id, position, group_label, group_kind FROM workout_exercises WHERE workout_id = ? ORDER BY position, rowid', workoutId);
  const anchor = new Map();
  for (const r of rows) if (r.block_id && !anchor.has(r.block_id)) anchor.set(r.block_id, r.position);
  const key = (r) => (r.block_id && anchor.has(r.block_id) ? anchor.get(r.block_id) : r.position);
  rows.sort((a, b) => key(a) - key(b) || a.position - b.position);
  // Blocks with exercises are ordered by where they sit; an empty block keeps the slot it was made in.
  const members = blocks.filter((b) => anchor.has(b.id)).sort((a, b) => anchor.get(a.id) - anchor.get(b.id));
  const order = blocks.map((b) => (anchor.has(b.id) ? members.shift() : b));
  order.forEach((b, i) => { if (b.position !== i + 1) ctx.db.run('UPDATE workout_blocks SET position = ? WHERE id = ?', i + 1, b.id); });
  const letter = new Map(order.map((b, i) => [b.id, { label: LETTERS[Math.min(i, LETTERS.length - 1)], kind: b.kind }]));
  rows.forEach((r, i) => {
    const g = r.block_id ? letter.get(r.block_id) : null;
    const label = g?.label ?? null, kind = g?.kind ?? null;
    if (r.position !== i + 1 || r.group_label !== label || r.group_kind !== kind) ctx.db.run('UPDATE workout_exercises SET position = ?, group_label = ?, group_kind = ? WHERE id = ?', i + 1, label, kind, r.id);
  });
}
// Where an empty block's first exercise goes: ahead of the blocks made after it (by their place), so blocks stay in
// the order the coach made them; null when nothing follows (the end of the workout).
const firstPlaceFor = (ctx, block) => ctx.db.get(`SELECT MIN(we.position) AS at FROM workout_exercises we JOIN workout_blocks b ON b.id = we.block_id WHERE we.workout_id = ? AND b.position > ?`, block.workout_id, block.position)?.at ?? null;
const blockOf = (ctx, id) => { const b = ctx.db.get('SELECT * FROM workout_blocks WHERE id = ?', id); if (!b) throw notFound('Block'); return b; };
// The block an exercise goes in: block_id (null = none), or, for older integrations and the PDF draft, a group letter
// (the block named after it, "Superset A", made if it isn't there; group_kind changes that block's kind).
function blockFor(ctx, workoutId, body, f, cur) {
  if (body.block_id !== undefined) {
    if (body.block_id === null || body.block_id === '') return null;
    const b = blockOf(ctx, v.str(body.block_id, 'block_id'));
    if (b.workout_id !== workoutId) throw badRequest('That block is in another workout.');
    return b;
  }
  if (body.group_label === undefined) {
    if (!cur?.block_id) return null;
    const b = blockOf(ctx, cur.block_id);
    if (body.group_kind !== undefined && f.group_kind && f.group_kind !== b.kind) { ctx.db.run('UPDATE workout_blocks SET kind = ? WHERE id = ?', f.group_kind, b.id); b.kind = f.group_kind; }
    return b;
  }
  if (!f.group_label) return null;
  const blocks = ctx.db.all('SELECT * FROM workout_blocks WHERE workout_id = ? ORDER BY position', workoutId);
  let b = blocks.find((x) => Object.values(GROUP_KINDS).some((k) => x.name === `${k} ${f.group_label}`)) ?? blocks[LETTERS.indexOf(f.group_label)] ?? null;
  const kind = body.group_kind ? f.group_kind : b?.kind ?? f.group_kind ?? 'superset';
  if (!b) {
    if (blocks.length >= MAX_BLOCKS) throw badRequest(`A workout can have up to ${MAX_BLOCKS} blocks.`);
    const id = newId('wb');
    ctx.db.run('INSERT INTO workout_blocks (id, workout_id, name, kind, position) VALUES (?, ?, ?, ?, ?)', id, workoutId, `${GROUP_KINDS[kind]} ${f.group_label}`, kind, blocks.length + 1);
    b = blockOf(ctx, id);
  } else if (kind !== b.kind) { ctx.db.run('UPDATE workout_blocks SET kind = ? WHERE id = ?', kind, b.id); b.kind = kind; }
  return b;
}
const blockFields = (body, cur = null) => {
  const f = { name: cur?.name ?? null, kind: cur?.kind ?? 'block' };
  if (body.name !== undefined || !cur) { f.name = v.str(body.name, 'name', { max: MAX_BLOCK_NAME }).trim(); if (!f.name) throw badRequest('Name the block, like Warm up or Strength.'); }
  if (body.kind !== undefined) f.kind = body.kind === null || body.kind === '' ? 'block' : v.oneOf(body.kind, 'kind', Object.keys(GROUP_KINDS));
  return f;
};
// Add a block to a workout: a name and a kind, or a complex (complex_id: its name, kind and every exercise come in).
export function addBlock(ctx, workoutId, body = {}) {
  const w = ctx.db.get('SELECT * FROM workouts WHERE id = ?', workoutId);
  if (!w) throw notFound('Workout');
  const complex = body.complex_id ? ctx.db.get('SELECT * FROM complexes WHERE id = ?', v.str(body.complex_id, 'complex_id')) : null;
  if (body.complex_id && !complex) throw notFound('Complex');
  const f = blockFields({ ...body, name: body.name ?? complex?.name, kind: body.kind ?? complex?.kind }, null);
  const n = ctx.db.get('SELECT COUNT(*) AS n FROM workout_blocks WHERE workout_id = ?', workoutId).n;
  if (n >= MAX_BLOCKS) throw badRequest(`A workout can have up to ${MAX_BLOCKS} blocks.`);
  // Exercises already on this day linked into the new block (owner's ask: tick exercises, make them a block or a
  // complex): they sit together where the first of them was, in the order they were in. All or nothing.
  const linked = linkedExercises(ctx, workoutId, body.exercise_ids);
  if (complex && linked.length) throw badRequest('Load a complex, or link exercises that are already on the day, not both.');
  const id = newId('wb');
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO workout_blocks (id, workout_id, name, kind, position, complex_id) VALUES (?, ?, ?, ?, ?, ?)', id, workoutId, f.name, f.kind, n + 1, complex?.id ?? null);
    if (complex) {
      let at = ctx.db.get('SELECT COALESCE(MAX(position), 0) AS n FROM workout_exercises WHERE workout_id = ?', workoutId).n;
      for (const x of ctx.db.all('SELECT * FROM complex_exercises WHERE complex_id = ? ORDER BY position', complex.id)) insertSlot(ctx, workoutId, x.exercise_id, ++at, { ...x, block_id: id });
    }
    linked.forEach((x, i) => ctx.db.run('UPDATE workout_exercises SET block_id = ?, position = ? WHERE id = ?', id, linked[0].position + i / (linked.length + 1), x.id));   // a run from the first one's place; syncBlocks renumbers
    syncBlocks(ctx, workoutId);
  });
  const out = getProgram(ctx, w.program_id).workouts.find((x) => x.id === workoutId);
  return { ...out, block_id: id };
}
// The exercises named by id (2 to MAX_COMPLEX_EXERCISES, every one on this day, no repeats), in the order they sit on
// the day; an empty or missing list is none.
export function linkedExercises(ctx, workoutId, ids) {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' || !x)) throw badRequest('exercise_ids is a list of the exercises to link, by id.');
  if (!ids.length) return [];
  if (new Set(ids).size !== ids.length) throw badRequest('An exercise is in the list twice.');
  if (ids.length > 30) throw badRequest('Link up to 30 exercises at a time.');
  const rows = ctx.db.all(`SELECT id, position FROM workout_exercises WHERE workout_id = ? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY position`, workoutId, ...ids);
  if (rows.length !== ids.length) throw badRequest('Every exercise to link must be on this day.');
  return rows;
}
// Rename a block, change how it runs, or move it among the workout's blocks (position 1..n).
// A block as the API answers it: its exercise count and its sets (owner's ask: adjust how many sets a block or complex
// runs right on its heading). Nothing is stored on the block: `sets` is the number every exercise in it has, or null
// when they differ (`sets_range` says the spread) or the block is empty.
function blockShape(b, items) {
  const sets = items.map((i) => i.sets).filter((n) => n != null);
  const same = sets.length && sets.every((n) => n === sets[0]);
  return { ...b, count: items.length, sets: same ? sets[0] : null, sets_range: sets.length && !same ? [Math.min(...sets), Math.max(...sets)] : null };
}
export function updateBlock(ctx, id, body = {}) {
  const b = blockOf(ctx, id);
  const f = blockFields(body, b);
  // `sets` puts that many sets on every exercise in the block (each through updateWorkoutExercise, so the short text is rebuilt).
  const sets = body.sets === undefined || body.sets === null || body.sets === '' ? null : v.int(body.sets, 'sets', { min: 1, max: MAX_SETS });
  ctx.db.tx(() => {
    ctx.db.run('UPDATE workout_blocks SET name = ?, kind = ? WHERE id = ?', f.name, f.kind, id);
    if (sets) for (const x of ctx.db.all('SELECT id FROM workout_exercises WHERE block_id = ? ORDER BY position', id)) updateWorkoutExercise(ctx, x.id, { sets });
    if (body.position !== undefined && body.position !== null) {
      // Moving a block moves its exercises to sit just before (up) or after (down) the block now at that place; an
      // empty block only moves among the empty ones at the end.
      syncBlocks(ctx, b.workout_id);
      const order = ctx.db.all('SELECT id, position FROM workout_blocks WHERE workout_id = ? ORDER BY position', b.workout_id);
      const to = v.int(body.position, 'position', { min: 1, max: order.length }), from = order.findIndex((x) => x.id === id) + 1;
      if (to !== from) {
        const target = order[to - 1];
        const mine = ctx.db.get('SELECT COUNT(*) AS n FROM workout_exercises WHERE block_id = ?', id).n;
        const span = ctx.db.get('SELECT MIN(position) AS lo, MAX(position) AS hi FROM workout_exercises WHERE block_id = ?', target.id);
        if (mine && span.lo != null) ctx.db.run('UPDATE workout_exercises SET position = ? WHERE block_id = ?', to < from ? span.lo - 0.5 : span.hi + 0.5, id);
        else if (!mine && span.lo == null) ctx.db.run('UPDATE workout_blocks SET position = ? WHERE id = ?', to < from ? target.position - 0.5 : target.position + 0.5, id);
        else throw badRequest(mine ? 'An empty block sits after the ones with exercises. Add exercises to it first.' : 'Add exercises to this block before moving it among the others.');
      }
    }
    syncBlocks(ctx, b.workout_id);
  });
  const w = ctx.db.get('SELECT program_id FROM workouts WHERE id = ?', b.workout_id);
  return getProgram(ctx, w.program_id).workouts.find((x) => x.id === b.workout_id);
}
// Remove a block: its exercises go with it, unless keep_exercises puts them back among the workout's loose exercises.
export function removeBlock(ctx, id, body = {}) {
  const b = blockOf(ctx, id);
  const n = ctx.db.get('SELECT COUNT(*) AS n FROM workout_exercises WHERE block_id = ?', id).n;
  ctx.db.tx(() => {
    if (body.keep_exercises) ctx.db.run('UPDATE workout_exercises SET block_id = NULL WHERE block_id = ?', id);
    else ctx.db.run('DELETE FROM workout_exercises WHERE block_id = ?', id);
    ctx.db.run('DELETE FROM workout_blocks WHERE id = ?', id);
    syncBlocks(ctx, b.workout_id);
  });
  return { id, deleted: true, exercises_removed: body.keep_exercises ? 0 : n, exercises_kept: body.keep_exercises ? n : 0 };
}
// The set details of one slot from a request: the fields given, over the row as it is (cur) for a change. A body with
// a prescription but no sets or reps (an older integration, the PDF draft) has the text split into them. Blank clears.
export function slotFields(body = {}, cur = null) {
  const f = Object.fromEntries(SET_FIELDS.map((k) => [k, cur?.[k] ?? null]));
  const has = (k) => body[k] !== undefined;
  const blankOr = (k, fn) => (body[k] === null || body[k] === '' ? null : fn());
  if (has('sets')) f.sets = blankOr('sets', () => v.int(body.sets, 'sets', { min: 1, max: MAX_SETS }));
  if (has('reps')) f.reps = blankOr('reps', () => v.str(body.reps, 'reps', { max: 80 }));
  if (has('distance')) f.distance = blankOr('distance', () => v.str(body.distance, 'distance', { max: 20 }));
  // How long each set runs (version 93): seconds, or text like "40 sec", "2 min", "1:30".
  if (has('time_seconds')) f.time_seconds = blankOr('time_seconds', () => {
    const s = parseTime(typeof body.time_seconds === 'number' ? body.time_seconds : v.str(body.time_seconds, 'time_seconds', { max: 30 }));
    if (s === undefined || s === null || s < 1 || s > TIME_MAX) throw badRequest('Write the time as seconds or minutes, like 40 sec, 2 min or 1:30, up to an hour.');
    return s;
  });
  // Reps typed as a distance ("20 yd", "5 × 20 yd") land in the distance field (version 73).
  if (has('reps') && f.reps && !has('distance')) { const d = splitDistance(f.reps); if (d.distance) { f.reps = d.reps; f.distance = d.distance; } }
  if (has('tempo')) f.tempo = blankOr('tempo', () => {
    const t = normalizeTempo(v.str(body.tempo, 'tempo', { max: 20 }));
    if (t === undefined) throw badRequest('Write the tempo as four counts, down-pause-up-pause, like 3-1-1-0 (X for as fast as possible).');
    return t;
  });
  if (has('rest_seconds')) f.rest_seconds = blankOr('rest_seconds', () => v.int(body.rest_seconds, 'rest_seconds', { min: 0, max: REST_MAX }));
  if (has('target_rpe')) f.target_rpe = blankOr('target_rpe', () => {
    const n = typeof body.target_rpe === 'number' || typeof body.target_rpe === 'string' ? Number(body.target_rpe) : NaN;
    if (!Number.isFinite(n) || n < 1 || n > 10 || Math.round(n * 2) !== n * 2) throw badRequest('Enter the target RPE from 1 to 10, in halves (like 7 or 7.5).');
    return n;
  });
  if (has('load_text')) f.load_text = blankOr('load_text', () => v.str(body.load_text, 'load_text', { max: 40 }));
  if (has('note')) f.note = blankOr('note', () => v.str(body.note, 'note', { max: 200 }));
  // A form check asked on this exercise (version 61): the app shows the ask and the Send button up front. The note says what to film.
  if (has('form_check')) {
    if (![true, false, 0, 1, 'true', 'false', null, ''].includes(body.form_check)) throw badRequest('form_check is yes or no (true or false).');
    f.form_check = body.form_check === true || body.form_check === 1 || body.form_check === 'true' ? 1 : 0;
  }
  f.form_check = f.form_check ? 1 : 0;
  if (has('form_check_note')) f.form_check_note = blankOr('form_check_note', () => v.str(body.form_check_note, 'form_check_note', { max: 200 }));
  if (!f.form_check) f.form_check_note = null;
  if (has('prescription') && !has('sets') && !has('reps')) {
    if (body.prescription !== null && typeof body.prescription !== 'string') throw badRequest('The sets and reps must be text, like 3 × 8.');
    const s = splitRx(body.prescription);
    if (String(body.prescription ?? '').trim().length > 80) throw badRequest('Keep the sets and reps to 80 characters.');
    f.sets = s.sets; f.reps = s.reps; f.distance = s.distance;
    if (!has('load_text')) f.load_text = s.load_text;       // the text is the whole story: a load or RPE it no longer has goes too
    if (!has('target_rpe')) f.target_rpe = s.target_rpe;
  }
  if (has('group_label')) {
    if (body.group_label !== null && typeof body.group_label !== 'string') throw badRequest('Name the group with one letter, A to Z.');
    const label = blankOr('group_label', () => body.group_label.trim().toUpperCase());
    if (label !== null && !/^[A-Z]$/.test(label)) throw badRequest('Name the group with one letter, A to Z.');
    f.group_label = label;
    f.group_kind = label === null ? null : has('group_kind') && body.group_kind ? v.oneOf(body.group_kind, 'group_kind', Object.keys(GROUP_KINDS)) : f.group_kind ?? 'superset';
  } else if (has('group_kind')) {
    f.group_kind = blankOr('group_kind', () => v.oneOf(body.group_kind, 'group_kind', Object.keys(GROUP_KINDS)));
    if (f.group_kind && !f.group_label) throw badRequest('Give the group a letter too (A, B, C...), so the exercises in it go together.');
    if (!f.group_kind) f.group_label = null;
  }
  if (f.sets == null && !f.reps && !f.distance && f.time_seconds == null) throw badRequest('Add the sets and reps, like 3 × 8, or a distance or time.');
  f.prescription = rxText(f);
  return f;
}
// Weights from test results: an exercise can be prescribed as a percent of the athlete's latest tested max
// (back squat, bench press or power clean 1RM). The weight updates on its own when a new max is recorded, rounded
// to the nearest 5 lb. Athletes only see weights from results their family can see (the share rule).
export const LOAD_TESTS = { squat_1rm: 'back squat', bench_1rm: 'bench press', power_clean_1rm: 'power clean' };
// Owner's ask (December 13): any exercise with a max sets weights. load_test 'own' = a percent of the max on file for the
// exercise in the slot itself (exercise_maxes, or for the three lifts the newer of that and a tested result).
export const OWN_MAX = 'own';
export const LOAD_KEYS = [OWN_MAX, ...Object.keys(LOAD_TESTS)];
export const loadName = (x) => (x.load_test === OWN_MAX ? `${x.name ?? 'this exercise'}` : LOAD_TESTS[x.load_test] ?? x.load_test);
export function loadInput(body) {
  if (!body.load_test) return { test: null, pct: null };
  const test = v.oneOf(body.load_test, 'load_test', LOAD_KEYS);
  const pct = Number(body.load_pct);
  if (!Number.isInteger(pct) || pct < 30 || pct > 110) throw badRequest('Enter the percent of their max as a whole number from 30 to 110, like 75.');
  return { test, pct };
}
// Change an exercise's prescription or weight, or swap it for another exercise (exercise_id) in the same slot.
export function updateWorkoutExercise(ctx, id, body) {
  const x = ctx.db.get('SELECT * FROM workout_exercises WHERE id = ?', id);
  if (!x) throw notFound('Workout exercise');
  const load = body.load_test === undefined ? { test: x.load_test, pct: x.load_pct } : loadInput(body);
  const exerciseId = body.exercise_id !== undefined ? getExercise(ctx, v.str(body.exercise_id, 'exercise_id')).id : x.exercise_id;
  const f = slotFields(body, x);
  ctx.db.tx(() => {
    const block = blockFor(ctx, x.workout_id, body, f, x);
    ctx.db.run(`UPDATE workout_exercises SET prescription = ?, load_test = ?, load_pct = ?, exercise_id = ?, block_id = ?, ${SLOT_COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      f.prescription, load.test, load.pct, exerciseId, block?.id ?? null, ...SLOT_COLS.map((c) => slotVal(c, f)), id);
    // Joining a block that already has exercises moves this one to sit right after them; starting a block, or leaving
    // one, keeps the exercise where it is (the block starts there, or the exercise stays put on its own).
    if (block && block.id !== x.block_id) {
      const end = ctx.db.get('SELECT MAX(position) AS n FROM workout_exercises WHERE block_id = ? AND id != ?', block.id, id).n;
      const at = end != null ? end + 0.5 : firstPlaceFor(ctx, block);
      if (at != null) ctx.db.run('UPDATE workout_exercises SET position = ? WHERE id = ?', end != null ? at : at - 0.5, id);
    }
    syncBlocks(ctx, x.workout_id);
  });
  const rows = tagGroups(ctx.db.all('SELECT we.*, e.name, b.name AS block_name, b.kind AS block_kind FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id LEFT JOIN workout_blocks b ON b.id = we.block_id WHERE we.workout_id = ? ORDER BY we.position', x.workout_id));
  return rows.find((r) => r.id === id);
}
export function latestMax(ctx, clientId, testKey, { visibleOnly = false } = {}) {
  return ctx.db.get(`SELECT r.id, r.value, r.recorded_at, r.source FROM perf_results r JOIN perf_tests t ON t.id = r.test_id
    WHERE r.client_id = ? AND t.key = ? AND r.metric = 'load' AND r.voided = 0 ${visibleOnly ? parentFilter(ctx) : ''} ORDER BY r.recorded_at DESC, r.rowid DESC LIMIT 1`, clientId, testKey) ?? null;
}
// drop: percentage points to take off today after a rough daily check-in (readiness).
// The max is the latest one on file (a testing day, or one typed by the athlete, a parent or a coach); with none, an
// estimate from the athlete's logged sets (maxes.js) stands in and the text says so.
export function loadFor(ctx, clientId, x, { drop = 0, ...opts } = {}) {
  if (!x.load_test) return null;
  const own = x.load_test === OWN_MAX;
  let onFile, est;
  if (own) {
    const m = exerciseMaxFor(ctx, clientId, x.exercise_id, { parentView: !!opts.visibleOnly });
    onFile = m ? { value: m.value, recorded_at: m.date, estimated: m.kind === 'estimated' } : null;
    const e = onFile ? null : bestEstimateFor(ctx, clientId, x.exercise_id, { days: ESTIMATE_DAYS });
    est = e ? { value: e, date: null } : null;
  } else {
    onFile = latestMax(ctx, clientId, x.load_test, opts);
    est = onFile ? null : estimatedMax(ctx, clientId, x.load_test);
  }
  const max = onFile ?? (est ? { value: est.value, recorded_at: est.date } : null);
  const lift = own ? (x.name ?? ctx.db.get('SELECT name FROM exercises WHERE id = ?', x.exercise_id)?.name ?? 'this exercise') : LOAD_TESTS[x.load_test];
  const pct = drop ? Math.max(30, x.load_pct - drop) : x.load_pct;
  const lighter = pct < x.load_pct ? { planned_pct: x.load_pct } : {};
  if (!max) return { pct, lift, own, ...lighter, missing: true, text: `${pct}% of your ${lift} max${lighter.planned_pct ? ' (lighter today)' : ''}. Tap This is my max on the exercise (or Profile → Settings), or log a few sets and we'll work it out.` };
  const lb = Math.max(5, Math.round((max.value * pct) / 100 / 5) * 5);
  const maxText = `${max.value} lb ${lift} max${est || onFile?.estimated ? ' (estimated from your sets)' : ''}`;
  return { pct, lift, own, lb, max_lb: max.value, tested_at: max.recorded_at, estimated: !!est, ...lighter,
    text: lighter.planned_pct ? `${lb} lb (lighter today: ${pct}% instead of ${x.load_pct}% of your ${maxText})` : `${lb} lb (${pct}% of your ${maxText})` };
}

// Remove an exercise from a workout. The answer carries what Undo needs to put it back in the same place.
export function removeWorkoutExercise(ctx, id) {
  const x = ctx.db.get('SELECT * FROM workout_exercises WHERE id = ?', id);
  if (!x) throw notFound('Workout exercise');
  ctx.db.tx(() => {
    ctx.db.run('DELETE FROM workout_exercises WHERE id = ?', id);
    ctx.db.run('UPDATE workout_exercises SET position = position - 1 WHERE workout_id = ? AND position > ?', x.workout_id, x.position);
    syncBlocks(ctx, x.workout_id);
  });
  return { id, deleted: true, restore: { workout_id: x.workout_id, exercise_id: x.exercise_id, prescription: x.prescription, load_test: x.load_test, load_pct: x.load_pct, position: x.position, block_id: x.block_id ?? null, ...Object.fromEntries(SET_FIELDS.map((k) => [k, x[k]])) } };
}

// ---- Assignments ----
// start_date is the day week 1 begins (default today); training_days the weekdays the athlete trains (0 Sunday to 6
// Saturday; default: the usual spread for the program's days a week, see training-calendar.js).
export function assign(ctx, programId, clientId, startDate, { training_days } = {}) {
  const p = ctx.db.get('SELECT id, name FROM programs WHERE id = ?', programId);
  if (!p) throw notFound('Program');
  assertAssignable(ctx, programId);
  const c = ctx.db.get('SELECT id, name, archived_at FROM clients WHERE id = ?', clientId);
  if (!c) throw notFound('Client');
  const first = c.name.split(' ')[0];
  if (c.archived_at) throw conflict(`${first} is archived. Bring them back before giving them a program.`);
  const current = ctx.db.get('SELECT a.program_id, p.name FROM assignments a JOIN programs p ON p.id = a.program_id WHERE a.client_id = ? AND a.active = 1', clientId);
  if (current?.program_id === programId) throw conflict(`${first} is already on ${p.name}.`);
  const id = newId('asg');
  const start = parseDate(startDate, 'start_date', localToday(ctx)), days = daysFor(ctx, programId, training_days);
  ctx.db.tx(() => {
    ctx.db.run('UPDATE assignments SET active = 0 WHERE client_id = ? AND active = 1', clientId);
    ctx.db.run('INSERT INTO assignments (id, client_id, program_id, start_date, training_days, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
      id, clientId, programId, start, days, ctx.now());
    emit(ctx, 'program.assigned', { assignment_id: id, client_id: clientId, client_name: c.name, program_id: programId, program_name: p.name });
  });
  return { id, client_id: clientId, program_id: programId, start_date: start, training_days: days ? days.split(',').map(Number) : null, previous_program: current ? { id: current.program_id, name: current.name } : null };
}
// Put a whole team on a program at once (Relay plan step 5): every active roster athlete who isn't archived gets their
// own assignment and calendar with the same start date and training days. Athletes already on this program are skipped
// and named; athletes on another program are skipped too unless replace: true moves them. All or nothing.
export function assignTeam(ctx, programId, body = {}) {
  const p = ctx.db.get('SELECT id, name FROM programs WHERE id = ?', programId);
  if (!p) throw notFound('Program');
  assertAssignable(ctx, programId);
  const team = ctx.db.get('SELECT t.id, t.name, o.name AS org_name FROM team_contracts t JOIN organizations o ON o.id = t.org_id WHERE t.id = ?', v.str(body.contract_id, 'contract_id'));
  if (!team) throw notFound('Team');
  const start = parseDate(body.start_date, 'start_date', localToday(ctx)), days = daysFor(ctx, programId, body.training_days);
  const roster = ctx.db.all(`SELECT c.id, c.name, a.program_id AS current_program_id, pr.name AS current_program FROM team_roster r JOIN clients c ON c.id = r.client_id
    LEFT JOIN assignments a ON a.client_id = c.id AND a.active = 1 LEFT JOIN programs pr ON pr.id = a.program_id
    WHERE r.contract_id = ? AND r.active = 1 AND c.archived_at IS NULL ORDER BY c.name COLLATE NOCASE`, team.id);
  if (!roster.length) throw conflict(`${team.org_name} ${team.name} has nobody on its roster.`);
  const assigned = [], skipped = [];
  ctx.db.tx(() => {
    for (const c of roster) {
      if (c.current_program_id === programId) { skipped.push({ id: c.id, name: c.name, reason: 'already on it' }); continue; }
      if (c.current_program_id && !body.replace) { skipped.push({ id: c.id, name: c.name, reason: `on ${c.current_program}`, program_name: c.current_program }); continue; }
      const r = assign(ctx, programId, c.id, start, { training_days: days ? days.split(',').map(Number) : undefined });
      assigned.push({ id: c.id, name: c.name, previous_program: r.previous_program });
    }
  });
  return { program_id: programId, program_name: p.name, team: { id: team.id, name: `${team.org_name} ${team.name}` }, start_date: start, training_days: days ? days.split(',').map(Number) : null, assigned, skipped };
}
// Take a client off a program. Their logged workouts stay in their history.
export function unassign(ctx, programId, clientId) {
  const a = ctx.db.get('SELECT id FROM assignments WHERE program_id = ? AND client_id = ? AND active = 1', programId, clientId);
  if (!a) throw notFound('That client on this program');
  ctx.db.run('UPDATE assignments SET active = 0 WHERE id = ?', a.id);
  return { client_id: clientId, program_id: programId, removed: true };
}

// Who can open the workout app: a membership that is active, in a trial or being retried, or a program bought online.
// Archived clients can't until they're brought back.
const ACCESS = { active: true, trialing: true, past_due: true };
export function appAccess(ctx, client) {
  const sub = ctx.db.get(`SELECT status FROM subscriptions WHERE client_id = ? ORDER BY (status = 'canceled'), created_at DESC LIMIT 1`, client.id);
  const status = sub?.status ?? 'none';
  if (client.archived_at) return { status, open: false, message: 'Your profile is on hold. Message your coach to get back in.' };
  if (clientLock(ctx, client.id)) return { status, open: false, payment_locked: true, message: athleteLockMessage };
  const bought = !ACCESS[status] && ctx.db.get(`SELECT a.id FROM assignments a JOIN purchases b ON b.client_id = a.client_id AND b.item_kind = 'program' AND b.item_id = a.program_id AND b.status IN ('active', 'trial') WHERE a.client_id = ? AND a.active = 1`, client.id);
  if (ACCESS[status] || bought) return { status, open: true };
  return { status, open: false, message: status === 'paused' ? 'Your membership is paused. Message your coach to pick back up.' : 'You don\'t have an active membership. Message your coach to get started.' };
}

// Progress for every current (not archived) client on a program, or on any program: workouts done, last workout,
// what's next. Quiet: no workout for 7 days or more (only when they can open the app). Complete: every workout done.
const QUIET_DAYS = 7;
// Behind (owner decision, the roster view): two planned workouts missed in a row, counting back from the latest one dated before today.
export const BEHIND_STREAK = 2;
export function clientProgress(ctx, { programId, clientId } = {}) {
  const where = ['a.active = 1', 'c.archived_at IS NULL'], args = [];
  if (programId) { where.push('a.program_id = ?'); args.push(programId); }
  if (clientId) { where.push('a.client_id = ?'); args.push(clientId); }
  const rows = ctx.db.all(`SELECT c.id, c.name, c.athlete_id, c.archived_at, a.id AS assignment_id, a.program_id, a.start_date, a.training_days, p.name AS program_name,
      (SELECT COUNT(*) FROM workouts w WHERE w.program_id = a.program_id) AS total,
      (SELECT MAX(l.completed_at) FROM workout_logs l WHERE l.client_id = c.id) AS last_workout_at
    FROM assignments a JOIN clients c ON c.id = a.client_id JOIN programs p ON p.id = a.program_id WHERE ${where.join(' AND ')} ORDER BY c.name COLLATE NOCASE`, ...args);
  const programsOf = new Map();
  const now = Date.parse(ctx.now());
  // Teams (active roster lines) per athlete, for the roster view's team filter.
  const teamsOf = new Map();
  if (rows.length) for (const t of ctx.db.all(`SELECT r.client_id, t.id, t.name, o.name AS org_name FROM team_roster r JOIN team_contracts t ON t.id = r.contract_id JOIN organizations o ON o.id = t.org_id
      WHERE r.active = 1 AND r.client_id IN (${rows.map(() => '?').join(', ')}) ORDER BY o.name, t.name`, ...rows.map((r) => r.id))) teamsOf.set(t.client_id, [...(teamsOf.get(t.client_id) ?? []), { id: t.id, name: `${t.org_name} ${t.name}` }]);
  return rows.map((r) => {
    if (!programsOf.has(r.program_id)) programsOf.set(r.program_id, getProgram(ctx, r.program_id));
    const cal = datedWorkouts(ctx, { id: r.assignment_id, start_date: r.start_date, training_days: r.training_days }, programsOf.get(r.program_id));
    const next = pickNext(cal.workouts, cal.today);
    const week = weekStats(cal.workouts, cal.today);
    const startAt = Date.parse(`${cal.start_date}T12:00:00Z`);
    const since = r.last_workout_at && Date.parse(r.last_workout_at) > startAt ? Date.parse(r.last_workout_at) : startAt;
    const idle = Math.max(0, Math.floor((now - since) / 86400000));
    const access = appAccess(ctx, r);
    const complete = r.total > 0 && !next;
    return { id: r.id, name: r.name, athlete_id: r.athlete_id, program_id: r.program_id, program_name: r.program_name, start_date: cal.start_date, training_days: cal.training_days,
      done: cal.counts.done, missed: cal.counts.missed, total: r.total,
      next: next && { id: next.id, week: next.week, day: next.day, title: next.title, date: next.date, status: next.status }, last_workout_at: r.last_workout_at, days_idle: idle,
      week, missed_streak: week.missed_streak, behind: week.missed_streak >= BEHIND_STREAK, teams: teamsOf.get(r.id) ?? [],
      membership: access.status, app_open: access.open, complete, quiet: !complete && r.total > 0 && access.open && idle >= QUIET_DAYS };
  });
}

// ---- Logged workouts ----
// A log whose program or workout was deleted reads from what was kept on it (program_deleted says so; program_id is empty).
const LOG_COLS = `l.id, l.client_id, c.name AS client_name, l.workout_id, COALESCE(w.title, l.workout_title) AS workout_title, COALESCE(w.week, l.workout_week) AS week,
  COALESCE(w.day, l.workout_day) AS day, pr.id AS program_id, COALESCE(pr.name, l.program_name) AS program_name, (w.id IS NULL) AS program_deleted,
  l.notes, l.rpe, l.completed_at, l.started_at, l.edited_at, l.session_id,
  CASE WHEN w.id IS NULL THEN (SELECT COUNT(*) FROM json_each(COALESCE(l.exercises_snapshot, '[]')) j WHERE json_extract(j.value, '$.done'))
    ELSE (SELECT COUNT(*) FROM exercise_logs x WHERE x.workout_log_id = l.id) END AS exercises_logged,
  CASE WHEN w.id IS NULL THEN json_array_length(COALESCE(l.exercises_snapshot, '[]'))
    ELSE (SELECT COUNT(*) FROM workout_exercises we WHERE we.workout_id = l.workout_id) END AS exercises_total,
  (SELECT COUNT(*) FROM workout_sets s WHERE s.workout_log_id = l.id) AS sets`;
const LOG_FROM = 'FROM workout_logs l JOIN clients c ON c.id = l.client_id LEFT JOIN workouts w ON w.id = l.workout_id LEFT JOIN programs pr ON pr.id = w.program_id';
// Minutes from the first set to Finish, when that looks like a real session.
const minutesOf = (l) => {
  if (!l.started_at) return null;
  const m = Math.round((Date.parse(l.completed_at) - Date.parse(l.started_at)) / 60000);
  return m >= 1 && m <= 240 ? m : null;
};
// New bests in a logged workout: the heaviest set of an exercise beats every earlier workout of that athlete.
export function bestsOf(ctx, logId) {
  return ctx.db.all(`SELECT s.exercise_name AS name, MAX(s.weight) AS weight,
      (SELECT MAX(s2.weight) FROM workout_sets s2 JOIN workout_logs l2 ON l2.id = s2.workout_log_id
        WHERE l2.client_id = l.client_id AND s2.exercise_id = s.exercise_id AND s2.weight > 0 AND l2.id != l.id AND l2.completed_at <= l.completed_at) AS previous
    FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id WHERE s.workout_log_id = ? AND s.weight > 0 AND s.exercise_id IS NOT NULL
    GROUP BY s.exercise_id ORDER BY MIN(s.rowid)`, logId).filter((b) => b.previous != null && b.weight > b.previous);
}
const shapeLog = (ctx, l) => ({ ...l, program_deleted: !!l.program_deleted, source: l.session_id ? 'screen' : 'app', minutes: minutesOf(l), bests: l.sets ? bestsOf(ctx, l.id) : [] });

// Completed workouts, newest first: effort, sets, new bests, notes. Archived clients are left out of the feed across
// clients (a client's own page still lists theirs).
export function listCompletions(ctx, { clientId, programId, since, limit = 50 } = {}) {
  const where = [], params = [];
  if (clientId) { where.push('l.client_id = ?'); params.push(clientId); } else where.push('c.archived_at IS NULL');
  if (programId) { where.push('pr.id = ?'); params.push(programId); }
  if (since) { where.push('l.completed_at >= ?'); params.push(since); }
  return ctx.db.all(
    `SELECT ${LOG_COLS} ${LOG_FROM}
     WHERE ${where.join(' AND ')} ORDER BY l.completed_at DESC, l.rowid DESC LIMIT ?`, ...params, limit).map((l) => shapeLog(ctx, l));
}
// The Programs page: workouts logged this week, who is on a program, who needs a check-in, who finished, and the feed.
export function programsActivity(ctx, { programId, days = 14 } = {}) {
  const progress = clientProgress(ctx, { programId });
  const since = new Date(Date.parse(ctx.now()) - days * 86400000).toISOString();
  const wk = progress[0]?.week ? { start: progress[0].week.start, end: progress[0].week.end } : weekOf(localToday(ctx));
  return {
    recent: listCompletions(ctx, { programId, since, limit: 40 }),
    logged_7d: ctx.db.get(`SELECT COUNT(*) AS n FROM workout_logs l JOIN clients c ON c.id = l.client_id JOIN workouts w ON w.id = l.workout_id
      WHERE c.archived_at IS NULL AND l.completed_at >= ? ${programId ? 'AND w.program_id = ?' : ''}`, WEEK_AGO(ctx), ...(programId ? [programId] : [])).n,
    on_programs: progress.length,
    quiet: progress.filter((a) => a.quiet).sort((a, b) => b.days_idle - a.days_idle),
    complete: progress.filter((a) => a.complete),
    // The roster this week (the training calendar): every athlete on a program, behind first, with the week's totals.
    week: { ...wk, planned: progress.reduce((t, a) => t + a.week.planned, 0), done: progress.reduce((t, a) => t + a.week.done, 0), missed: progress.reduce((t, a) => t + a.week.missed, 0),
      behind: progress.filter((a) => a.behind).length, on_pace: progress.filter((a) => a.week.planned > 0 && a.week.missed === 0 && !a.behind).length },
    athletes: [...progress].sort((a, b) => (b.behind - a.behind) || (b.missed_streak - a.missed_streak) || (b.week.missed - a.week.missed) || a.name.localeCompare(b.name))
      .map((a) => ({ id: a.id, name: a.name, athlete_id: a.athlete_id, program_id: a.program_id, program_name: a.program_name, teams: a.teams, week: a.week, missed_streak: a.missed_streak, behind: a.behind, next: a.next, last_workout_at: a.last_workout_at, app_open: a.app_open, complete: a.complete })),
    behind: progress.filter((a) => a.behind).sort((a, b) => b.missed_streak - a.missed_streak).map((a) => ({ id: a.id, name: a.name, program_name: a.program_name, missed_streak: a.missed_streak, week: a.week, teams: a.teams }))
  };
}

// ---- Set-by-set logging ----
// Sets to log come from the slot's fields (rx.js parseRx): "3 × 8-10", "4 × 5/side" count the low end; time, distance
// and "max" are sets the athlete ticks without a rep count.
const MAX_WEIGHT = 2000, MAX_REPS = 500;
export const REOPEN_HOURS = 2;
export const SET_NOTE_MAX = 200;   // an athlete's note on one set
// The slots of a workout with the exercise each one logs as: the plan's, or the one a coach swapped in for this athlete.
function workoutItems(ctx, workoutId, clientId = null) {
  const items = ctx.db.all('SELECT we.id, we.exercise_id, e.name FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id WHERE we.workout_id = ? ORDER BY we.position', workoutId);
  const swaps = clientId ? swapsFor(ctx, clientId, workoutId) : null;
  return swaps?.size ? items.map((i) => { const sw = swaps.get(i.id); return sw ? { ...i, exercise_id: sw.exercise_id, name: sw.name } : i; }) : items;
}
// Version 56: the exercises a coach swapped for this athlete in one workout, by slot (services/live.js writes them).
export function swapsFor(ctx, clientId, workoutId) {
  const rows = ctx.db.all(`SELECT s.id, s.workout_exercise_id, s.reason, s.created_by, s.by_kind, s.created_at, e.id AS exercise_id, e.name, e.video_url, e.poster_url, e.instructions, e.category
    FROM exercise_swaps s JOIN exercises e ON e.id = s.exercise_id JOIN workout_exercises we ON we.id = s.workout_exercise_id WHERE s.client_id = ? AND we.workout_id = ?`, clientId, workoutId);
  return new Map(rows.map((r) => [r.workout_exercise_id, r]));
}
// A slot as this athlete does it: the swapped-in exercise takes the slot's sets and reps; a weight from a tested max
// doesn't carry over (it belonged to the other lift), but a percent of the slot's own max does (it reads the swapped-in
// exercise's max), and `swapped` says what it replaced and why.
export function slotFor(x, swap) {
  if (!swap) return x;
  return { ...x, exercise_id: swap.exercise_id, name: swap.name, video_url: swap.video_url, poster_url: swap.poster_url, instructions: swap.instructions, category: swap.category,
    ...(x.load_test === OWN_MAX ? {} : { load_test: null, load_pct: null }), swapped: { id: swap.id, from: x.name, reason: swap.reason, by: swap.created_by, by_kind: swap.by_kind ?? 'coach' } };
}
const blank = (x) => x === undefined || x === null || x === '';

// Reads what an athlete logged for one workout: exercise_ids ticked, sets (workout_exercise_id, set_no, weight, reps),
// effort (rpe 1-10), notes, and when they started and finished (the phone's clock, kept only when it makes sense: a
// workout saved offline is sent later but counts on the day it was done). Used by the app and the weight-room screen.
export function readLog(ctx, workoutId, body = {}, clientId = null) {
  const items = workoutItems(ctx, workoutId, clientId), byId = new Map(items.map((i) => [i.id, i]));
  if (body.exercise_ids !== undefined && !Array.isArray(body.exercise_ids)) throw badRequest('exercise_ids must be a list.');
  if (body.sets !== undefined && body.sets !== null && !Array.isArray(body.sets)) throw badRequest('sets must be a list.');
  const ids = new Set();
  for (const x of body.exercise_ids ?? []) {
    if (!byId.has(String(x))) throw badRequest('exercise_ids contains exercises that are not in this workout.');
    ids.add(String(x));
  }
  const sets = [], seen = new Set();
  for (const [i, s] of (body.sets ?? []).entries()) {
    const item = byId.get(String(s?.workout_exercise_id ?? ''));
    if (!item) throw badRequest(`Set ${i + 1}: that exercise isn't in this workout.`);
    const n = Number(s.set_no);
    if (!Number.isInteger(n) || n < 1 || n > MAX_SETS) throw badRequest(`${item.name}: sets are numbered 1 to ${MAX_SETS}.`);
    if (seen.has(`${item.id}:${n}`)) throw badRequest(`${item.name}: set ${n} is in the list twice.`);
    seen.add(`${item.id}:${n}`);
    let weight = null, reps = null;
    if (!blank(s.weight)) {
      weight = Number(s.weight);
      if (!Number.isFinite(weight) || weight < 0 || weight > MAX_WEIGHT) throw badRequest(`${item.name}, set ${n}: enter a weight from 0 to ${MAX_WEIGHT} lb, or leave it blank.`);
      weight = Math.round(weight * 10) / 10;
    }
    if (!blank(s.reps)) {
      reps = Number(s.reps);
      if (!Number.isInteger(reps) || reps < 0 || reps > MAX_REPS) throw badRequest(`${item.name}, set ${n}: enter reps as a whole number from 0 to ${MAX_REPS}, or leave it blank.`);
    }
    // Version 99: the optional extras an athlete may track on a set, how hard it was and a few words of their own.
    let setRpe = null;
    if (!blank(s.rpe)) {
      setRpe = Number(s.rpe);
      if (!Number.isFinite(setRpe) || setRpe < 1 || setRpe > 10 || (setRpe * 2) % 1 !== 0) throw badRequest(`${item.name}, set ${n}: rate the set from 1 to 10 (halves are fine), or leave it blank.`);
    }
    const setNote = blank(s.note) ? null : v.str(s.note, `${item.name}, set ${n} note`, { max: SET_NOTE_MAX, optional: true }) || null;
    sets.push({ item, set_no: n, weight, reps, rpe: setRpe, note: setNote });
    ids.add(item.id);
  }
  let rpe = null;
  if (!blank(body.rpe)) {
    rpe = Number(body.rpe);
    if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) throw badRequest('Rate how hard it was from 1 to 10, or leave it blank.');
  }
  const now = Date.parse(ctx.now());
  const when = (x) => { if (blank(x)) return null; const t = Date.parse(String(x)); return Number.isNaN(t) ? null : t; };
  let finished = when(body.finished_at);
  if (finished == null || finished > now + 5 * 60000 || finished < now - 72 * 3600000) finished = now;
  let started = when(body.started_at);
  if (started != null && (started > finished || started < finished - 6 * 3600000)) started = null;
  return { ids: [...ids], sets, rpe, notes: v.str(body.notes, 'notes', { max: 2000, optional: true }), total: items.length,
    completed_at: new Date(finished).toISOString(), started_at: started == null ? null : new Date(started).toISOString() };
}
export function saveSets(ctx, logId, data) {
  for (const x of data.ids) ctx.db.run('INSERT OR IGNORE INTO exercise_logs (workout_log_id, workout_exercise_id) VALUES (?, ?)', logId, x);
  for (const s of data.sets) {
    ctx.db.run('INSERT INTO workout_sets (id, workout_log_id, workout_exercise_id, exercise_id, exercise_name, set_no, weight, reps, created_at, rpe, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      newId('set'), logId, s.item.id, s.item.exercise_id, s.item.name, s.set_no, s.weight, s.reps, ctx.now(), s.rpe ?? null, s.note ?? null);
  }
}
const setsOf = (ctx, logId) => ctx.db.all('SELECT workout_exercise_id, set_no, weight, reps, rpe, note FROM workout_sets WHERE workout_log_id = ? ORDER BY workout_exercise_id, set_no', logId);

// The most recent workout with sets for this exercise, and the heaviest weight ever logged for it.
function lastTime(ctx, clientId, exerciseId) {
  const l = ctx.db.get(`SELECT l.id, l.completed_at FROM workout_logs l JOIN workout_sets s ON s.workout_log_id = l.id
    WHERE l.client_id = ? AND s.exercise_id = ? ORDER BY l.completed_at DESC, l.rowid DESC LIMIT 1`, clientId, exerciseId);
  if (!l) return null;
  return { date: l.completed_at, sets: ctx.db.all('SELECT set_no, weight, reps FROM workout_sets WHERE workout_log_id = ? AND exercise_id = ? ORDER BY set_no', l.id, exerciseId) };
}
// One exercise over time for one athlete (the logger's History, owner's ask: track what they did): the latest sessions
// with it, newest first, each set by set with its heaviest set, its best estimated one-rep max (the owner's rep table, sets of 1 to 12
// reps with a weight) and the pounds moved, and the bests across everything they ever logged. Nothing is stored.
export const HISTORY_SESSIONS = 12;
export function exerciseHistory(ctx, client, exerciseId) {
  const table = repTable(ctx);
  const e1rmOf = (s) => { const e = repEstimate(table, s.weight, s.reps); return e == null ? null : Math.round(e); };
  const ex = ctx.db.get('SELECT id, name FROM exercises WHERE id = ?', String(exerciseId ?? ''));
  if (!ex) throw notFound('Exercise');
  const logs = ctx.db.all(`SELECT l.id, l.completed_at, COALESCE(w.title, l.workout_title) AS workout_title, COALESCE(p.name, l.program_name) AS program_name
    FROM workout_logs l LEFT JOIN workouts w ON w.id = l.workout_id LEFT JOIN programs p ON p.id = w.program_id
    WHERE l.client_id = ? AND EXISTS (SELECT 1 FROM workout_sets s WHERE s.workout_log_id = l.id AND s.exercise_id = ?)
    ORDER BY l.completed_at DESC, l.rowid DESC LIMIT ?`, client.id, ex.id, HISTORY_SESSIONS);
  const sessions = logs.map((l) => {
    const sets = ctx.db.all('SELECT set_no, weight, reps, rpe, note FROM workout_sets WHERE workout_log_id = ? AND exercise_id = ? ORDER BY set_no', l.id, ex.id)
      .map(({ rpe, note, ...s }) => ({ ...s, ...(rpe != null ? { rpe } : {}), ...(note ? { note } : {}) }));
    const weights = sets.map((s) => s.weight).filter((w) => w > 0), ests = sets.map(e1rmOf).filter((x) => x != null);
    return { log_id: l.id, date: l.completed_at, workout: l.workout_title, program: l.program_name, sets,
      top_weight: weights.length ? Math.max(...weights) : null, e1rm: ests.length ? Math.max(...ests) : null,
      volume_lb: Math.round(sets.reduce((t, s) => t + (s.weight != null && s.reps != null ? s.weight * s.reps : 0), 0)) };
  });
  const all = ctx.db.all(`SELECT s.weight, s.reps, l.completed_at FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id
    WHERE l.client_id = ? AND s.exercise_id = ? AND s.weight > 0`, client.id, ex.id);
  const pick = (score) => all.reduce((best, s) => { const v = score(s); return v != null && (!best || v > best.value) ? { value: v, weight: s.weight, reps: s.reps, date: s.completed_at } : best; }, null);
  const count = ctx.db.get(`SELECT COUNT(DISTINCT l.id) AS n FROM workout_logs l JOIN workout_sets s ON s.workout_log_id = l.id WHERE l.client_id = ? AND s.exercise_id = ?`, client.id, ex.id).n;
  return { exercise_id: ex.id, name: ex.name, times: count, sessions,
    best: { weight: pick((s) => s.weight), e1rm: pick(e1rmOf), volume_set: pick((s) => (s.reps != null ? Math.round(s.weight * s.reps) : null)) } };
}
const bestWeight = (ctx, clientId, exerciseId) => ctx.db.get(`SELECT MAX(s.weight) AS w FROM workout_sets s JOIN workout_logs l ON l.id = s.workout_log_id
  WHERE l.client_id = ? AND s.exercise_id = ? AND s.weight > 0`, clientId, exerciseId).w ?? null;

// ---- Client app ----
// A finished workout can be reopened (edited and saved again) by the athlete: only their latest one, for 2 hours.
function reopenBlock(ctx, clientId, l) {
  const latest = ctx.db.get('SELECT id FROM workout_logs WHERE client_id = ? ORDER BY completed_at DESC, rowid DESC LIMIT 1', clientId);
  if (latest?.id !== l.id) return 'Only your most recent workout can be reopened.';
  if (Date.parse(ctx.now()) - Date.parse(l.completed_at) > REOPEN_HOURS * 3600000) return `Workouts can be reopened for ${REOPEN_HOURS} hours after you finish. Put anything you missed in a note next time.`;
  return null;
}
function recentLogs(ctx, clientId, limit = 10) {
  return ctx.db.all(`SELECT ${LOG_COLS} ${LOG_FROM}
    WHERE l.client_id = ? ORDER BY l.completed_at DESC, l.rowid DESC LIMIT ?`, clientId, limit)
    .map(({ client_id, client_name, session_id, started_at, ...l }) => ({ ...l, program_deleted: !!l.program_deleted, on_screen: !!session_id, minutes: minutesOf({ ...l, started_at }) }));
}
function reopenId(ctx, clientId) {
  const l = ctx.db.get('SELECT * FROM workout_logs WHERE client_id = ? ORDER BY completed_at DESC, rowid DESC LIMIT 1', clientId);
  return l && l.workout_id && !reopenBlock(ctx, clientId, l) ? l.id : null;      // a removed workout can't be reopened
}
// One exercise as the app shows it: today's weight from a tested max, sets and reps to log, last time and best weight.
// One exercise as the app shows it: the plan, today's weight (lighter on a rough day), an easy day's sets taken off
// (never below one), and the coach-approved steps for this athlete on top (progression.js).
// minimum: a minimum week (adapt.js) halves the sets, never below one, before an easy day's cut.
// game: the game-week colour of the day (gameweek.js): 'minus_one' on a yellow day, 'half' on a red one; the deeper of
// it and the minimum week applies, never both.
// The max on file for an exercise, as the app shows it on each card ("This is my max"), or null.
function myMax(ctx, clientId, exerciseId) {
  const m = exerciseMaxFor(ctx, clientId, exerciseId, { parentView: true });
  return m ? { id: m.id, value: m.value, date: m.date, kind: m.kind, source_text: m.source_text, ...(m.from ? { from: m.from } : {}), own: !!m.own } : null;
}
export function appExercise(ctx, clientId, x0, readiness, swaps = null, { minimum = false, game = null } = {}) {
  const x = slotFor(x0, swaps?.get(x0.id));
  const drop = readiness?.drop ?? 0, setsOff = readiness?.sets_off ?? 0;
  const rx = parseRx(x);
  const step = appliedFor(ctx, clientId, x.exercise_id);
  const load = loadFor(ctx, clientId, x, { visibleOnly: true, drop });
  if (load && load.lb != null && step?.weight_lb) { load.lb = Math.max(5, load.lb + step.weight_lb); load.text = `${load.lb} lb (${load.text.replace(/^\d+ lb \((.*)\)$/, '$1')}, ${step.weight_lb > 0 ? '+' : ''}${step.weight_lb} lb from your progression)`; }
  const full = Math.min(MAX_SETS, rx.sets + (step?.sets ?? 0));
  const planned = Math.min(minimum ? Math.max(1, Math.ceil(full / 2)) : full, gameCutSets(full, game));
  const targetSets = Math.max(1, planned - setsOff);
  return { ...x, load, target_sets: targetSets, ...(targetSets < full ? { planned_sets: full } : {}), ...(minimum ? { minimum_week: true } : {}), ...(game && gameCutSets(full, game) < full ? { game_cut: game } : {}), target_reps: rx.reps == null ? null : Math.max(1, rx.reps + (step?.reps ?? 0)),
    progression: step, last: lastTime(ctx, clientId, x.exercise_id), best_weight: bestWeight(ctx, clientId, x.exercise_id), my_max: myMax(ctx, clientId, x.exercise_id) };
}

// The athlete's active program and the workouts left in it (the next one is what the app opens on).
// Since version 62 every workout has a date on the athlete's calendar: `left` is what isn't logged yet, in date order, and
// `next` is what the app opens on (today's workout, else the earliest one missed, else the next one coming up).
export function nextWorkoutFor(ctx, clientId, load = (id) => getProgram(ctx, id)) {
  const a = ctx.db.get('SELECT * FROM assignments WHERE client_id = ? AND active = 1', clientId);
  if (!a) return null;
  const program = load(a.program_id);
  const calendar = datedWorkouts(ctx, a, program);
  const byId = new Map(program.workouts.map((w) => [w.id, w]));
  const dated = (item) => ({ ...byId.get(item.id), date: item.date, status: item.status, moved: item.moved });
  const left = calendar.workouts.filter((w) => w.status !== 'done' && w.status !== 'skipped' && w.status !== 'unpublished').map(dated);
  const pick = pickNext(calendar.workouts, calendar.today);
  return { assignment: a, program, left, next: pick ? dated(pick) : null, calendar };
}
// Today's workout, not yet logged, for the morning push reminder (push.js): { title, program, exercises } or null.
export function workoutToday(ctx, clientId) {
  const own = nextWorkoutFor(ctx, clientId);
  const w = own?.calendar.workouts.find((x) => x.status === 'today');
  return w ? { title: w.title, program: own.program.name, exercises: w.exercises } : null;
}
// Form checks asked in the plan (workout_exercises.form_check): whether this athlete has sent one for each such slot
// (any clip that finished uploading; the coach may not have answered yet).
function withAsks(ctx, clientId, exercises) {
  const asked = exercises.filter((x) => x.form_check);
  if (!asked.length) return exercises;
  const sent = new Set(ctx.db.all(`SELECT DISTINCT workout_exercise_id FROM form_checks WHERE client_id = ? AND status != 'uploading' AND workout_exercise_id IN (${asked.map(() => '?').join(', ')})`, clientId, ...asked.map((x) => x.id)).map((r) => r.workout_exercise_id));
  return exercises.map((x) => (x.form_check ? { ...x, form_check: true, form_check_sent: sent.has(x.id) } : { ...x, form_check: false }));
}
// The swaps the coach listed for a slot's planned exercise, for the app's "Can't do this today?".
function alternativesFor(ctx, x) {
  return ctx.db.all(`SELECT a.id, a.alt_exercise_id AS exercise_id, e.name, a.tag, a.note FROM exercise_alternatives a JOIN exercises e ON e.id = a.alt_exercise_id WHERE a.exercise_id = ? ORDER BY e.name COLLATE NOCASE`, x.exercise_id)
    .map((a) => ({ ...a, tag_label: ALT_TAGS[a.tag] ?? a.tag }));
}
// What the start-up questions (startup.js) mean for the home screen: with no program, whether to ask them, and what
// to say while a coach is choosing.
const NO_PROGRAM_TEXT = { no_match: 'Your answers are with your coach. They\'re picking the right program for you.', suggested: 'Your answers are with your coach. They\'re picking the right program for you.', coach: 'Your coach is building your program. Check back soon.' };
function startupState(ctx, clientId, hasProgram) {
  const profile = trainingProfile(ctx, clientId);
  const gear = profile?.equipment_answered ? { trains_at: profile.trains_at, equipment: profile.equipment, labels: profile.equipment_labels } : null;
  // A program bought online (the sales page, version 72) comes with no answers yet: the app asks where they train and
  // what gear they have, so the first workout already fits.
  const bought = hasProgram && !profile && !!ctx.db.get(`SELECT b.id FROM purchases b JOIN assignments a ON a.client_id = b.client_id AND a.program_id = b.item_id AND a.active = 1 WHERE b.client_id = ? AND b.item_kind = 'program' AND b.status IN ('active', 'trial')`, clientId);
  return { ask_gear: bought, profile: profile ? { goal: profile.goal, goal_label: profile.goal_label, experience: profile.experience, days_per_week: profile.days_per_week, training_days: profile.training_days, trains_at: profile.trains_at, equipment: profile.equipment, outcome: profile.outcome, answered_at: profile.answered_at } : null,
    gear, needed: !hasProgram && !profile, message: hasProgram ? null : NO_PROGRAM_TEXT[profile?.outcome] ?? (profile ? NO_PROGRAM_TEXT.suggested : 'Answer a few questions and your first program is ready.') };
}
// at: 'home' when a "both" athlete says they're training at home today (the gear swaps apply).
// The athlete's workout settings (version 99, owner's ask: "a settings feature for them to toggle the effort and notes
// on"): what they record on a set beyond weight and reps. Kept on the profile, so it follows them to any phone.
export function logSettings(ctx, clientId) {
  const r = ctx.db.get('SELECT track_set_rpe, track_set_note FROM clients WHERE id = ?', clientId);
  return { effort: !!r?.track_set_rpe, notes: !!r?.track_set_note };
}
export function setLogSettings(ctx, client, body = {}) {
  const cur = logSettings(ctx, client.id);
  const flag = (key) => { if (body[key] === undefined) return cur[key]; if (typeof body[key] !== 'boolean') throw badRequest(`${key} must be true or false.`); return body[key]; };
  const next = { effort: flag('effort'), notes: flag('notes') };
  ctx.db.run('UPDATE clients SET track_set_rpe = ?, track_set_note = ? WHERE id = ?', next.effort ? 1 : 0, next.notes ? 1 : 0, client.id);
  return next;
}
export function clientHome(ctx, client, { at = null } = {}) {
  const access = appAccess(ctx, client);
  const base = { client: { id: client.id, name: client.name, first_name: client.name.split(' ')[0] }, membership: access.status, notices_unseen: unseenNotices(ctx, client.id), log_settings: logSettings(ctx, client.id) };
  if (!access.open) return { ...base, locked: true, message: access.message };
  const history = recentLogs(ctx, client.id), reopen_id = reopenId(ctx, client.id);
  const own = nextWorkoutFor(ctx, client.id);
  if (!own) { const st = startupState(ctx, client.id, false); return { ...base, locked: false, program: null, history, reopen_id, upcoming: [], startup: st, message: st.message }; }
  const { program, left, next, calendar } = own;
  const readiness = next ? readinessToday(ctx, client.id) : null;
  const { dates, moves, ...cal } = calendar;
  return {
    ...base, locked: false,
    program: { id: program.id, name: program.name, weeks: program.weeks },
    progress: { completed: cal.counts.done, total: cal.counts.total, missed: cal.counts.missed, skipped: cal.counts.skipped },
    readiness,
    startup: startupState(ctx, client.id, true),
    adjustments: adjustmentsFor(ctx, client.id),   // a minimum week in force, and what the adaptive plan changed this week (adapt.js)
    week: weekStrip(ctx, client.id),               // this week's planned, done, sets and the run of clean weeks (weekly.js)
    weekly_note: weeklyNoteFor(ctx, client.id),    // the coach's note for the week, once sent
    games: gameSummary(ctx, client.id),            // the game-week helper: the next game, today's advice, suggestions (gameweek.js)
    workout: next && appWorkout(ctx, client.id, next, readiness, { at }),
    upcoming: left.filter((w) => w.id !== next?.id).slice(0, 3).map((w) => ({ id: w.id, week: w.week, day: w.day, title: w.title, date: w.date, status: w.status, exercises: w.exercises.map((x) => x.name) })),
    calendar: cal,
    history, reopen_id,
    message: next ? null : !calendar.published ? `Your next workout opens ${calendar.published_from === '9999-12-31' ? 'when your coach releases it' : `on ${calendar.published_from}`}.` : 'Program complete. Your coach will set your next block.'
  };
}
// A workout as the athlete does it today: each exercise with their weight, steps, swaps and form-check asks.
function appWorkout(ctx, clientId, w, readiness, { at = null } = {}) {
  const swaps = equipmentSwaps(ctx, clientId, w, swapsFor(ctx, clientId, w.id), { at });   // the gear the athlete has at home (startup.js)
  const minimum = !!activeMinimum(ctx, clientId);
  const gameDay = gameCutFor(ctx, clientId, w.date ?? localToday(ctx));   // the day's colour from the athlete's games (gameweek.js)
  const items = w.exercises.map((x) => ({ ...appExercise(ctx, clientId, x, readiness, swaps, { minimum, game: gameDay?.cut ?? null }), alternatives: alternativesFor(ctx, x) }));
  const cues = cuesFor(ctx, items.map((x) => x.exercise_id));   // the coach's recorded cue and clip for the exercise they do (cues.js)
  return { ...w, game_day: gameDay, exercises: withAsks(ctx, clientId, items.map((x) => ({ ...x, cue: cues.get(x.exercise_id) ?? null }))) };
}
// A workout the athlete picked on the calendar (a missed one, or a day ahead) instead of the one the app opened on.
export function openWorkout(ctx, client, workoutId, { at = null } = {}) {
  const access = appAccess(ctx, client);
  if (!access.open) throw conflict(access.message);
  const own = nextWorkoutFor(ctx, client.id);
  if (!own) throw conflict('You aren\'t on a program right now.');
  const item = own.calendar.workouts.find((w) => w.id === String(workoutId));
  if (!item) throw notFound('That workout in your program');
  if (item.status === 'done') throw Object.assign(conflict('You already logged this workout. It\'s under Finished workouts.'), { details: { log_id: item.log_id } });
  if (item.removed) throw conflict('Your coach took this workout off your plan.');   // version 101
  const w = own.program.workouts.find((x) => x.id === item.id);
  return appWorkout(ctx, client.id, { ...w, date: item.date, status: item.status, moved: item.moved }, readinessToday(ctx, client.id), { at });
}

// What the done screen shows.
function finishedSummary(ctx, logId, extra = {}) {
  const l = ctx.db.get(`SELECT ${LOG_COLS} ${LOG_FROM} WHERE l.id = ?`, logId);
  return { id: l.id, title: l.workout_title, week: l.week, day: l.day, program_name: l.program_name, exercises_logged: l.exercises_logged, exercises_total: l.exercises_total,
    sets: l.sets, rpe: l.rpe, notes: l.notes, minutes: minutesOf(l), bests: bestsOf(ctx, l.id), completed_at: l.completed_at, reopen_hours: REOPEN_HOURS, ...extra };
}
// The summary the app shows after Finish (owner's ask: "a summary page of everything they did from that workout"): every
// exercise of the workout with the sets logged (weight and reps), whether it was done, and the totals: exercises done, sets,
// reps, and the weight lifted (weight × reps, in pounds, over the sets that had both).
function finishDetail(ctx, client, logId) {
  const d = logDetail(ctx, client, logId);
  const sets = d.exercises.flatMap((x) => x.sets);
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    exercises: d.exercises.map((x) => ({ id: x.id, name: x.name, prescription: x.prescription, done: x.done, ...(x.removed ? { removed: true } : {}), ...(x.swapped_from ? { swapped_from: x.swapped_from } : {}), sets: x.sets })),
    totals: { exercises_done: d.exercises.filter((x) => x.done).length, exercises_total: d.exercises.filter((x) => !x.removed).length, sets: sets.length, reps: sets.reduce((t, s) => t + n(s.reps), 0),
      tonnage_lb: Math.round(sets.reduce((t, s) => t + (s.weight != null && s.reps != null ? n(s.weight) * n(s.reps) : 0), 0)) }
  };
}
const finishedFull = (ctx, client, logId, extra = {}) => ({ ...finishedSummary(ctx, logId, extra), ...finishDetail(ctx, client, logId) });
function announce(ctx, client, logId) {
  const f = finishedSummary(ctx, logId);
  const l = ctx.db.get('SELECT workout_id, session_id FROM workout_logs WHERE id = ?', logId);
  emit(ctx, 'workout.completed', { workout_log_id: logId, client_id: client.id, client_name: client.name, workout_id: l.workout_id, workout_title: f.title, program_name: f.program_name,
    exercises_logged: f.exercises_logged, exercises_total: f.exercises_total, sets: f.sets, effort: f.rpe, minutes: f.minutes, bests: f.bests, notes: f.notes, ...(l.session_id ? { session_id: l.session_id } : {}) });
}

// Finish a workout from the app: the exercises done, every set, effort and a note, saved together. request_id (made by
// the phone for each Finish) makes a resend (a second tap, or a workout saved offline and sent again) return the first
// save instead of logging twice. If the athlete already logged it on the weight-room screen, the sets join that log.
export function completeWorkout(ctx, client, workoutId, body = {}) {
  // A resend of a Finish the server already has returns that save, even if access changed in between (nothing is written).
  const requestId = v.str(body.request_id, 'request_id', { max: 80, optional: true });
  if (requestId) {
    const first = ctx.db.get('SELECT id FROM workout_logs WHERE client_id = ? AND request_id = ?', client.id, requestId);
    if (first) return { id: first.id, repeat: true, finished: finishedFull(ctx, client, first.id), next: clientHome(ctx, client) };
  }
  const access = appAccess(ctx, client);
  if (!access.open) throw conflict(access.message);
  const a = ctx.db.get('SELECT * FROM assignments WHERE client_id = ? AND active = 1', client.id);
  if (!a) throw conflict('You aren\'t on a program right now, so this workout couldn\'t be saved. Tell your coach what you did.');
  const w = ctx.db.get('SELECT * FROM workouts WHERE id = ? AND program_id = ?', workoutId, a.program_id);
  if (!w) throw conflict('Your coach changed your program, so this workout couldn\'t be saved. Tell your coach what you did.');
  const data = readLog(ctx, workoutId, body, client.id);
  const existing = ctx.db.get('SELECT * FROM workout_logs WHERE assignment_id = ? AND workout_id = ?', a.id, workoutId);
  if (existing) {
    const bare = existing.session_id && existing.rpe == null && !ctx.db.get('SELECT 1 FROM workout_sets WHERE workout_log_id = ?', existing.id);
    if (!bare) throw conflict('This workout is already logged.');
    ctx.db.tx(() => {
      ctx.db.run('UPDATE workout_logs SET notes = COALESCE(?, notes), rpe = ?, started_at = COALESCE(started_at, ?), request_id = COALESCE(request_id, ?) WHERE id = ?', data.notes, data.rpe, data.started_at, requestId, existing.id);
      saveSets(ctx, existing.id, data);
    });
    return { id: existing.id, merged: true, finished: { ...finishedFull(ctx, client, existing.id, { merged: true }), ...maxesAfterLog(ctx, client.id, existing.id) }, next: clientHome(ctx, client) };
  }
  const id = newId('log');
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO workout_logs (id, client_id, assignment_id, workout_id, notes, completed_at, rpe, started_at, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, client.id, a.id, workoutId, data.notes, data.completed_at, data.rpe, data.started_at, requestId);
    saveSets(ctx, id, data);
    announce(ctx, client, id);
  });
  let progressions = [];
  try { progressions = suggestAfterLog(ctx, client, id); } catch (e) { console.error('progression check:', e.message); }   // a suggestion is never worth failing the save
  try { adaptAfterLog(ctx, client.id); } catch (e) { console.error('adaptive plan check:', e.message); }                   // a clean fortnight can offer the next phase (adapt.js)
  const maxes = maxesAfterLog(ctx, client.id, id);
  return { id, finished: { ...finishedFull(ctx, client, id), progressions: progressions.map((p) => ({ exercise_name: p.exercise_name, text: p.text, status: p.status })), ...maxes }, next: clientHome(ctx, client) };
}

// The maxes a logged workout moved (maxes.js raiseFromLog, the owner's rep table): maxes_raised were raised for them,
// new_maxes are raises big enough to ask the athlete first (the done screen's "Save as my max"). Never fails the save.
function maxesAfterLog(ctx, clientId, logId) {
  try { const r = raiseFromLog(ctx, clientId, logId); return { maxes_raised: r.raised, new_maxes: r.held }; }
  catch (e) { console.error('max raise:', e.message); return { maxes_raised: [], new_maxes: [] }; }
}
// Save a reopened workout again: the whole log is replaced with what was sent (sending it twice changes nothing).
export function editLog(ctx, client, logId, body = {}) {
  const access = appAccess(ctx, client);
  if (!access.open) throw conflict(access.message);
  const l = ctx.db.get('SELECT * FROM workout_logs WHERE id = ? AND client_id = ?', String(logId), client.id);
  if (!l) throw notFound('Workout');
  if (!l.workout_id) throw conflict('Your coach removed this workout from your program, so it can\'t be reopened. It stays in your history.');
  const why = reopenBlock(ctx, client.id, l);
  if (why) throw conflict(why);
  const data = readLog(ctx, l.workout_id, body, client.id);
  ctx.db.tx(() => {
    ctx.db.run('DELETE FROM workout_sets WHERE workout_log_id = ?', l.id);
    ctx.db.run('DELETE FROM exercise_logs WHERE workout_log_id = ?', l.id);
    ctx.db.run('UPDATE workout_logs SET notes = ?, rpe = ?, edited_at = ? WHERE id = ?', data.notes, data.rpe, ctx.now(), l.id);
    saveSets(ctx, l.id, data);
  });
  return { id: l.id, finished: finishedFull(ctx, client, l.id, { edited: true }), next: clientHome(ctx, client) };
}

// One finished workout in full, for the athlete who logged it: every exercise, whether it was done, and its sets.
export function logDetail(ctx, client, logId) {
  const l = ctx.db.get(`SELECT ${LOG_COLS} ${LOG_FROM}
    WHERE l.id = ? AND l.client_id = ?`, String(logId), client.id);
  if (!l) throw notFound('Workout');
  const done = new Set(ctx.db.all('SELECT workout_exercise_id FROM exercise_logs WHERE workout_log_id = ?', l.id).map((r) => r.workout_exercise_id));
  const sets = setsOf(ctx, l.id);
  // A deleted workout's exercises come from what was kept on the log, with whether each was done.
  const kept = l.workout_id ? null : (() => { try { return JSON.parse(ctx.db.get('SELECT exercises_snapshot FROM workout_logs WHERE id = ?', l.id).exercises_snapshot || '[]'); } catch { return []; } })();
  if (kept) for (const k of kept) if (k.done) done.add(k.id);
  // A swapped exercise shows as what the athlete did (the sets are under it), with what it replaced.
  const swaps = l.workout_id ? swapsFor(ctx, client.id, l.workout_id) : null;
  const items = tagGroups(kept ?? ctx.db.all(`SELECT we.id, we.prescription, ${SLOT_COLS.map((c) => `we.${c}`).join(', ')}, e.name, e.id AS exercise_id FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id WHERE we.workout_id = ? ORDER BY we.position`, l.workout_id)
    .map((i) => { const { swapped, ...x } = slotFor(i, swaps.get(i.id)); return swapped ? { ...x, swapped_from: swapped.from } : x; }));
  // Sets of exercises the coach has since taken out of the workout still show.
  const gone = ctx.db.all('SELECT DISTINCT workout_exercise_id AS id, exercise_name AS name FROM workout_sets WHERE workout_log_id = ?', l.id).filter((g) => !items.some((i) => i.id === g.id));
  const strip = ({ workout_exercise_id, rpe, note, ...s }) => ({ ...s, ...(rpe != null ? { rpe } : {}), ...(note ? { note } : {}) });   // a set's effort and note only where the athlete recorded one
  const rxOf = (i) => { const r = parseRx(i); return { target_sets: r.sets, target_reps: r.reps }; };
  const slot = (i) => ({ ...Object.fromEntries(SET_FIELDS.map((k) => [k, i[k] ?? null])), details: i.details ?? null, group_tag: i.group_tag ?? null });
  return {
    id: l.id, title: l.workout_title, week: l.week, day: l.day, program_name: l.program_name, completed_at: l.completed_at, rpe: l.rpe, notes: l.notes,
    minutes: minutesOf(l), on_screen: !!l.session_id, bests: bestsOf(ctx, l.id), can_reopen: !!l.workout_id && !reopenBlock(ctx, client.id, l),
    workout_id: l.workout_id, program_deleted: !l.workout_id,
    exercises: [...items.map((i) => ({ id: i.id, exercise_id: i.exercise_id, name: i.name, prescription: i.prescription, ...(i.swapped_from ? { swapped_from: i.swapped_from } : {}), ...slot(i), ...rxOf(i), done: done.has(i.id), sets: sets.filter((s) => s.workout_exercise_id === i.id).map(strip) })),
      ...gone.map((g) => ({ id: g.id, name: g.name, prescription: null, done: true, removed: true, sets: sets.filter((s) => s.workout_exercise_id === g.id).map(strip) }))]
  };
}

// The start of the business's day, for "already logged today" on the weight-room screen.
export const startOfToday = (ctx) => startOfLocalDay(ctx.now(), getSetting(ctx, 'timezone'));
