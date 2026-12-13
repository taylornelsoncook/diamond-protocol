// The rep table (owner's chart, December 13: "judge their maxes based off what they put in their account ... even if it
// is for reps"): reps to failure → percent of a one-rep max. Every estimated max in the app (the max from logged sets,
// History, the weekly note, the monthly report, the max report) reads this one table, so there is one formula.
// The owner's chart has no row for 11 reps; 72.5 sits between 10 (75) and 12 (70). Sets over 12 reps give no estimate.
// The owner may change the percents (PATCH /v1/max-table, setting max_rep_table); 12 rows, each 40 to 100, never
// rising as reps go up, and 1 rep is always 100.
import { badRequest } from '../util.js';

export const MAX_REPS = 12;
export const DEFAULT_TABLE = { 1: 100, 2: 95, 3: 93, 4: 90, 5: 87, 6: 85, 7: 83, 8: 80, 9: 77, 10: 75, 11: 72.5, 12: 70 };
function read(ctx) {
  const raw = ctx.db.get("SELECT value FROM settings WHERE key = 'max_rep_table'")?.value;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
// The table in force: { 1: 100, …, 12: 70 }.
export function repTable(ctx) {
  const own = read(ctx);
  const t = {};
  for (let r = 1; r <= MAX_REPS; r += 1) { const v = Number(own?.[r]); t[r] = Number.isFinite(v) && v > 0 ? v : DEFAULT_TABLE[r]; }
  return t;
}
// The estimate from one set, unrounded, or null (no weight, no reps, or more than 12).
export function estimate(table, weight, reps) {
  const w = Number(weight), r = Number(reps);
  if (!(w > 0) || !Number.isInteger(r) || r < 1 || r > MAX_REPS) return null;
  return (w * 100) / table[r];
}
// The same as SQL over a set row (alias.weight, alias.reps), for MAX(...) in queries. Numbers only: the table is ours.
export function estimateSql(ctx, alias = 's') {
  const t = repTable(ctx);
  return `(${alias}.weight * 100.0 / CASE ${Object.entries(t).map(([r, p]) => `WHEN ${alias}.reps = ${Number(r)} THEN ${Number(p)}`).join(' ')} END)`;
}
export function tableView(ctx) {
  const t = repTable(ctx);
  return { rows: Object.entries(t).map(([reps, pct]) => ({ reps: Number(reps), pct, multiplier: Math.round((100 / pct) * 100) / 100, default_pct: DEFAULT_TABLE[reps] })), custom: !!read(ctx), max_reps: MAX_REPS };
}
// body: { rows: { "2": 95, … } } (any subset), or { reset: true }.
export function saveTable(ctx, body = {}) {
  if (body.reset === true) { ctx.db.run("DELETE FROM settings WHERE key = 'max_rep_table'"); return tableView(ctx); }
  const cur = repTable(ctx);
  const rows = body.rows && typeof body.rows === 'object' ? body.rows : null;
  if (!rows) throw badRequest('Send rows: { "reps": percent }, like { "5": 87 }, or reset: true.');
  for (const [k, v] of Object.entries(rows)) {
    const r = Number(k), p = Number(v);
    if (!Number.isInteger(r) || r < 1 || r > MAX_REPS) throw badRequest(`Reps must be 1 to ${MAX_REPS}.`);
    if (!Number.isFinite(p) || p < 40 || p > 100) throw badRequest(`The percent for ${r} reps must be from 40 to 100.`);
    cur[r] = Math.round(p * 10) / 10;
  }
  if (cur[1] !== 100) throw badRequest('1 rep is the max itself: keep it at 100.');
  for (let r = 2; r <= MAX_REPS; r += 1) if (cur[r] > cur[r - 1]) throw badRequest(`${r} reps can't be a higher percent than ${r - 1} (${cur[r - 1]}).`);
  ctx.db.run("INSERT INTO settings (key, value) VALUES ('max_rep_table', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(cur));
  return tableView(ctx);
}
