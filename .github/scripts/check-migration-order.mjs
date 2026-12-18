// Migration order guard (#3066). `drizzle-kit migrate` applies only the journal entries whose
// `when` is later than the newest one already recorded in the database, and reports success for
// the rest, so a new migration that sorts below a merged one never runs in production.
//
// Usage, from the repo root:
//   node .github/scripts/check-migration-order.mjs <base-ref> [head-ref]
//   node .github/scripts/check-migration-order.mjs --whole-file [head-ref]
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DIR = 'packages/storage-postgres/migrations';
const JOURNAL = `${DIR}/meta/_journal.json`;
const FUTURE_SLACK_MS = 10 * 60 * 1000;
const BASE_FUTURE_SLACK_MS = 1000;
// A merged entry must keep every one of these.
const FIELDS = ['idx', 'version', 'when', 'breakpoints'];

const iso = (when) => {
  const date = new Date(when);
  return Number.isNaN(date.getTime()) ? String(when) : date.toISOString();
};

const describe = (entry) =>
  `${entry.tag} (idx ${entry.idx}, when ${entry.when} = ${iso(entry.when)})`;

/** Rule 3: the journal is consistent on its own. */
export function checkWholeFile(entries, sqlTags) {
  const errors = [];
  const seen = new Set();
  entries.forEach((entry, position) => {
    const fail = (problem) => errors.push(`${describe(entry)}: ${problem}`);
    const previous = entries[position - 1];
    if (entry.idx !== position)
      fail(`idx must be ${position}; idx counts up from 0 with no gaps.`);
    if (!entry.tag.startsWith(`${String(entry.idx).padStart(4, '0')}_`))
      fail('the tag prefix does not match idx.');
    if (!Number.isSafeInteger(entry.when)) fail('`when` must be an integer.');
    else if (previous && !(entry.when > previous.when))
      fail(`\`when\` must be later than ${describe(previous)} above it.`);
    if (seen.has(entry.tag)) fail('duplicate tag.');
    seen.add(entry.tag);
    if (!sqlTags.has(entry.tag)) fail(`${DIR}/${entry.tag}.sql is missing.`);
  });
  return errors;
}

/** Rules 1, 2 and 4: what the head changes compared with the base. */
export function checkAgainstBase(base, head, now) {
  const errors = [];
  const baseMaxIdx = Math.max(-1, ...base.map((entry) => entry.idx));
  const baseMaxWhen = Math.max(0, ...base.map((entry) => entry.when));
  const baseTags = new Set(base.map((entry) => entry.tag));
  // The second term lets `baseMax + 1` through while the base itself is in the future.
  const latestAllowed = Math.max(
    now + FUTURE_SLACK_MS,
    baseMaxWhen + BASE_FUTURE_SLACK_MS,
  );

  // The suggested `when` must also sort above the new entries before this one.
  let floor = baseMaxWhen;
  head
    .filter((entry) => !baseTags.has(entry.tag))
    .forEach((entry, offset) => {
      const suggested = Math.max(now, floor + 1);
      const fix = `Fix: renumber to ${
        baseMaxIdx + 1 + offset
      }, set \`when\` to ${suggested}.`;
      const above = entry.idx > baseMaxIdx && entry.when > baseMaxWhen;
      const current = entry.when <= latestAllowed;
      floor = above && current && entry.when > floor ? entry.when : suggested;
      if (!above)
        errors.push(
          `${describe(entry)} is not above the newest migration on the base ` +
            `(idx ${baseMaxIdx}, when ${iso(
              baseMaxWhen,
            )}), so a database that has ` +
            `already applied that one would skip it. ${fix}`,
        );
      else if (!current)
        errors.push(
          `${describe(
            entry,
          )} is in the future, which would make later migrations ` +
            `sort below it and be skipped. ${fix}`,
        );
    });

  base.forEach((entry, position) => {
    const index = head.findIndex((other) => other.tag === entry.tag);
    const kept = head[index];
    const restore =
      'Merged migrations must not change: restore this entry, and';
    if (!kept)
      errors.push(
        `${describe(
          entry,
        )} was removed or renamed. ${restore} add a new migration instead.`,
      );
    else if (FIELDS.some((field) => kept[field] !== entry[field]))
      errors.push(
        `${describe(entry)} was changed (${FIELDS.filter(
          (field) => kept[field] !== entry[field],
        )
          .map((field) => `${field} ${entry[field]} -> ${kept[field]}`)
          .join(', ')}). ${restore} add a new migration instead.`,
      );
    else if (index !== position)
      errors.push(
        `${describe(
          entry,
        )} moved from position ${position} to ${index}: an entry was ` +
          'inserted or removed above it. Append new entries at the end.',
      );
  });

  return errors;
}

/**
 * Merged migrations whose SQL changed. A warning, not an error: a database that already applied
 * one does not run it again, so the edit reaches new databases only. That is sometimes the point
 * (#2782), and otherwise a new migration is needed.
 */
export function editedMergedSql(changedFiles, base) {
  const tags = new Set(base.map((entry) => entry.tag));
  return changedFiles
    .filter((file) => file.startsWith(`${DIR}/`) && file.endsWith('.sql'))
    .map((file) => file.slice(DIR.length + 1, -'.sql'.length))
    .filter((tag) => tags.has(tag))
    .map(
      (tag) =>
        `${DIR}/${tag}.sql is already merged and was edited. Databases that applied it will ` +
        'not run it again: if they need the change, add a new idempotent migration.',
    );
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

const readEntries = (ref) =>
  JSON.parse(git('show', `${ref}:${JOURNAL}`)).entries;

const readSqlTags = (ref) =>
  new Set(
    git('ls-tree', '--name-only', ref, '--', `${DIR}/`)
      .split('\n')
      .filter((file) => file.endsWith('.sql'))
      .map((file) => file.slice(DIR.length + 1, -'.sql'.length)),
  );

function main([base, head = 'HEAD']) {
  // An empty base must not quietly skip the comparison.
  if (!base) throw new Error('Pass a base ref, or --whole-file.');
  const entries = readEntries(head);
  const errors = checkWholeFile(entries, readSqlTags(head));
  if (base !== '--whole-file') {
    const baseEntries = readEntries(base);
    errors.unshift(...checkAgainstBase(baseEntries, entries, Date.now()));
    const changed = git('diff', '--name-only', base, head, '--', DIR).split(
      '\n',
    );
    for (const warning of editedMergedSql(changed, baseEntries))
      console.log(`::warning file=${DIR}::${warning}`);
  }

  if (errors.length === 0) {
    console.log(`Migration order is fine (${entries.length} entries).`);
    return;
  }
  for (const error of errors) console.log(`::error file=${JOURNAL}::${error}`);
  console.log(
    'See "Migration ordering" in packages/storage-postgres/README.md.',
  );
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main(process.argv.slice(2));
