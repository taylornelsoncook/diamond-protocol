// Simple Strength 1 to 8 (owner's ask, December 13): eight built-in programs from an 8-step exercise progression map,
// put in once on start-up. Program N uses step N of every movement pattern; four days, two blocks a day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { installStarterPrograms, PATTERNS, ownerReps, DAYS, WEEKS } from '../src/services/starter-programs.js';
import { getProgram, listPrograms, listExercises, createExercise, deleteProgram } from '../src/services/programs.js';
import { listAlternatives } from '../src/services/substitutions.js';

test('installs eight programs once, with the owner\'s days and blocks', () => {
  const { ctx } = createApp({ testMode: true, jobs: false });
  const mine = createExercise(ctx, { name: 'goblet squat', category: 'Lower body' });   // already in the library: reused
  const made = installStarterPrograms(ctx);
  assert.deepEqual(made, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Simple Strength ${n}`));
  for (const key of Object.keys(PATTERNS)) assert.equal(PATTERNS[key].length, 8, key);

  const list = listPrograms(ctx);
  assert.equal(list.length, 8);
  const p4 = getProgram(ctx, list.find((p) => p.name === 'Simple Strength 4').id);
  assert.equal(p4.weeks, WEEKS);
  assert.equal(p4.workouts.length, WEEKS * 4);
  const a = p4.workouts.find((w) => w.week === 1 && w.day === 1);
  assert.equal(a.title, 'A day');
  assert.deepEqual(a.blocks.map((b) => [b.name, b.kind]), [['Block 1', 'superset'], ['Block 2', 'superset']]);
  assert.deepEqual(a.exercises.map((x) => x.name), ['goblet squat', 'Bent-Over DB Row', 'Bodyweight Push-Up', 'Forearm Plank']);
  assert.equal(a.exercises[0].exercise_id, mine.id);
  assert.deepEqual(a.exercises.map((x) => x.label), ['A1', 'A2', 'B1', 'B2']);
  const d = p4.workouts.find((w) => w.week === 1 && w.day === 4);
  assert.equal(d.blocks[1].kind, 'circuit');
  assert.deepEqual(d.exercises.map((x) => x.name), ['Bodyweight Walking Lunge', 'Standing Single-Arm Landmine Press', 'Hollow Body Hold', 'Standing DB Biceps Curl', 'Two-Hand Overhead DB Triceps Extension', 'Dead Hang']);
  // The C day's push and the D day's anti-extension are the second lists, not the A day's again.
  const c = p4.workouts.find((w) => w.week === 1 && w.day === 3);
  assert.equal(c.exercises[2].name, 'Incline DB Bench Press');
  // Week 3 adds a set, week 4 drops one.
  const sets = (wk) => p4.workouts.find((w) => w.week === wk && w.day === 1).exercises[0].sets;
  assert.deepEqual([1, 2, 3, 4].map(sets), [3, 3, 4, 2]);
  // Every step of every day's patterns, in order.
  for (const [n, p] of listPrograms(ctx).map((x) => [Number(x.name.split(' ').pop()), getProgram(ctx, x.id)])) {
    p.workouts.filter((w) => w.week === 1).forEach((w) => {
      const keys = DAYS[w.day - 1].slice(1).flat();
      assert.deepEqual(w.exercises.map((x) => x.name.toLowerCase()), keys.map((k) => PATTERNS[k][n - 1][0].toLowerCase()));
    });
  }
  // Holds are timed, carries a distance; prescriptions read.
  const p1 = getProgram(ctx, list.find((p) => p.name === 'Simple Strength 1').id);
  const hold = p1.workouts[0].exercises.find((x) => x.name === 'Supine Dead Bug Hold');
  assert.equal(hold.time_seconds, 20);
  assert.match(hold.prescription, /20 sec/);
  assert.ok(p1.workouts.every((w) => w.exercises.every((x) => x.rest_seconds == null)), 'no rest times');
  const w1 = p1.workouts.filter((w) => w.week === 1).flatMap((w) => w.exercises);
  const noteOf = (n) => w1.find((x) => x.name === n).note;
  assert.equal(noteOf('Bodyweight Box Squat'), 'Add weight when necessary.');
  assert.equal(noteOf('Short Lever Side Plank'), 'Each side. Add weight when necessary.');
  assert.equal(noteOf('Seated Lat Pulldown') ?? null, null);
  assert.equal(w1.find((x) => x.name === 'Wall Push-Up').reps, '25');
  assert.match(w1.find((x) => x.name === 'Wall Push-Up').prescription, /3 × 25/);
  assert.equal(w1.find((x) => x.name === 'Bodyweight Split Squat').reps, '25/side');
  assert.equal(w1.find((x) => x.name === 'Supine Dead Bug Hold').time_seconds, 20);
  assert.equal(ownerReps(PATTERNS.vertical_pull.find((e) => e[0] === 'Eccentric Chin-Up')), '8');
  assert.equal(ownerReps(['Parallel Bar Dip', 'bw', '', '', 'bodyweight']), '12');
  // Keiser steps have a cable swap an athlete may pick.
  const keiser = listExercises(ctx).find((e) => e.name === 'Keiser Anti-Rotation Step-Out');
  assert.deepEqual(listAlternatives(ctx, keiser.id).map((x) => x.name), ['Cable Anti-Rotation Step-Out']);
  assert.ok(listExercises(ctx).find((e) => e.name === 'Barbell Front Squat').equipment.includes('barbell'));

  // Once only: a deleted program never comes back, nothing is doubled.
  deleteProgram(ctx, list[0].id);
  assert.deepEqual(installStarterPrograms(ctx), []);
  assert.equal(listPrograms(ctx).length, 7);
});

test('a program the owner already named Simple Strength N is left alone', () => {
  const { ctx } = createApp({ testMode: true, jobs: false });
  ctx.db.run(`INSERT INTO programs (id, name, weeks, created_at, kind) VALUES ('prog_own', 'Simple Strength 2', 1, ?, 'program')`, ctx.now());
  assert.equal(installStarterPrograms(ctx).length, 7);
  assert.equal(listPrograms(ctx).filter((p) => p.name === 'Simple Strength 2').length, 1);
});
