// Building a program from a PDF (or a photo of one), or from what a coach types or dictates (Programs → Dictate a
// workout: the same draft, checked the same way). Claude reads the file the way a coach would and fills in a draft
// in the program builder's format: weeks, days, exercises, sets and reps, and a weight as a percent of a tested max
// where the file says so. Nothing is saved from the draft: the coach checks and edits it, chooses a library exercise
// for every line (or adds a new one), and only then saves it, all at once, as a new program or as weeks added to one.
// Exercise names are never matched silently: an exact library name is picked for the coach to see, a close one is only
// suggested (the coach presses Use it), anything else is offered as a new exercise.
// Needs ANTHROPIC_API_KEY (the owner adds it in Render; ANTHROPIC_WORKSPACE_ID beside it when the key isn't inside a workspace). The file goes to Anthropic to be read and nothing else.
import { newId, v, badRequest, notFound, HttpError } from '../util.js';
import { CATEGORIES, LOAD_TESTS, LOAD_KEYS, GROUP_KINDS, getProgram, loadInput, slotFields, insertSlot, rxText, splitRx } from './programs.js';
import { splitDistance, normalizeTempo, slotLabels, MAX_SETS, TIME_MAX } from './rx.js';
import { rateLimit } from './security.js';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;      // Anthropic takes up to 32 MB a request; base64 adds a third
export const MAX_TEXT_CHARS = 20000;                  // dictated or typed: a whole program fits with room to spare
const MAX_IMAGE_BYTES = 3.7 * 1024 * 1024;            // Anthropic's 5 MB image limit counts the base64 text
const MAX_PAGES = 100;
const MAX_LIBRARY_NAMES = 1500;                         // a bigger library isn't listed for Claude; names are matched here
export const DAILY_READS = 150;                                // for the whole business, so a slip can't run up a bill
const MAX_WORKOUTS = 7 * 52, MAX_EXERCISES = 30, MAX_LINES = 1500;
const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'All levels'];
const MODEL = () => process.env.DP_WORKOUT_MODEL || 'claude-opus-5';
const API = () => (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
// The request headers. An Anthropic key made at the organization level (not inside a workspace) is refused unless the
// request names the workspace to bill: ANTHROPIC_WORKSPACE_ID (the owner copies it from console.anthropic.com →
// Settings → Workspaces) goes in the anthropic-workspace-id header; a key made inside a workspace needs nothing.
export function aiHeaders(key) {
  const h = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  const ws = (process.env.ANTHROPIC_WORKSPACE_ID || '').trim().replace(/^["']|["']$/g, '');
  if (ws) h['anthropic-workspace-id'] = ws;
  return h;
}

export const aiReady = (ctx) => !!(ctx.readWorkoutFile || process.env.ANTHROPIC_API_KEY);
export function importStatus(ctx) {
  return { ready: aiReady(ctx), categories: CATEGORIES, levels: LEVELS, load_tests: LOAD_TESTS, max_mb: MAX_FILE_BYTES / 1024 / 1024 };
}

// ---------- The file ----------
const KINDS = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
export function fileBlock(body) {
  const f = body?.file;
  if (!f || typeof f !== 'object') throw badRequest('Choose a PDF of the program, or a photo of it.');
  const name = v.str(f.name, 'file name', { max: 200 });
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
  const type = KINDS[ext];
  if (!type) throw badRequest('Choose a PDF, or a photo (PNG, JPG or WebP). For Word or Pages, save it as a PDF first.');
  let b64 = String(f.data_base64 ?? '');
  if (/\s/.test(b64)) b64 = b64.replace(/\s/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) throw badRequest('That file came through empty. Choose it again.');
  const buf = Buffer.from(b64, 'base64');
  const max = type === 'application/pdf' ? MAX_FILE_BYTES : MAX_IMAGE_BYTES;
  if (buf.length > max) throw badRequest(type === 'application/pdf'
    ? `That PDF is ${(buf.length / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_FILE_BYTES / 1024 / 1024} MB: split it into parts.`
    : `That photo is ${(buf.length / 1024 / 1024).toFixed(1)} MB. The limit is 3.7 MB: take a screenshot of it, or send a smaller size.`);
  if (type === 'application/pdf') {
    if (!buf.subarray(0, 1024).toString('latin1').includes('%PDF')) throw badRequest('That file isn\'t a PDF. Choose the PDF again, or save the program as a PDF first.');
    const text = buf.toString('latin1');
    if (/\/Encrypt\b/.test(text)) throw badRequest('This PDF is password-protected. Save a copy without a password and choose that.');
    const pages = (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
    if (pages > MAX_PAGES) throw badRequest(`That PDF has ${pages} pages. Bring in up to ${MAX_PAGES} pages at a time: split it into parts.`);
  }
  return { name, block: type === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: type, data: b64 } }
    : { type: 'image', source: { type: 'base64', media_type: type, data: b64 } } };
}

// ---------- Asking Claude ----------
// The shape of the draft Claude fills in. Empty text and 0 mean "none" (no nulls to keep the schema simple).
const DRAFT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['is_program', 'program', 'workouts', 'unclear'],
  properties: {
    is_program: { type: 'boolean', description: 'False when the file is not a training program at all.' },
    program: { type: 'object', additionalProperties: false, required: ['name', 'description', 'level'], properties: {
      name: { type: 'string' }, description: { type: 'string' }, level: { type: 'string', enum: [...LEVELS, ''] } } },
    workouts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['week', 'day', 'title', 'exercises'], properties: {
      week: { type: 'integer' }, day: { type: 'integer' }, title: { type: 'string' },
      exercises: { type: 'array', items: { type: 'object', additionalProperties: false,
        required: ['name', 'library_match', 'sets', 'reps', 'distance', 'time_seconds', 'tempo', 'rest_seconds', 'rpe', 'load_text', 'group', 'group_kind', 'load_lift', 'load_pct', 'note', 'check'], properties: {
          name: { type: 'string' }, library_match: { type: 'string' },
          sets: { type: 'integer' }, reps: { type: 'string' }, distance: { type: 'string' }, time_seconds: { type: 'integer' }, tempo: { type: 'string' }, rest_seconds: { type: 'integer' }, rpe: { type: 'number' }, load_text: { type: 'string' },
          group: { type: 'string' }, group_kind: { type: 'string', enum: [...Object.keys(GROUP_KINDS), ''] },
          load_lift: { type: 'string', enum: [...LOAD_KEYS, ''] }, load_pct: { type: 'integer' }, note: { type: 'string' },
          check: { type: 'string', description: 'One short sentence when this exercise needs the coach to check or fix something; "" when it reads clearly.' } } } } } } },
    unclear: { type: 'array', items: { type: 'string' } }
  }
};
function instructions(library, source = 'file') {
  const spoken = source === 'text';
  return `${spoken
    ? 'You turn a coach\'s typed or dictated description of a workout or program into a draft for a youth sports-performance coaching app. The text may be rough speech-to-text: spelled-out numbers ("three by eight"), "times" or "by" for ×, "at" for a load or percent, "super set" or "then" for a superset, and exercise names run together. Read it as a coach would; the coach checks every line before anything is saved, so keep to what they said and never invent exercises, sets, reps or weights.'
    : 'You turn a strength and conditioning program (a PDF or a photo) into a draft for a youth sports-performance coaching app. A coach checks every line before anything is saved, so copy what the file says and never invent exercises, sets, reps or weights.'}`.replace(/\n\n\$/, '') + `

The app's format:

The app's format:
- A program has weeks (1 to 52). Each week has days (1 to 7). Each day is one workout with a short title (for example "Lower body" or "Day 1"). A workout has exercises in order.
- Each exercise has separate fields: sets (a whole number, 1 to 99; 0 when the ${spoken ? 'coach gives' : 'file gives'} none), reps as short text exactly as the file means it ("8", "8-10", "5/side", "max"; "" when none), distance per rep or set when the exercise is run or carried over a distance ("20 yd", "40 m"; "" when none; never put a distance in reps), time_seconds (how long each set runs, in seconds, when the exercise is held or done for a time: "30 sec" is 30, "2 min" is 120; 0 when none; never put a time in reps), tempo as four counts down-pause-up-pause ("3-1-1-0"; "" when none), rest_seconds (the rest after each set in seconds, 0 when none is given), rpe (the target RPE 1 to 10, 0 when none), and load_text (a load written as text, like "135 lb", "BW", "moderate", "60% 1RM" for a lift that isn't below; "" when none).
- When the file gives a weight as a percent of a tested max of the back squat, bench press or power clean, set load_lift to squat_1rm, bench_1rm or power_clean_1rm and load_pct to the whole-number percent (30 to 110); a percent of the max of any other exercise on its own line ("70% 1RM" on a deadlift) is load_lift "own"; a percent of the max of any other exercise on its own line ("70% 1RM" on a deadlift) is load_lift "own". Otherwise load_lift is "" and load_pct is 0. Coaching cues go in note (short).
- If the file says a workout repeats (for example "weeks 1-4" or "repeat for 3 weeks"), list it once for every week it covers. If weeks change the sets or percents, use each week's own numbers.
- If the ${spoken ? 'coach names no weeks' : 'file has no weeks'}, everything is week 1. Number days in the order they appear (Day 1, Day 2...), or by weekday (Monday = 1).${spoken ? ' A single workout with no day is week 1, day 1; give it a short title from what the coach said ("Lower body", "Speed day").' : ''}
- Supersets, circuits and blocks: list each exercise on its own in order, and give every exercise in the same group the same letter in group ("A" for the first group of the workout, "B" for the next...) with group_kind superset, circuit or block (a block is a section like a warm-up or a finisher). An exercise on its own has group "" and group_kind "". A1/A2/B1 labels in the file mean group A, group B.
- name is the exercise exactly as the file writes it. library_match is the exact name of the same exercise from the coach's library below, only when it is clearly the same movement (abbreviations like RDL = Romanian deadlift, DB = dumbbell, KB = kettlebell count); otherwise "".
- When something about one exercise is unclear or looks wrong (a number you couldn't read, sets or reps that don't add up, a name you aren't sure of), say so in that exercise's check as one short sentence in plain English, so the coach can go straight to it; check is "" when it reads clearly. Anything you can't tie to one exercise goes in unclear as one short sentence each, saying where it is in the ${spoken ? 'text' : 'file'}.
- If the ${spoken ? 'text' : 'file'} isn't a training program or workout at all, set is_program to false and leave workouts empty.

${library.length > MAX_LIBRARY_NAMES ? 'The coach\'s library is too big to list here, so leave library_match as "".' : `The coach's exercise library (one per line):
${library.length ? library.map((e) => e.name).join('\n') : '(empty)'}`}`;
}

// Anthropic said no: the owner reads the reason in plain words, with Anthropic's own sentence, instead of a guess
// about the file. The account's state (no credits, a key that doesn't work, a model the account can't use) is told
// apart from the file (damaged, too long).
export function refused(status, why, model, kind = 'document') {
  console.error(`workout import: Anthropic answered ${status}: ${why}`);
  if (/workspace/i.test(why)) return new HttpError(502, 'ai_workspace', `The Anthropic key isn't tied to a workspace (Anthropic said: ${why}). Two ways to fix it at console.anthropic.com: make a new key inside a workspace (API keys → Create key, and pick the workspace) and put it in ANTHROPIC_API_KEY on both Render services; or copy the workspace's ID (Settings → Workspaces) into ANTHROPIC_WORKSPACE_ID in Render beside the key. Let the services restart, then check again.`);
  if (status === 401 || status === 403) return new HttpError(502, 'ai_key', `The Anthropic key in Render isn't working (Anthropic said: ${why}). The owner checks ANTHROPIC_API_KEY at console.anthropic.com → API keys.`);
  if (/credit balance|purchase credits|plans & billing|billing/i.test(why)) return new HttpError(502, 'ai_credits', `The Anthropic account has no credits left (Anthropic said: ${why}). The owner adds credits at console.anthropic.com → Plans & Billing, then this works.`);
  if (status === 404 || /model.*(not found|does not exist|not exist|not available|not supported)|(no such|unknown|invalid) model/i.test(why)) return new HttpError(502, 'ai_model', `The AI model this is set to (${model}) isn't available to the Anthropic account (Anthropic said: ${why}). The owner can set DP_WORKOUT_MODEL in Render to a model the account has, for example claude-opus-5-5.`);
  if (status === 429 || status === 529 || status >= 500) return new HttpError(502, 'ai_busy', `Anthropic is busy right now (${why}). Try again in a minute.`);
  if (/pages?|too (large|long)|exceed/i.test(why)) return badRequest(kind === 'image' ? 'That photo is too big to read. Take a screenshot of it, or send a smaller size.' : 'That file is too long to read in one go. Split the PDF into parts (a few weeks each) and bring them in one at a time.');
  if (/could not (process|parse|read)|corrupt|invalid pdf|unable to (process|parse|read)|not a valid/i.test(why)) return badRequest(`Anthropic couldn't open that PDF (it said: ${why}). Open it on your Mac and choose File → Print → Save as PDF, then try that copy; a scan or a photo of the pages works too.`);
  return badRequest(`We couldn't read that file. Anthropic said: ${why}. If that names the account or the key, the owner fixes it at console.anthropic.com; otherwise save the program as a PDF again and try once more.`);
}
// Check the connection without a file: one tiny request to the Messages API. Says what works and, when it doesn't,
// what Anthropic answered, so the owner sees the reason on the page instead of in the server log.
export async function checkConnection(ctx, user) {
  if (ctx.readWorkoutFile) return { ok: true, model: MODEL(), took_ms: 0, note: 'Stand-in reader (tests).' };
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, code: 'ai_not_set_up', message: 'The Anthropic key isn\'t set. The owner adds ANTHROPIC_API_KEY in Render (see CHECKLIST.md).' };
  rateLimit(`workout-check:${user?.id ?? 'anon'}`, 20, 60 * 60000);
  const model = MODEL(), started = Date.now();
  const body = { model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with the single word OK.' }] };
  const headers = aiHeaders(key);
  let res;
  try { res = await fetch(`${API()}/v1/messages`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) }); }
  catch (e) { return { ok: false, code: 'ai_unavailable', message: e?.name === 'TimeoutError' ? 'Anthropic didn\'t answer within a minute. Try again shortly.' : `We couldn't reach Anthropic (${e?.message ?? 'network error'}). Try again in a minute.` }; }
  const d = await res.json().catch(() => null);
  if (!res.ok) { const e = refused(res.status, d?.error?.message ?? `status ${res.status}`, model); return { ok: false, code: e.code, status: res.status, message: e.message, model }; }
  return { ok: true, model: d?.model ?? model, took_ms: Date.now() - started, usage: d?.usage ? { input_tokens: d.usage.input_tokens, output_tokens: d.usage.output_tokens } : null };
}

// Calls the Messages API with the file and asks for the draft as JSON. Tests and local runs can set ctx.readWorkoutFile.
export async function askClaude(ctx, file, library, opts = {}) {
  const system = opts.system ?? instructions(library, file.source);
  const schema = opts.schema ?? DRAFT_SCHEMA;
  const prompt = opts.prompt ?? (file.source === 'text' ? 'Turn what the coach said above into the draft.' : 'Read this program and fill in the draft.');
  if (ctx.readWorkoutFile) return ctx.readWorkoutFile({ block: file.block, system, schema, prompt });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new HttpError(503, 'ai_not_set_up', 'Reading a PDF needs the Anthropic key. The owner adds ANTHROPIC_API_KEY in Render (see CHECKLIST.md), then this works.');
  const model = MODEL();
  // Streamed, so a long program never hits a timeout halfway (after it's been paid for). Medium effort: copying a program
  // out of a file needs care, not long reasoning, and it keeps the coach's wait short.
  const body = { model, max_tokens: 64000, stream: true, system,
    thinking: { type: 'adaptive' }, output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: [file.block, { type: 'text', text: prompt }] }] };
  const headers = aiHeaders(key);
  if (model === 'claude-opus-5') { body.fallbacks = 'default'; headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; }   // a declined read is retried on another model
  let res;
  const signal = AbortSignal.timeout(15 * 60000);
  try { res = await fetch(`${API()}/v1/messages`, { method: 'POST', headers, body: JSON.stringify(body), signal }); }
  catch (e) { throw new HttpError(502, 'ai_unavailable', e?.name === 'TimeoutError' ? 'Reading the file took too long. Try again, or split a long PDF into parts.' : 'We couldn\'t reach Anthropic to read the file. Try again in a minute.'); }
  if (!res.ok) {
    const d = await res.json().catch(() => null);
    throw refused(res.status, d?.error?.message ?? `status ${res.status}`, model, file.block.type);
  }
  let d;
  try { d = await readStream(res); }
  catch (e) { throw new HttpError(502, 'ai_unavailable', e?.name === 'TimeoutError' ? 'Reading the file took too long. Try again, or split a long PDF into parts.' : `Reading stopped partway (${e.message}). Try again in a minute.`); }
  if (d?.stop_reason === 'refusal') throw badRequest('We couldn\'t read that file as a training program. Check it\'s the right file.');
  if (d?.stop_reason === 'max_tokens') throw badRequest('That program is too long to read in one go. Split the PDF into parts (a few weeks each) and bring them in one at a time.');
  const text = d?.content?.find((b) => b.type === 'text')?.text;
  try { return JSON.parse(text); } catch { throw badRequest('We couldn\'t read that file. Try again, or save it as a PDF again first.'); }
}

// The streamed answer (server-sent events): the text of the answer and why it stopped. When a declined answer is taken
// over by the fallback model partway, the text before the switch is dropped.
async function readStream(res) {
  let text = '', stop = null, buf = '';
  const handle = (data) => {
    let e; try { e = JSON.parse(data); } catch { return; }
    if (e.type === 'content_block_start' && e.content_block?.type === 'fallback') text = '';
    else if (e.type === 'content_block_start' && e.content_block?.type === 'text') text += e.content_block.text ?? '';
    else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') text += e.delta.text;
    else if (e.type === 'message_delta' && e.delta?.stop_reason) stop = e.delta.stop_reason;
    else if (e.type === 'error') throw new Error(e.error?.message ?? 'stream error');
  };
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const event = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = event.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (data) handle(data);
    }
  }
  return { stop_reason: stop, content: [{ type: 'text', text }] };
}

// ---------- Matching exercise names to the library ----------
const ABBR = { rdl: 'romanian deadlift', sldl: 'single leg deadlift', db: 'dumbbell', dbs: 'dumbbell', kb: 'kettlebell', bb: 'barbell', sl: 'single leg', sa: 'single arm',
  oh: 'overhead', ohp: 'overhead press', bw: 'bodyweight', bss: 'bulgarian split squat', mb: 'medicine ball', med: 'medicine', rfe: 'rear foot elevated', trx: 'suspension' };
export function normName(s) {
  return String(s ?? '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
    .map((w) => ABBR[w] ?? w).join(' ').split(' ')
    .map((w) => (w.length >= 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
}
export function closest(name, library) {
  const a = new Set(normName(name).split(' '));
  let best = null, score = 0;
  for (const e of library) {
    const b = new Set(normName(e.name).split(' '));
    const both = [...a].filter((w) => b.has(w)).length;
    const s = both / new Set([...a, ...b]).size;
    if (s > score) { score = s; best = e; }
  }
  return score >= 0.6 ? best : null;
}
// exact: the same name (after abbreviations and plurals); suggested: Claude's or our closest match, for the coach to
// check; null: no match, so it's offered as a new exercise.
export function matchExercise(name, claudeMatch, library) {
  const byNorm = new Map(library.map((e) => [normName(e.name), e]));
  const exact = byNorm.get(normName(name));
  if (exact) return { exercise_id: exact.id, exercise_name: exact.name, how: 'exact' };
  const said = claudeMatch ? library.find((e) => e.name.toLowerCase() === String(claudeMatch).trim().toLowerCase()) : null;
  const guess = said ?? closest(name, library);
  return guess ? { exercise_id: guess.id, exercise_name: guess.name, how: 'suggested' } : { exercise_id: null, exercise_name: null, how: null };
}

// ---------- The draft ----------
export const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export async function draftFromFile(ctx, body, user) {
  return draft(ctx, fileBlock(body), user);
}

// ---------- Background reads ----------
// A read can take minutes (a long PDF, the model thinking it through). One web request held open that long is fragile:
// a proxy on the way can drop it and the page then sits on nothing (the owner's report: "it has taken like 5 minutes
// and it still hasn't uploaded"). So the page starts a job and asks after it every few seconds; the read goes on in the
// background whatever happens to the connection, and a page opened again picks the job back up. Jobs live in memory
// for half an hour on this server instance; a restart loses them, and the page says so.
const jobs = new Map();
const JOB_KEEP_MS = 30 * 60000;
export function startJob(ctx, user, kind, run) {
  const now = Date.now();
  for (const [id, j] of jobs) if (now - j.started > JOB_KEEP_MS) jobs.delete(id);
  const job = { id: newId('rd'), user_id: user?.id ?? null, kind, status: 'running', started: now, started_at: ctx.now(), finished_at: null, draft: null, error: null };
  jobs.set(job.id, job);
  Promise.resolve().then(run).then((draft) => { job.status = 'done'; job.draft = draft; }, (e) => {
    job.status = 'failed';
    job.error = e instanceof HttpError ? { code: e.code, status: e.status, message: e.message, ...(e.details ? { details: e.details } : {}) } : { code: 'error', status: 500, message: 'Something went wrong while reading. Try again.' };
    if (!(e instanceof HttpError)) console.error('workout import job', e);
  }).finally(() => { job.finished_at = ctx.now(); job.finished = Date.now(); });
  return jobView(job);
}
// The person who started the read (or the owner) asks after it. A job this server no longer has (a restart, or half an
// hour gone by) is 404: the page tells the coach to start the read again.
export function jobStatus(id, user) {
  const job = jobs.get(String(id ?? ''));
  if (!job || (job.user_id !== (user?.id ?? null) && user?.role !== 'owner')) throw notFound('That read');
  return jobView(job);
}
const jobView = (j) => ({ id: j.id, kind: j.kind, status: j.status, started_at: j.started_at, finished_at: j.finished_at, seconds: Math.round(((j.finished ?? Date.now()) - j.started) / 1000),
  ...(j.status === 'done' ? { draft: j.draft } : {}), ...(j.status === 'failed' ? { error: j.error } : {}) });
// The file or the words are checked before the job starts, so a bad file is refused at once, not from inside a job.
export function startFileJob(ctx, body, user) { const file = fileBlock(body); return startJob(ctx, user, 'file', () => draft(ctx, file, user)); }
export function startTextJob(ctx, body, user) {
  const text = v.str(body?.text, 'text', { max: MAX_TEXT_CHARS }).replace(/\r\n?/g, '\n');
  if (text.length < 8) throw badRequest('Say or type the workout first, like "Lower body: back squat 4 by 5 at 75 percent, then RDL 3 by 8".');
  return startJob(ctx, user, 'text', () => draft(ctx, { name: 'your notes', source: 'text', block: { type: 'text', text } }, user));
}
// Programs → Dictate a workout: what the coach typed or spoke (speech-to-text on their device) goes to Claude as text.
export async function draftFromText(ctx, body, user) {
  const text = v.str(body?.text, 'text', { max: MAX_TEXT_CHARS }).replace(/\r\n?/g, '\n');
  if (text.length < 8) throw badRequest('Say or type the workout first, like "Lower body: back squat 4 by 5 at 75 percent, then RDL 3 by 8".');
  return draft(ctx, { name: 'your notes', source: 'text', block: { type: 'text', text } }, user);
}
async function draft(ctx, file, user) {
  if (user?.id) rateLimit(`workout-import:${user.id}`, 20, 60 * 60000);   // each read costs a little; 20 an hour is plenty
  rateLimit('workout-import:all', DAILY_READS, 24 * 60 * 60000);
  const spoken = file.source === 'text';
  const library = ctx.db.all('SELECT id, name, category FROM exercises ORDER BY name COLLATE NOCASE');
  const raw = await askClaude(ctx, file, library);
  if (!raw || typeof raw !== 'object') throw badRequest(spoken ? 'We couldn\'t turn that into a workout. Try again.' : 'We couldn\'t read that file. Try again.');
  if (raw.is_program === false || !Array.isArray(raw.workouts) || !raw.workouts.length) throw badRequest(spoken ? 'We didn\'t find a workout in that (exercises with sets and reps). Say the exercises with their sets and reps, like "back squat 4 by 5".' : 'We didn\'t find a training program in that file (exercises with sets and reps). Check it\'s the right file.');
  // Each note may point at the workout and exercise it's about (`note_items`), so the page links it to that line.
  const notes = (Array.isArray(raw.unclear) ? raw.unclear : []).map((x) => clean(x, 300)).filter(Boolean).slice(0, 50).map((text) => ({ text }));
  const note = (text, w = null, x = null) => notes.push({ text, w, x });
  const seen = new Set();
  const workouts = [];
  for (const w of raw.workouts.slice(0, MAX_WORKOUTS)) {
    const week = Math.trunc(Number(w?.week)), day = Math.trunc(Number(w?.day));
    if (!(week >= 1 && week <= 52 && day >= 1 && day <= 7)) { note(`Left out "${clean(w?.title, 60) || 'a workout'}": the program's weeks run 1 to 52 and days 1 to 7.`); continue; }
    if (seen.has(`${week}-${day}`)) { note(`Week ${week}, day ${day} came up twice in the file; the first one is kept.`); continue; }
    seen.add(`${week}-${day}`);
    const out = { week, day, title: clean(w.title, 120) || `Day ${day}`, exercises: [] };
    const later = [];   // notes about one exercise, written once its label is known
    out.exercises = slotLabels((Array.isArray(w.exercises) ? w.exercises : []).slice(0, MAX_EXERCISES).map((x) => {
      const name = clean(x?.name, 120);
      const lift = LOAD_KEYS.includes(x?.load_lift) ? x.load_lift : '';
      const pct = Math.trunc(Number(x?.load_pct));
      const mine = [];
      const f = draftFields(x, (what) => mine.push(what));
      const check = clean(x?.check, 300);
      if (check) mine.push(check.charAt(0).toLowerCase() + check.slice(1));
      const ex = { name, ...matchExercise(name, x?.library_match, library), ...f, prescription: rxText(f),
        load_test: lift && pct >= 30 && pct <= 110 ? lift : null, load_pct: lift && pct >= 30 && pct <= 110 ? pct : null, note: clean(x?.note, 200) };
      for (const what of mine) later.push([ex, what]);
      return ex;
    }).filter((x) => x.name));
    for (const [ex, what] of later) note(`Week ${week}, day ${day}, ${ex.name ? `${ex.label ?? ''} ${ex.name}`.trim() : 'an exercise'}: ${what}`, out, ex.name ? ex : null);
    if (Array.isArray(w.exercises) && w.exercises.length > MAX_EXERCISES) note(`Week ${week}, day ${day} has more than ${MAX_EXERCISES} exercises; only the first ${MAX_EXERCISES} are in the draft.`, out);
    workouts.push(out);
  }
  if (raw.workouts.length > MAX_WORKOUTS) note(`The file has more than ${MAX_WORKOUTS} workouts; only the first ${MAX_WORKOUTS} are in the draft.`);
  if (!workouts.length) throw badRequest(spoken ? 'We couldn\'t place what you said in weeks and days. Say which day each workout is, or leave days out for one workout.' : 'We couldn\'t place any workouts from that file in weeks and days. Check it\'s the right file, or try a clearer copy.');
  workouts.sort((a, b) => a.week - b.week || a.day - b.day);
  const lines = workouts.flatMap((w) => w.exercises);
  return {
    filename: file.name, source: file.source ?? 'file',
    program: { name: clean(raw.program?.name, 120) || (spoken ? 'Dictated workout' : file.name.replace(/\.[a-z0-9]+$/i, '')), description: clean(raw.program?.description, 2000), level: LEVELS.includes(raw.program?.level) ? raw.program.level : '' },
    weeks: workouts.reduce((n, w) => Math.max(n, w.week), 1),
    workouts, notes: notes.map((n) => n.text),
    // The same notes with where each one points: `workout` = its place in workouts, `exercise` = its place in that
    // workout's exercises and `label` (A1, B2), null when a note is about the whole file or a whole day.
    note_items: notes.map((n) => { const wi = n.w ? workouts.indexOf(n.w) : -1, xi = wi >= 0 && n.x ? workouts[wi].exercises.indexOf(n.x) : -1;
      return { text: n.text, workout: wi >= 0 ? wi : null, exercise: xi >= 0 ? xi : null, label: xi >= 0 ? n.x.label : null }; }),
    counts: { workouts: workouts.length, exercises: lines.length, exact: lines.filter((x) => x.how === 'exact').length, suggested: lines.filter((x) => x.how === 'suggested').length, new: lines.filter((x) => !x.how).length }
  };
}

// The set details of one exercise in Claude's draft, within the builder's limits (anything outside them is dropped, the
// coach fills it in). A draft with only a prescription (an older draft) is split into sets and reps.
export function draftFields(x, dropped = () => {}) {
  const sets = Math.trunc(Number(x?.sets));
  const rest = Math.trunc(Number(x?.rest_seconds));
  const rpe = Number(x?.rpe);
  const group = clean(x?.group, 5).toUpperCase();   // one letter; "ZZ" or "A1" is dropped
  const split = splitDistance(clean(x?.reps, 80) || null);
  const reps = split.reps, distance = clean(x?.distance, 20) || split.distance || null;
  const time = Math.trunc(Number(x?.time_seconds));
  const tempoIn = clean(x?.tempo, 20) || null, tempo = tempoIn ? normalizeTempo(tempoIn) ?? null : null;
  if (tempoIn && !tempo) dropped(`the tempo "${tempoIn}" isn't four counts like 3-1-1-0, so it was left blank.`);
  const f = { sets: sets >= 1 && sets <= MAX_SETS ? sets : null, reps, distance, time_seconds: time >= 1 && time <= TIME_MAX ? time : null, tempo,
    rest_seconds: Number.isInteger(rest) && rest > 0 && rest <= 1800 ? rest : null,
    target_rpe: rpe >= 1 && rpe <= 10 && Math.round(rpe * 2) === rpe * 2 ? rpe : null, load_text: clean(x?.load_text, 40) || null,
    group_label: /^[A-Z]$/.test(group) ? group : null, group_kind: null };
  if (sets > MAX_SETS) { f.reps = [sets, reps, distance].filter(Boolean).join(' × ') || null; f.distance = null; dropped(`${sets} sets is more than the ${MAX_SETS} an athlete logs, so "${f.reps}" is kept as text.`); }   // like splitRx
  if (time > TIME_MAX) dropped(`a time of ${time} seconds is more than an hour, so it was left blank.`);
  if (rest > 1800) dropped(`a rest of ${rest} seconds is more than 30 minutes, so it was left blank.`);
  if (x?.rpe && f.target_rpe === null) dropped(`an RPE of ${x.rpe} isn't 1 to 10 in halves, so it was left blank.`);
  if (group && !f.group_label) dropped(`the group "${group}" isn't one letter, so the exercise is on its own.`);
  f.group_kind = f.group_label ? (Object.hasOwn(GROUP_KINDS, x?.group_kind) ? x.group_kind : 'superset') : null;
  if (f.sets === null && f.reps === null && x?.prescription) {
    const s = splitRx(clean(x.prescription, 80));
    f.sets = s.sets; f.reps = s.reps; f.load_text ??= s.load_text; f.target_rpe ??= s.target_rpe;
  }
  return f;
}

// ---------- Saving ----------
// body: { program_id (add to this program) or program: { name, description, level }, workouts: [{ week, day, title,
// exercises: [{ exercise_id } or { new_exercise: { name, category } }, the set fields (sets, reps, tempo, rest_seconds,
// target_rpe, load_text, group_label, group_kind, note) or a prescription, load_test, load_pct] }] }.
// Every line is checked first; any problem and nothing is saved. New exercises with the same name are added once.
export function saveImport(ctx, body = {}) {
  // Every problem says where it is in words and, beside it in `problem_refs`, which workout of the draft (`workout`, its
  // place in `workouts`) and which exercise (`exercise`, its place in that workout) it's about, so the page links it to
  // that line; `where` sets the place the next problem is about.
  const problems = [], refs = [];
  let ref = null;
  problems.push = (m) => { Array.prototype.push.call(problems, m); refs.push(ref ?? { workout: null, exercise: null }); ref = null; return problems.length; };
  const where = (w, i) => { ref = { workout: list.indexOf(w) >= 0 ? list.indexOf(w) : null, exercise: i ?? null }; return `Week ${w?.week ?? '?'}, day ${w?.day ?? '?'}${i != null ? `, exercise ${i + 1}` : ''}`; };
  const text = (x) => (typeof x === 'string' ? x : x == null ? '' : null);   // null: not text at all
  const target = body.program_id ? getProgram(ctx, v.str(body.program_id, 'program_id')) : null;
  const prog = target ? null : {
    name: v.str(body.program?.name, 'program name', { max: 120 }),
    description: v.str(body.program?.description, 'description', { max: 2000, optional: true }),
    level: v.str(body.program?.level, 'level', { max: 40, optional: true })
  };
  const list = Array.isArray(body.workouts) ? body.workouts : [];
  if (!list.length) throw badRequest('There are no workouts to save. Keep at least one.');
  if (list.length > MAX_WORKOUTS) throw badRequest(`Save up to ${MAX_WORKOUTS} workouts at a time.`);
  const taken = new Set(target ? ctx.db.all('SELECT week, day FROM workouts WHERE program_id = ?', target.id).map((x) => `${x.week}-${x.day}`) : []);
  const seen = new Set();
  const library = new Map(ctx.db.all('SELECT id, name FROM exercises').map((e) => [e.id, e]));
  const libraryNames = new Map([...library.values()].map((e) => [e.name.toLowerCase(), e]));
  const newOnes = new Map();       // lower-case name → { name, category }
  let lines = 0;
  const workouts = [];
  for (const w of list) {
    if (!w || typeof w !== 'object') { problems.push('One of the workouts is empty. Remove it.'); continue; }
    const week = Number(w.week), day = Number(w.day);
    if (!Number.isInteger(week) || week < 1 || week > 52) { problems.push(`${where(w)}: the week must be 1 to 52.`); continue; }
    if (!Number.isInteger(day) || day < 1 || day > 7) { problems.push(`${where(w)}: the day must be 1 to 7.`); continue; }
    const key = `${week}-${day}`;
    if (seen.has(key)) problems.push(`${where(w)} is in the draft twice. Change one of them.`);
    else if (taken.has(key)) problems.push(`${where(w)} already has a workout in ${target.name}. Change the week or day, or remove it from the draft.`);
    seen.add(key);
    if (text(w.title) === null) problems.push(`${where(w)}: the title must be text.`);
    const title = clean(text(w.title), 120) || `Day ${day}`;
    const exs = Array.isArray(w.exercises) ? w.exercises : [];
    if (!exs.length) problems.push(`${where(w)} has no exercises. Add one or remove the day.`);
    if (exs.length > MAX_EXERCISES) problems.push(`${where(w)} has more than ${MAX_EXERCISES} exercises.`);
    const out = [];
    exs.slice(0, MAX_EXERCISES).forEach((x, i) => {
      lines++;
      let rx = null;
      try { rx = slotFields(x && typeof x === 'object' ? x : {}); } catch (e) { problems.push(`${where(w, i)}: ${e.message.charAt(0).toLowerCase()}${e.message.slice(1)}`); }
      let load = { test: null, pct: null };
      try { load = loadInput(x ?? {}); } catch (e) { problems.push(`${where(w, i)}: ${e.message}`); }
      if (x?.exercise_id) {
        if (!library.has(String(x.exercise_id))) problems.push(`${where(w, i)}: that exercise isn't in the library any more. Choose another.`);
        out.push({ exercise_id: String(x.exercise_id), rx, load });
      } else if (x?.new_exercise && typeof x.new_exercise === 'object') {
        const name = clean(x.new_exercise.name, 200);
        const cat = x.new_exercise.category || null;
        if (!name) problems.push(`${where(w, i)}: give the new exercise a name.`);
        else if (name.length > 120) problems.push(`${where(w, i)}: keep the exercise name to 120 characters.`);
        else if (libraryNames.has(name.toLowerCase())) problems.push(`${where(w, i)}: ${libraryNames.get(name.toLowerCase()).name} is already in the library. Choose it instead of adding it again.`);
        if (cat && !CATEGORIES.includes(cat)) problems.push(`${where(w, i)}: choose a category from the list, or none.`);
        if (name && !newOnes.has(name.toLowerCase())) newOnes.set(name.toLowerCase(), { name, category: CATEGORIES.includes(cat) ? cat : null });
        out.push({ new_name: name.toLowerCase(), rx, load });
      } else problems.push(`${where(w, i)}: choose an exercise from the library, or add it as a new one.`);
    });
    // A group is one kind (the first line's) and sits together: "A, B, A" is a mistake to fix, not two groups.
    const kinds = new Map();
    for (const x of out) if (x.rx?.group_label) { if (!kinds.has(x.rx.group_label)) kinds.set(x.rx.group_label, x.rx.group_kind); x.rx.group_kind = kinds.get(x.rx.group_label); }
    for (const label of kinds.keys()) {
      const at = out.map((x, i) => (x.rx?.group_label === label ? i : -1)).filter((i) => i >= 0);
      if (at.at(-1) - at[0] + 1 !== at.length) problems.push(`${where(w)}: the exercises in group ${label} (${at.map((i) => i + 1).join(', ')}) need to be next to each other.`);
    }
    workouts.push({ week, day, title, exercises: out });
  }
  if (lines > MAX_LINES) problems.push(`That's ${lines} exercise lines; save up to ${MAX_LINES} at a time.`);
  if (problems.length) {
    const e = badRequest(`Nothing was saved: ${problems.length} ${problems.length === 1 ? 'thing' : 'things'} to fix first.`);
    e.details = { problems: problems.slice(0, 100), problem_refs: refs.slice(0, 100), problem_count: problems.length };
    throw e;
  }
  const lastWeek = workouts.reduce((n, w) => Math.max(n, w.week), 1);
  const programId = target?.id ?? newId('prog');
  const now = ctx.now();
  const ids = new Map();
  ctx.db.tx(() => {
    for (const [k, e] of newOnes) {
      const id = newId('ex');
      ctx.db.run('INSERT INTO exercises (id, name, video_url, instructions, category, created_at) VALUES (?, ?, NULL, NULL, ?, ?)', id, e.name, e.category, now);
      ids.set(k, id);
    }
    if (target) { if (lastWeek > target.weeks) ctx.db.run('UPDATE programs SET weeks = ? WHERE id = ?', lastWeek, target.id); }
    else ctx.db.run('INSERT INTO programs (id, name, description, level, weeks, created_at) VALUES (?, ?, ?, ?, ?, ?)', programId, prog.name, prog.description, prog.level, lastWeek, now);
    for (const w of workouts) {
      const wid = newId('wo');
      ctx.db.run('INSERT INTO workouts (id, program_id, week, day, title) VALUES (?, ?, ?, ?, ?)', wid, programId, w.week, w.day, w.title);
      w.exercises.forEach((x, i) => insertSlot(ctx, wid, x.exercise_id ?? ids.get(x.new_name), i + 1, { ...x.rx, load_test: x.load.test, load_pct: x.load.pct }));
    }
  });
  const p = getProgram(ctx, programId);
  if (!p) throw notFound('Program');
  return { program_id: programId, name: p.name, added_to_existing: !!target, workouts: workouts.length, exercises: lines, new_exercises: newOnes.size };
}
