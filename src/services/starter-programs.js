// Built-in programs the owner asked for, put into the database once on start-up (src/index.js), so they appear on
// staging and production without anyone typing them in. The owner can then edit, copy, assign or delete them like any
// program: each set is installed once (settings key `starter_programs` remembers it), so a deleted one never comes back
// and an edited one is never overwritten.
//
// Simple Strength 1 to 8 (owner's ask, December 13, from an "Exercise Progression Map" picture: eleven movement
// patterns, each an 8-step progression from easiest to hardest; "program 1 should be all the exercises with a 1 by
// their name"). The number is the step: Simple Strength 3 uses step 3 of every pattern. Four days, each two blocks of
// two patterns run as supersets, exactly as the owner laid them out. Patterns the picture doesn't cover (a second
// horizontal push and anti-extension so the two days that use them differ, a unilateral pull, a unilateral vertical
// push, and a biceps/triceps/forearm combination) are our own progressions from common strength-and-conditioning
// practice. Sets, reps and RPE are starting values (no rest times, by the owner's ask) for the coach to change; nothing about them is the owner's.
import { newId } from '../util.js';
import { insertSlot, syncBlocks, tagFields } from './programs.js';
import { rxText } from './rx.js';

export const SETTING_KEY = 'starter_programs';
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8];
// Owner: "for all the bodyweight stuff add a note that says 'add weight when necessary'". Every exercise the body
// loads, apart from assisted versions (the step up is less help, not more weight) and the plyometric push-up (speed).
const BW_NOTE = 'Add weight when necessary.';
const BW_ALSO = new Set(['Stability Ball Rollout', 'Kneeling Ab Wheel Rollout', 'Slider Body Saw']);
const BW_NOT = new Set(['Feet-Assisted Chin-Up', 'Band-Assisted Chin-Up', 'Plyometric Push-Up']);
export const addsWeightNote = ([name, , , , equipment]) =>
  !BW_NOT.has(name) && (BW_ALSO.has(name) || String(equipment).split(',').includes('bodyweight'));
// Owner: "any bodyweight exercise i want to go to 25 reps": every bodyweight exercise counted in reps is 25
// (25/side for one side at a time), every week (sets still move); holds and hangs keep their seconds.
const BW_REPS = { reps: '25', bw: '25', eccentric: '25', side: '25/side', core: '25/side', arm: '25' };
// Owner's exceptions (December 14).
const OWNER_REPS = { 'Eccentric Chin-Up': '8', 'Bodyweight Chin-Up': '8', 'Bodyweight Pull-Up': '8', 'Single-Leg Squat': '12/side', 'Parallel Bar Dip': '12', 'Archer Inverted Row': '12/side' };
export const ownerReps = (ex) => OWNER_REPS[ex[0]] ?? (addsWeightNote(ex) ? BW_REPS[ex[1]] ?? null : null);
const KEISER_NOTE = 'No Keiser machine? Use a cable or a long band at the same height.';

// [name, how it's prescribed, category, movement, equipment]
// How: reps (two-sided strength), side (per side strength), bw (bodyweight reps), core (per side, controlled),
// power (fast, low reps), hold (seconds), hold_side (seconds each side), carry (yards), carry_side (yards each side), plyo, eccentric, arm, grip_hold.
const P = {
  vertical_push: [
    ['Seated Machine Shoulder Press', 'reps', 'Upper body', 'push', 'machine'],
    ['Seated DB Shoulder Press (Back Supported)', 'reps', 'Upper body', 'push', 'dumbbell,bench'],
    ['Seated DB Shoulder Press (Unsupported)', 'reps', 'Upper body', 'push', 'dumbbell,bench'],
    ['Half-Kneeling Landmine Press', 'side', 'Upper body', 'push', 'barbell'],
    ['Standing DB Shoulder Press', 'reps', 'Upper body', 'push', 'dumbbell'],
    ['Standing Single-Arm DB Shoulder Press', 'side', 'Upper body', 'push', 'dumbbell'],
    ['Barbell Overhead Press', 'reps', 'Upper body', 'push', 'barbell'],
    ['Barbell Push Press', 'power', 'Power', 'push', 'barbell']
  ],
  vertical_pull: [
    ['Seated Lat Pulldown', 'reps', 'Upper body', 'pull', 'machine,cable'],
    ['Half-Kneeling Single-Arm Lat Pulldown', 'side', 'Upper body', 'pull', 'cable'],
    ['Feet-Assisted Chin-Up', 'bw', 'Upper body', 'pull', 'bodyweight'],
    ['Band-Assisted Chin-Up', 'bw', 'Upper body', 'pull', 'band'],
    ['Eccentric Chin-Up', 'eccentric', 'Upper body', 'pull', 'bodyweight'],
    ['Bodyweight Chin-Up', 'bw', 'Upper body', 'pull', 'bodyweight'],
    ['Bodyweight Pull-Up', 'bw', 'Upper body', 'pull', 'bodyweight'],
    ['Weighted Pull-Up', 'reps', 'Upper body', 'pull', 'other']
  ],
  horizontal_push: [
    ['Wall Push-Up', 'bw', 'Upper body', 'push', 'bodyweight'],
    ['Incline Push-Up', 'bw', 'Upper body', 'push', 'bodyweight,bench'],
    ['Knee Push-Up', 'bw', 'Upper body', 'push', 'bodyweight'],
    ['Bodyweight Push-Up', 'bw', 'Upper body', 'push', 'bodyweight'],
    ['DB Bench Press', 'reps', 'Upper body', 'push', 'dumbbell,bench'],
    ['Barbell Bench Press', 'reps', 'Upper body', 'push', 'barbell,bench'],
    ['Weighted Push-Up', 'reps', 'Upper body', 'push', 'other'],
    ['Plyometric Push-Up', 'plyo', 'Power', 'push', 'bodyweight']
  ],
  // Ours: a pressing line toward the incline barbell bench (owner's example).
  horizontal_push_2: [
    ['Seated Machine Chest Press', 'reps', 'Upper body', 'push', 'machine'],
    ['DB Floor Press', 'reps', 'Upper body', 'push', 'dumbbell'],
    ['Low-Incline DB Bench Press', 'reps', 'Upper body', 'push', 'dumbbell,bench'],
    ['Incline DB Bench Press', 'reps', 'Upper body', 'push', 'dumbbell,bench'],
    ['Alternating Incline DB Bench Press', 'side', 'Upper body', 'push', 'dumbbell,bench'],
    ['Single-Arm Incline DB Bench Press', 'side', 'Upper body', 'push', 'dumbbell,bench'],
    ['Incline Barbell Bench Press', 'reps', 'Upper body', 'push', 'barbell,bench'],
    ['Paused Incline Barbell Bench Press', 'reps', 'Upper body', 'push', 'barbell,bench']
  ],
  horizontal_pull: [
    ['Chest-Supported DB Row', 'reps', 'Upper body', 'pull', 'dumbbell,bench'],
    ['Seated Cable Row', 'reps', 'Upper body', 'pull', 'cable'],
    ['Bench-Supported Single-Arm DB Row', 'side', 'Upper body', 'pull', 'dumbbell,bench'],
    ['Bent-Over DB Row', 'reps', 'Upper body', 'pull', 'dumbbell'],
    ['Barbell Bent-Over Row', 'reps', 'Upper body', 'pull', 'barbell'],
    ['Inverted Row', 'bw', 'Upper body', 'pull', 'bodyweight,barbell'],
    ['Feet-Elevated Inverted Row', 'bw', 'Upper body', 'pull', 'bodyweight,barbell,box'],
    ['Pendlay Row', 'reps', 'Upper body', 'pull', 'barbell']
  ],
  // Ours: one arm at a time, from seated and supported to standing on one leg.
  unilateral_pull: [
    ['Seated Single-Arm Cable Row', 'side', 'Upper body', 'pull', 'cable'],
    ['Half-Kneeling Single-Arm Cable Row', 'side', 'Upper body', 'pull', 'cable'],
    ['Tripod Single-Arm DB Row', 'side', 'Upper body', 'pull', 'dumbbell,bench'],
    ['Single-Arm Landmine Row', 'side', 'Upper body', 'pull', 'barbell'],
    ['Staggered-Stance Single-Arm Cable Row', 'side', 'Upper body', 'pull', 'cable'],
    ['Meadows Row', 'side', 'Upper body', 'pull', 'barbell'],
    ['Single-Leg Single-Arm DB Row', 'side', 'Upper body', 'pull', 'dumbbell'],
    ['Archer Inverted Row', 'side', 'Upper body', 'pull', 'bodyweight,barbell']
  ],
  bilateral_knee: [
    ['Bodyweight Box Squat', 'reps', 'Lower body', 'squat', 'bodyweight,box'],
    ['Bodyweight Squat', 'reps', 'Lower body', 'squat', 'bodyweight'],
    ['Goblet Box Squat', 'reps', 'Lower body', 'squat', 'dumbbell,kettlebell,box'],
    ['Goblet Squat', 'reps', 'Lower body', 'squat', 'dumbbell,kettlebell'],
    ['Double DB Front Squat', 'reps', 'Lower body', 'squat', 'dumbbell'],
    ['Barbell Box Squat', 'reps', 'Lower body', 'squat', 'barbell,box'],
    ['Barbell Back Squat', 'reps', 'Lower body', 'squat', 'barbell'],
    ['Barbell Front Squat', 'reps', 'Lower body', 'squat', 'barbell']
  ],
  unilateral_knee: [
    ['Bodyweight Split Squat', 'side', 'Lower body', 'lunge', 'bodyweight'],
    ['DB Split Squat', 'side', 'Lower body', 'lunge', 'dumbbell'],
    ['DB Reverse Lunge', 'side', 'Lower body', 'lunge', 'dumbbell'],
    ['Bodyweight Walking Lunge', 'side', 'Lower body', 'lunge', 'bodyweight'],
    ['DB Walking Lunge', 'side', 'Lower body', 'lunge', 'dumbbell'],
    ['Front Foot Elevated Split Squat', 'side', 'Lower body', 'lunge', 'dumbbell,box'],
    ['Rear Foot Elevated Split Squat', 'side', 'Lower body', 'lunge', 'dumbbell,bench'],
    ['Single-Leg Squat', 'side', 'Lower body', 'squat', 'bodyweight,box']
  ],
  bilateral_hip: [
    ['Bodyweight Glute Bridge', 'reps', 'Lower body', 'hinge', 'bodyweight'],
    ['Bodyweight Hip Thrust', 'reps', 'Lower body', 'hinge', 'bodyweight,bench'],
    ['Plate-Loaded Hip Hinge', 'reps', 'Lower body', 'hinge', 'other'],
    ['DB Romanian Deadlift', 'reps', 'Lower body', 'hinge', 'dumbbell'],
    ['Trap Bar Deadlift', 'reps', 'Lower body', 'hinge', 'trap bar'],
    ['Barbell Hip Thrust', 'reps', 'Lower body', 'hinge', 'barbell,bench'],
    ['Barbell Romanian Deadlift', 'reps', 'Lower body', 'hinge', 'barbell'],
    ['Barbell Conventional Deadlift', 'reps', 'Lower body', 'hinge', 'barbell']
  ],
  unilateral_hip: [
    ['Single-Leg Glute Bridge', 'side', 'Lower body', 'hinge', 'bodyweight'],
    ['Single-Leg Hip Thrust', 'side', 'Lower body', 'hinge', 'bodyweight,bench'],
    ['Landmine Single-Leg Hip Thrust', 'side', 'Lower body', 'hinge', 'barbell,bench'],
    ['DB Kickstand RDL', 'side', 'Lower body', 'hinge', 'dumbbell'],
    ['Assisted Single-Leg RDL', 'side', 'Lower body', 'hinge', 'dumbbell,other'],
    ['Bodyweight Single-Leg RDL', 'side', 'Lower body', 'hinge', 'bodyweight'],
    ['Single-Leg DB RDL (Contralateral)', 'side', 'Lower body', 'hinge', 'dumbbell'],
    ['Barbell Single-Leg RDL', 'side', 'Lower body', 'hinge', 'barbell']
  ],
  anti_extension: [
    ['Supine Dead Bug Hold', 'hold', 'Core', 'core', 'bodyweight'],
    ['Alternating Dead Bug', 'core', 'Core', 'core', 'bodyweight'],
    ['Band-Resisted Dead Bug', 'core', 'Core', 'core', 'band'],
    ['Forearm Plank', 'hold', 'Core', 'core', 'bodyweight'],
    ['Long Lever Plank', 'hold', 'Core', 'core', 'bodyweight'],
    ['Stability Ball Rollout', 'bw', 'Core', 'core', 'other'],          // cut off in the picture ("Stability Ball …"): our reading
    ['Keiser Tall-Kneeling Overhead Hold', 'hold', 'Core', 'core', 'machine,cable', KEISER_NOTE],
    ['Kneeling Ab Wheel Rollout', 'bw', 'Core', 'core', 'other']
  ],
  // Ours: the D day's anti-extension, so it isn't the A day's again.
  anti_extension_2: [
    ['Incline Plank (Hands on Bench)', 'hold', 'Core', 'core', 'bodyweight,bench'],
    ['Bent-Knee Hollow Hold', 'hold', 'Core', 'core', 'bodyweight'],
    ['Plank with Alternating Leg Lift', 'core', 'Core', 'core', 'bodyweight'],
    ['Hollow Body Hold', 'hold', 'Core', 'core', 'bodyweight'],
    ['Stability Ball Plank', 'hold', 'Core', 'core', 'other'],
    ['Slider Body Saw', 'bw', 'Core', 'core', 'other'],
    ['Hollow Body Rock', 'bw', 'Core', 'core', 'bodyweight'],
    ['Stability Ball Stir the Pot', 'core', 'Core', 'core', 'other']
  ],
  anti_rotation: [
    ['Bird Dog', 'core', 'Core', 'core', 'bodyweight'],
    ['High Plank Shoulder Taps', 'core', 'Core', 'core', 'bodyweight'],
    ['Tall-Kneeling Pallof Press', 'core', 'Core', 'core', 'cable,band'],
    ['Half-Kneeling Pallof Press', 'core', 'Core', 'core', 'cable,band'],
    ['Bear Plank Shoulder Taps', 'core', 'Core', 'core', 'bodyweight'],
    ['High Plank DB Drag', 'core', 'Core', 'core', 'dumbbell'],
    ['Keiser Anti-Rotation Step-Out', 'core', 'Core', 'core', 'machine,cable', KEISER_NOTE],
    ['Keiser Anti-Rotation Step and Stick', 'core', 'Core', 'core', 'machine,cable', KEISER_NOTE]
  ],
  anti_lateral: [
    ['Short Lever Side Plank', 'hold_side', 'Core', 'core', 'bodyweight'],
    ['Full Side Plank', 'hold_side', 'Core', 'core', 'bodyweight'],
    ['DB Suitcase Hold', 'hold_side', 'Core', 'carry', 'dumbbell,kettlebell'],
    ['DB Suitcase Carry', 'carry_side', 'Core', 'carry', 'dumbbell,kettlebell'],
    ['Side Plank with Hip Abduction', 'core', 'Core', 'core', 'bodyweight'],
    ['Copenhagen Side Plank Hold', 'hold_side', 'Core', 'core', 'bench'],
    ['Single-Arm Overhead Carry', 'carry_side', 'Core', 'carry', 'dumbbell,kettlebell'],
    ['Offset Loaded March', 'carry', 'Core', 'carry', 'dumbbell,kettlebell']
  ],
  // Ours: one arm overhead, from seated and supported to a single-arm push press.
  unilateral_vertical_push: [
    ['Seated Single-Arm DB Shoulder Press (Back Supported)', 'side', 'Upper body', 'push', 'dumbbell,bench'],
    ['Tall-Kneeling Single-Arm Landmine Press', 'side', 'Upper body', 'push', 'barbell'],
    ['Half-Kneeling Single-Arm DB Shoulder Press', 'side', 'Upper body', 'push', 'dumbbell'],
    ['Standing Single-Arm Landmine Press', 'side', 'Upper body', 'push', 'barbell'],
    ['Half-Kneeling Bottoms-Up KB Press', 'side', 'Upper body', 'push', 'kettlebell'],
    ['Standing Single-Arm KB Press', 'side', 'Upper body', 'push', 'kettlebell'],
    ['Single-Arm Landmine Push Press', 'power_side', 'Power', 'push', 'barbell'],
    ['Single-Arm DB Push Press', 'power_side', 'Power', 'push', 'dumbbell']
  ],
  // Ours: the arm combination, one exercise each for biceps, triceps and forearms.
  biceps: [
    ['Band Biceps Curl', 'arm', 'Upper body', 'pull', 'band'],
    ['Cable Biceps Curl', 'arm', 'Upper body', 'pull', 'cable'],
    ['Seated Alternating DB Curl', 'arm', 'Upper body', 'pull', 'dumbbell,bench'],
    ['Standing DB Biceps Curl', 'arm', 'Upper body', 'pull', 'dumbbell'],
    ['DB Hammer Curl', 'arm', 'Upper body', 'pull', 'dumbbell'],
    ['Incline DB Curl', 'arm', 'Upper body', 'pull', 'dumbbell,bench'],
    ['EZ-Bar Curl', 'arm', 'Upper body', 'pull', 'barbell'],
    ['Barbell Biceps Curl', 'arm', 'Upper body', 'pull', 'barbell']
  ],
  triceps: [
    ['Band Triceps Pressdown', 'arm', 'Upper body', 'push', 'band'],
    ['Cable Rope Pressdown', 'arm', 'Upper body', 'push', 'cable'],
    ['Close-Grip Incline Push-Up', 'arm', 'Upper body', 'push', 'bodyweight,bench'],
    ['Two-Hand Overhead DB Triceps Extension', 'arm', 'Upper body', 'push', 'dumbbell'],
    ['DB Skull Crusher', 'arm', 'Upper body', 'push', 'dumbbell,bench'],
    ['Cable Overhead Triceps Extension', 'arm', 'Upper body', 'push', 'cable'],
    ['EZ-Bar Skull Crusher', 'arm', 'Upper body', 'push', 'barbell,bench'],
    ['Parallel Bar Dip', 'bw', 'Upper body', 'push', 'bodyweight']
  ],
  forearms: [
    ['DB Wrist Curl', 'arm', 'Upper body', 'other', 'dumbbell,bench'],
    ['DB Reverse Wrist Curl', 'arm', 'Upper body', 'other', 'dumbbell,bench'],
    ['Plate Pinch Hold', 'grip_hold', 'Upper body', 'carry', 'other'],
    ['Dead Hang', 'grip_hold', 'Upper body', 'pull', 'bodyweight'],
    ['Farmer\'s Carry', 'carry', 'Upper body', 'carry', 'dumbbell,kettlebell'],
    ['Reverse-Grip EZ-Bar Curl', 'arm', 'Upper body', 'pull', 'barbell'],
    ['Fat-Grip Farmer\'s Carry', 'carry', 'Upper body', 'carry', 'dumbbell,other'],
    ['Towel Dead Hang', 'grip_hold', 'Upper body', 'pull', 'bodyweight,other']
  ]
};
// Cable or band stand-ins for the Keiser steps, listed as swaps an athlete may pick (Settings → Exercise library).
const KEISER_ALTS = {
  'Keiser Tall-Kneeling Overhead Hold': ['Cable Tall-Kneeling Overhead Hold', 'hold', 'Core', 'core', 'cable,band'],
  'Keiser Anti-Rotation Step-Out': ['Cable Anti-Rotation Step-Out', 'core', 'Core', 'core', 'cable,band'],
  'Keiser Anti-Rotation Step and Stick': ['Cable Anti-Rotation Step and Stick', 'core', 'Core', 'core', 'cable,band']
};

// The owner's days: [title, [block 1 patterns], [block 2 patterns]]. "Rotational core" is the picture's anti-rotation.
export const DAYS = [
  ['A day', ['bilateral_knee', 'horizontal_pull'], ['horizontal_push', 'anti_extension']],
  ['B day', ['unilateral_hip', 'vertical_push'], ['unilateral_pull', 'anti_rotation']],
  ['C day', ['bilateral_hip', 'vertical_pull'], ['horizontal_push_2', 'anti_lateral']],
  ['D day', ['unilateral_knee', 'unilateral_vertical_push'], ['anti_extension_2', 'biceps', 'triceps', 'forearms']]
];
export const PATTERNS = P;
export const WEEKS = 4;

// Starting numbers by level: 1-3 learn the move, 4-6 build, 7-8 strength.
const band = (level) => (level <= 3 ? 0 : level <= 6 ? 1 : 2);
function rx(how, level, { main, block }) {
  const b = band(level);
  const sets = block === 1 ? [3, 3, 4][b] : how === 'arm' || how === 'grip_hold' ? [2, 3, 3][b] : 3;
  const rpe = [6, 7, 8][b];
  const f = { sets };   // no rest times (owner: "take out the rest times"); the athlete's own rest timer applies
  switch (how) {
    case 'reps': f.reps = main ? ['10-12', '8-10', '5-6'][b] : ['10-12', '8-10', '6-8'][b]; f.target_rpe = rpe; break;
    case 'side': f.reps = ['10/side', '8/side', '6/side'][b]; f.target_rpe = rpe; break;
    case 'power': f.reps = '3-5'; f.target_rpe = rpe; f.note = 'Drive the bar up fast with the legs.'; break;
    case 'power_side': f.reps = '4/side'; f.target_rpe = rpe; f.note = 'Dip and drive fast with the legs.'; break;
    case 'bw': f.reps = ['8-12', '6-10', '5-8'][b]; break;
    case 'eccentric': f.reps = '3-5'; f.tempo = '5-0-1-0'; f.note = 'Jump or step to the top, then lower for 5 seconds.'; break;
    case 'plyo': f.reps = '5'; f.note = 'Push off the floor fast; reset between reps.'; break;
    case 'core': f.reps = ['8/side', '10/side', '10/side'][b]; break;
    case 'hold': f.time_seconds = [20, 30, 30][b]; break;
    case 'hold_side': f.time_seconds = [20, 30, 30][b]; f.note = 'Each side.'; break;
    case 'carry': f.distance = '30 yd'; break;
    case 'carry_side': f.distance = '30 yd'; f.note = 'Each side.'; break;
    case 'arm': f.reps = '10-12'; break;
    case 'grip_hold': f.time_seconds = [20, 30, 40][b]; break;
  }
  return f;
}
// Week 3 adds a set, week 4 drops one (a lighter week before the next level).
const setsFor = (base, week) => (week === 3 ? base + 1 : week === 4 ? Math.max(2, base - 1) : base);

const norm = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// The library's exercise with this name (ignoring case and punctuation), else a new one with its tags.
function exerciseId(ctx, byName, [name, , category, movement, equipment, note]) {
  const hit = byName.get(norm(name));
  if (hit) return hit;
  const id = newId('ex');
  const tags = tagFields({ movement, equipment });
  ctx.db.run('INSERT INTO exercises (id, name, video_url, poster_url, instructions, category, movement, muscles, equipment, created_at) VALUES (?, ?, NULL, NULL, ?, ?, ?, NULL, ?, ?)',
    id, name, note ?? null, category, tags.movement, tags.equipment, ctx.now());
  byName.set(norm(name), id);
  return id;
}

function installSimpleStrength(ctx) {
  const byName = new Map(ctx.db.all('SELECT id, name FROM exercises').map((e) => [norm(e.name), e.id]));
  const made = [];
  ctx.db.tx(() => {
    for (const [keiser, alt] of Object.entries(KEISER_ALTS)) {
      const from = exerciseId(ctx, byName, P.anti_extension.concat(P.anti_rotation).find((x) => x[0] === keiser));
      const to = exerciseId(ctx, byName, alt);
      ctx.db.run(`INSERT INTO exercise_alternatives (id, exercise_id, alt_exercise_id, tag, note, created_at) VALUES (?, ?, ?, 'other', ?, ?)
        ON CONFLICT (exercise_id, alt_exercise_id) DO NOTHING`, newId('alt'), from, to, 'No Keiser machine', ctx.now());
    }
    for (const level of LEVELS) {
      const name = `Simple Strength ${level}`;
      if (ctx.db.get(`SELECT id FROM programs WHERE name = ? COLLATE NOCASE AND kind = 'program'`, name)) continue;   // the owner already has one
      const id = newId('prog');
      ctx.db.run(`INSERT INTO programs (id, name, description, level, weeks, created_at, kind, sport, setting, author_id, author_name) VALUES (?, ?, ?, ?, ?, ?, 'program', NULL, 'facility', NULL, 'Diamond Protocol')`,
        id, name, `Step ${level} of 8 of every movement pattern. Four days (A to D), two supersets a day. Weeks 1 and 2 learn the numbers, week 3 adds a set, week 4 is lighter. Sets and reps are starting points: change them, or swap one exercise up or down a step for an athlete who is ahead or behind in that pattern.`,
        `Level ${level}`, WEEKS, ctx.now());
      ctx.db.run('INSERT INTO program_phases (id, program_id, name, kind, start_week, end_week, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', newId('ph'), id, 'Build', 'build', 1, 3, null, ctx.now());
      ctx.db.run('INSERT INTO program_phases (id, program_id, name, kind, start_week, end_week, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', newId('ph'), id, 'Lighter week', 'deload', 4, 4, null, ctx.now());
      for (let week = 1; week <= WEEKS; week++) {
        DAYS.forEach(([title, ...blocks], d) => {
          const wid = newId('wo');
          ctx.db.run('INSERT INTO workouts (id, program_id, week, day, title, warmup_id, cooldown_id, instructions) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL)', wid, id, week, d + 1, title);
          let pos = 0;
          blocks.forEach((patterns, bi) => {
            const bid = newId('wb');
            ctx.db.run('INSERT INTO workout_blocks (id, workout_id, name, kind, position, complex_id) VALUES (?, ?, ?, ?, ?, NULL)', bid, wid, `Block ${bi + 1}`, patterns.length > 2 ? 'circuit' : 'superset', bi + 1);
            patterns.forEach((key, pi) => {
              const ex = P[key][level - 1];
              const f = rx(ex[1], level, { main: bi === 0 && pi === 0, block: bi + 1 });
              f.sets = setsFor(f.sets, week);
              if (ownerReps(ex)) f.reps = ownerReps(ex);
              if (ex[5] && !f.note) f.note = ex[5];
              if (addsWeightNote(ex)) f.note = f.note ? `${f.note} ${BW_NOTE}` : BW_NOTE;
              f.prescription = rxText(f);
              insertSlot(ctx, wid, exerciseId(ctx, byName, ex), ++pos, { ...f, block_id: bid });
            });
          });
          syncBlocks(ctx, wid);
        });
      }
      made.push(name);
    }
  });
  return made;
}

const SETS = { simple_strength: installSimpleStrength };
// Installs every set not installed before; answers the program names made.
export function installStarterPrograms(ctx) {
  const done = new Set(JSON.parse(ctx.db.get('SELECT value FROM settings WHERE key = ?', SETTING_KEY)?.value ?? '[]'));
  const made = [];
  for (const [key, fn] of Object.entries(SETS)) {
    if (done.has(key)) continue;
    made.push(...fn(ctx));
    done.add(key);
    ctx.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', SETTING_KEY, JSON.stringify([...done]));
  }
  return made;
}
