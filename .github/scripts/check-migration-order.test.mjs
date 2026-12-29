// node --test .github/scripts/check-migration-order.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findGaps } from './check-applied-migrations.mjs';
import {
  checkAgainstBase,
  checkWholeFile,
  editedMergedSql,
} from './check-migration-order.mjs';

const NOW = Date.parse('2026-12-18T16:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
// The 2026-12-18 values: hand-picked, the last two later than NOW.
const WHEN_132 = 1797600000000;
const WHEN_133 = 1797700000000;

const entry = (idx, when, name) => ({
  idx,
  when,
  tag: `${String(idx).padStart(4, '0')}_${name}`,
});
const first = entry(0, WHEN_132 - 2, 'first');
const second = entry(1, WHEN_132 - 1, 'second');
const theme = entry(2, WHEN_132, 'space_theme');
const channel = entry(3, WHEN_133, 'space_channel_index');
const merged = [first, second, theme, channel];

test('an entry inserted below the newest one on the base fails (the outage)', () => {
  const base = [first, second, channel];
  const errors = checkAgainstBase(base, merged, NOW);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /0002_space_theme .* is not above/);
  assert.match(errors[0], /renumber to 4, set `when` to 1797700000001/);
  assert.match(errors[1], /0003_space_channel_index .* moved/);
});

test('a higher idx with an older `when` fails', () => {
  const late = entry(4, WHEN_133 - 1, 'late');
  const errors = checkAgainstBase(merged, [...merged, late], NOW);
  assert.match(errors.join(), /0004_late .* is not above/);
});

test('`baseMax + 1` passes while the base is in the future', () => {
  const next = entry(4, WHEN_133 + 1, 'next');
  assert.deepEqual(checkAgainstBase(merged, [...merged, next], NOW), []);
});

test('a `when` a day ahead fails', () => {
  const base = [first, second];
  const future = entry(2, NOW + DAY, 'future');
  const errors = checkAgainstBase(base, [...base, future], NOW);
  assert.match(errors.join(), /0002_future .* is in the future/);
});

test('a current `when` passes', () => {
  const base = [entry(0, NOW - DAY, 'old')];
  const head = [...base, entry(1, NOW, 'current')];
  assert.deepEqual(checkAgainstBase(base, head, NOW), []);
});

test('editing the `when` of a merged entry fails', () => {
  const edited = [first, second, { ...theme, when: WHEN_132 + 1 }, channel];
  const errors = checkAgainstBase(merged, edited, NOW);
  assert.match(errors.join(), /0002_space_theme .* was changed/);
});

test('editing any other field of a merged entry fails', () => {
  for (const change of [{ breakpoints: false }, { version: '6' }]) {
    const edited = [first, second, { ...theme, ...change }, channel];
    const errors = checkAgainstBase(merged, edited, NOW);
    assert.match(errors.join(), /0002_space_theme .* was changed/);
  }
});

test('the suggested `when` sorts above every earlier new entry', () => {
  const base = [entry(0, NOW - 10_000, 'old')];
  const ahead = entry(1, NOW + 1000, 'ahead');
  const behind = entry(2, NOW - 10_000, 'behind');
  const errors = checkAgainstBase(base, [...base, ahead, behind], NOW);
  assert.equal(errors.length, 1);
  assert.match(errors[0], new RegExp(`set \`when\` to ${NOW + 1001}`));
});

test('an edited merged SQL file is reported, a new one is not', () => {
  const dir = 'packages/storage-postgres/migrations';
  const changed = [
    `${dir}/${theme.tag}.sql`,
    `${dir}/0004_new.sql`,
    `${dir}/meta/_journal.json`,
  ];
  const warnings = editedMergedSql(changed, merged);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /0002_space_theme\.sql is already merged/);
});

test('removing a merged entry fails', () => {
  const errors = checkAgainstBase(merged, [first, second, theme], NOW);
  assert.match(errors.join(), /0003_space_channel_index .* removed/);
});

test('the whole-file rule', () => {
  const tags = new Set(merged.map((e) => e.tag));
  assert.deepEqual(checkWholeFile(merged, tags), []);

  const problems = (entries, sql = tags) => checkWholeFile(entries, sql).join();
  assert.match(problems([first, second, channel]), /no gaps/);
  assert.match(
    problems([first, { ...second, tag: '0007_second' }]),
    /prefix does not match/,
  );
  assert.match(
    problems([first, { ...second, when: first.when }]),
    /must be later/,
  );
  assert.match(problems([first, { ...first, idx: 1 }]), /duplicate tag/);
  assert.match(problems(merged, new Set()), /\.sql is missing/);
});

test('the deploy guard lists journal entries the database never recorded', () => {
  const recorded = [first, second, channel].map((e) => String(e.when));
  assert.deepEqual(findGaps(merged, recorded), [theme]);
});

test('the deploy guard accepts a skipped entry once its replacement is recorded', () => {
  const skipped = entry(132, WHEN_132, 'space_theme');
  const reapply = entry(134, WHEN_133 + 1, 'space_theme_reapply');
  const journal = [skipped, reapply];
  assert.deepEqual(findGaps(journal, [String(reapply.when)]), []);
  assert.deepEqual(findGaps(journal, []), journal);
});

test('the deploy guard accepts skipped 0137 audit actions once 0139 is recorded', () => {
  const skipped = {
    idx: 137,
    tag: '0137_control_plane_audit_update_actions',
    when: 1797924291693,
  };
  const later = {
    idx: 138,
    tag: '0138_space_task_board',
    when: 1798392878127,
  };
  const reapply = {
    idx: 139,
    tag: '0139_control_plane_audit_update_actions_reapply',
    when: 1798570281358,
  };
  const journal = [skipped, later, reapply];
  assert.deepEqual(findGaps(journal, [String(later.when)]), [skipped, reapply]);
  assert.deepEqual(
    findGaps(journal, [String(later.when), String(reapply.when)]),
    [],
  );
});
