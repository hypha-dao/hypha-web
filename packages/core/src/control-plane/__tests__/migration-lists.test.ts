import { readFileSync } from 'node:fs';
import path from 'node:path';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  CHANNEL_GRANT_CEILING_SCOPES,
  CHANNEL_GRANT_STATUSES,
  CHANNEL_SHARE_CEILING_SCOPES,
  CHANNEL_SHARE_STATUSES,
  CHANNEL_SLUG_PATTERN,
  CHANNEL_SOURCE_LEVELS,
  CHANNEL_SOURCE_PROVIDERS,
  CHANNEL_SOURCE_STATUSES,
  CHANNEL_SOURCE_TYPES,
  CHANNEL_STATUSES,
  CLIENT_PROFILE_KINDS,
  CLIENT_PROFILE_STATUSES,
  CONTROL_PLANE_AUDIT_ACTIONS,
  CONTROL_PLANE_SECRET_TIERS,
  SECRET_KEY_ID_PATTERN,
  SECRET_PAYLOAD_MAX_LENGTH,
  SECRET_PAYLOAD_PATTERN,
  HYPHA_CHANNEL_ID,
  HYPHA_CHANNEL_SLUG,
  RESERVED_CHANNEL_SLUGS,
  SOURCE_ENVIRONMENT_PATTERN,
  appOperations,
  spaceCoreContributors,
} from '@hypha-platform/storage-postgres';
import {
  CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX,
  CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN,
} from '../../space-core-contributors/constants';

/**
 * The hand-written migration and the Drizzle schema describe the same tables: the closed lists
 * in the CHECKs, the patterns and the Hypha channel id must agree.
 */
const MIGRATIONS = path.resolve(
  __dirname,
  '../../../../storage-postgres/migrations',
);
const TAG = '0108_channels_client_registry';
const sqlText = readFileSync(path.join(MIGRATIONS, `${TAG}.sql`), 'utf8');
// 0113 widened the audit action list and added the secrets table.
const TAG_SECRETS = '0113_control_plane_secrets';
const secretsSql = readFileSync(
  path.join(MIGRATIONS, `${TAG_SECRETS}.sql`),
  'utf8',
);

// 0115 widened it again (grant commands, channel.resource) and added channel_client_grants.
const TAG_GRANTS = '0115_channel_client_grants';
const grantsSql = readFileSync(
  path.join(MIGRATIONS, `${TAG_GRANTS}.sql`),
  'utf8',
);
// 0125 widened the grant ceiling's scope list (spaces:create).
const TAG_CEILING = '0125_grant_ceiling_spaces_create';
const ceilingSql = readFileSync(
  path.join(MIGRATIONS, `${TAG_CEILING}.sql`),
  'utf8',
);
// 0129 widened it again with `compass:write`.
const TAG_COMPASS_CEILING = '0129_compass_write_scope_ceiling';
const compassCeilingSql = readFileSync(
  path.join(MIGRATIONS, `${TAG_COMPASS_CEILING}.sql`),
  'utf8',
);

/** The values of `CHECK ("<column>" IN (...))` in the named constraint. */
function checkList(
  constraint: string,
  column: string,
  source: string = sqlText,
): string[] {
  const match = source.match(
    new RegExp(
      `CONSTRAINT "${constraint}" CHECK \\("${column}" IN \\(([^)]*)\\)\\)`,
    ),
  );
  if (!match) throw new Error(`constraint ${constraint} not found`);
  return match[1]!.split(',').map((value) => value.trim().replace(/'/g, ''));
}

describe('migration 0108 matches the Drizzle schema', () => {
  it.each([
    ['channels_status_check', 'status', CHANNEL_STATUSES],
    ['client_profiles_kind_check', 'kind', CLIENT_PROFILE_KINDS],
    ['client_profiles_status_check', 'status', CLIENT_PROFILE_STATUSES],
    ['channel_sources_source_type_check', 'source_type', CHANNEL_SOURCE_TYPES],
    ['channel_sources_level_check', 'level', CHANNEL_SOURCE_LEVELS],
    ['channel_sources_provider_check', 'provider', CHANNEL_SOURCE_PROVIDERS],
    ['channel_sources_status_check', 'status', CHANNEL_SOURCE_STATUSES],
  ])('%s lists the same values', (constraint, column, values) => {
    expect(checkList(constraint, column)).toEqual([...values]);
  });

  it('0108 lists the first audit actions, a prefix of the current list', () => {
    const first = checkList('control_plane_audit_action_check', 'action');
    expect(first.length).toBeGreaterThan(0);
    for (const action of first)
      expect(CONTROL_PLANE_AUDIT_ACTIONS).toContain(action);
  });

  it('uses the same slug and environment patterns', () => {
    expect(sqlText).toContain(`"slug" ~ '${CHANNEL_SLUG_PATTERN.source}'`);
    expect(sqlText).toContain(
      `"environment" ~ '${SOURCE_ENVIRONMENT_PATTERN.source}'`,
    );
  });

  it('writes the Hypha channel with the exported id and its source on it', () => {
    expect(sqlText).toContain(
      `VALUES ('${HYPHA_CHANNEL_ID}', '${HYPHA_CHANNEL_SLUG}', 'Hypha', 'active') ON CONFLICT DO NOTHING`,
    );
    expect(sqlText).toMatch(
      new RegExp(
        `INSERT INTO "channel_sources" [^;]* VALUES \\('${HYPHA_CHANNEL_ID}', 'postgres', 'production', 'L0', 'neon', 'active', 'env:[A-Z_]+'\\) ON CONFLICT DO NOTHING;`,
      ),
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.tag === TAG);
    expect(entry?.idx).toBe(Number(TAG.slice(0, 4)));
  });

  it('accepts a Hypha-style slug and refuses others (the shared pattern)', () => {
    expect(CHANNEL_SLUG_PATTERN.test('hypha')).toBe(true);
    expect(CHANNEL_SLUG_PATTERN.test('argonauts-2')).toBe(true);
    for (const bad of ['h', '-hypha', 'Hypha', 'hy_pha', 'a'.repeat(64)]) {
      expect(CHANNEL_SLUG_PATTERN.test(bad)).toBe(false);
    }
  });
});

describe('migration 0113 matches the Drizzle schema', () => {
  it('lists the audit actions of its time, in the order of the current list', () => {
    const listed = checkList(
      'control_plane_audit_action_check',
      'action',
      secretsSql,
    );
    expect(
      CONTROL_PLANE_AUDIT_ACTIONS.filter((action) => listed.includes(action)),
    ).toEqual(listed);
  });

  it('lists the same secret tiers and key id pattern', () => {
    expect(
      checkList('control_plane_secrets_tier_check', 'tier', secretsSql),
    ).toEqual([...CONTROL_PLANE_SECRET_TIERS]);
    expect(secretsSql).toContain(
      `"key_id" ~ '${SECRET_KEY_ID_PATTERN.source}'`,
    );
  });

  it('has the same payload check as the schema', () => {
    expect(secretsSql).toContain(
      `"payload" ~ '${SECRET_PAYLOAD_PATTERN.source}' AND length("payload") <= ${SECRET_PAYLOAD_MAX_LENGTH}`,
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.tag === TAG_SECRETS);
    expect(entry?.idx).toBe(113);
  });
});

describe('migration 0115 matches the Drizzle schema', () => {
  it('lists the audit actions of its time, in the order of the current list', () => {
    const listed = checkList(
      'control_plane_audit_action_check',
      'action',
      grantsSql,
    );
    expect(
      CONTROL_PLANE_AUDIT_ACTIONS.filter((action) => listed.includes(action)),
    ).toEqual(listed);
  });

  it('lists the same grant statuses; its ceiling scopes are the current ones before 0125', () => {
    expect(
      checkList('channel_client_grants_status_check', 'status', grantsSql),
    ).toEqual([...CHANNEL_GRANT_STATUSES]);
    const ceiling = grantsSql.match(/"scope_ceiling" <@ ARRAY\[([^\]]+)\]/);
    expect(ceiling).not.toBeNull();
    expect(
      ceiling![1]!.split(',').map((value) => value.trim().replace(/'/g, '')),
    ).toEqual(
      CHANNEL_GRANT_CEILING_SCOPES.filter(
        (scope) =>
          scope !== 'spaces:create' &&
          scope !== 'compass:write' &&
          scope !== 'pipeline:write' &&
          scope !== 'core-contributors:write' &&
          scope !== 'proposals:write',
      ),
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.tag === TAG_GRANTS);
    expect(entry?.idx).toBe(115);
  });
});

describe('migration 0125 matches the Drizzle schema', () => {
  it('0125 lists the ceiling scopes of its time, before compass:write and pipeline:write', () => {
    const ceiling = ceilingSql.match(/"scope_ceiling" <@ ARRAY\[([^\]]+)\]/);
    expect(ceiling).not.toBeNull();
    expect(
      ceiling![1]!.split(',').map((value) => value.trim().replace(/'/g, '')),
    ).toEqual(
      CHANNEL_GRANT_CEILING_SCOPES.filter(
        (scope) =>
          scope !== 'compass:write' &&
          scope !== 'pipeline:write' &&
          scope !== 'core-contributors:write' &&
          scope !== 'proposals:write',
      ),
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((item) => item.tag === TAG_CEILING)?.idx).toBe(
      125,
    );
  });
});

describe('migration 0129 matches the Drizzle schema', () => {
  it('0129 lists the ceiling scopes of its time, before pipeline:write', () => {
    const ceiling = compassCeilingSql.match(
      /"scope_ceiling" <@ ARRAY\[([^\]]+)\]/,
    );
    expect(ceiling).not.toBeNull();
    expect(
      ceiling![1]!.split(',').map((value) => value.trim().replace(/'/g, '')),
    ).toEqual(
      CHANNEL_GRANT_CEILING_SCOPES.filter(
        (scope) =>
          scope !== 'pipeline:write' &&
          scope !== 'core-contributors:write' &&
          scope !== 'proposals:write',
      ),
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(
      journal.entries.find((item) => item.tag === TAG_COMPASS_CEILING)?.idx,
    ).toBe(129);
  });
});

describe('migration 0131 matches the Drizzle schema', () => {
  const TAG_PIPELINE_CEILING = '0131_pipeline_write_scope_ceiling';
  const pipelineCeilingSql = readFileSync(
    path.join(MIGRATIONS, `${TAG_PIPELINE_CEILING}.sql`),
    'utf8',
  );

  it('0131 lists the ceiling scopes of its time, before core-contributors:write', () => {
    const ceiling = pipelineCeilingSql.match(
      /"scope_ceiling" <@ ARRAY\[([^\]]+)\]/,
    );
    expect(ceiling).not.toBeNull();
    expect(
      ceiling![1]!.split(',').map((value) => value.trim().replace(/'/g, '')),
    ).toEqual(
      CHANNEL_GRANT_CEILING_SCOPES.filter(
        (scope) =>
          scope !== 'core-contributors:write' && scope !== 'proposals:write',
      ),
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(
      journal.entries.find((item) => item.tag === TAG_PIPELINE_CEILING)?.idx,
    ).toBe(131);
  });
});

describe('migration 0144 matches the Drizzle schema', () => {
  const TAG_CORE_CONTRIBUTOR_ACTIVITY = '0144_core_contributor_activity';
  const activitySql = readFileSync(
    path.join(MIGRATIONS, `${TAG_CORE_CONTRIBUTOR_ACTIVITY}.sql`),
    'utf8',
  );

  it('0144 lists the ceiling scopes of its time, before proposals:write', () => {
    const ceiling = activitySql.match(/"scope_ceiling" <@ ARRAY\[([^\]]+)\]/);
    expect(ceiling).not.toBeNull();
    expect(
      ceiling![1]!.split(',').map((value) => value.trim().replace(/'/g, '')),
    ).toEqual(
      CHANNEL_GRANT_CEILING_SCOPES.filter(
        (scope) => scope !== 'proposals:write',
      ),
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(
      journal.entries.find((item) => item.tag === TAG_CORE_CONTRIBUTOR_ACTIVITY)
        ?.idx,
    ).toBe(144);
  });
});

describe('migration 0145 adds the core contributor time commitment', () => {
  const TAG_TIME_COMMITMENT = '0145_core_contributor_time_commitment';
  const timeCommitmentSql = readFileSync(
    path.join(MIGRATIONS, `${TAG_TIME_COMMITMENT}.sql`),
    'utf8',
  );
  /** The statements the migrator runs: comment lines are not sent. */
  const statements = timeCommitmentSql
    .split('--> statement-breakpoint')
    .map((statement) =>
      statement
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
        .trim(),
    );
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };

  it('adds one nullable column with no default, so existing roles keep no value', () => {
    expect(statements[0]).toBe(
      'ALTER TABLE "space_core_contributors" ADD COLUMN IF NOT EXISTS "time_commitment_percent" integer;',
    );
    expect(spaceCoreContributors.timeCommitmentPercent.name).toBe(
      'time_commitment_percent',
    );
    expect(spaceCoreContributors.timeCommitmentPercent.notNull).toBe(false);
    expect(spaceCoreContributors.timeCommitmentPercent.hasDefault).toBe(false);
  });

  it('checks the same bounds as the app, and lets NULL through', () => {
    expect(statements).toHaveLength(2);
    expect(statements[1]).toContain(
      `ADD CONSTRAINT "space_core_contributors_time_commitment_percent_check" CHECK ("time_commitment_percent" IS NULL OR "time_commitment_percent" BETWEEN ${CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN} AND ${CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX});`,
    );
    expect(CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN).toBe(1);
    expect(CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX).toBe(100);
    // Safe to run again: a constraint that is already there is left alone.
    expect(statements[1]).toMatch(/^DO \$\$ BEGIN/);
    expect(statements[1]).toContain('WHEN duplicate_object THEN null;');
  });

  it('only adds: it drops, rewrites and backfills nothing', () => {
    const sent = statements.join('\n');
    expect(sent).not.toMatch(
      /\b(DROP|DELETE|UPDATE|TRUNCATE|RENAME|NOT NULL)\b/i,
    );
    expect(sent).not.toMatch(/\bALTER COLUMN\b/i);
    expect(sent.match(/ADD COLUMN/g)).toHaveLength(1);
  });

  it('is the journal entry after 0144, with a later time', () => {
    const entry = journal.entries.find(
      (item) => item.tag === TAG_TIME_COMMITMENT,
    );
    const previous = journal.entries.find(
      (item) => item.tag === '0144_core_contributor_activity',
    );
    expect(entry?.idx).toBe(145);
    expect(previous?.idx).toBe(144);
    expect(entry!.when).toBeGreaterThan(previous!.when);
    // Drizzle applies by `when`: every earlier entry is older.
    for (const item of journal.entries) {
      if (item.idx >= entry!.idx) continue;
      expect(item.when).toBeLessThan(entry!.when);
    }
  });

  it('is listed once: no duplicate or reapply of the time commitment', () => {
    expect(
      journal.entries.filter((item) => item.tag.includes('time_commitment')),
    ).toHaveLength(1);
  });
});

describe('migration 0146 matches the Drizzle schema', () => {
  const TAG_PROPOSAL_DRAFTS = '0146_proposal_drafts';
  const proposalDraftsSql = readFileSync(
    path.join(MIGRATIONS, `${TAG_PROPOSAL_DRAFTS}.sql`),
    'utf8',
  );

  it('lists the same grant ceiling scopes', () => {
    const ceiling = proposalDraftsSql.match(
      /"scope_ceiling" <@ ARRAY\[([^\]]+)\]/,
    );
    expect(ceiling).not.toBeNull();
    expect(
      ceiling![1]!.split(',').map((value) => value.trim().replace(/'/g, '')),
    ).toEqual([...CHANNEL_GRANT_CEILING_SCOPES]);
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(
      journal.entries.find((item) => item.tag === TAG_PROPOSAL_DRAFTS)?.idx,
    ).toBe(146);
  });
});

describe('migration 0147 overview core contributors hypha spaces', () => {
  const TAG_OVERVIEW_CORE_CONTRIBUTORS =
    '0147_overview_core_contributors_hypha_spaces';
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };

  it('is the journal entry after 0146, with a later time', () => {
    const entry = journal.entries.find(
      (item) => item.tag === TAG_OVERVIEW_CORE_CONTRIBUTORS,
    );
    const previous = journal.entries.find(
      (item) => item.tag === '0146_proposal_drafts',
    );
    expect(entry?.idx).toBe(147);
    expect(previous?.idx).toBe(146);
    expect(entry!.when).toBeGreaterThan(previous!.when);
    for (const item of journal.entries) {
      if (item.idx >= entry!.idx) continue;
      expect(item.when).toBeLessThan(entry!.when);
    }
  });
});

describe('migration 0148 makes the core contributor compensation period optional', () => {
  const TAG_OPTIONAL_PERIOD =
    '0148_core_contributor_optional_compensation_period';
  const optionalPeriodSql = readFileSync(
    path.join(MIGRATIONS, `${TAG_OPTIONAL_PERIOD}.sql`),
    'utf8',
  );
  /** The statements the migrator runs: comment lines are not sent. */
  const statements = optionalPeriodSql
    .split('--> statement-breakpoint')
    .map((statement) =>
      statement
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
        .trim(),
    );
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };

  it('only drops NOT NULL on the period, which is safe to run again', () => {
    expect(statements).toEqual([
      'ALTER TABLE "space_core_contributors" ALTER COLUMN "compensation_period" DROP NOT NULL;',
    ]);
    expect(spaceCoreContributors.compensationPeriod.name).toBe(
      'compensation_period',
    );
    expect(spaceCoreContributors.compensationPeriod.notNull).toBe(false);
  });

  it('leaves expected compensation as it was: a list that defaults to empty', () => {
    expect(spaceCoreContributors.payouts.notNull).toBe(true);
    expect(spaceCoreContributors.payouts.hasDefault).toBe(true);
  });

  it('is the journal entry after 0147, with a later time', () => {
    const entry = journal.entries.find(
      (item) => item.tag === TAG_OPTIONAL_PERIOD,
    );
    const previous = journal.entries.find(
      (item) => item.tag === '0147_overview_core_contributors_hypha_spaces',
    );
    expect(entry?.idx).toBe(148);
    expect(previous?.idx).toBe(147);
    expect(entry!.when).toBeGreaterThan(previous!.when);
    // Drizzle applies by `when`: every earlier entry is older.
    for (const item of journal.entries) {
      if (item.idx >= entry!.idx) continue;
      expect(item.when).toBeLessThan(entry!.when);
    }
  });
});

describe('migration 0119 matches the Drizzle schema', () => {
  const TAG_VOTES = '0119_channel_publish_votes_onchain';
  const votesSql = readFileSync(
    path.join(MIGRATIONS, `${TAG_VOTES}.sql`),
    'utf8',
  );

  it('lists the audit actions of its time, in the order of the current list', () => {
    const listed = checkList(
      'control_plane_audit_action_check',
      'action',
      votesSql,
    );
    expect(
      CONTROL_PLANE_AUDIT_ACTIONS.filter((action) => listed.includes(action)),
    ).toEqual(listed);
  });

  it('adds the channel setting on by default', () => {
    expect(votesSql).toContain(
      'ADD COLUMN IF NOT EXISTS "publish_votes_onchain" boolean NOT NULL DEFAULT true',
    );
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((item) => item.tag === TAG_VOTES)?.idx).toBe(
      119,
    );
  });
});

describe('migration 0135 matches the Drizzle schema', () => {
  const TAG_SHARES = '0135_channel_shares';
  const sharesSql = readFileSync(
    path.join(MIGRATIONS, `${TAG_SHARES}.sql`),
    'utf8',
  );
  const quoted = (values: readonly string[]) =>
    values.map((value) => `'${value}'`).join(', ');

  it('lists the audit actions of its time, in the order of the current list', () => {
    const listed = checkList(
      'control_plane_audit_action_check',
      'action',
      sharesSql,
    );
    expect(
      CONTROL_PLANE_AUDIT_ACTIONS.filter((action) => listed.includes(action)),
    ).toEqual(listed);
  });

  it('lists the same statuses on both sides', () => {
    for (const constraint of [
      'channel_shares_status_check',
      'channel_inclusions_status_check',
    ])
      expect(checkList(constraint, 'status', sharesSql)).toEqual([
        ...CHANNEL_SHARE_STATUSES,
      ]);
  });

  it('allows exactly the one ceiling, and reserves the same slugs', () => {
    expect(sharesSql).toContain(
      `CHECK ("scope_ceiling" = ARRAY[${quoted(
        CHANNEL_SHARE_CEILING_SCOPES,
      )}]::text[])`,
    );
    expect(sharesSql).toContain(
      `CONSTRAINT "channels_slug_reserved_check" CHECK ("slug" NOT IN (${quoted(
        RESERVED_CHANNEL_SLUGS,
      )}))`,
    );
  });

  it('is in the migration journal, later than every entry before it', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string; when: number }[] };
    const entry = journal.entries.find((item) => item.tag === TAG_SHARES)!;
    expect(entry.idx).toBe(135);
    for (const earlier of journal.entries.filter((e) => e.idx < entry.idx))
      expect(entry.when).toBeGreaterThan(earlier.when);
  });
});

describe('migration 0141 matches the Drizzle schema', () => {
  const TAG_UPDATES = '0141_control_plane_audit_operation_actions';

  it('lists the same audit actions as the schema', () => {
    const updatesSql = readFileSync(
      path.join(MIGRATIONS, `${TAG_UPDATES}.sql`),
      'utf8',
    );
    expect(
      checkList('control_plane_audit_action_check', 'action', updatesSql),
    ).toEqual([...CONTROL_PLANE_AUDIT_ACTIONS]);
  });

  it('is in the migration journal', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((item) => item.tag === TAG_UPDATES)?.idx).toBe(
      141,
    );
  });
});

describe('migration 0142 matches the Drizzle schema', () => {
  const TAG_INDEX = '0142_app_operations_person_created_index';

  it('creates the index the schema names and is in the migration journal', () => {
    const indexSql = readFileSync(
      path.join(MIGRATIONS, `${TAG_INDEX}.sql`),
      'utf8',
    );
    const name =
      /^CREATE INDEX IF NOT EXISTS "(\w+)" ON "app_operations"/m.exec(
        indexSql,
      )?.[1];
    expect(name).toBeDefined();
    expect(
      getTableConfig(appOperations).indexes.map((i) => i.config.name),
    ).toContain(name);
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; when: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.tag === TAG_INDEX)!;
    expect(entry.idx).toBe(142);
    for (const earlier of journal.entries.filter((e) => e.idx < entry.idx))
      expect(entry.when).toBeGreaterThan(earlier.when);
  });
});
