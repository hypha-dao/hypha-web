import { readFileSync } from 'node:fs';
import path from 'node:path';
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
} from '@hypha-platform/storage-postgres';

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
          scope !== 'core-contributors:write',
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
          scope !== 'core-contributors:write',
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
          scope !== 'pipeline:write' && scope !== 'core-contributors:write',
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
        (scope) => scope !== 'core-contributors:write',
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

describe('migration 0139 matches the Drizzle schema', () => {
  const TAG_CORE_CONTRIBUTOR_ACTIVITY = '0139_core_contributor_activity';
  const activitySql = readFileSync(
    path.join(MIGRATIONS, `${TAG_CORE_CONTRIBUTOR_ACTIVITY}.sql`),
    'utf8',
  );

  it('lists the same grant ceiling scopes', () => {
    const ceiling = activitySql.match(/"scope_ceiling" <@ ARRAY\[([^\]]+)\]/);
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
      journal.entries.find((item) => item.tag === TAG_CORE_CONTRIBUTOR_ACTIVITY)
        ?.idx,
    ).toBe(139);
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

describe('migration 0137 matches the Drizzle schema', () => {
  const TAG_UPDATES = '0137_control_plane_audit_update_actions';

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
      137,
    );
  });
});

describe('migration 0140 re-applies 0137', () => {
  const TAG_REAPPLY = '0140_control_plane_audit_update_actions_reapply';

  it('lists the same audit actions as the schema', () => {
    const reapplySql = readFileSync(
      path.join(MIGRATIONS, `${TAG_REAPPLY}.sql`),
      'utf8',
    );
    expect(
      checkList('control_plane_audit_action_check', 'action', reapplySql),
    ).toEqual([...CONTROL_PLANE_AUDIT_ACTIONS]);
  });

  it('is in the migration journal after 0139', () => {
    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string; when: number }[] };
    const entry = journal.entries.find((item) => item.tag === TAG_REAPPLY);
    expect(entry?.idx).toBe(140);
    const previous = journal.entries.find((item) => item.idx === 139);
    expect(entry?.when).toBeGreaterThan(previous!.when);
  });
});
