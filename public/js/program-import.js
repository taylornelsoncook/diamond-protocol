// Programs → Build from a PDF, and Programs → Dictate a workout (the same page in 'dictate' mode: type or speak the
// workout instead of choosing a file). Claude reads it into a draft; the coach checks every line (which library
// exercise, sets and reps, weight from a max), fixes what's off and saves it as a new program or as weeks added to one.
// Nothing is saved until Save, and the server checks everything again then.
import { h, fill, toast, busy, btn, field, input, select, panel } from './ui.js';
import { setFields } from './set-fields.js';

const MAX_MB = 20, MAX_PHOTO_MB = 3.7;
const LOAD_OPTIONS = [['', 'Weight: coach sets it'], ['own', "% of the athlete's max for this exercise"], ['squat_1rm', '% of back squat max'], ['bench_1rm', '% of bench press max'], ['power_clean_1rm', '% of power clean max']];
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const textarea = (value = '', attrs = {}) => { const t = h('textarea', { class: 'dp-input', ...attrs }); t.value = value ?? ''; return t; };

function readFile(file) {
  return new Promise((resolve, reject) => {
    const lower = file.name.toLowerCase();
    const photo = /\.(png|jpe?g|webp)$/.test(lower);
    if (!photo && !lower.endsWith('.pdf')) return reject(new Error('Choose a PDF, or a photo (PNG, JPG or WebP). For Word or Pages, save it as a PDF first.'));
    const max = photo ? MAX_PHOTO_MB : MAX_MB;
    if (file.size > max * 1024 * 1024) return reject(new Error(`That file is bigger than ${max} MB. ${photo ? 'Take a screenshot of it, or send a smaller size.' : 'Split the PDF into parts.'}`));
    const r = new FileReader();
    r.onerror = () => reject(new Error('That file couldn\'t be read. Choose it again.'));
    r.onload = () => resolve({ name: file.name, data_base64: String(r.result).split(',')[1] ?? '' });
    r.readAsDataURL(file);
  });
}

// One exercise line of a draft, shared by Build from a PDF, Dictate a workout and Build from a picture. Library mode:
// type or pick a library name (an exact match starts filled in; a close one is only offered, with Use it). New mode:
// the file's name goes into the library as a new exercise. where: the words before the name ("In the file", "On the board").
export function exerciseRow(x, { byName, listId, status, remove, where = 'In the file' }) {
  let mode = x.how === 'exact' || x.how === 'suggested' ? 'library' : 'new';
  const pick = input({ list: listId, value: x.how === 'exact' ? x.exercise_name : '', placeholder: 'Type to search your library', 'aria-label': `Library exercise for ${x.name}`, autocomplete: 'off' });
  const newName = input({ value: x.name, maxlength: '120', 'aria-label': 'New exercise name' });
  const cat = select([['', 'No category'], ...status.categories.map((c) => [c, c])], { 'aria-label': 'New exercise category' });
  const badge = h('span', { class: 'small' });
  const useIt = x.how === 'suggested' ? btn(`Use ${x.exercise_name}`, () => { pick.value = x.exercise_name; mode = 'library'; sync(); }, 'ghost') : null;
  const addNew = btn(`Add "${x.name}" as a new exercise`, () => { mode = 'new'; sync(); }, 'ghost');
  const libBox = h('div', { class: 'stack-tight' }, pick, h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, useIt, addNew));
  const newBox = h('div', { class: 'stack-tight' }, h('div', { class: 'row wrap', style: 'gap:8px' }, h('div', { class: 'grow', style: 'min-width:160px' }, newName), h('div', { style: 'width:160px' }, cat)),
    h('div', null, btn('Choose from the library instead', () => { mode = 'library'; sync(); }, 'ghost')));
  const chosen = () => byName.get(pick.value.trim().toLowerCase()) ?? null;
  const sync = () => {
    libBox.style.display = mode === 'library' ? '' : 'none';
    newBox.style.display = mode === 'new' ? '' : 'none';
    const e = chosen();
    if (useIt) useIt.style.display = mode === 'library' && !e ? '' : 'none';
    addNew.style.display = e ? 'none' : '';
    if (mode === 'new') { badge.className = 'small muted'; badge.textContent = byName.has(newName.value.trim().toLowerCase()) ? 'Already in your library: choose it instead' : 'New to your library'; }
    else if (!e) { badge.className = 'small warn-text'; badge.textContent = pick.value.trim() ? 'Not in your library: pick a name from the list' : x.how === 'suggested' ? `Closest match: ${x.exercise_name}. Use it, or choose another` : 'Choose one'; }
    else { badge.className = 'small good-text'; badge.textContent = x.how === 'exact' && e.id === x.exercise_id ? 'Matched' : 'Chosen'; }
  };
  pick.addEventListener('input', sync); newName.addEventListener('input', sync); sync();
  const useSuggestion = () => { if (x.how === 'suggested' && mode === 'library' && !chosen()) { pick.value = x.exercise_name; sync(); return 1; } return 0; };
  const sf = setFields(x, { hint: false });
  const lt = select(LOAD_OPTIONS, { value: x.load_test ?? '', 'aria-label': 'Weight from a tested max' });
  const lp = input({ type: 'number', min: '30', max: '110', inputmode: 'numeric', placeholder: '%', value: x.load_pct ? String(x.load_pct) : '', 'aria-label': 'Percent of max' });
  const syncLoad = () => { lp.disabled = !lt.value; };
  lt.addEventListener('change', syncLoad); syncLoad();
  const el = h('div', { class: 'list-item', style: 'align-items:flex-start' },
    h('div', { class: 'grow stack-tight', style: 'min-width:0' },
      h('div', { class: 'row', style: 'gap:8px;align-items:center' },
        h('div', { class: 'grow row wrap', style: 'gap:8px;align-items:center' }, x.label ? h('span', { class: 'pg-line-n', title: `${x.label} in the ${where === 'In the file' ? 'file' : 'draft'}` }, x.label) : null, h('span', { class: 'small muted' }, `${where}: `, h('strong', null, x.name)), badge),
        btn('Remove', () => remove(), 'ghost', { 'aria-label': `Remove ${x.name}` })),
      libBox, newBox,
      sf.el,
      h('div', { class: 'row wrap', style: 'gap:8px' }, h('div', { style: 'flex:1 1 180px;min-width:0' }, lt), h('div', { style: 'flex:0 0 5.5rem' }, lp))));
  return { el, useSuggestion, value: () => ({
    ...(mode === 'new' ? { new_exercise: { name: newName.value.trim(), category: cat.value || null } } : { exercise_id: chosen()?.id ?? null }),
    ...sf.body(), ...(lt.value ? { load_test: lt.value, load_pct: Number(lp.value) } : { load_test: null }) }) };
}

// A background read: the server answers a job at once and the page asks after it every few seconds, showing the time so
// far; a long program keeps going whatever happens to the connection, and the job id is kept in this tab so a page
// opened again picks it back up. Resolves with the draft; throws the read's own error in plain words.
const JOB_KEY = 'dp_import_job';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function waitForRead(get, job, { status, what = 'Reading the file' } = {}) {
  try { sessionStorage.setItem(JOB_KEY, JSON.stringify({ id: job.id, kind: job.kind, started: Date.now() - (job.seconds ?? 0) * 1000 })); } catch { /* storage off */ }
  const started = Date.now() - (job.seconds ?? 0) * 1000;
  let misses = 0, cur = job;
  const clock = () => { const s = Math.round((Date.now() - started) / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; };
  while (cur.status === 'running') {
    if (status) status.textContent = `${what}… ${clock()}. A long program can take several minutes. You can leave this page and come back; the read keeps going.`;
    await sleep(3000);
    try { cur = await get(`/v1/programs/import/jobs/${job.id}`); misses = 0; }
    catch (e) {
      if (e.status === 404) { forgetRead(); throw new Error('The server restarted while reading, so that read was lost. Press the button again.'); }
      if (++misses >= 10) { forgetRead(); throw new Error('We lost touch with the server while reading. Check your connection and press the button again.'); }
    }
  }
  forgetRead();
  if (cur.status === 'failed') throw Object.assign(new Error(cur.error?.message ?? 'Reading failed. Try again.'), { status: cur.error?.status, code: cur.error?.code });
  return cur.draft;
}
export const pendingRead = (kind) => { try { const j = JSON.parse(sessionStorage.getItem(JOB_KEY) || 'null'); return j && j.kind === kind && Date.now() - j.started < 30 * 60000 ? j : null; } catch { return null; } };
export const forgetRead = () => { try { sessionStorage.removeItem(JOB_KEY); } catch { /* storage off */ } };

export async function importView(main, deps, mode = 'file') {
  const spoken = mode === 'dictate';
  const get = (p) => deps.api('GET', p), post = (p, b) => deps.api('POST', p, b);
  const [status, progs, exs] = await Promise.all([get('/v1/programs/import/status'), get('/v1/programs'), get('/v1/exercises')]);
  const box = h('div', { class: 'stack', style: 'gap:24px' });
  fill(main, deps.header(spoken ? 'Dictate a workout' : 'Build from a PDF', spoken ? 'Say or type a workout the way you\'d tell an athlete; it comes back in the builder\'s format for you to check.' : 'Turn a program you already have into one athletes can follow in the app.',
    h('a', { class: 'dp-btn dp-btn--ghost', href: '#/programs' }, 'Back to programs')), box);

  if (!status.ready) {
    fill(box, panel('Almost ready', { subtitle: `${spoken ? 'Turning your words into a workout' : 'Reading a PDF'} uses Claude, from Anthropic, and needs a key.` },
      h('p', { class: 'small' }, deps.role() === 'owner'
        ? 'Get a key at console.anthropic.com (API keys), then in Render open diamond-protocol, Environment, and add ANTHROPIC_API_KEY with the key as its value. Save, and this page works after the restart. A typical program costs well under a dollar to read; a long PDF costs more.'
        : 'Ask the owner to add the Anthropic key in Render. Then this page works.')));
    return;
  }

  // Step 1: the file (or the words) and where it goes.
  const file = h('input', { type: 'file', class: 'dp-input', accept: '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*', 'aria-label': 'The program file' });
  const text = textarea('', { rows: '8', maxlength: '20000', 'aria-label': 'The workout, in your words', placeholder: 'Lower body. Back squat 4 by 5 at 75 percent of their max, 2 minutes rest. Superset RDL 3 by 8 with split squats 3 by 8 each side. Finish with 3 rounds of plank 40 seconds and dead bugs 10 each side, no rest.' });
  const where = select([['', 'A new program'], ...progs.data.map((p) => [p.id, `Add to ${p.name}`])], { 'aria-label': 'Where it goes' });
  // Dictating (owner's ask): choose the program, then the week and the day of the week the workout goes to. The program's
  // days are read so a taken day says so; the draft's week and day start from the choice and can still be changed there.
  const DAYS = [1, 2, 3, 4, 5, 6, 7];
  const weekSel = select([['1', 'Week 1']], { 'aria-label': 'Week' });
  const daySel = select(DAYS.map((d) => [String(d), `Day ${d}`]), { 'aria-label': 'Day of the week' });
  const slotBox = h('div', { class: 'row wrap', style: 'display:none' }, field('Week', weekSel), field('Day of the week', daySel, 'A day that already has a workout says so.'));
  let targetDays = [];
  const drawSlotDays = () => {
    const wk = Number(weekSel.value);
    const taken = (d) => targetDays.find((w) => w.week === wk && w.day === d);
    fill(daySel, DAYS.map((d) => h('option', { value: String(d) }, taken(d) ? `Day ${d} · taken: ${taken(d).title}` : `Day ${d}`)));
    daySel.value = String(DAYS.find((d) => !taken(d)) ?? 1);
  };
  const slotFor = async () => {
    if (!spoken || !where.value) { slotBox.style.display = 'none'; return; }
    const prog = await get(`/v1/programs/${where.value}`);
    targetDays = prog.workouts ?? [];
    const weeks = Math.min(52, (prog.weeks || 1) + 1);
    fill(weekSel, Array.from({ length: weeks }, (_, i) => h('option', { value: String(i + 1) }, i + 1 > (prog.weeks || 0) ? `Week ${i + 1} (new)` : `Week ${i + 1}`)));
    // Start on the first week with a free day, so the workout lands where the program has room.
    const firstFree = Array.from({ length: weeks }, (_, i) => i + 1).find((wk) => DAYS.some((d) => !targetDays.find((w) => w.week === wk && w.day === d))) ?? 1;
    weekSel.value = String(firstFree);
    drawSlotDays();
    slotBox.style.display = '';
  };
  where.addEventListener('change', () => slotFor().catch((e) => toast(e.message, 'warn')));
  weekSel.addEventListener('change', drawSlotDays);
  const slot = () => (spoken && where.value ? { week: Number(weekSel.value), day: Number(daySel.value) } : null);
  const draftBox = h('div', { class: 'stack' });
  // Check the connection: one tiny request to Anthropic, so a key, credit or model problem shows here in plain words before a file is sent.
  const checkOut = h('span', { class: 'small muted', role: 'status' });
  const checkBtn = btn('Check the connection', (e) => busy(e.currentTarget, async () => {
    checkOut.className = 'small muted'; checkOut.textContent = 'Checking…';
    const r = await post('/v1/programs/import/check');
    checkOut.className = r.ok ? 'small good-text' : 'small warn-text';
    checkOut.textContent = r.ok ? `Connected: ${r.model} answered in ${r.took_ms ? `${(r.took_ms / 1000).toFixed(1)} s` : 'no time'}.` : r.message;
  }), 'ghost');
  const readBtn = btn(spoken ? 'Build the workout' : 'Read the file', (e) => busy(e.currentTarget, async () => {
    if (spoken ? !text.value.trim() : !file.files[0]) throw new Error(spoken ? 'Say or type the workout first.' : 'Choose the file first.');
    const status = h('p', { class: 'small muted', role: 'status' }, spoken ? 'Building the workout from your words…' : 'Reading the file…');
    fill(draftBox, status);
    try {
      const job = spoken ? await post('/v1/programs/dictate/jobs', { text: text.value }) : await post('/v1/programs/import/jobs', { file: await readFile(file.files[0]) });
      editor(await waitForRead(get, job, { status, what: spoken ? 'Building the workout from your words' : 'Reading the file' }));
    } catch (x) { fill(draftBox, h('div', { class: 'dp-error', role: 'alert' }, x.message)); }
  }), 'primary');
  // A read started earlier in this tab (the page was closed or reloaded while it ran): pick it back up.
  const pending = pendingRead(spoken ? 'text' : 'file');
  if (pending) setTimeout(async () => {
    const status = h('p', { class: 'small muted', role: 'status' }, 'Picking the read back up…');
    fill(draftBox, status);
    try { editor(await waitForRead(get, { id: pending.id, kind: pending.kind, status: 'running', seconds: Math.round((Date.now() - pending.started) / 1000) }, { status, what: spoken ? 'Building the workout from your words' : 'Reading the file' })); }
    catch (x) { fill(draftBox, h('div', { class: 'dp-error', role: 'alert' }, x.message)); }
  }, 0);
  // Speaking: the browser's own speech recognition where it has one (Chrome, Edge, Safari); words land in the box as
  // they're heard, after what's already there. Elsewhere the device's keyboard dictation types into the box.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  const speak = spoken && SR ? btn('Speak', () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US';
    const base = text.value.trimEnd();
    rec.onresult = (e) => { let heard = ''; for (const r of e.results) heard += r[0].transcript + (r.isFinal ? ' ' : ''); text.value = (base ? base + ' ' : '') + heard; };
    rec.onerror = (e) => toast(e.error === 'not-allowed' ? 'Allow the microphone in your browser to speak the workout, or type it.' : 'Listening stopped. Press Speak to go again.', 'warn');
    rec.onend = () => { rec = null; speak.textContent = 'Speak'; speak.setAttribute('aria-pressed', 'false'); text.focus(); };
    rec.start(); speak.textContent = 'Stop listening'; speak.setAttribute('aria-pressed', 'true');
  }, 'secondary', { 'aria-pressed': 'false' }) : null;
  // While a draft is open, where it goes is fixed (it was set up for that); Start over frees it.
  const lock = (on) => { where.disabled = on; weekSel.disabled = on; daySel.disabled = on; file.disabled = on; text.disabled = on; readBtn.disabled = on; if (speak) speak.disabled = on; };
  fill(box, spoken
    ? panel('Your workout, in your words', { subtitle: 'Say the exercises with their sets and reps, and anything else you\'d tell the athlete: tempo, rest, effort, a load, and which ones go together. Claude turns it into a draft; you check every line before anything is saved.' },
      field('The workout', text, SR ? 'Press Speak and talk, or type. Numbers can be words ("three by eight"). "Superset" or "then" groups exercises.' : 'Type it, or use your keyboard\'s microphone key to dictate into this box (an iPhone, iPad or Mac has one).'),
      h('div', { class: 'row wrap' }, speak, h('div', { style: 'width:260px' }, field('Save it as', where))),
      slotBox,
      h('p', { class: 'small muted' }, 'What you write is sent to Anthropic (Claude). Leave athletes\' names out of it.'),
      h('div', null, readBtn))
    : panel('Your program file', { subtitle: 'A PDF of the program, or a clear photo of a printed one. Claude reads it into a draft; you check every line before anything is saved.' },
      h('div', { class: 'form-grid' }, field('File', file, `PDF up to ${MAX_MB} MB, or a photo up to ${MAX_PHOTO_MB} MB.`), field('Save it as', where)),
      h('p', { class: 'small muted' }, 'The file is sent to Anthropic (Claude) to be read. Leave athletes\' personal details out of it.'),
      h('div', { class: 'row wrap', style: 'align-items:center;gap:12px' }, readBtn, checkBtn, checkOut)), draftBox);

  // Step 2: the draft to check.
  function editor(d) {
    const target = progs.data.find((p) => p.id === where.value) ?? null;
    lock(true);
    // Choosing a library exercise: one shared list of names to type from (fast even with thousands of exercises).
    const byName = new Map(exs.data.map((e) => [e.name.toLowerCase(), e]));
    const listId = 'pi-library';
    const datalist = h('datalist', { id: listId }, exs.data.map((e) => h('option', { value: e.name })));
    // Adding to a program: the file's weeks go after the ones it has (the coach can change them).
    const shift = target ? target.weeks : 0;
    // Dictated into a program: the first workout lands on the chosen week and day, any others keep their distance from it.
    const at = target ? slot() : null;
    const firstWeek = d.workouts[0]?.week ?? 1;
    const name = input({ value: d.program.name, maxlength: '120', 'aria-label': 'Program name' });
    const level = select([['', 'Any level'], ...status.levels.map((l) => [l, l])], { value: d.program.level, 'aria-label': 'Level' });
    const desc = textarea(d.program.description, { rows: '3', maxlength: '2000', 'aria-label': 'Description' });
    const days = [];
    const list = h('div', { class: 'stack' });

    const rowFor = (x, remove) => { const r = exerciseRow(x, { byName, listId, status, remove }); r.x = x; return r; };
    // A note or a problem that names one line of the draft is a link to it (owner's ask: click Claude's suggestion and go
    // to that exercise): scrolled to and ringed, or the day when the note is about a whole day.
    const show = (el) => { if (!el) return toast('That one was removed from the draft.', 'warn'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('pi-found'); el.querySelector('input, select, button')?.focus({ preventScroll: true }); setTimeout(() => el.classList.remove('pi-found'), 4000); };
    const noteLink = (n) => {
      const day = n.workout != null ? days.find((e) => e.w === d.workouts[n.workout]) : null;
      if (!day) return n.text;
      const row = n.exercise != null ? day.rows.find((r) => r.x === d.workouts[n.workout].exercises[n.exercise]) : null;
      return h('button', { type: 'button', class: 'pg-ref', title: 'Go to it in the draft', onClick: () => show(n.exercise != null ? row?.el : day.el) }, n.text);
    };

    function dayFor(w) {
      const week = input({ type: 'number', min: '1', max: '52', inputmode: 'numeric', value: String(Math.min(52, at ? at.week + (w.week - firstWeek) : w.week + shift)), 'aria-label': 'Week', style: 'width:5rem' });
      const day = input({ type: 'number', min: '1', max: '7', inputmode: 'numeric', value: String(at && w === d.workouts[0] ? at.day : w.day), 'aria-label': 'Day', style: 'width:5rem' });
      const title = input({ value: w.title, maxlength: '120', 'aria-label': 'Workout title' });
      const rows = [];
      const rowsBox = h('div');
      const entry = { w, rows };
      const drawRows = () => fill(rowsBox, rows.length ? rows.map((r) => r.el) : h('p', { class: 'small warn-text' }, 'No exercises left. Remove this day, or it can\'t be saved.'));
      for (const x of w.exercises) { const r = rowFor(x, () => { rows.splice(rows.indexOf(r), 1); drawRows(); }); rows.push(r); }
      drawRows();
      entry.el = h('div', { class: 'dp-panel stack' },
        h('div', { class: 'row wrap', style: 'gap:8px;align-items:flex-end' },
          field('Week', week), field('Day', day), h('div', { class: 'grow', style: 'min-width:180px' }, field('Title', title)),
          btn('Remove day', () => { days.splice(days.indexOf(entry), 1); drawDays(); }, 'ghost', { 'aria-label': `Remove ${w.title}` })),
        rowsBox);
      entry.value = () => ({ week: Number(week.value), day: Number(day.value), title: title.value.trim(), exercises: rows.map((r) => r.value()) });
      return entry;
    }
    const drawDays = () => fill(list, days.length ? days.map((x) => x.el) : h('p', { class: 'muted small' }, 'Every day was removed. Read the file again to start over.'));
    for (const w of d.workouts) days.push(dayFor(w));
    drawDays();

    const c = d.counts;
    const problems = h('div');
    const useAll = c.suggested ? btn(`Use all ${c.suggested} closest matches`, () => {
      const n = days.reduce((t, x) => t + x.rows.reduce((k, r) => k + r.useSuggestion(), 0), 0);
      toast(n ? `${plural(n, 'closest match', 'closest matches')} chosen. Check them before saving.` : 'Nothing left to fill in.');
    }, 'secondary') : null;
    const save = btn(target ? `Add to ${target.name}` : 'Save the program', (e) => busy(e.currentTarget, async () => {
      fill(problems);
      const sent = days.slice();   // the problems' places are in the order sent
      const body = { workouts: days.map((x) => x.value()), ...(target ? { program_id: target.id } : { program: { name: name.value.trim(), level: level.value, description: desc.value.trim() } }) };
      try {
        const out = await post('/v1/programs/import', body);
        toast(`${out.added_to_existing ? `Added to ${out.name}` : `${out.name} created`}: ${plural(out.workouts, 'workout')}${out.new_exercises ? `, ${plural(out.new_exercises, 'new exercise')} in the library` : ''}.`);
        location.hash = `#/programs/${out.program_id}`;
      } catch (x) {
        fill(problems, h('div', { class: 'dp-error', role: 'alert' }, h('p', null, x.message),
          x.details?.problems?.length ? h('ul', null, x.details.problems.map((p, i) => { const r = x.details.problem_refs?.[i], day = r?.workout != null ? sent[r.workout] : null;
            return h('li', { class: 'small' }, day ? h('button', { type: 'button', class: 'pg-ref', title: 'Go to it in the draft', onClick: () => show(r.exercise != null ? day.rows[r.exercise]?.el : day.el) }, p) : p); })) : null,
          x.details?.problem_count > (x.details?.problems?.length ?? 0) ? h('p', { class: 'small' }, `And ${x.details.problem_count - x.details.problems.length} more.`) : null));
        problems.scrollIntoView({ block: 'center' });
      }
    }), 'primary');

    fill(draftBox,
      panel(`Check the draft from ${d.filename}`, { subtitle: `${plural(c.workouts, 'workout')} over ${plural(d.weeks, 'week')} · ${plural(c.exercises, 'exercise')}: ${c.exact} matched to your library, ${c.suggested} to check, ${c.new} new.` },
        target && at ? h('p', { class: 'small' }, `This goes to ${target.name}, week ${at.week}, day ${at.day}${d.workouts.length > 1 ? ' (the first workout; the others follow it)' : ''}. Change the week or day below if you want it somewhere else; a day the program already has is refused.`)
          : target ? h('p', { class: 'small' }, `These workouts are added to ${target.name}, after its ${plural(target.weeks, 'week')} (from week ${target.weeks + 1}). Change the weeks if you want them somewhere else; days it already has are refused.`)
          : h('div', { class: 'stack' }, h('div', { class: 'form-grid' }, field('Program name', name), field('Level', level)), field('Description', desc)),
        d.notes.length ? h('div', { class: 'stack-tight' }, h('strong', { class: 'small warn-text' }, `Claude wasn't sure about these. Check them against ${spoken ? 'what you said' : 'the file'}${(d.note_items ?? []).some((n) => n.workout != null) ? ' (click one to go to it)' : ''}:`), h('ul', null, (d.note_items ?? d.notes.map((text) => ({ text }))).map((n) => h('li', { class: 'small' }, noteLink(n))))) : null,
        h('p', { class: 'small muted' }, 'Check each exercise: "Matched" is the same name as in your library. A closest match is only offered: press Use it, or type to choose another. Anything not in your library can be added as a new one. Sets and reps read like 3 × 8.'),
        useAll ? h('div', null, useAll) : null, datalist),
      list, problems,
      h('div', { class: 'row wrap' }, save, btn(spoken ? 'Change the words and try again' : 'Start over', () => { fill(draftBox); file.value = ''; lock(false); if (spoken) text.focus(); }, 'ghost')));
    draftBox.scrollIntoView({ block: 'start' });
  }
}
