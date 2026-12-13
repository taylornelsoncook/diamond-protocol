// Two versions only (owner, December 13): Diamond Protocol-Coach (staff) and Diamond Protocol-Athlete (athletes and
// families). The athlete's app and the family account share one list of sections, in one order, under one name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SECTIONS, SECTION_KEYS, APP_FRAME_SECTIONS, ATHLETE_APP, COACH_APP } from '../public/js/athlete-sections.js';

const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');

test('one list of sections for athletes and families', () => {
  assert.deepEqual(SECTION_KEYS, ['workout', 'team', 'sprint', 'accountability', 'performance', 'education', 'profile']);
  assert.ok(APP_FRAME_SECTIONS.includes('sprint'), 'families reach Sprint (Mobile Coach) too');
  for (const k of APP_FRAME_SECTIONS) assert.ok(SECTION_KEYS.includes(k));
  const parent = read('js/parent.js'), client = read('js/client.js');
  assert.match(parent, /from '\.\/athlete-sections\.js'/);
  assert.match(client, /from '\.\/athlete-sections\.js'/);
  assert.match(parent, /\[\['overview', 'Overview'\], \.\.\.SECTIONS, \['parents', 'For parents'\]\]/, 'a parent\'s strip is the athlete\'s, with Overview and For parents');
  assert.match(client, /fill\(tabs, SECTIONS\.map\(/, 'the private link\'s own bar is the same list');
  // The iPhone app (PR 130) draws the bottom bar from these keys: they stay.
  assert.match(parent, /\['home', 'Home'[^\n]*\['book', 'Book'[^\n]*\['progress', 'Progress'[^\n]*\['programs', 'Programs'[^\n]*\['family', 'Family'/);
  assert.equal(SECTIONS.length, new Set(SECTION_KEYS).size);
});

test('the two names', () => {
  assert.equal(ATHLETE_APP, 'Diamond Protocol-Athlete');
  assert.equal(COACH_APP, 'Diamond Protocol-Coach');
  assert.match(read('parent.html'), /<title>Diamond Protocol-Athlete<\/title>/);
  assert.match(read('client.html'), /<title>Diamond Protocol-Athlete<\/title>/);
  assert.match(read('index.html'), /<title>Diamond Protocol-Coach<\/title>/);
  for (const m of ['app.webmanifest', 'parent.webmanifest']) assert.equal(JSON.parse(read(m)).name, 'Diamond Protocol-Athlete');
});
