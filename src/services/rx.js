// How an exercise in a workout is prescribed: separate fields for sets, reps, tempo, rest, a target RPE and a load the
// coach types, plus the group it belongs to (superset, circuit or block). prescription stays the short text the app,
// the weight-room screen and older integrations show ("3 × 8 @ 135 lb"), built from the fields; text typed on its own
// (an older integration, a program read from a PDF) is split into the fields, the best we can tell. No imports, so the
// database upgrade can use it too.
export const MAX_SETS = 99;   // version 93: was 12 (owner's ask)
export const GROUP_KINDS = { superset: 'Superset', circuit: 'Circuit', block: 'Block' };
export const SET_FIELDS = ['sets', 'reps', 'distance', 'time_seconds', 'tempo', 'rest_seconds', 'target_rpe', 'load_text', 'group_label', 'group_kind', 'note', 'form_check', 'form_check_note'];   // form_check: version 61, the coach asks for a clip; time_seconds: version 93
export const REST_MAX = 1800;
export const TIME_MAX = 3600;   // a set runs up to an hour

// How long a set runs (version 93), typed as "40", "40 sec", "2 min", "1:30" or "1 min 30 sec": the seconds, null for
// nothing, undefined for text that isn't a time.
export function parseTime(text) {
  if (typeof text === 'number') return Number.isInteger(text) ? text : undefined;
  const t = String(text ?? '').trim().toLowerCase();
  if (!t) return null;
  if (/^\d{1,5}$/.test(t)) return Number(t);
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  let secs = 0, rest = t.replace(/,/g, ' ');
  const re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b\.?/g;
  let m, found = false;
  while ((m = re.exec(rest))) { found = true; const n = Number(m[1]); secs += /^h/.test(m[2]) ? n * 3600 : /^m/.test(m[2]) ? n * 60 : n; }
  if (!found || rest.replace(re, '').trim()) return undefined;
  return Math.round(secs);
}
// The time as the coach reads it: "40 sec", "2 min", "1:30", "1 hr".
export function timeText(s) {
  if (s === null || s === undefined) return null;
  if (s < 60) return `${s} sec`;
  if (s % 3600 === 0) return `${s / 3600} hr`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m}:${String(r).padStart(2, '0')}` : `${m} min`;
}

const RX_SPLIT = /^(\d{1,2})\s*(?:×|x|\*|sets?\s+of)\s*(.+)$/i;
// A distance on its own ("20 yd", "40 m", "1.5 mi"): since version 73 it's the distance field, not the reps.
const DISTANCE_ONLY = /^(\d{1,4}(?:\.\d{1,2})?)\s*(yd|yds|yard|yards|m|meter|meters|metre|metres|ft|feet|km|mi|mile|miles)\.?$/i;
const REPS_AND_DISTANCE = /^(.+?)\s*(?:×|x|\*)\s*(\d{1,4}(?:\.\d{1,2})?\s*(?:yd|yds|yard|yards|m|meter|meters|metre|metres|ft|feet|km|mi|mile|miles)\.?)$/i;
export const isDistance = (text) => DISTANCE_ONLY.test(String(text ?? '').trim());
// Reps text that carries a distance ("20 yd", "5 × 20 yd") split into reps and distance.
export function splitDistance(reps) {
  const t = String(reps ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return { reps: null, distance: null };
  if (DISTANCE_ONLY.test(t)) return { reps: null, distance: t };
  const m = REPS_AND_DISTANCE.exec(t);
  if (!m) return { reps: t, distance: null };
  const head = m[1].trim();
  if (/^\d+$/.test(head) && Number(head) > MAX_SETS) return { reps: t, distance: null };   // "20 × 20 yd" is 20 sets, kept as text like splitRx does
  return { reps: head || null, distance: m[2].trim() };
}
// Tempo as four counts, down-pause-up-pause ("3-1-1-0"; X = as fast as possible). Three counts get a 0 on the end;
// "3110", "3 1 1 0" and "3/1/1/0" are read too. Null for nothing, undefined for text that isn't a tempo.
export function normalizeTempo(text) {
  const t = String(text ?? '').trim().toUpperCase();
  if (!t) return null;
  let parts = t.split(/[-\s/:,.]+/).filter(Boolean);
  if (parts.length === 1 && /^[0-9X]{3,4}$/.test(parts[0])) parts = parts[0].split('');
  if (parts.length < 3 || parts.length > 4 || !parts.every((x) => /^(\d{1,2}|X)$/.test(x))) return undefined;
  if (parts.length === 3) parts.push('0');
  return parts.map((x) => (x === 'X' ? 'X' : String(Number(x)))).join('-');
}
const SETS_ONLY = /^(\d{1,2})\s*sets?$/i;
const RPE_IN = /\s*(?:@\s*)?\bRPE\s*(\d{1,2}(?:\.5)?)\s*$/i;
const LOAD_IN = /\s*@\s*([^@]+)$/;

// "3 × 8 @ 135 lb, RPE 8" → { sets: 3, reps: "8", load_text: "135 lb", target_rpe: 8 }. Text that isn't sets × reps
// is kept whole as the reps ("Warm-up 5 min easy"); more than MAX_SETS sets stays text too.
export function splitRx(text) {
  let t = String(text ?? '').replace(/\s+/g, ' ').trim();
  const out = { sets: null, reps: null, distance: null, load_text: null, target_rpe: null };
  if (!t) return out;
  const rpe = RPE_IN.exec(t);
  if (rpe) { const n = Number(rpe[1]); if (n >= 1 && n <= 10) { out.target_rpe = n; t = t.slice(0, rpe.index).replace(/[,;]\s*$/, '').trim(); } }
  const only = SETS_ONLY.exec(t);
  if (only && Number(only[1]) >= 1 && Number(only[1]) <= MAX_SETS) return { ...out, sets: Number(only[1]) };
  const m = RX_SPLIT.exec(t);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= MAX_SETS) { out.sets = Number(m[1]); t = m[2].trim(); }
  const load = LOAD_IN.exec(t);
  if (load && load[1].trim().length <= 40 && load.index > 0) { out.load_text = load[1].trim(); t = t.slice(0, load.index).trim(); }
  const d = splitDistance(t);
  out.reps = d.reps; out.distance = d.distance;
  return out;
}

// The short text: "3 × 8", "3 × 8 @ 135 lb", "3 sets", "4 × 20 yd", "3 × 5 × 20 yd", "Warm-up 5 min"; a time runs
// in place of reps ("3 × 40 sec") or after them ("3 × 8 · 40 sec", "4 × 20 yd · 30 sec").
export function rxText(f) {
  const sets = f.sets ?? null, reps = f.reps ? String(f.reps).trim() : '', distance = f.distance ? String(f.distance).trim() : '';
  const time = f.time_seconds != null ? timeText(f.time_seconds) : '';
  const what = reps || distance ? [reps, distance].filter(Boolean).join(' × ') : time;
  let core = sets && what ? `${sets} × ${what}` : sets ? `${sets} ${sets === 1 ? 'set' : 'sets'}` : what;
  if (time && (reps || distance)) core = `${core} · ${time}`;
  return [core, f.load_text ? `@ ${String(f.load_text).trim()}` : null].filter(Boolean).join(' ');
}
export function restText(s) {
  if (s === null || s === undefined) return null;
  if (s === 0) return 'none';
  if (s < 60) return `${s} sec`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m}:${String(r).padStart(2, '0')}` : `${m} min`;
}
// The details line under the sets: "Tempo 3-1-1 · Rest 90 sec · RPE 8".
export function rxDetails(x) {
  return [x.tempo ? `Tempo ${x.tempo}` : null, x.rest_seconds === 0 ? 'No rest' : x.rest_seconds != null ? `Rest ${restText(x.rest_seconds)}` : null,
    x.target_rpe != null ? `RPE ${x.target_rpe}` : null].filter(Boolean).join(' · ') || null;
}

// Reps to count from the reps text: "8" → 8, "8-10" and "5/side" → the low end, time, distance and "max" → null (the
// athlete ticks each set instead of typing reps).
const TIME_OR_DISTANCE = /\d\s*(s|secs?|seconds?|min|mins|minutes?|yds?|yards?|m|meters?|metres?|ft|feet|km|mi|miles?)\b|:\d|\b(amrap|max)\b/i;
export function repCount(reps) {
  const rest = String(reps ?? '').trim();
  if (!rest || TIME_OR_DISTANCE.test(rest)) return null;
  const r = /^(\d{1,3})(?:\s*(?:-|–|—|to)\s*\d{1,3})?(?:\s*(?:\/\s*(?:side|leg|arm)|(?:each|per)(?:\s+(?:side|leg|arm))?|reps?))?\s*$/i.exec(rest);
  return r ? Number(r[1]) : null;
}
// Sets and reps to log for a slot (a row with the fields, a kept snapshot, or prescription text on its own).
export function parseRx(x) {
  let f = x == null || typeof x === 'string' ? splitRx(x) : x.sets != null || x.reps != null ? x : splitRx(x.prescription);
  const big = f.sets == null ? RX_SPLIT.exec(String(f.reps ?? '').trim()) : null;   // "20 × 3" stayed text: never more than MAX_SETS rows to start with
  if (big) f = { sets: Number(big[1]), reps: big[2] };
  const sets = Math.min(Math.max(Number(f.sets) || 1, 1), MAX_SETS);
  return { sets, reps: repCount(f.reps) };
}
// A1, A2... for exercises sharing a group in one workout, and the details line, in order.
export function tagGroups(list) {
  const n = {};
  for (const x of list) {
    x.details = rxDetails(x);
    if (x.group_label) { n[x.group_label] = (n[x.group_label] ?? 0) + 1; x.group_tag = `${x.group_label}${n[x.group_label]}`; }
    else x.group_tag = null;
  }
  return slotLabels(list);
}
// The label on the left of every exercise of a day, the way programs are written (owner's ask: "number the exercises to
// the left, so when Claude gives me a recommendation I go to exactly that exercise"): every block (a run of exercises
// sharing a group letter) and every exercise on its own takes the next letter of the day in order, and each exercise
// its place in it: A1, A2, B1, C1, C2. Unlike group_tag (a block's letter by its place among the blocks, kept for
// integrations) every exercise has one, so "B1" always names exactly one line of the day.
export function slotLabels(list) {
  let letter = -1, n = 0, prev;
  for (const x of list) {
    const g = x.group_label ?? null;
    if (!g || g !== prev) { letter++; n = 0; }
    prev = g;
    x.label = `${LETTER_RUN[Math.min(letter, LETTER_RUN.length - 1)]}${++n}`;
  }
  return list;
}
const LETTER_RUN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
